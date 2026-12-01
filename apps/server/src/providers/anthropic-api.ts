import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';
import type { ProviderStatus } from '@cc/core';
import { abortedError, deadline, errorSummary, fullPrompt, ProviderError, tooSlowError, type AIProvider, type StructuredTask } from './types.ts';
import { addUsage } from '../plan.ts';

export const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';
/** 짧고 빨라야 하는 일 (꼬리질문) */
const FAST_MODEL = process.env.CLAUDE_FAST_MODEL || 'claude-haiku-5-5';
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
/**
 * 한 번 보낼 때 기다리는 시간과 다시 보내는 횟수. SDK 기본값(10분, 2번 더)이면 멈춘 요청 하나가 30분을 잡는다.
 * 다시 보내도 전체는 DEADLINE_MS 안에서 끝낸다
 */
const TIMEOUT_MS = { fast: 45_000, normal: 150_000, research: 300_000 } as const;
const DEADLINE_MS = { fast: 60_000, normal: 240_000, research: 360_000 } as const;
const MAX_RETRIES = 2;
type Pace = keyof typeof TIMEOUT_MS;

/**
 * 인앱 구독(서버 보유 API 키) 경로. 모바일·웹 배포에서 기본이 되는 제공자.
 * 회사 조사는 1단계(web_search로 자료 수집) → 2단계(구조화 출력) 로 나눠
 * 검색 인용 블록과 JSON 출력 제약이 섞이지 않게 한다.
 */
export class AnthropicApiProvider implements AIProvider {
  readonly id = 'anthropic-api' as const;
  private client: Anthropic | null;

  /** client는 테스트에서 가짜를 넣을 때만 준다 */
  constructor(client?: Anthropic) {
    this.client = client ?? null;
  }

  private get api(): Anthropic {
    if (this.client) return this.client;
    if (!process.env.ANTHROPIC_API_KEY) throw new ProviderError('지금은 커리어센터 AI를 쓸 수 없어요. 설정에서 다른 AI를 골라 주세요.', 400);
    this.client = new Anthropic({ timeout: TIMEOUT_MS.normal, maxRetries: MAX_RETRIES });
    return this.client;
  }

  private options(pace: Pace, signal?: AbortSignal) {
    return { timeout: TIMEOUT_MS[pace], maxRetries: MAX_RETRIES, signal: deadline(DEADLINE_MS[pace], signal) };
  }

  async status(): Promise<ProviderStatus> {
    const ok = !!process.env.ANTHROPIC_API_KEY;
    return {
      id: this.id,
      label: '커리어센터 AI',
      available: ok,
      detail: ok ? '따로 로그인하지 않아도 바로 써요' : '지금은 쓸 수 없어요',
      webResearch: ok,
    };
  }

