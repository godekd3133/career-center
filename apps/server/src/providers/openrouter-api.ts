import { z } from 'zod';
import type { ProviderStatus } from '@cc/core';
import { abortedError, deadline, extractJson, fullPrompt, ProviderError, tooSlowError, type AIProvider, type StructuredTask } from './types.ts';
import { addMicros, addUsage } from '../plan.ts';

const BASE = () => (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/$/, '');
/** 기본은 DeepSeek V4.1 Flash. 싸고 그림도 읽는다 */
export const MODEL = () => process.env.OPENROUTER_MODEL || 'deepseek/deepseek-v4.1-flash';
/** 짧고 빨라야 하는 일 (꼬리질문) */
const FAST_MODEL = () => process.env.OPENROUTER_FAST_MODEL || MODEL();
const list = (v: string | undefined, fallback: string[]) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : fallback);
const DEFAULT_HOSTS = ['together', 'fireworks', 'nebius', 'crusoe', 'coreweave'];
/** 쓸 호스트와 순서. 이 목록 밖의 호스트로는 넘어가지 않는다 (allow_fallbacks: false). 비워 두면 기본 목록을 쓴다 */
export const HOSTS = () => {
  const v = list(process.env.OPENROUTER_HOSTS, DEFAULT_HOSTS);
  return v.length ? v : DEFAULT_HOSTS;
};
/** 쓰지 않을 호스트. 이력서와 면접 답이 중국 서버로 가지 않게 한다 */
export const BLOCKED_HOSTS = () => list(process.env.OPENROUTER_BLOCKED_HOSTS, ['deepseek', 'baidu', 'alibaba', 'siliconflow', 'streamlake']);
/** 너무 줄여 돌리는(fp4 등) 호스트는 답이 나빠질 수 있어 뺀다. unknown은 Together, Fireworks처럼 밝히지 않은 곳 */
const QUANTS = ['fp8', 'mxfp8', 'fp16', 'bf16', 'fp32', 'unknown'];
/**
 * 회사 조사 웹 검색 엔진 순서. 한 엔진이 출처를 하나도 못 찾으면 다음 엔진으로 다시 찾는다.
 * 한국 회사 실험(대상, 한국전력공사)에서 짧은 검색어로 Exa가 공식 채용 페이지를 가장 자주 찾았고, Perplexity가 다음이었다
 */
const SEARCH_ENGINES = () => list(process.env.OPENROUTER_SEARCH_ENGINES, ['exa', 'perplexity', 'parallel']);
/** 검색어 하나에 엔진을 몇 개까지 시도할지 (비용 상한) */
const MAX_ENGINE_TRIES = 2;
const TIMEOUT_MS = 180_000;
const FAST_TIMEOUT_MS = 60_000;

interface Usage {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number };
  /** 이 요청에 든 값 (달러). 검색 값도 들어 있다 */
  cost?: number;
}
interface Citation {
  type?: string;
  url_citation?: { url?: string; title?: string; content?: string };
}
interface ChatResponse {
  model?: string;
  choices?: { message?: { content?: string | null; annotations?: Citation[] }; finish_reason?: string }[];
  usage?: Usage;
  error?: { message?: string; code?: number };
}

/**
 * 커리어센터 AI를 OpenRouter로 돌린다 (OPENROUTER_API_KEY가 있을 때). 제공자 id는 화면과 저장값을 그대로 두려고 'anthropic-api'를 쓴다.
 * - 호스트를 미국과 유럽 쪽으로 고정하고, 데이터를 모으지 않는 곳만 쓴다.
 * - 구조화 출력은 JSON 스키마로 강제하고, 같은 zod 스키마로 한 번 더 검사한다. 맞지 않으면 한 번 더 묻는다.
 * - 회사 조사는 OpenRouter 웹 검색으로 찾아 출처가 붙은 메모를 만든 뒤 정리한다.
 * - 쓴 값은 OpenRouter가 알려 주는 실제 값으로 커리어센터 구독의 주간 사용량에 더한다.
 */
export class OpenRouterProvider implements AIProvider {
  readonly id = 'anthropic-api' as const;

  async status(): Promise<ProviderStatus> {
    const ok = !!process.env.OPENROUTER_API_KEY;
    return { id: this.id, label: '커리어센터 AI', available: ok, detail: ok ? '따로 로그인하지 않아도 바로 써요' : '지금은 쓸 수 없어요', webResearch: ok };
  }

