import express, { type Express, type Request } from 'express';
import { z } from 'zod';
import { ProviderError } from '../providers/types.ts';
import { synthesize, transcribe, voiceStatus } from '../voice.ts';
import { analyzeMorphemes, morphAvailable } from '../local-speech.ts';
import { admit, chargeUsage, metered, verifyPass } from '../plan.ts';
import { TIRED } from './shared.ts';

/** 음성 (읽어주기, 받아쓰기, 형태소) */
export function voiceRoutes(app: Express) {
  // ───────── 음성 ─────────
  app.get('/api/voice/status', (_req, res) => res.json(voiceStatus()));

  /**
   * 서버 음성(읽어주기, 받아쓰기)도 커리어센터 구독의 주간 한도 안에서 쓴다. 돈이 드는 엔진을 부를 때만 확인하고 센다.
   * 음성은 이미 시작한 모의면접과 연습 안에서만 쓰므로 이어 하는 요청으로 본다 (admit의 continuing).
   * 그래서 하던 면접은 몫이 떨어져도 넘겨 주는 양(모의면접 1.5번 값, 음성 값 포함) 안에서 사람 목소리로 끝까지 마친다.
   * 넘겨 주는 양까지 다 쓰면 402, 이용권이 없으면 403을 돌려주고, 화면은 기기 음성과 기기 받아쓰기로 이어 간다.
   * 새 면접은 질문 만들기에서 이미 막히므로, 음성만으로 한도를 넘겨 쓸 수는 없다
   */
  function voiceMeter(req: Request) {
    const pass = verifyPass(req.get('x-cc-pass'));
    const gate = async () => {
      const id = await pass;
      const verdict = id ? await admit(id, true) : 'need-plan';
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
      const body = z.object({ text: z.string().min(1).max(1200), style: z.enum(['warm', 'deep', 'poker']).default('warm'), voice: z.number().int().min(0).max(3).default(0), lang: z.enum(['ko', 'en']).default('ko') }).parse(req.body);
      const m = voiceMeter(req);
      const audio = await m.run(() => synthesize(body.text, body.style, body.voice, body.lang, m.gate));
      // OpenRouter 목소리는 WAV, 나머지는 mp3
      res.set('content-type', audio.subarray(0, 4).toString() === 'RIFF' ? 'audio/wav' : 'audio/mpeg').set('cache-control', 'private, max-age=86400').send(audio);
    } catch (err) {
      next(err);
    }
  });

  // 답변 녹음은 받아쓴 뒤 바로 버린다 (저장하지 않음). 4분 답변도 5MB 안쪽이다
  app.post('/api/voice/stt', express.raw({ type: ['audio/*', 'application/octet-stream'], limit: '5mb' }), async (req, res, next) => {
    try {
      if (!Buffer.isBuffer(req.body) || req.body.length < 1000) throw new ProviderError('녹음이 너무 짧아요. 다시 답해 주세요.', 400);
      // 영어로 답하기 연습은 ?lang=en
      const m = voiceMeter(req);
      const audio = req.body;
      res.json(await m.run(() => transcribe(audio, String(req.headers['content-type'] ?? 'audio/webm'), req.query.lang === 'en' ? 'en' : 'ko', m.gate)));
    } catch (err) {
      next(err);
    }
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
