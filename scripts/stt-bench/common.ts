/** 비교 시험 스크립트가 함께 쓰는 것: 인자 읽기, 바깥 키 불러오기, WAV 쓰기 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** --이름 값 / --이름=값 모양의 인자. 값이 없으면 'true' */
export function parseArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    if (eq > 0) out[a.slice(2, eq)] = a.slice(eq + 1);
    else if (argv[i + 1] && !argv[i + 1].startsWith('--')) out[a.slice(2)] = argv[++i];
    else out[a.slice(2)] = 'true';
  }
  return out;
}

/**
 * 서버 .env에서 받아쓰기, 읽어주기 키만 process.env로 옮긴다 (ELEVENLABS_*, OPENAI_*).
 * 다른 비밀값은 읽지 않고, 값은 어디에도 찍지 않는다. 이미 환경 변수에 있으면 그대로 둔다
 */
export function loadSpeechKeys(envPath = join(repoRoot, 'apps/server/.env')): string[] {
  if (!existsSync(envPath)) return [];
  const loaded: string[] = [];
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = /^\s*((?:ELEVENLABS|OPENAI)_[A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m || process.env[m[1]]) continue;
    const value = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (!value) continue;
    process.env[m[1]] = value;
    loaded.push(m[1]);
  }
  return loaded;
}

/** 16비트 모노 PCM WAV */
export function writeWav(samples: Int16Array, sampleRate: number): Buffer {
  const pcm = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + pcm.length, 4);
  head.write('WAVE', 8);
  head.write('fmt ', 12);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(sampleRate, 24);
  head.writeUInt32LE(sampleRate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([head, pcm]);
}

/** 대본 한 줄: 번호와 쉼으로 나눈 묶음 */
export interface ScriptLine {
  id: string;
  chunks: string[];
}

/** "번호 | 문장 / 문장" 줄을 읽는다. #으로 시작하는 줄과 빈 줄은 건너뛴다 */
export function parseScript(text: string): ScriptLine[] {
  const out: ScriptLine[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const bar = line.indexOf('|');
    if (bar < 0) continue;
    const id = line.slice(0, bar).trim();
    const chunks = line
      .slice(bar + 1)
      .split(' / ')
      .map((c) => c.trim())
      .filter(Boolean);
    if (id && chunks.length) out.push({ id, chunks });
  }
  return out;
}
