/**
 * 한국어 모의면접 받아쓰기 엔진 비교 시험.
 * 폴더 안의 WAV(16kHz 16비트가 좋다. 다른 형식은 ffmpeg로 푼다)와 같은 이름의 정답 글(.txt, 말버릇까지 그대로 적은 것)을 엔진마다 받아쓰고
 * 지표(metrics.ts)를 낸다. 같은 이름의 .json에 쉼으로 나눈 묶음 시간(chunks)이 있으면 시간 오차도 잰다.
 *
 * 쓰는 법 (저장소 맨 위에서):
 *   CC_MODELS_DIR=/경로/.cache/models npx tsx scripts/stt-bench/run.ts --dir .cache/stt-bench/say-Yuna
 *   ... --engines zipformer,sensevoice,sensevoice-raw,elevenlabs,openai --env /경로/apps/server/.env
 * 엔진 (기본은 서버 안 모델 둘만. 바깥 엔진은 돈이 들어 이름을 줄 때만 부른다):
 *   whisper         서버 안 기본 모델 (Whisper large-v3-turbo, 있을 때)
 *   zipformer       서버 안 작은 모델 (sherpa-onnx zipformer-korean)
 *   sensevoice      서버 안 SenseVoice-Small, 숫자 정규화(ITN) 켬
 *   sensevoice-raw  같은 모델, ITN 끔
 *   elevenlabs      ElevenLabs Scribe (ELEVENLABS_API_KEY)
 *   openai          OpenAI 받아쓰기 (OPENAI_API_KEY, OPENAI_STT_MODEL)
 *   local           whisper,zipformer,sensevoice 와 같다
 * 결과: <dir>/results/bench-<엔진들>.json, .md (또는 --out 폴더)
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { localSttAvailable, readWav, transcribeLocal, type AudioTag, type LocalSttModel } from '../../apps/server/src/local-speech.ts';
import { loadSpeechKeys, parseArgs, repoRoot } from './common.ts';
import { cer, fillerRecall, numberMatch, rawForm, stutterRecall, timingError, type Chunk, type TimedWord } from './metrics.ts';

const args = parseArgs(process.argv.slice(2));
const loadedKeys = loadSpeechKeys(args.env);
const dir = resolve(args.dir ?? join(repoRoot, '.cache/stt-bench/say-Yuna'));
const outDir = resolve(args.out ?? join(dir, 'results'));

const ALL = ['whisper', 'zipformer', 'sensevoice', 'sensevoice-raw', 'elevenlabs', 'openai'] as const;
type Engine = (typeof ALL)[number];
const engines = [
  ...new Set(
    (args.engines ?? 'local')
      .split(',')
      .map((e) => e.trim())
      .flatMap((e) => (e === 'local' ? ['whisper', 'zipformer', 'sensevoice'] : [e])),
  ),
] as Engine[];
for (const e of engines) if (!ALL.includes(e)) throw new Error(`모르는 엔진이에요: ${e} (있는 엔진: ${ALL.join(', ')}, local)`);

interface EngineOut {
  text: string;
  words: TimedWord[];
  tags?: AudioTag[];
}

/** 엔진을 쓸 수 없으면 이유를, 쓸 수 있으면 null */
function unavailable(e: Engine): string | null {
  if (e === 'elevenlabs') return process.env.ELEVENLABS_API_KEY ? null : 'ELEVENLABS_API_KEY가 없어요';
  if (e === 'openai') return process.env.OPENAI_API_KEY ? null : 'OPENAI_API_KEY가 없어요';
  const model: LocalSttModel = e === 'whisper' || e === 'zipformer' ? e : 'sensevoice';
  return localSttAvailable(model) ? null : `${model} 모델이 없어요 (npm run models${model === 'sensevoice' ? ' -- sensevoice' : ''}, 또는 CC_MODELS_DIR)`;
}

async function run(e: Engine, wav: Buffer): Promise<EngineOut> {
  if (e === 'whisper' || e === 'zipformer' || e === 'sensevoice' || e === 'sensevoice-raw') {
    const r = await transcribeLocal(wav, { model: e === 'whisper' || e === 'zipformer' ? e : 'sensevoice', itn: e !== 'sensevoice-raw' });
    return { text: r.text, words: r.words, tags: r.tags };
  }
  const voice = await import('../../apps/server/src/voice.ts');
  const r = e === 'elevenlabs' ? await voice.elevenStt(wav, 'audio/wav', 'ko', []) : await voice.openaiStt(wav, 'audio/wav', 'ko', []);
  return { text: r.text, words: r.words };
}

/** WAV가 아니면 ffmpeg로 16kHz WAV로 푼다 */
function loadAudio(file: string): Buffer {
  if (file.endsWith('.wav')) return readFileSync(file);
  return execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', file, '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-f', 'wav', 'pipe:1'], { maxBuffer: 1 << 30 });
}