  async run<S extends z.ZodType>(task: StructuredTask<S>): Promise<z.infer<S>> {
    let prompt = fullPrompt(task);
    if (task.web) {
      const target = (task.input as { target?: { company?: string; role?: string } } | undefined)?.target;
      const notes = await this.research(target?.company?.trim() ?? '', target?.role?.trim() ?? '', task.signal, task.webQueries);
      if (notes) prompt = `${fullPrompt(task)}\n\n[웹 조사 메모 - 출처 URL 포함]\n${notes}`;
    }
    const model = task.fast ? FAST_MODEL() : MODEL();
    const schema = jsonSchema(task.schema);
    // 호스트가 스키마의 설명(점수 범위 등)을 모델에게 보여 주지 않을 수 있어서, 프롬프트에도 스키마를 넣는다
    const system = `${task.system}\n\n답은 아래 JSON 스키마에 맞는 JSON 객체 하나로만 쓰세요. 각 필드의 description(점수 범위 등)을 꼭 지키세요.\n${schema ? JSON.stringify(schema) : ''}`;
    const user = task.images?.length
      ? [{ type: 'text', text: prompt }, ...task.images.map((img) => ({ type: 'image_url', image_url: { url: `data:${img.mediaType};base64,${img.data.toString('base64')}` } }))]
      : prompt;
    const messages: { role: string; content: unknown }[] = [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ];
    // 스키마에 맞지 않으면 무엇이 틀렸는지 알려 주고 한 번 더 묻는다
    for (let attempt = 0; ; attempt++) {
      const { text } = await this.chat({
        model,
        messages,
        max_tokens: task.fast ? 1500 : 32000,
        ...(task.temperature != null ? { temperature: task.temperature } : {}),
        reasoning: task.fast ? { effort: 'none' } : { effort: 'medium', exclude: true },
        response_format: schema ? { type: 'json_schema', json_schema: { name: task.kind, strict: false, schema } } : { type: 'json_object' },
      }, { signal: task.signal, timeoutMs: task.fast ? FAST_TIMEOUT_MS : TIMEOUT_MS });
      let parsed: unknown;
      try {
        parsed = extractJson(text);
      } catch {
        parsed = undefined;
      }
      const result = task.schema.safeParse(parsed);
      if (result.success) return result.data as z.infer<S>;
      if (attempt >= 1) throw new ProviderError('AI 답을 읽지 못했어요. 다시 해 주세요.');
      messages.push({ role: 'assistant', content: text }, { role: 'user', content: `방금 답이 스키마에 맞지 않아요. 같은 내용을 스키마에 맞는 JSON 객체 하나로 다시 써 주세요.\n${result.error.issues.slice(0, 5).map((i) => `${i.path.join('.') || '(전체)'}: ${i.message}`).join('\n')}` });
    }
  }

  /**
   * 짧은 검색어 둘(공식 채용 사이트의 인재상, 이 직무의 면접 후기)로 따로 찾아 메모를 모은다.
   * 프롬프트 전체를 검색어로 넘기면 엔진이 아무것도 못 찾거나 다른 회사를 찾아서, 검색어를 직접 정한다.
   * 출처가 하나도 없으면 다음 엔진으로 한 번 더 찾는다. 검색이 안 되면 빈 메모로 넘어간다.
   */
  private async research(company: string, role: string, signal?: AbortSignal, asked?: string[]): Promise<string> {
    if (!company) return '';
    const queries = asked?.length ? asked.slice(0, 4) : [`${company} 공식 채용 홈페이지 인재상 핵심가치`, `${company} ${role} 면접 후기 질문`.replace(/\s+/g, ' ')];
    const parts = await Promise.all(queries.map((q) => this.searchNotes(company, q, signal)));
    return parts.filter(Boolean).join('\n\n').slice(0, 20000);
  }

  private async searchNotes(company: string, query: string, signal?: AbortSignal): Promise<string> {
    for (const engine of SEARCH_ENGINES().slice(0, MAX_ENGINE_TRIES)) {
      try {
        const { text, citations } = await this.chat({
          model: MODEL(),
          messages: [
            { role: 'system', content: `면접 준비를 위해 "${company}"를 조사합니다. 검색 결과 중 이 회사에 대한 사실만 항목별로 정리하고, 각 항목 끝에 출처 URL을 붙이세요. 이름이 비슷한 다른 회사나 다른 회사 자료는 쓰지 마세요. 찾은 게 없으면 "없음"이라고만 쓰세요.` },
            { role: 'user', content: query },
          ],
          max_tokens: 4000,
          reasoning: { effort: 'low', exclude: true },
          plugins: [{ id: 'web', engine, max_results: 8 }],
        }, { signal });
        // 엔진에 따라 출처를 annotations로 주거나 본문 링크로만 쓴다. 둘 다 없으면 못 찾은 것
        const linked = /https?:\/\//.test(text);
        if (!citations.length && !linked) continue;
        return [text, ...citations.map((c) => `(출처: ${c.title ?? ''} ${c.url})`)].join('\n');
      } catch (err) {
        if (signal?.aborted) throw err;
        console.error('OpenRouter 웹 조사 실패', engine, (err as Error).message);
      }
    }
    return '';
  }

