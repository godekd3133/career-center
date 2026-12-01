/**
 * 사람 목소리 감지(Silero VAD v5).
 * 녹음기가 연 마이크 스트림과 AudioContext를 그대로 받아 32ms마다 "말소리일 확률"(0~1)을 알려 준다.
 * 모델과 실행 파일은 /vad/ 아래에 앱과 함께 실려 있다(vite.config.ts). 처음 쓸 때만 내려받는다.
 * 불러오지 못하면 null을 돌려주고, 녹음기는 음량 기준 감지로 이어 간다.
 */

const BASE = `${import.meta.env.BASE_URL}vad/`;

/**
 * 프레임 하나의 길이(ms). v5 모델은 16kHz 512샘플씩 받는다.
 * 녹음기는 알림이 온 시각 대신 "몇 번째 프레임인지"로 시각을 잡는다 (화면이 바빠 알림이 몰려 와도 시각이 밀리지 않게)
 */
export const VAD_FRAME_MS = (512 / 16000) * 1000;

export interface VoiceDetector {
  destroy(): Promise<void>;
}

export async function startVoiceDetector(stream: MediaStream, audioContext: AudioContext, onSpeechProb: (p: number) => void): Promise<VoiceDetector | null> {
  if (typeof WebAssembly === 'undefined') return null;
  try {
    const { MicVAD } = await import('@ricky0123/vad-web');
    const vad = await MicVAD.new({
      model: 'v5',
      baseAssetPath: BASE,
      onnxWASMBasePath: BASE,
      audioContext,
      // 마이크는 녹음기가 열고 닫는다
      getStream: async () => stream,
      pauseStream: async () => undefined,
      resumeStream: async (s) => s,
      startOnLoad: true,
      ortConfig: (ort) => {
        ort.env.logLevel = 'error';
        // 여러 스레드는 cross-origin isolation이 있어야 해서 한 스레드로 돌린다
        ort.env.wasm.numThreads = 1;
      },
      onFrameProcessed: (p) => onSpeechProb(p.isSpeech),
    });
    return {
      destroy: () => vad.destroy().catch(() => undefined),
    };
  } catch (err) {
    console.warn('목소리 감지를 켜지 못해 음량으로 잽니다', err);
    return null;
  }
}