const AUDIO = /\.(wav|mp3|m4a|webm|ogg|flac|aiff)$/i;
const samples = readdirSync(dir)
  .filter((f) => AUDIO.test(f) && existsSync(join(dir, f.replace(AUDIO, '.txt'))))
  .sort();
if (!samples.length) throw new Error(`${dir}에 오디오와 같은 이름의 .txt가 없어요`);

interface Row {
  id: string;
  engine: Engine;
  seconds: number;
  ms: number;
  ref: string;
  hyp: string;
  error?: string;
  cer?: number;
  cerRaw?: number;
  fillers?: ReturnType<typeof fillerRecall>;
  stutters?: ReturnType<typeof stutterRecall>;
  numbers?: ReturnType<typeof numberMatch>;
  timing?: ReturnType<typeof timingError> | null;
  tags?: AudioTag[];
}

const rows: Row[] = [];
const skipped: Record<string, string> = {};
const active = engines.filter((e) => {
  const why = unavailable(e);
  if (why) {
    skipped[e] = why;
    console.warn(`${e}: 건너뜀 (${why})`);
  }
  return !why;
});

for (const f of samples) {
  const id = basename(f).replace(AUDIO, '');
  const ref = readFileSync(join(dir, `${id}.txt`), 'utf8').trim();
  const metaFile = join(dir, `${id}.json`);
  const chunks: Chunk[] | null = existsSync(metaFile) ? ((JSON.parse(readFileSync(metaFile, 'utf8')) as { chunks?: Chunk[] }).chunks ?? null) : null;
  const wav = loadAudio(join(dir, f));
  const { samples: pcm, sampleRate } = readWav(wav);
  const seconds = pcm.length / sampleRate;
  for (const e of active) {
    const t0 = performance.now();
    try {
      const r = await run(e, wav);
      const ms = Math.round(performance.now() - t0);
      rows.push({
        id,
        engine: e,
        seconds,
        ms,
        ref,
        hyp: r.text,
        cer: cer(ref, r.text),
        cerRaw: cer(ref, r.text, rawForm),
        fillers: fillerRecall(ref, r.text),
        stutters: stutterRecall(ref, r.text),
        numbers: numberMatch(ref, r.text),
        timing: chunks && r.words.length ? timingError(chunks, r.words) : null,
        tags: r.tags?.length ? r.tags : undefined,
      });
      console.log(`${id} ${e}: CER ${pct(rows[rows.length - 1].cer!)} (${ms}ms)`);
    } catch (err) {
      // 오류 내용만 짧게 (키나 응답 본문은 찍지 않는다)
      const msg = err instanceof Error ? err.message : String(err);
      rows.push({ id, engine: e, seconds, ms: Math.round(performance.now() - t0), ref, hyp: '', error: msg.slice(0, 200) });
      console.warn(`${id} ${e}: 실패 (${msg.slice(0, 200)})`);
    }
  }
}

// ───────── 모으기 ─────────

