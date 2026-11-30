import { execFile, spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { chmodSync, existsSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import type { z } from 'zod';
import { jsonSchemaOf, type ProviderStatus } from '@cc/core';
import { errorSummary, extractJson, fullPrompt, ProviderError, type AIProvider, type StructuredTask } from './types.ts';
import { isPublic } from '../security.ts';

/**
 * "내 구독으로 쓰기" 경로.
 * 이 PC에 로그인된 Claude Code(claude.ai 구독) 또는 Codex CLI(ChatGPT 구독)를 비대화식으로 호출한다.
 * 앱은 비밀번호·토큰을 받지 않는다. 로그인은 각 CLI의 공식 로그인 화면에서 사용자가 직접 한다.
 * 로컬 서버(데스크톱 앱/개인 PC)에서만 동작하며, 모바일·웹 배포에서는 인앱 구독(API)을 쓴다.
 */

const TIMEOUT_MS = 6 * 60_000;

// 서버가 루프백 밖으로 열려 있으면 구독 CLI는 쓰지 않는다. 남이 운영자 구독을 쓰거나, 공고 원문에 심은 지시로 서버 파일을 읽게 할 수 있어서다
const PUBLIC_DETAIL = '이 서버에서는 쓸 수 없어요. 내 컴퓨터에서 앱을 열면 쓸 수 있어요';

/**
 * 테스트용: 공개 서버에서도 ChatGPT 구독(운영자가 서버에 로그인해 둔 Codex)을 쓴다.
 * 커리어센터 구독 이용권이 있는 기기만 쓸 수 있다(index.ts). 인앱결제를 붙이기 전에 끈다.
 */
export const publicChatGPT = () => process.env.CC_PUBLIC_CHATGPT === '1';

function assertLocal() {
  if (isPublic()) throw new ProviderError('이 서버에서는 구독 AI를 쓸 수 없어요. 설정에서 다른 AI를 골라 주세요.', 403);
}

function findBinary(name: string, envKey: string, extra: string[]): string | null {
  const fromEnv = process.env[envKey];
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  const candidates = [...extra, `/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`, join(homedir(), '.local/bin', name)];
  for (const dir of (process.env.PATH ?? '').split(':')) candidates.push(join(dir, name));
  return candidates.find((c) => existsSync(c)) ?? null;
}

/** CLI 출력을 이만큼까지만 모은다. 넘으면 멈춘다 (서버 메모리를 지킨다) */
const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
/** SIGTERM을 보내고 이만큼 기다려도 안 끝나면 SIGKILL */
const KILL_GRACE_MS = 5000;

export function runCli(
  bin: string,
  args: string[],
  opts: { stdin?: string; cwd: string; env?: NodeJS.ProcessEnv; signal?: AbortSignal; timeoutMs?: number; maxBytes?: number; killGraceMs?: number },
): Promise<{ stdout: string; stderr: string; code: number }> {
  const maxBytes = opts.maxBytes ?? MAX_OUTPUT_BYTES;
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd: opts.cwd, env: opts.env ?? process.env, stdio: ['pipe', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let bytes = 0;
    let settled = false;
    let killTimer: NodeJS.Timeout | undefined;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
      fn();
    };
    // 끝내라고 해도 안 끝나면 강제로 끝낸다
    const stop = (e: ProviderError) => {
      finish(() => reject(e));
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.kill('SIGTERM');
      killTimer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      }, opts.killGraceMs ?? KILL_GRACE_MS);
      killTimer.unref();
    };
    const timer = setTimeout(() => stop(new ProviderError('AI가 너무 오래 걸려요. 다시 해 주세요.', 504)), opts.timeoutMs ?? TIMEOUT_MS);
    const onAbort = () => stop(new ProviderError('요청을 그만뒀어요.', 499));
    if (opts.signal?.aborted) return onAbort();
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    const collect = (into: Buffer[]) => (d: Buffer) => {
      if (settled) return;
      bytes += d.length;
      if (bytes > maxBytes) return stop(new ProviderError('AI 답이 너무 길어요. 다시 해 주세요.'));
      into.push(d);
    };
    child.stdout.on('data', collect(out));
    child.stderr.on('data', collect(err));
    child.stdin.on('error', () => undefined);
    child.on('error', (e) => {
      console.error(`${bin} 실행 실패`, errorSummary(e));
      finish(() => reject(new ProviderError('AI를 열지 못했어요. 잠시 후 다시 해 주세요.')));
    });
    child.on('close', (code) => {
      clearTimeout(killTimer);
      finish(() => resolve({ stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8'), code: code ?? 1 }));
    });
    child.stdin.end(opts.stdin ?? '');
  });
}

function execText(bin: string, args: string[], env?: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout: 8000, env: env ?? process.env }, (err, stdout, stderr) => resolve(err ? '' : `${stdout}${stderr}`));
  });
}