  async run<S extends z.ZodType>(task: StructuredTask<S>): Promise<z.infer<S>> {
    let prompt = task.prompt;
    if (task.web) {
      const notes = await this.research(task.system, fullPrompt(task), task.signal);
      prompt = `${task.prompt}\n\n[웹 조사 메모 - 출처 URL 포함]\n${notes}`;
    }
    // 앞머리(한 면접 안에서 같은 회사 정보와 서류 요약)는 따로 캐시해 질문마다 다시 내지 않는다
    const head = task.prefix ? [{ type: 'text' as const, text: task.prefix, cache_control: { type: 'ephemeral' as const } }] : [];
    const pics = (task.images ?? []).map((img) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: img.mediaType as 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp', data: img.data.toString('base64') } }));
    // parse()는 답을 검사하다 실패하면 usage를 돌려주지 않는다. 그래서 create로 받아 먼저 쓴 양을 센 뒤 직접 검사한다
    const { parse, ...format } = betaZodOutputFormat(task.schema);
    try {
      const res = await this.api.beta.messages.create(
        {
          model: task.fast ? FAST_MODEL : MODEL,
          max_tokens: task.fast ? 1000 : 16000,
          // 같은 시스템 프롬프트를 여러 번 보내므로 캐시해 입력 값을 줄인다
          system: [{ type: 'text', text: task.system, cache_control: { type: 'ephemeral' } }],
          messages: [
            {
              role: 'user',
              content: head.length || pics.length ? [...head, ...pics, { type: 'text' as const, text: prompt }] : prompt,
            },
          ],
          // 짧은 일(꼬리질문, 롤플레이 고객 대사)은 생각을 줄여 빨리 받는다
          output_config: { effort: task.fast ? 'low' : 'medium', format },
          betas: [FALLBACK_BETA],
          fallbacks: 'default',
        },
        this.options(task.fast ? 'fast' : 'normal', task.signal),
      );
      // 커리어센터 구독의 주간 사용량에 더한다. 답이 틀려도 쓴 토큰은 센다
      addUsage(res.model, res.usage);
      if (res.stop_reason === 'refusal') throw new ProviderError('AI가 이 내용에는 답하지 않았어요. 내용을 조금 바꿔 다시 해 주세요.');
      const text = res.content.find((b) => b.type === 'text')?.text;
      if (!text) throw new ProviderError('AI 답을 읽지 못했어요. 다시 해 주세요.');
      try {
        return parse(text) as z.infer<S>;
      } catch (err) {
        // 설명에 답 글 조각이 들어 있을 수 있어 종류만 남긴다
        console.error('Claude 답 형식 오류', (err as Error).name);
        throw new ProviderError('AI 답을 읽지 못했어요. 다시 해 주세요.');
      }
    } catch (err) {
      throw toProviderError(err, task.signal);
    }
  }

  private async research(system: string, prompt: string, signal?: AbortSignal): Promise<string> {
    let stream: ReturnType<Anthropic['beta']['messages']['stream']> | null = null;
    let counted = false;
    try {
      stream = this.api.beta.messages.stream(
        {
          model: MODEL,
          max_tokens: 32000,
          system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
          messages: [{ role: 'user', content: `${prompt}\n\n찾은 사실을 항목별로 정리하고 각 항목 끝에 출처 URL을 붙이세요.` }],
          tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: 6 }],
          output_config: { effort: 'medium' },
          betas: [FALLBACK_BETA],
          fallbacks: 'default',
        },
        this.options('research', signal),
      );
      const msg = await stream.finalMessage();
      counted = true;
      addUsage(msg.model, msg.usage);
      const parts: string[] = [];
      for (const block of msg.content) {
        if (block.type === 'text') {
          parts.push(block.text);
          for (const c of block.citations ?? []) if ('url' in c && c.url) parts.push(`(출처: ${c.title ?? ''} ${c.url})`);
        }
      }
      return parts.join('\n').slice(0, 20000);
    } catch (err) {
      // 중간에 끊기거나 멈춰도 그때까지 받은 양은 센다
      const partial = counted ? undefined : stream?.currentMessage;
      if (partial) addUsage(partial.model, partial.usage);
      throw toProviderError(err, signal);
    }
  }
}

function toProviderError(err: unknown, signal?: AbortSignal): ProviderError {
  if (signal?.aborted) return abortedError();
  if (err instanceof ProviderError) return err;
  // 기다리는 시간(한 번 또는 전체)이 지났다
  if (err instanceof Anthropic.APIConnectionTimeoutError || err instanceof Anthropic.APIUserAbortError) return tooSlowError();
  if (err instanceof Anthropic.AuthenticationError) {
    console.error('Claude API 인증 실패', err.message);
    return new ProviderError('지금은 커리어센터 AI를 쓸 수 없어요. 설정에서 다른 AI를 골라 주세요.', 401);
  }
  if (err instanceof Anthropic.RateLimitError) return new ProviderError('지금 요청이 많아요. 잠시 후 다시 해 주세요.', 429);
  if (err instanceof Anthropic.APIError) {
    console.error('Claude API 오류', err.message);
    return new ProviderError('AI 답을 받지 못했어요. 잠시 후 다시 해 주세요.');
  }
  console.error('AI 오류', errorSummary(err));
  return new ProviderError('AI 답을 받지 못했어요. 잠시 후 다시 해 주세요.');
}
