import { z } from 'zod';
import type { ProviderStatus } from '@cc/core';
import { abortedError, deadline, extractJson, fullPrompt, ProviderError, tooSlowError, type AIProvider, type StructuredTask } from './types.ts';
import { addMicros, addUsage } from '../plan.ts';

const BASE = () => (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, '');
/** 기본은 V4.1 Flash. 싸고 그림도 읽는다 (더 깊게 생각해야 하면 DEEPSEEK_MODEL=deepseek-v4-pro) */
export const MODEL = () => process.env.DEEPSEEK_MODEL || 'deepseek-flash';
/** 짧고 빨라야 하는 일 (꼬리질문, 검색어 만들기) */
const FAST_MODEL = () => process.env.DEEPSEEK_FAST_MODEL || 'deepseek-flash';
/** 그림을 볼 수 있는 모델 (Pro를 기본으로 바꿔도 그림은 Flash로 읽는다) */
const VISION_MODEL = () => process.env.DEEPSEEK_VISION_MODEL || 'deepseek-flash';
/** 검색 한 번 값 (1,000번에 $0.75) */
const SEARCH_MICROS = 750;
/** 한 번 묻는 데 기다리는 시간. 짧은 일은 더 짧게 */
const TIMEOUT_MS = 180_000;
const FAST_TIMEOUT_MS = 60_000;
const SEARCH_TIMEOUT_MS = 30_000;
/** 검색어 만들기 답. 4개를 넘게 주면 앞의 4개만 쓴다 */
const Queries = z.object({ queries: z.array(z.string().max(400)).max(8) });

interface ChatUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_cache_hit_tokens?: number;
  prompt_cache_miss_tokens?: number;
}
interface ChatResponse {
  model?: string;
  choices?: { message?: { content?: string | null }; finish_reason?: string }[];
  usage?: ChatUsage;
}

/**
 * 커리어센터 AI를 DeepSeek로 돌린다 (DEEPSEEK_API_KEY가 있을 때). 제공자 id는 화면과 저장값을 그대로 두려고 'anthropic-api'를 쓴다.
 * - 구조화 출력은 JSON 모드로 받고, 같은 zod 스키마로 검사한다. 맞지 않으면 한 번 더 묻는다.
 * - 회사 조사는 DeepSeek Search API로 직접 찾아 메모를 붙인다 (채팅 API에는 웹 검색 도구가 없다).
 * - 쓴 양은 DeepSeek 값으로 커리어센터 구독의 주간 사용량에 더한다.
 */
export class DeepSeekProvider implements AIProvider {
  readonly id = 'anthropic-api' as const;

  async status(): Promise<ProviderStatus> {
    const ok = !!process.env.DEEPSEEK_API_KEY;
    return { id: this.id, label: '커리어센터 AI', available: ok, detail: ok ? '따로 로그인하지 않아도 바로 써요' : '지금은 쓸 수 없어요', webResearch: ok };
  }

