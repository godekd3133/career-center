export interface VoiceDetector {
  destroy(): Promise<void>;
}
/** 체험판에는 목소리 감지 모델을 싣지 않는다 */
export async function startVoiceDetector(): Promise<VoiceDetector | null> {
  return null;
}
/** 녹음기가 프레임 길이를 읽는다 (lib/vad.ts와 같은 값). 체험판에서는 감지기가 없어 쓰이지 않는다 */
export const VAD_FRAME_MS = (512 / 16000) * 1000;