async function withTempDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  // 프로젝트 폴더의 설정/지침 파일을 읽지 않도록 빈 임시 폴더에서 실행
  const dir = await mkdtemp(join(tmpdir(), 'career-center-'));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export class ClaudeSubscriptionProvider implements AIProvider {
  readonly id = 'claude-subscription' as const;
  private bin = findBinary('claude', 'CLAUDE_CLI_PATH', []);

  async status(): Promise<ProviderStatus> {
    const base = { id: this.id, label: '내 Claude 구독', webResearch: true };
    if (isPublic()) return { ...base, available: false, detail: PUBLIC_DETAIL };
    if (!this.bin) return { ...base, available: false, detail: '이 컴퓨터에서 Claude에 로그인하면 쓸 수 있어요' };
    const out = await execText(this.bin, ['auth', 'status']);
    try {
      const s = JSON.parse(out) as { loggedIn?: boolean; authMethod?: string };
      if (s.loggedIn) return { ...base, available: true, detail: '로그인돼 있어요' };
    } catch {
      /* 구버전 CLI는 JSON이 아님 */
    }
    return { ...base, available: false, detail: '이 컴퓨터에서 Claude에 로그인하면 쓸 수 있어요' };
  }

  async run<S extends z.ZodType>(task: StructuredTask<S>): Promise<z.infer<S>> {
    assertLocal();
    if (!this.bin) throw new ProviderError('이 컴퓨터에서는 Claude 구독을 쓸 수 없어요. 설정에서 다른 AI를 골라 주세요.', 400);
    const schema = JSON.stringify(jsonSchemaOf(task.schema));
    // 짧은 일은 형식 강제(--json-schema)를 쓰지 않는다. 강제하면 한 번 더 주고받아 시간이 두 배가 된다.
    // 대신 JSON 한 줄로 답하게 하고 받아서 검사한다
    const args = [
      '-p',
      '--output-format', 'json',
      ...(task.fast ? [] : ['--json-schema', schema]),
      '--no-session-persistence',
      // 짧은 일은 Claude Code 기본 지시, MCP 서버, 사용자 설정을 싣지 않는다. 시작이 3~4초 빨라진다
      ...(task.fast ? ['--system-prompt', task.system, '--strict-mcp-config', '--setting-sources', '', '--disable-slash-commands'] : ['--append-system-prompt', task.system]),
      '--tools', task.web ? 'WebSearch,WebFetch' : '',
    ];
    if (task.web) args.push('--allowedTools', 'WebSearch', 'WebFetch');
    // 그림이 있으면 작업 폴더에 두고 읽기 도구로 열게 한다
    if (task.images?.length) {
      args[args.indexOf('--tools') + 1] = 'Read';
      args.push('--allowedTools', 'Read');
    }
    if (task.fast) args.push('--model', process.env.CLAUDE_SUBSCRIPTION_FAST_MODEL || 'haiku');
    else if (process.env.CLAUDE_SUBSCRIPTION_MODEL) args.push('--model', process.env.CLAUDE_SUBSCRIPTION_MODEL);
    const res = await withTempDir(async (cwd) => {
      const files = await writeImages(cwd, task.images);
      let prompt = files.length ? `${fullPrompt(task)}\n\n[그림 파일 - 읽기 도구로 모두 열어 보세요]\n${files.join('\n')}` : fullPrompt(task);
      if (task.fast) prompt += `\n\n설명 없이 아래 JSON 스키마에 맞는 JSON 객체 하나만 출력하세요.\n${schema}`;
      // 짧은 일은 생각하기를 끈다. 켜 두면 50자 대사에도 생각을 수천 토큰 써서 20초 넘게 걸린다
      return runCli(this.bin!, args, { stdin: prompt, cwd, env: task.fast ? { ...process.env, MAX_THINKING_TOKENS: '0' } : undefined, signal: task.signal });
    });
    let parsed: { structured_output?: unknown; result?: string; is_error?: boolean };
    try {
      parsed = JSON.parse(res.stdout);
    } catch {
      // 출력에는 프롬프트나 답이 섞일 수 있어 끝난 코드와 길이만 남긴다
      console.error('Claude 실행 오류', { code: res.code, reason: 'JSON이 아닌 출력', stdoutBytes: res.stdout.length, stderrBytes: res.stderr.length });
      throw new ProviderError('AI 답을 받지 못했어요. 잠시 후 다시 해 주세요.');
    }
    if (parsed.is_error) {
      console.error('Claude 오류', { code: res.code, reason: 'is_error' });
      throw new ProviderError('AI 답을 받지 못했어요. 잠시 후 다시 해 주세요.');
    }
    const data = parsed.structured_output ?? extractJson(parsed.result ?? '');
    return validate(task.schema, data);
  }
}

export class ChatGPTSubscriptionProvider implements AIProvider {
  readonly id = 'chatgpt-subscription' as const;
  private bin = findBinary('codex', 'CODEX_CLI_PATH', []);