  async run<S extends z.ZodType>(task: StructuredTask<S>): Promise<z.infer<S>> {
    let prompt = fullPrompt(task);
    if (task.web) {
      const notes = await this.research(fullPrompt(task), task.signal, task.webQueries);
      if (notes) prompt = `${fullPrompt(task)}\n\n[웹 조사 메모 - 출처 URL 포함]\n${notes}`;
    }
    const model = task.images?.length ? VISION_MODEL() : task.fast ? FAST_MODEL() : MODEL();
    const system = `${task.system}\n\n답은 아래 JSON 스키마에 맞는 JSON 객체 하나로만 쓰세요. 설명이나 코드펜스를 붙이지 마세요.\n${schemaText(task.schema)}`;
    const user = task.images?.length
      ? [{ type: 'text', text: prompt }, ...task.images.map((img) => ({ type: 'image_url', image_url: { url: `data:${img.mediaType};base64,${img.data.toString('base64')}` } }))]
      : prompt;
    const messages: { role: string; content: unknown }[] = [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ];
    // 스키마에 맞지 않으면 무엇이 틀렸는지 알려 주고 한 번 더 묻는다
    for (let attempt = 0; ; attempt++) {
      const text = await this.chat(model, messages, { json: true, think: !task.fast, maxTokens: task.fast ? 1000 : 32000, temperature: task.temperature, signal: task.signal, timeoutMs: task.fast ? FAST_TIMEOUT_MS : TIMEOUT_MS });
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

  /** 검색어를 몇 개 만들어 찾아 보고, 제목, 요약, 출처 URL을 메모로 모은다. 검색이 안 되면 빈 메모로 넘어간다 */
  private async research(prompt: string, signal?: AbortSignal, asked?: string[]): Promise<string> {
    let queries: string[] = asked?.slice(0, 4) ?? [];
    if (!queries.length) try {
      const text = await this.chat(
        FAST_MODEL(),
        [
          { role: 'system', content: '면접 준비를 위해 회사를 조사할 웹 검색어를 만듭니다. {"queries": ["..."]} 형식의 JSON 객체 하나로만 답하세요. 검색어는 4개 이하, 각각 40자 이하로, 회사 이름을 꼭 넣으세요 (인재상, 채용 공고, 면접 후기, 최근 사업 소식).' },
          { role: 'user', content: prompt.slice(0, 4000) },
        ],
        { json: true, think: false, maxTokens: 400, signal, timeoutMs: FAST_TIMEOUT_MS },
      );
      const q = Queries.safeParse(extractJson(text));
      if (!q.success) throw new Error('검색어 형식이 맞지 않아요');
      queries = q.data.queries.map((x) => x.trim().slice(0, 128)).filter(Boolean).slice(0, 4);
    } catch (err) {
      if (signal?.aborted) throw abortedError();
      console.error('DeepSeek 검색어 만들기 실패', (err as Error).message);
      return '';
    }
    const seen = new Set<string>();
    const notes: string[] = [];
    const found = await Promise.all(queries.map((query) => this.search(query, signal)));
    for (const results of found) {
      for (const r of results) {
        if (!r.url || seen.has(r.url)) continue;
        seen.add(r.url);
        notes.push(`- ${r.title ?? ''}: ${(r.summary || r.snippet || '').replace(/\s+/g, ' ').slice(0, 600)} (출처: ${r.url})`);
      }
    }
    return notes.join('\n').slice(0, 20000);
  }

  private async search(query: string, signal?: AbortSignal): Promise<{ title?: string; url?: string; summary?: string; snippet?: string }[]> {
    try {
      const res = await fetch(`${BASE()}/v1/tools/search`, {
        method: 'POST',
        headers: { authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({ query, count: 6 }),
        signal: deadline(SEARCH_TIMEOUT_MS, signal),
      });
      if (!res.ok) {
        console.error('DeepSeek 검색 실패', res.status);
        return [];
      }
      const data = (await res.json()) as { results?: { title?: string; url?: string; summary?: string; snippet?: string }[] };
      const results = data.results ?? [];
      // 결과가 있을 때만 값이 붙는다
      if (results.length) addMicros(SEARCH_MICROS);
      return results;
    } catch (err) {
      console.error('DeepSeek 검색 실패', (err as Error).message);
      return [];
    }
  }

  private async chat(model: string, messages: { role: string; content: unknown }[], opt: { json: boolean; think: boolean; maxTokens: number; temperature?: number; signal?: AbortSignal; timeoutMs?: number }): Promise<string> {
    if (!process.env.DEEPSEEK_API_KEY) throw new ProviderError('지금은 커리어센터 AI를 쓸 수 없어요. 설정에서 다른 AI를 골라 주세요.', 400);
    let res: Response;
    try {
      res = await fetch(`${BASE()}/chat/completions`, {
        method: 'POST',
        headers: { authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          messages,
          max_tokens: opt.maxTokens,
          thinking: { type: opt.think ? 'enabled' : 'disabled' },
          ...(opt.temperature != null ? { temperature: opt.temperature } : {}),
          ...(opt.json ? { response_format: { type: 'json_object' } } : {}),
        }),
        signal: deadline(opt.timeoutMs ?? TIMEOUT_MS, opt.signal),
      });
    } catch (err) {
      if (opt.signal?.aborted) throw abortedError();
      console.error('DeepSeek 연결 실패', (err as Error).message);
      if ((err as Error).name === 'TimeoutError') throw tooSlowError();
      throw new ProviderError('AI 답을 받지 못했어요. 잠시 후 다시 해 주세요.');
    }
    const data = (await res.json().catch(() => ({}))) as ChatResponse & { error?: { message?: string } };
    if (opt.signal?.aborted) throw abortedError();
    if (!res.ok) {
      console.error('DeepSeek 오류', res.status, data.error?.message?.slice(0, 200));
      if (res.status === 401) throw new ProviderError('지금은 커리어센터 AI를 쓸 수 없어요. 설정에서 다른 AI를 골라 주세요.', 401);
      if (res.status === 429) throw new ProviderError('지금 요청이 많아요. 잠시 후 다시 해 주세요.', 429);
      throw new ProviderError('AI 답을 받지 못했어요. 잠시 후 다시 해 주세요.');
    }
    // 커리어센터 구독의 주간 사용량에 더한다 (캐시에 맞은 입력은 싸게 센다)
    const u = data.usage;
    if (u) addUsage(data.model || model, { input_tokens: u.prompt_cache_miss_tokens ?? u.prompt_tokens ?? 0, cache_read_input_tokens: u.prompt_cache_hit_tokens ?? 0, output_tokens: u.completion_tokens ?? 0 });
    const text = data.choices?.[0]?.message?.content ?? '';
    if (!text.trim()) throw new ProviderError('AI 답을 읽지 못했어요. 다시 해 주세요.');
    return text;
  }
}

/** 프롬프트에 넣을 JSON 스키마. 바꿀 수 없는 부분이 있으면 그 부분은 아무 값이나 받는 것으로 둔다 */
function schemaText(schema: z.ZodType): string {
  try {
    return JSON.stringify(z.toJSONSchema(schema, { unrepresentable: 'any', io: 'input' }));
  } catch {
    return '';
  }
}
