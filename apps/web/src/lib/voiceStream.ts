/**
 * 서버 목소리를 받는 대로 틀기 (2026-12-01).
 * - 서버는 ElevenLabs와 OpenAI 목소리를 받는 대로 mp3 조각으로 흘려 보낸다 (apps/server/src/ttsStream.ts)
 * - MediaSource가 mp3를 받는 브라우저(데스크톱 크롬, 엣지, 파이어폭스, 안드로이드 크롬)는 첫 조각부터 튼다
 * - iOS(아이폰, 아이패드의 사파리와 앱 안 웹뷰)는 MediaSource가 없거나 제약이 많아(ManagedMediaSource만, 화면 밖 재생 제한) 다 받고 튼다.
 *   맥 사파리도 같은 엔진이라 안전하게 다 받고 튼다
 * - 꼬리질문처럼 그때 만든 문장은 정한 시간(waitMs) 안에 서버 목소리가 오지 않으면 기기 목소리로 읽는다 (voice.ts speak)
 */

/** 꼬리질문처럼 그때 만든 문장을 서버 목소리로 기다리는 시간 */
export const LIVE_SPEECH_WAIT_MS = 2500;

/** 아이폰, 아이패드, 맥 사파리 (MediaSource를 쓰지 않는다) */
export function isAppleWebKit(ua = typeof navigator === 'undefined' ? '' : navigator.userAgent, touch = typeof navigator === 'undefined' ? 0 : navigator.maxTouchPoints ?? 0): boolean {
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  // 아이패드는 데스크톱 사파리처럼 보이지만 손가락 입력이 있다
  if (/Macintosh/.test(ua) && touch > 1) return true;
  // 맥 사파리 (크롬, 엣지, 파이어폭스는 Safari 글자가 있어도 따로 표시가 붙는다)
  return /Safari\//.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|Edg|Firefox|OPR/.test(ua);
}

/** 이 응답을 받는 대로 틀 수 있는지 (mp3만, MediaSource가 mp3를 받을 때만, iOS와 사파리는 빼고) */
export function canStreamAudio(type: string | null, env: { mse?: { isTypeSupported(t: string): boolean } | null; apple?: boolean } = {}): boolean {
  if (!type || !/audio\/mpeg/i.test(type)) return false;
  const mse = env.mse !== undefined ? env.mse : typeof MediaSource === 'undefined' ? null : MediaSource;
  const apple = env.apple ?? isAppleWebKit();
  if (!mse || apple) return false;
  try {
    return mse.isTypeSupported('audio/mpeg');
  } catch {
    return false;
  }
}

/** p가 ms 안에 끝나면 그 값, 아니면 'late'. ms가 없으면 그냥 기다린다 */
export function within<T>(p: Promise<T>, ms?: number): Promise<T | 'late'> {
  if (!ms || ms <= 0) return p;
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => resolve('late'), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

/**
 * 응답 몸통을 MediaSource에 이어 붙여 <audio>로 튼다. 돌려준 url을 audio.src에 넣고, 다 쓰면 revoke한다.
 * stale()이 참이 되면(다른 문장을 읽기 시작했거나 멈췄으면) 받기를 그만둔다.
 * failed는 아무 소리도 붙이지 못하고 실패했을 때 참이 된다 (그때만 기기 목소리로 다시 읽는다)
 */
export function streamToAudio(res: Response, stale: () => boolean): { url: string; done: Promise<{ failed: boolean }> } {
  const ms = new MediaSource();
  const url = URL.createObjectURL(ms);
  const done = new Promise<{ failed: boolean }>((resolve) => {
    let appended = 0;
    ms.addEventListener(
      'sourceopen',
      async () => {
        const reader = res.body?.getReader();
        if (!reader) return resolve({ failed: true });
        try {
          const sb = ms.addSourceBuffer('audio/mpeg');
          const append = (chunk: Uint8Array) =>
            new Promise<void>((ok, bad) => {
              sb.addEventListener('updateend', () => ok(), { once: true });
              sb.addEventListener('error', () => bad(new Error('append')), { once: true });
              sb.appendBuffer(chunk as BufferSource);
            });
          for (;;) {
            const { done: end, value } = await reader.read();
            if (end) break;
            if (stale()) {
              await reader.cancel().catch(() => undefined);
              return resolve({ failed: false });
            }
            if (value?.length) {
              await append(value);
              appended += value.length;
            }
          }
          if (ms.readyState === 'open') ms.endOfStream();
          resolve({ failed: appended === 0 });
        } catch {
          await reader.cancel().catch(() => undefined);
          if (ms.readyState === 'open') {
            try {
              ms.endOfStream(appended ? undefined : 'network');
            } catch {
              /* noop */
            }
          }
          resolve({ failed: appended === 0 });
        }
      },
      { once: true },
    );
  });
  return { url, done };
}

/** 면접 질문을 읽을 때 넘기는 speak 옵션. 꼬리질문(그때 만든 문장)만 시간 한도를 둔다 */
export const liveSpeech = (q: { followUp?: unknown }) => (q.followUp ? { waitMs: LIVE_SPEECH_WAIT_MS } : undefined);
