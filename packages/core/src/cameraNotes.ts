import type { CameraData } from './cameraData.ts';
import { cameraTrusted } from './cameraCoach.ts';

/** 안내를 말해 줄 값 */
const AWAY_NOTE_SEC = 5;
const LOW_NOTE = 0.4;
const SIDE_NOTE = 0.4;
const LONG_DOWN_SEC = 5;
const FLAT_RANGE = 0.05;
const FLAT_SMILE = 0.1;
const FLAT_MIN_FACE_SEC = 10;

/**
 * 카메라 데이터에서 눈에 띄는 것을 한두 줄로 풀어 준다. 점수에는 넣지 않고 결과 화면의 카메라 데이터 아래에만 보여 준다.
 * 확신이 낮으면(보정 못 함, 얼굴이 자주 빠짐) 시선과 표정은 말하지 않는다.
 */
export function cameraNotes(c: CameraData): string[] {
  const notes: string[] = [];
  if (c.awaySec >= AWAY_NOTE_SEC && c.awaySec >= c.measuredSec * 0.2)
    notes.push(`얼굴이 화면 밖으로 벗어난 시간이 ${c.awaySec}초였어요. 화면 가운데에 얼굴이 오도록 앉아 보세요.`);
  if (!cameraTrusted(c)) return notes;
  const pct = (x: number) => Math.round(x * 100);
  if ((c.lowRatio ?? 0) >= LOW_NOTE && (c.cameraRatio ?? 1) < 0.5)
    notes.push(`답하는 동안 화면 아래를 오래 봤어요(${pct(c.lowRatio!)}%). 카메라 옆에 질문을 두면 좋아요.`);
  else if ((c.sideRatio ?? 0) >= SIDE_NOTE && (c.cameraRatio ?? 1) < 0.5)
    notes.push(`답하는 동안 카메라 옆쪽을 본 때가 많았어요(${pct(c.sideRatio!)}%). 화면 속 면접관 대신 렌즈를 보면 눈을 맞추는 것처럼 보여요.`);
  else if (c.longestHeadDownSec >= LONG_DOWN_SEC) notes.push(`고개를 숙인 채 ${c.longestHeadDownSec}초 넘게 말한 곳이 있어요. 생각할 때도 턱을 든 채 말해 보세요.`);
  if (notes.length < 2 && c.faceSec >= FLAT_MIN_FACE_SEC && c.expressionRange !== null && c.expressionRange < FLAT_RANGE && (c.smileMean ?? 0) < FLAT_SMILE)
    notes.push('답하는 동안 표정이 거의 그대로였어요. 첫 문장과 마지막 문장에서 입꼬리를 살짝 올려 보세요.');
  return notes.slice(0, 2);
}