  private async chat(body: Record<string, unknown>, opt: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<{ text: string; citations: { url: string; title?: string }[] }> {
    if (!process.env.OPENROUTER_API_KEY) throw new ProviderError('지금은 커리어센터 AI를 쓸 수 없어요. 설정에서 다른 AI를 골라 주세요.', 400);
    // 목록에 든 호스트만 쓴다. 모두 막혀도 목록 밖 호스트로 넘어가지 않는다
    const provider = { order: HOSTS(), ignore: BLOCKED_HOSTS(), allow_fallbacks: false, require_parameters: true, data_collection: 'deny', quantizations: QUANTS };
    let res = await this.post({ ...body, provider }, opt);
    // 생각 끄기를 받지 않는 모델이면 생각 설정 없이 한 번 더 보낸다
    if (res.status === 400 && body.reasoning && /reason/i.test(res.data.error?.message ?? '')) res = await this.post({ ...body, provider, reasoning: undefined }, opt);
    const { status, data } = res;
    if (status < 200 || status >= 300 || data.error) {
      console.error('OpenRouter 오류', status, data.error?.message?.slice(0, 200));
      if (status === 401) throw new ProviderError('지금은 커리어센터 AI를 쓸 수 없어요. 설정에서 다른 AI를 골라 주세요.', 401);
      if (status === 402) throw new ProviderError('지금은 커리어센터 AI를 쓸 수 없어요. 잠시 후 다시 해 주세요.', 503);
      if (status === 429) throw new ProviderError('지금 요청이 많아요. 잠시 후 다시 해 주세요.', 429);
      // 정해 둔 호스트가 이 모델을 돌리지 않거나 모두 막혔다 (다른 호스트로 넘기지 않는다)
      if (noAllowedHost(status, data.error?.message)) throw new ProviderError('지금은 개인정보를 지키는 서버에서 이 AI를 돌릴 수 없어요. 잠시 후 다시 해 주세요.', 503);
      throw new ProviderError('AI 답을 받지 못했어요. 잠시 후 다시 해 주세요.');
    }
    // 커리어센터 구독의 주간 사용량에 더한다. OpenRouter가 실제 값을 알려 주면 그 값을, 없으면 가격표로 센다
    const u = data.usage;
    if (u?.cost !== undefined && u.cost !== null) addMicros(Math.ceil(u.cost * 1e6));
    else if (u) {
      const cached = u.prompt_tokens_details?.cached_tokens ?? 0;
      addUsage(data.model || String(body.model), { input_tokens: (u.prompt_tokens ?? 0) - cached, cache_read_input_tokens: cached, output_tokens: u.completion_tokens ?? 0 });
    }
    const message = data.choices?.[0]?.message;
    const text = message?.content ?? '';
    if (!text.trim()) throw new ProviderError('AI 답을 읽지 못했어요. 다시 해 주세요.');
    const citations = (message?.annotations ?? []).flatMap((a) => (a.url_citation?.url ? [{ url: a.url_citation.url, title: a.url_citation.title }] : []));
    return { text, citations: [...new Map(citations.map((c) => [c.url, c])).values()] };
  }

  private async post(body: Record<string, unknown>, opt: { signal?: AbortSignal; timeoutMs?: number }): Promise<{ status: number; data: ChatResponse }> {
    try {
      const res = await fetch(`${BASE()}/chat/completions`, {
        method: 'POST',
        headers: { authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, 'content-type': 'application/json', 'x-title': 'Career Center' },
        body: JSON.stringify(body),
        signal: deadline(opt.timeoutMs ?? TIMEOUT_MS, opt.signal),
      });
      const data = (await res.json().catch(() => ({}))) as ChatResponse;
      if (opt.signal?.aborted) throw abortedError();
      return { status: res.status, data };
    } catch (err) {
      if (opt.signal?.aborted) throw abortedError();
      console.error('OpenRouter 연결 실패', (err as Error).message);
      if ((err as Error).name === 'TimeoutError') throw tooSlowError();
      throw new ProviderError('AI 답을 받지 못했어요. 잠시 후 다시 해 주세요.');
    }
  }
}

/** 허락한 호스트 중 이 요청을 받을 곳이 없다는 OpenRouter 답인지 */
export const noAllowedHost = (status: number, message = '') => status === 404 || /no (allowed )?(endpoints|providers)|provider.*(not available|unavailable)|data policy/i.test(message);

/**
 * 읽어주기(TTS) 요청에 붙일 호스트 설정. 채팅과 같이 데이터를 모으는 곳과 막아 둔 호스트는 쓰지 않는다.
 * 읽어주기 모델(구글, OpenAI)은 채팅 호스트 목록에 없어서 순서는 정하지 않는다
 */
export const ttsProvider = () => ({ data_collection: 'deny', ignore: BLOCKED_HOSTS() });

/** 요청에 넣을 JSON 스키마. 바꿀 수 없으면 null (그때는 JSON 모드로 받는다) */
function jsonSchema(schema: z.ZodType): object | null {
  try {
    return z.toJSONSchema(schema, { unrepresentable: 'any', io: 'input' }) as object;
  } catch {
    return null;
  }
}
