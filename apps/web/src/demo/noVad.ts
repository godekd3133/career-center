export interface VoiceDetector {
  destroy(): Promise<void>;
}
/** 체험판에는 목소리 감지 모델을 싣지 않는다 */
export async function startVoiceDetector(): Promise<VoiceDetector | null> {
  return null;
}
