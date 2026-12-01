/** 받아쓰기 서버를 이만큼 기다린 뒤 포기하고 기기 받아쓰기 결과를 쓴다 */
export const STT_TIMEOUT_MS = 40_000;

/**
 * 받아쓰기를 기다릴 시간. 서버 안 모델(zipformer)은 운영 서버(작은 CPU)에서 녹음 길이의 약 절반이 걸려서,
 * 긴 답(90초, PT 3분)이 40초에 잘려 기기 받아쓰기로 떨어지지 않게 녹음 길이에 맞춰 늘린다 (2.5분까지)
 */
export function sttTimeoutFor(engine: string, audioSec: number | null): number {
  if (engine !== 'local' || !audioSec || !Number.isFinite(audioSec)) return STT_TIMEOUT_MS;
  return Math.min(150_000, Math.max(STT_TIMEOUT_MS, Math.round(15_000 + audioSec * 700)));
}
