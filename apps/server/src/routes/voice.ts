import express, { type Express, type Request } from 'express';
import { z } from 'zod';
import { ProviderError } from '../providers/types.ts';
import { parseKeyterms, synthesize, transcribe, voiceStatus } from '../voice.ts';
import { resolve } from 'node:path';
import { openSpeech, sendSpeech } from '../ttsStream.ts';
import { analyzeMorphemes, deviceKiwiDir, KIWI_DEVICE_FILES, morphAvailable } from '../local-speech.ts';
import { admit, chargeUsage, metered, planState, verifyPass } from '../plan.ts';
import { TIRED } from './shared.ts';

/** 받아쓰기로 받는 녹음 크기 상한 */
const STT_LIMIT = '25mb';
const TOO_BIG = '녹음이 너무 길어서 받지 못했어요. 25MB까지 받아요. 답을 조금 짧게 나눠 다시 해 주세요.';

/** 음성 (읽어주기, 받아쓰기, 형태소) */
export function voiceRoutes(app: Express) {
  // ───────── 음성 ─────────
  app.get('/api/voice/status', (_req, res) => res.json(voiceStatus()));

  /**
   * 서버 음성(읽어주기, 받아쓰기)도 커리어센터 구독의 주간 한도 안에서 쓴다. 돈이 드는 엔진을 부를 때만 확인하고 센다.
   * 음성은 이미 시작한 모의면접과 연습 안에서만 쓰므로 이어 하는 요청으로 본다 (admit의 continuing).
   * 그래서 하던 면접은 몫이 떨어져도 넘겨 주는 양(모의면접 1.5번 값, 음성 값 포함) 안에서 사람 목소리로 끝까지 마친다.
   * 넘겨 주는 양까지 다 쓰면 402, 이용권이 없거나 구독하지 않은 무료 사용자면 403을 돌려주고, 화면은 기기 음성과 기기 받아쓰기로 이어 간다.
   * 무료 사용자는 돈이 드는 목소리를 쓰지 않아서, 무료 한 명의 원가가 AI 값만 남는다
   * 새 면접은 질문 만들기에서 이미 막히므로, 음성만으로 한도를 넘겨 쓸 수는 없다
   * 받아쓰기(kind 'stt')는 무료 사용자도 바깥 엔진으로 받는다 (2026-12-02 사용자 결정: 서버 안 작은 모델이 숫자와 고유명사를 많이 틀려서).
   * 무료 사용자의 받아쓰기도 그 사람의 주간 무료 몫과 무료 전체 상한 안에서 센다. 이용권이 없으면 여전히 막는다
   */
  function voiceMeter(req: Request, kind: 'tts' | 'stt' = 'tts') {
    const pass = verifyPass(req.get('x-cc-pass'));
    const gate = async () => {
      const id = await pass;
      const verdict = !id ? 'need-plan' : kind === 'tts' && (await planState(id)).plan === 'free' ? 'need-plan' : await admit(id, true);
      if (!id || verdict === 'need-plan') throw new ProviderError('사람 같은 목소리는 구독하면 쓸 수 있어요. 기기 기본 목소리로 이어 갈게요.', 403, 'need-plan');
      if (verdict === 'tired') throw new ProviderError(TIRED, 402, 'tired');
    };
    return {
      gate,
      run: <T,>(fn: () => Promise<T>) => metered(fn, async (micros) => {
        const id = await pass;
        if (id) await chargeUsage(id, micros);
      }),
    };
  }

  app.post('/api/voice/tts', async (req, res, next) => {
    try {
      const body = z.object({ text: z.string().min(1).max(1200), style: z.enum(['warm', 'deep', 'poker', 'pressure']).default('warm'), voice: z.number().int().min(0).max(3).default(0), lang: z.enum(['ko', 'en']).default('ko') }).parse(req.body);
      const m = voiceMeter(req);
      // 화면이 끊으면 음성 회사 요청도 멈춘다
      const stop = new AbortController();
      res.on('close', () => {
        if (!res.headersSent) stop.abort();
      });
      // ElevenLabs와 OpenAI는 받는 대로 흘려 보낸다 (ttsStream.ts). 값은 소리가 오기 시작할 때 센다. OpenRouter 목소리는 WAV를 다 받아 보낸다
      const src = await m.run(() => openSpeech(body.text, body.style, body.voice, body.lang, m.gate, stop.signal));
      await sendSpeech(res, src);
    } catch (err) {
      next(err);
    }
  });

  /**
   * 답변 녹음은 받아쓴 뒤 바로 버린다 (저장하지 않음).
   * 25MB까지 받는다: 16kHz WAV로 약 13분, 브라우저 압축 녹음(webm opus, mp4 aac, ogg, flac)이면 그보다 훨씬 길다.
   * 바깥 받아쓰기는 압축 녹음을 그대로 받고, 서버 안 모델은 WAV가 아니면 ffmpeg로 풀어서 쓴다 (/api/voice/status의 localCompressed)
   * 받아쓰기 힌트: x-cc-keyterms 머리(URL 인코딩한 쉼표 목록)나 ?keyterms= (회사, 직무, 이력서 낱말 30개, 낱말마다 40자까지)
   */
  const sttBody = express.raw({ type: ['audio/*', 'video/webm', 'video/mp4', 'application/octet-stream'], limit: STT_LIMIT });
  app.post(
    '/api/voice/stt',
    (req, res, next) =>
      sttBody(req, res, (err?: unknown) => {
        if ((err as { type?: string } | undefined)?.type === 'entity.too.large') return next(new ProviderError(TOO_BIG, 413));
        next(err);
      }),
    async (req, res, next) => {
      try {
        if (!Buffer.isBuffer(req.body) || req.body.length < 1000) throw new ProviderError('녹음이 너무 짧아요. 다시 답해 주세요.', 400);
        // 화면이 녹음 보내기를 그만두면 바깥 받아쓰기도 멈춘다
        const stop = new AbortController();
        res.on('close', () => {
          if (!res.writableFinished) stop.abort();
        });
        // 영어로 답하기 연습은 ?lang=en
        const m = voiceMeter(req, 'stt');
        const audio = req.body;
        const keyterms = parseKeyterms(req.get('x-cc-keyterms'), req.query.keyterms);
        res.json(await m.run(() => transcribe(audio, String(req.headers['content-type'] ?? 'audio/webm'), req.query.lang === 'en' ? 'en' : 'ko', m.gate, { keyterms, signal: stop.signal })));
      } catch (err) {
        next(err);
      }
    },
  );

  // 기기 안 형태소 분석(웹 Worker)이 처음 한 번 받아 가는 Kiwi 모델 파일. 정해 둔 파일만 내준다
  app.get('/api/models/kiwi/:file', (req, res, next) => {
    const file = req.params.file;
    if (!(KIWI_DEVICE_FILES as readonly string[]).includes(file)) return next();
    res.sendFile(file, { root: resolve(deviceKiwiDir()), maxAge: '1d', headers: { 'content-type': 'application/octet-stream' } }, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: '모델 파일이 없어요.' });
    });
  });

  // 받아 적은 답변의 형태소 (흐린 말끝, 이어 붙인 문장 세기). 글은 저장하지 않는다
  app.post('/api/speech/morphs', async (req, res, next) => {
    try {
      if (!morphAvailable()) throw new ProviderError('지금은 문장 분석을 쓸 수 없어요.', 404);
      const body = z.object({ text: z.string().min(1).max(20000) }).parse(req.body);
      res.json({ morphs: await analyzeMorphemes(body.text) });
    } catch (err) {
      next(err);
    }
  });
}
