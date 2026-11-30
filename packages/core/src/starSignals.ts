/**
 * 답변에 상황, 맡은 일, 한 일, 결과가 들어 있는지 낱말로 가늠한다. AI 없이 바로 계산해서, 말하는 중이나 답을 고칠 때 화면에 힌트로만 쓴다.
 * 점수나 약점 지도에는 넣지 않는다 (평가는 AI가 한다).
 */

export interface StarSignals {
  /** 언제, 어디서, 어떤 문제가 있었는지 */
  situation: boolean;
  /** 내가 맡은 일이나 목표 */
  task: boolean;
  /** 내가 직접 한 일 */
  action: boolean;
  /** 무엇이 달라졌는지 */
  result: boolean;
  /** 답에 나온 숫자 (결과를 숫자로 말했는지 보여 줄 때) */
  numbers: string[];
  /** 빠진 칸. 상황, 맡은 일, 한 일, 결과 순서 */
  missing: ('situation' | 'task' | 'action' | 'result')[];
}

const SITUATION = /당시|그때|때였|때에|하던 중|하는 중|프로젝트|인턴|동아리|학기|작년|재작년|처음|문제가|문제였|상황|어려움|어려웠|갈등|불만|오류|장애|지연|부족했|부족한|생겼|발생/;
const TASK = /맡았|맡은|맡게|담당|역할|목표|과제|책임|해야 했|해야했|제 일은|저의 일은|요청을 받|임무/;
const ACTION = /제가 [가-힣]*(했|하였|만들|바꾸|바꿨|정리|제안|설득|분석|도입|개발|설계|조사|연락|기록)|저는 [가-힣]*(했|하였|만들|제안|정리)|직접|먼저 [가-힣]+|시도했|도입했|만들었|바꿨|바꾸었|정리했|제안했|설득했|분석했|개발했|설계했|조사했|기록했|나눠|나누어|자동화|개선하려고|해결하려고/;
const RESULT = /결과|덕분에|그래서 [가-힣]*(줄|늘|올|내려|바뀌)|줄였|줄어|늘렸|늘어|올렸|올랐|낮췄|높였|달성|성공|해결했|해결됐|해결되었|개선됐|개선되었|완성|마쳤|끝냈|배웠|배운|칭찬|채택|합격|수상|선정/;
const NUMBER = /\d[\d,]*(?:\.\d+)?\s?(?:%|퍼센트|배|명|건|개|시간|분|초|일|주|달|개월|년|만|억|원|점)?/g;

export function starSignals(transcript: string): StarSignals {
  const text = transcript.replace(/\s+/g, ' ').trim();
  const numbers = (text.match(NUMBER) ?? []).map((n) => n.trim()).filter(Boolean);
  // 단위가 붙은 숫자는 결과를 숫자로 말한 신호로도 본다 ("30% 줄였습니다"의 숫자, "2명에서 5명으로")
  const unitNumber = numbers.some((n) => /\D$/.test(n));
  const out = {
    situation: SITUATION.test(text),
    task: TASK.test(text),
    action: ACTION.test(text),
    result: RESULT.test(text) || (unitNumber && /(으로|로) ?[가-힣]*(줄|늘|올|바뀌|바꿨|낮|높)/.test(text)),
  };
  const missing = (['situation', 'task', 'action', 'result'] as const).filter((k) => !out[k]);
  return { ...out, numbers, missing };
}
