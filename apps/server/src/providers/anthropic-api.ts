import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';
import type { ProviderStatus } from '@cc/core';
import { ProviderError, type AIProvider, type StructuredTask } from './types.ts';
import { addUsage } from '../plan.ts';

export const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';
/** 짧고 빨라야 하는 일 (꼬리질문) */
const FAST_MODEL = process.env.CLAUDE_FAST_MODEL || 'claude-haiku-5-5';
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

/**
 * 인앱 구독(서버 보유 API 키) 경로. 모바일·웹 배포에서 기본이 되는 제공자.
 * 회사 조사는 1단계(web_search로 자료 수집) → 2단계(구조화 출력) 로 나눠
 * 검색 인용 블록과 JSON 출력 제약이 섞이지 않게 한다.
 */
export class AnthropicApiProvider implements AIProvider {
  readonly id = 'anthropic-api' as const;
  private client: Anthropic | null = null;

  private get api(): Anthropic {
    if (!process.env.ANTHROPIC_API_KEY) throw new ProviderError('지금은 커리어센터 AI를 쓸 수 없어요. 설정에서 다른 AI를 골라 주세요.', 400);
    this.client ??= new Anthropic();
    return this.client;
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
      const notes = await this.research(task.system, task.prompt);
      prompt = `${task.prompt}\n\n[웹 조사 메모 - 출처 URL 포함]\n${notes}`;
    }
    try {
      const res = await this.api.beta.messages.parse({
        model: task.fast ? FAST_MODEL : MODEL,
        max_tokens: task.fast ? 1000 : 16000,
        system: task.system,
        messages: [
          {
            role: 'user',
            content: task.images?.length
              ? [
                  ...task.images.map((img) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: img.mediaType as 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp', data: img.data.toString('base64') } })),
                  { type: 'text' as const, text: prompt },
                ]
              : prompt,
          },
        ],
        // 짧은 일(꼬리질문, 롤플레이 고객 대사)은 생각을 줄여 빨리 받는다
        output_config: { effort: task.fast ? 'low' : 'medium', format: betaZodOutputFormat(task.schema) },
        betas: [FALLBACK_BETA],
        fallbacks: 'default',
      });
      // 커리어센터 구독의 주간 사용량에 더한다
      addUsage(res.model, res.usage);
      if (res.stop_reason === 'refusal') throw new ProviderError('AI가 이 내용에는 답하지 않았어요. 내용을 조금 바꿔 다시 해 주세요.');
      if (!res.parsed_output) throw new ProviderError('AI 답을 읽지 못했어요. 다시 해 주세요.');
      return res.parsed_output as z.infer<S>;
    } catch (err) {
      throw toProviderError(err);
    }
  }

  private async research(system: string, prompt: string): Promise<string> {
    try {
      const stream = this.api.beta.messages.stream({
        model: MODEL,
        max_tokens: 32000,
        system,
        messages: [{ role: 'user', content: `${prompt}\n\n찾은 사실을 항목별로 정리하고 각 항목 끝에 출처 URL을 붙이세요.` }],
        tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: 6 }],
        output_config: { effort: 'medium' },
        betas: [FALLBACK_BETA],
        fallbacks: 'default',
      });
      const msg = await stream.finalMessage();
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
      throw toProviderError(err);
    }
  }
}

function toProviderError(err: unknown): ProviderError {
  if (err instanceof ProviderError) return err;
  if (err instanceof Anthropic.AuthenticationError) {
    console.error('Claude API 인증 실패', err.message);
    return new ProviderError('지금은 커리어센터 AI를 쓸 수 없어요. 설정에서 다른 AI를 골라 주세요.', 401);
  }
  if (err instanceof Anthropic.RateLimitError) return new ProviderError('지금 요청이 많아요. 잠시 후 다시 해 주세요.', 429);
  if (err instanceof Anthropic.APIError) {
    console.error('Claude API 오류', err.message);
    return new ProviderError('AI 답을 받지 못했어요. 잠시 후 다시 해 주세요.');
  }
  console.error('AI 오류', err);
  return new ProviderError('AI 답을 받지 못했어요. 잠시 후 다시 해 주세요.');
}
