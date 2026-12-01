/**
 * 받아쓰기 비교 시험용 묶음 만들기. 대본(script.txt)을 합성 음성으로 읽혀 WAV와 정답 글을 만든다.
 * 실제 사람 녹음이 아니다: 합성 음성은 또박또박하고 잡음이 없으며 "음", "어"도 글자대로 읽는다. 결과는 엔진끼리 견주는 데만 쓴다.
 *
 * 쓰는 법 (저장소 맨 위에서):
 *   npx tsx scripts/stt-bench/make-corpus.ts                 # 키가 있으면 ElevenLabs → OpenAI, 없으면 macOS say (Yuna)
 *   npx tsx scripts/stt-bench/make-corpus.ts --tts say --voice Yuna --rate 200
 *   npx tsx scripts/stt-bench/make-corpus.ts --tts openai --env /경로/apps/server/.env
 * 결과: .cache/stt-bench/<tts>-<목소리>/ 아래 NN.wav, NN.txt(정답), NN.json(쉼으로 나눈 묶음의 시작과 끝 초)
 * .cache는 저장소에 올리지 않는다 (.gitignore).
 *
 * 필요한 것: ffmpeg. say는 macOS에만 있다. 바깥 읽어주기는 돈이 든다 (문장 20개에 몇백 원).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readWav } from '../../apps/server/src/local-speech.ts';
import { loadSpeechKeys, parseArgs, parseScript, repoRoot, writeWav } from './common.ts';

const RATE = 16000;
const args = parseArgs(process.argv.slice(2));
loadSpeechKeys(args.env);

type Tts = 'say' | 'openai' | 'elevenlabs';
const want = (args.tts ?? 'auto') as Tts | 'auto';
const tts: Tts = want !== 'auto' ? want : process.env.ELEVENLABS_API_KEY ? 'elevenlabs' : process.env.OPENAI_API_KEY ? 'openai' : 'say';
if (tts === 'elevenlabs' && !process.env.ELEVENLABS_API_KEY) throw new Error('ELEVENLABS_API_KEY가 없어요');
if (tts === 'openai' && !process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY가 없어요');
const voice = args.voice ?? (tts === 'say' ? 'Yuna' : '0');
const gap = Number(args.gap ?? 0.9);
const label = `${tts}-${voice}${args.rate ? `-r${args.rate}` : ''}`;
const outDir = args.out ?? join(repoRoot, '.cache/stt-bench', label);
const work = mkdtempSync(join(tmpdir(), 'stt-bench-'));

const lines = parseScript(readFileSync(args.script ?? join(repoRoot, 'scripts/stt-bench/script.txt'), 'utf8'));

/** 앞뒤 조용한 부분을 잘라 16kHz 모노 16비트 소리로 */
function toPcm(input: string): Int16Array {
  const out = join(work, 'chunk.wav');
  const trim = 'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.02';
  execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', input, '-af', `${trim},areverse,${trim},areverse`, '-ac', '1', '-ar', String(RATE), '-c:a', 'pcm_s16le', out]);
  const { samples } = readWav(readFileSync(out));
  return Int16Array.from(samples, (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32768))));
}

async function speak(text: string): Promise<Int16Array> {
  if (tts === 'say') {
    const aiff = join(work, 'chunk.aiff');
    // say가 가끔 멈춰 있어 30초 넘으면 끊고 두 번까지 다시 시킨다
    for (let tries = 0; ; tries++) {
      try {
        execFileSync('say', ['-v', voice, ...(args.rate ? ['-r', args.rate] : []), '-o', aiff, text], { timeout: 30_000 });
        break;
      } catch (err) {
        if (tries >= 2) throw err;
        console.warn(`say가 멈춰 다시 시켜요: ${text}`);
      }
    }
    return toPcm(aiff);
  }
  // 서버와 같은 읽어주기 함수를 쓴다 (목소리, 말투 설정이 같다). 캐시는 시험 폴더에 둔다
  process.env.TTS_ENGINE = tts;
  process.env.CC_DATA_HOME = join(repoRoot, '.cache/stt-bench/_tts');
  const { synthesize } = await import('../../apps/server/src/voice.ts');
  const audio = await synthesize(text, 'warm', Number(voice) || 0, 'ko');
  const file = join(work, 'chunk.mp3');
  writeFileSync(file, audio);
  return toPcm(file);
}

mkdirSync(outDir, { recursive: true });
const silence = (sec: number) => new Int16Array(Math.round(sec * RATE));
try {
  for (const line of lines) {
    // 이미 만든 것은 건너뛴다 (--force면 다시)
    if (!args.force && existsSync(join(outDir, `${line.id}.json`))) continue;
    const parts: Int16Array[] = [silence(0.3)];
    let at = 0.3;
    const chunks: { text: string; start: number; end: number }[] = [];
    for (const [i, text] of line.chunks.entries()) {
      if (i) {
        parts.push(silence(gap));
        at += gap;
      }
      const pcm = await speak(text);
      chunks.push({ text, start: round3(at), end: round3(at + pcm.length / RATE) });
      parts.push(pcm);
      at += pcm.length / RATE;
    }
    parts.push(silence(0.5));
    const all = new Int16Array(parts.reduce((n, p) => n + p.length, 0));
    let off = 0;
    for (const p of parts) {
      all.set(p, off);
      off += p.length;
    }
    writeFileSync(join(outDir, `${line.id}.wav`), writeWav(all, RATE));
    writeFileSync(join(outDir, `${line.id}.txt`), `${line.chunks.join(' ')}\n`);
    // .json을 맨 나중에 쓴다 (이것이 있으면 다 만든 것으로 본다)
    writeFileSync(join(outDir, `${line.id}.json`), `${JSON.stringify({ synthetic: true, tts, voice, rate: args.rate ?? null, chunks }, null, 2)}\n`);
    console.log(`${line.id}: ${(all.length / RATE).toFixed(1)}초`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log(`만들었어요: ${outDir} (${lines.length}개, 읽어주기 ${tts}, 목소리 ${voice})`);

function round3(n: number) {
  return Math.round(n * 1000) / 1000;
}