interface Summary {
  engine: Engine;
  samples: number;
  failed: number;
  cer: number | null;
  cerRaw: number | null;
  fillerRecall: number | null;
  fillers: string;
  stutterRecall: number | null;
  stutters: string;
  numberWritten: number | null;
  numberSpoken: number | null;
  numbers: string;
  startErrMs: number | null;
  endErrMs: number | null;
  /** 처리 시간 / 녹음 길이 (낮을수록 빠르다) */
  rtf: number | null;
  emotions?: Record<string, number>;
  events?: Record<string, number>;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const ratio = (a: number, b: number) => (b ? a / b : null);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

const summaries: Summary[] = active.map((engine) => {
  const all = rows.filter((r) => r.engine === engine);
  const ok = all.filter((r) => !r.error);
  const fk = sum(ok.map((r) => r.fillers!.kept));
  const ft = sum(ok.map((r) => r.fillers!.total));
  const sk = sum(ok.map((r) => r.stutters!.kept));
  const st = sum(ok.map((r) => r.stutters!.total));
  const nw = sum(ok.map((r) => r.numbers!.written));
  const ns = sum(ok.map((r) => r.numbers!.spoken));
  const nt = sum(ok.map((r) => r.numbers!.total));
  const timed = ok.filter((r) => r.timing && r.timing.chunks);
  const count = (pick: (t: AudioTag) => string) => {
    const m: Record<string, number> = {};
    for (const r of ok) for (const t of r.tags ?? []) m[pick(t) || '(없음)'] = (m[pick(t) || '(없음)'] ?? 0) + 1;
    return Object.keys(m).length ? m : undefined;
  };
  return {
    engine,
    samples: all.length,
    failed: all.length - ok.length,
    cer: mean(ok.map((r) => r.cer!)),
    cerRaw: mean(ok.map((r) => r.cerRaw!)),
    fillerRecall: ratio(fk, ft),
    fillers: `${fk}/${ft}`,
    stutterRecall: ratio(sk, st),
    stutters: `${sk}/${st}`,
    numberWritten: ratio(nw, nt),
    numberSpoken: ratio(ns, nt),
    numbers: `${nw}/${ns}/${nt}`,
    startErrMs: mean(timed.map((r) => r.timing!.startMs!)),
    endErrMs: mean(timed.map((r) => r.timing!.endMs!)),
    rtf: ratio(sum(ok.map((r) => r.ms / 1000)), sum(ok.map((r) => r.seconds))),
    emotions: count((t) => t.emotion),
    events: count((t) => t.event),
  };
});

function pct(n: number | null) {
  return n === null ? '-' : `${(n * 100).toFixed(1)}%`;
}
const ms = (n: number | null) => (n === null ? '-' : `${Math.round(n)}`);

const md: string[] = [];
md.push(`# 받아쓰기 비교 결과: ${basename(dir)}`, '');
md.push(`- 묶음: \`${dir.replace(repoRoot + '/', '')}\` (${samples.length}개, 합계 ${sum([...new Set(rows.map((r) => r.id))].map((id) => rows.find((r) => r.id === id)!.seconds)).toFixed(1)}초)`);
md.push(`- 잰 때: ${new Date().toISOString()}`);
if (Object.keys(skipped).length) md.push(`- 건너뛴 엔진: ${Object.entries(skipped).map(([e, why]) => `${e} (${why})`).join(', ')}`);
md.push('');
md.push('| 엔진 | CER (소리) | CER (글자 그대로) | 말버릇 재현율 | 더듬기 재현율 | 숫자 표기 일치 | 숫자 소리 일치 | 시작 오차 ms | 끝 오차 ms | 처리 속도 (RTF) | 실패 |');
md.push('|---|---|---|---|---|---|---|---|---|---|---|');
for (const s of summaries) {
  const [nw, ns, nt] = s.numbers.split('/');
  md.push(
    `| ${s.engine} | ${pct(s.cer)} | ${pct(s.cerRaw)} | ${pct(s.fillerRecall)} (${s.fillers}) | ${pct(s.stutterRecall)} (${s.stutters}) | ${pct(s.numberWritten)} (${nw}/${nt}) | ${pct(s.numberSpoken)} (${ns}/${nt}) | ${ms(s.startErrMs)} | ${ms(s.endErrMs)} | ${s.rtf === null ? '-' : s.rtf.toFixed(3)} | ${s.failed} |`,
  );
}
const tagged = summaries.filter((s) => s.emotions || s.events);
if (tagged.length) {
  md.push('', '감정, 소리 사건 표시 (조각 수):', '');
  for (const s of tagged) md.push(`- ${s.engine}: 감정 ${JSON.stringify(s.emotions ?? {})}, 사건 ${JSON.stringify(s.events ?? {})}`);
}
md.push('', '## 문장별', '');
md.push(`| 번호 | ${active.map((e) => `${e} CER`).join(' | ')} |`);
md.push(`|---|${active.map(() => '---').join('|')}|`);
for (const f of samples) {
  const id = basename(f).replace(AUDIO, '');
  md.push(`| ${id} | ${active.map((e) => {
    const r = rows.find((x) => x.id === id && x.engine === e);
    return r?.error ? '실패' : pct(r?.cer ?? null);
  }).join(' | ')} |`);
}
md.push('', '## 받아쓴 글', '');
for (const f of samples) {
  const id = basename(f).replace(AUDIO, '');
  const rs = rows.filter((r) => r.id === id);
  md.push(`**${id}** 정답: ${rs[0]?.ref ?? ''}`, '');
  for (const r of rs) {
    const missed = r.fillers?.missed.length ? ` (놓친 말버릇: ${r.fillers.missed.join(', ')})` : '';
    md.push(`- ${r.engine}: ${r.error ? `실패: ${r.error}` : r.hyp || '(빈 글)'}${missed}`);
  }
  md.push('');
}

mkdirSync(outDir, { recursive: true });
const name = `bench-${active.join('+') || 'none'}`;
writeFileSync(join(outDir, `${name}.json`), `${JSON.stringify({ dir, at: new Date().toISOString(), engines: active, skipped, keysLoaded: loadedKeys, summaries, rows }, null, 2)}\n`);
writeFileSync(join(outDir, `${name}.md`), `${md.join('\n')}\n`);
console.log(`\n${md.slice(0, md.indexOf('## 문장별')).join('\n')}`);
console.log(`저장했어요: ${join(outDir, name)}.md, .json`);