  constructor() {
    // Azure에 zip으로 올리면 실행 권한이 빠질 수 있어 다시 붙인다
    if (publicChatGPT() && this.bin) {
      const vendor = join(this.bin, '..', '..');
      for (const f of [this.bin, join(vendor, 'codex-resources', 'bwrap'), join(vendor, 'codex-path', 'rg')]) {
        try {
          if (existsSync(f)) chmodSync(f, 0o755);
        } catch {
          /* noop */
        }
      }
    }
  }

  /** 공개 서버에서는 서버 비밀값이 든 환경변수를 넘기지 않는다 (공고 글에 심은 지시로 읽어 가지 못하게) */
  private env(): NodeJS.ProcessEnv | undefined {
    if (!isPublic()) return undefined;
    const keep = ['PATH', 'HOME', 'CODEX_HOME', 'LANG', 'TMPDIR', 'SSL_CERT_FILE', 'SSL_CERT_DIR'];
    return Object.fromEntries(keep.filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
  }

  async status(): Promise<ProviderStatus> {
    const base = { id: this.id, label: '내 ChatGPT 구독', webResearch: true };
    if (isPublic() && !publicChatGPT()) return { ...base, available: false, detail: PUBLIC_DETAIL };
    if (!this.bin) return { ...base, available: false, detail: '이 컴퓨터에서 ChatGPT에 로그인하면 쓸 수 있어요' };
    const out = await execText(this.bin, ['login', 'status'], this.env());
    if (/logged in/i.test(out)) return { ...base, available: true, detail: '로그인돼 있어요' };
    return { ...base, available: false, detail: '이 컴퓨터에서 ChatGPT에 로그인하면 쓸 수 있어요' };
  }

  async run<S extends z.ZodType>(task: StructuredTask<S>): Promise<z.infer<S>> {
    if (!publicChatGPT()) assertLocal();
    if (!this.bin) throw new ProviderError('이 컴퓨터에서는 ChatGPT 구독을 쓸 수 없어요. 설정에서 다른 AI를 골라 주세요.', 400);
    return withTempDir(async (cwd) => {
      const schemaPath = join(cwd, 'schema.json');
      const outPath = join(cwd, 'out.json');
      await writeFile(schemaPath, JSON.stringify(strictify(jsonSchemaOf(task.schema))));
      const args = [
        ...(task.web ? ['--search'] : []),
        'exec', '--ephemeral', '--skip-git-repo-check', '-s', 'read-only',
        '--output-schema', schemaPath, '-o', outPath,
      ];
      if (process.env.CODEX_MODEL) args.push('-m', process.env.CODEX_MODEL);
      // 짧은 일은 생각을 줄여 빨리 끝낸다
      if (task.fast) args.push('-c', 'model_reasoning_effort="low"');
      for (const f of await writeImages(cwd, task.images)) args.push('-i', f);
      args.push('-');
      const res = await runCli(this.bin!, args, { stdin: `${task.system}\n\n${fullPrompt(task)}`, cwd, env: this.env(), signal: task.signal });
      const out = await readFile(outPath, 'utf8').catch(() => '');
      if (!out) {
        // stderr에는 프롬프트나 답이 섞일 수 있어 끝난 코드와 짧은 이유만 남긴다
        console.error('ChatGPT 실행 오류', { code: res.code, reason: '답 파일이 비었어요', stderrBytes: res.stderr.length });
        throw new ProviderError('AI 답을 받지 못했어요. 잠시 후 다시 해 주세요.');
      }
      return validate(task.schema, extractJson(out));
    });
  }
}

/** 그림을 작업 폴더에 파일로 쓴다 */
async function writeImages(cwd: string, images: StructuredTask<z.ZodType>['images']): Promise<string[]> {
  const out: string[] = [];
  for (const [i, img] of (images ?? []).entries()) {
    const ext = img.mediaType.includes('png') ? 'png' : img.mediaType.includes('webp') ? 'webp' : img.mediaType.includes('gif') ? 'gif' : 'jpg';
    const path = join(cwd, `posting-${i + 1}.${ext}`);
    await writeFile(path, img.data);
    out.push(path);
  }
  return out;
}

/** OpenAI 구조화 출력은 모든 object에 additionalProperties:false 와 전체 required 가 필요 */
function strictify(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(strictify);
  if (!node || typeof node !== 'object') return node;
  const obj: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node)) if (k !== '$schema') obj[k] = strictify(v);
  if (obj.type === 'object' && obj.properties) {
    obj.additionalProperties = false;
    obj.required = Object.keys(obj.properties as object);
  }
  return obj;
}

function validate<S extends z.ZodType>(schema: S, data: unknown): z.infer<S> {
  const r = schema.safeParse(data);
  if (!r.success) {
    console.error('AI 답 형식 오류', r.error.issues.slice(0, 3).map((i) => i.path.join('.') + ' ' + i.message).join('; '));
    throw new ProviderError('AI 답을 제대로 받지 못했어요. 한 번 더 해 주세요.');
  }
  return r.data;
}
