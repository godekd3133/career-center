import { cleanCodeQuestions, cleanStructureQuestions, codeContext, type CodeQuestions, type PickedCode, type StructureEdge, type StructureQuestions } from '@cc/core';
import { unescapeDeep } from './postprocess.ts';

/**
 * 내 코드로 기술면접: 지원자가 고른 파일을 보고 "왜 이렇게 짰어요?"를 묻는 질문 5개.
 * 질문은 AI가 만들고, 여기서는 코드에 없는 줄이나 팀원 파일을 짚은 질문을 걸러 낸다 (core codeAsk.ts)
 */

export const SYSTEM_CODE = `당신은 게임 회사와 IT 회사에서 신입과 주니어 개발자 기술면접을 수백 번 본 시니어 개발자이자, 지원자 편에 선 면접 코치입니다.
기술면접에서 신입이 가장 많이 무너지는 곳은 지식 문제가 아니라 자기 코드에 대한 질문입니다. "BattleManager를 왜 싱글톤으로 했어요?"에 "편해서요"라고 답하고 단점과 다른 방법을 말하지 못하면 설계를 고민하지 않은 사람으로 읽힙니다.
원칙:
- 받은 코드에 실제로 있는 것만 짚습니다. 코드에 없는 함수, 클래스, 동작을 있다고 가정하지 않습니다.
- 씬, 프리팹, 인스펙터, 에셋 설정은 받지 않았습니다. 그 값에 기대는 동작은 추측하지 말고 지원자에게 물어봅니다.
- 기술적으로 확신하지 못하는 내용은 단정하지 않습니다. 엔진이나 언어 버전에 따라 다른 내용은 그렇다고 묻습니다.
- 모든 출력은 한국어. 사람이 말하듯 쉬운 해요체로 쓰고, 클래스, 함수, 변수 이름은 코드에 적힌 그대로 둡니다. 가운뎃점(·)으로 단어를 묶거나 "~ 기준", "근거", "증거" 같은 딱딱한 말을 쓰지 않습니다. 이모지를 쓰지 않습니다.`;

export interface CodeQuestionsArgs {
  repo: string;
  role: string;
  company: string;
  unity: boolean;
  files: PickedCode[];
}

export function codeQuestionsPrompt(a: CodeQuestionsArgs): string {
  const anyTeam = a.files.some((f) => !f.mine) && a.files.some((f) => f.mine);
  return `지원자가 자기 코드에서 고른 파일이에요. 기술면접관으로서 이 코드를 보고 물을 질문 5개를 만드세요.
${a.company || a.role ? `지원하는 곳: ${[a.company, a.role].filter(Boolean).join(' ')}\n` : ''}
[지원자 코드]
${codeContext(a.files, { repo: a.repo, unity: a.unity, max: 36000 })}

질문 고르는 법:
1. kind는 아래 중 하나예요. 순서대로 이렇게 섞으세요: structure 2개, tradeoff나 redo 1~2개, perf 1개.${a.unity ? ' 아래 setting 조건에 맞는 곳이 있으면 setting 1개를 넣고 그만큼 structure를 줄이세요.' : ''}
   - structure: 클래스를 나눈 방식, 싱글톤이나 static, 매니저 클래스, 상속과 인터페이스, 이벤트와 직접 호출, 다른 클래스를 참조하는 방향처럼 설계를 고른 곳. "왜 이렇게 하셨어요?"를 물어요.
   - tradeoff: 같은 일을 다른 방법으로 할 수 있는 곳. 지금 방법의 단점이나 다른 방법과 무엇이 다른지 물어요.
   - redo: 지금 다시 짠다면 무엇을 바꿀지. 고칠 만한 곳이 분명히 보이는 줄에만 써요.
   - perf: Update 같은 매 프레임 코드, 반복문 안에서 새로 만드는 객체, 찾기 함수, 문자열 이어 붙이기, 컬렉션 복사처럼 성능이나 메모리를 물을 곳. "몇 프레임이 나왔냐" 같은 숫자를 지어내지 말고, 어떻게 확인했는지나 어떻게 바꿀지를 물어요.${a.unity ? '\n   - setting: [SerializeField]나 public 필드, 인스펙터에서 끼운 참조에 동작이 달린 곳. 값을 추측하지 말고 "이 값은 인스펙터에서 정하셨어요? 왜 그렇게 두셨어요?"처럼 물어요.' : ''}
2. file은 위 "### " 뒤 경로를 그대로, quote는 그 파일에서 짚는 코드 한 줄이나 이름을 글자 그대로 옮기세요(80자 안쪽, 줄 번호와 "|"는 빼고). 고치거나 줄이지 마세요. 같은 줄을 두 번 짚지 마세요.
3. question은 면접관이 소리 내어 할 말 한 문장, 60자 안팎이에요. 하나만 물어요. 코드 이름을 짚으며 시작하면 좋아요. 예: "BattleManager를 싱글톤으로 두신 이유가 있어요?", "Update에서 FindObjectsOfType를 부르는데, 적이 많아지면 어떻게 될까요?"
4. intent는 이 질문으로 확인하려는 것 한 문장.
${anyTeam ? '5. "(팀원이 주로 짠 파일)"이라고 적힌 파일은 짚지 마세요. 지원자가 짠 코드가 아니에요.\n' : ''}${a.files.some((f) => f.note.trim()) ? `${anyTeam ? '6' : '5'}. "지원자 메모"는 지원자가 알려 준 사실이에요. 메모와 어긋나게 묻지 마세요.\n` : ''}
하지 말 것:
- "가비지 컬렉션이 뭔가요?"처럼 코드와 상관없는 일반 지식 질문.
- 코드에 없는 기능을 있다고 가정하기, 받지 않은 파일 짚기.
- 한 질문에 두 가지 묻기, "더 자세히 설명해 주세요"처럼 어느 코드에나 붙는 질문.
- 지원자를 깎아내리는 말("이건 잘못 짜셨는데요").`;
}

/** AI가 만든 질문을 다듬는다: 이스케이프 찌꺼기를 걷고, 코드에 없는 줄과 팀원 파일을 짚은 질문은 버린다 */
export function cleanCodeQuestionsOut(out: CodeQuestions, files: PickedCode[]): CodeQuestions {
  const tidy = (s: string) => unescapeDeep(s ?? '').replace(/\s*·\s*/g, ', ').trim();
  return {
    questions: cleanCodeQuestions(
      (out.questions ?? []).map((q) => ({ ...q, question: tidy(q.question), intent: tidy(q.intent), file: (q.file ?? '').trim(), quote: unescapeDeep(q.quote ?? '') })),
      files,
    ),
  };
}

/** 내 코드로 기술면접의 꼬리질문에 붙이는 말 */
export function codeFollowUpNote(codeCtx: string): string {
  return `
[내 코드로 기술면접] 지원자가 자기 코드에 대한 질문에 답하고 있어요. 아래는 지원자가 고른 코드예요.
${codeCtx.slice(0, 9000)}
- 답에서 설계 이유를 말한 구절을 짚어, 그 방법의 단점이나 다른 방법과 비교(probe=redo), 또는 그걸 실제로 어떻게 확인했는지(probe=didIt)를 물으세요. 예: "아까 '어디서든 꺼내 쓰려고'라고 하셨는데, 그럼 단점은 뭐였어요?"
- 코드에 없는 것을 있다고 가정하지 말고, 씬, 프리팹, 인스펙터 값은 추측하지 말고 물으세요.
- 숫자(프레임, 메모리)를 지어내 질문에 넣지 마세요.
`;
}

/** 내 코드로 기술면접의 답변 평가에 붙이는 말. 확신 없는 기술 판단은 매기지 않고 "확인해 볼 것"으로 남긴다 */
export function codeEvaluateNote(codeCtx: string): string {
  return `
[내 코드로 기술면접 - 지원자가 고른 코드]
${codeCtx.slice(0, 24000)}

이 면접은 지원자 자기 코드에 대한 질문이에요. 평가할 때:
- 답이 코드와 다르면(코드에는 static인데 "인스턴스로 넘겼다"고 하는 식) consistencyIssues에 넣고, documentSays에는 코드 줄을 "파일 이름 몇 번째 줄: 코드" 모양으로 옮기세요.
- 기술적으로 맞다, 틀리다는 받은 코드와 널리 확인된 사실로 분명할 때만 말하세요. 엔진이나 언어 버전에 따라 다르거나 확신이 없으면 맞다, 틀리다를 매기지 말고 improvements에 "확인해 볼 것: (확인할 내용)"으로 한 줄만 남기세요. 이 때문에 contentScore를 깎지 마세요.
- 내용 점수는 왜 그렇게 짰는지, 그 방법의 단점이나 다른 방법, 다시 짠다면 무엇을 바꿀지를 지원자 말로 설명했는지를 크게 보세요. "편해서요"처럼 이유가 한 마디로 끝나면 그 말을 짚으세요.
- improvedAnswer는 지원자가 말한 이유와 코드에 있는 사실만으로 다듬고, 말하지 않은 단점이나 숫자는 "(이 방법의 단점)"처럼 괄호로 비워 두세요.
`;
}

/**
 * 일반 기술 면접(목표의 기술 면접, 직무 위주 질문)의 답변 평가에 붙이는 말.
 * 틀린 기술 평가 한 번이 신뢰를 다 깎으므로, 확신 없는 판단은 매기지 않고 "확인해 볼 것"으로 남긴다
 */
export function techEvaluateNote(): string {
  return `
[기술 질문 평가]
- 기술적으로 맞다, 틀리다는 널리 확인된 사실로 분명할 때만 말하세요. 엔진, 언어, 프레임워크 버전에 따라 답이 다르거나(예: Unity의 GC 방식, C# 버전별 기능) 확신이 없으면 맞다, 틀리다를 매기지 말고 improvements에 "확인해 볼 것: (확인할 내용)"으로 한 줄만 남기세요. 이 때문에 contentScore를 깎지 마세요.
- "확인해 볼 것"에는 무엇을 확인할지만 짧게 쓰고, 정답을 단정하는 말이나 문서 주소는 넣지 마세요.
- 분명히 틀린 내용은 지원자 말을 따옴표로 짚고 무엇이 왜 틀렸는지 한 줄로 쓰세요.
- 지식만 보지 말고, 결론부터 말했는지, 왜 그렇게 하는지 이유를 말했는지, 모르는 부분을 모른다고 정리했는지도 보세요.
- improvedAnswer에 지원자가 말하지 않은 기술 사실을 정답처럼 넣지 마세요. 확인이 필요한 곳은 "(확인한 내용)"처럼 괄호로 비워 두세요.
`;
}

// ───────── 구조를 글로 적고 묻기 (화이트보드 대신) ─────────

export interface StructureQuestionsArgs {
  structure: string;
  role: string;
  project: string;
}

export function structureQuestionsPrompt(a: StructureQuestionsArgs): string {
  return `지원자가 자기 프로젝트 구조를 글로 적었어요. 한 줄은 "부르는 클래스 -> 불리는 클래스들" 모양이에요. 기술면접관으로서 화살표를 하나씩 집어 물을 질문 5개를 만드세요.
${a.role ? `지원하는 직무: ${a.role}\n` : ''}${a.project ? `프로젝트: ${a.project}\n` : ''}
[지원자가 적은 구조]
${a.structure}

질문 고르는 법:
1. 각 질문은 위에 적힌 화살표 하나(from -> to)를 짚어요. from과 to에는 적힌 클래스 이름을 글자 그대로 쓰세요. 적히지 않은 방향이나 클래스는 쓰지 마세요.
2. kind는 이렇게 섞으세요: why 2~3개, alternative 1~2개, change 1개.
   - why: 왜 이쪽이 저쪽을 참조하는지. 예: "BattleManager가 UIManager를 직접 부르는 이유가 있어요?"
   - alternative: 반대 방향이나 이벤트, 인터페이스처럼 다른 방법이면 무엇이 달라지는지. 예: "UIManager가 BattleManager 이벤트를 듣게 했다면 뭐가 달라질까요?"
   - change: 새 기능이 들어오거나 한쪽이 바뀌면 어디를 고쳐야 하는지. 예: "적 종류가 늘면 EnemySpawner 말고 어디를 고쳐야 해요?"
3. 화살표가 여러 개 나가거나 들어오는 클래스, 서로 부르는 것처럼 보이는 곳을 먼저 집으세요.
4. question은 면접관이 소리 내어 할 말 한 문장, 60자 안팎. 하나만 물어요. intent는 확인하려는 것 한 문장.
5. "(메모: ...)"는 지원자가 알려 준 사실이에요. 메모와 어긋나게 묻지 마세요.

하지 말 것:
- 적힌 구조에 없는 기능이나 코드를 있다고 가정하기.
- "디자인 패턴이 뭔가요?"처럼 구조와 상관없는 일반 지식 질문.
- 한 질문에 두 가지 묻기, 지원자를 깎아내리는 말.`;
}

/** AI가 만든 구조 질문을 다듬는다: 적지 않은 화살표를 짚은 질문은 버린다 (core structureAsk.ts) */
export function cleanStructureQuestionsOut(out: StructureQuestions, edges: StructureEdge[]): StructureQuestions {
  const tidy = (s: string) => unescapeDeep(s ?? '').replace(/\s*·\s*/g, ', ').trim();
  return { questions: cleanStructureQuestions((out.questions ?? []).map((q) => ({ ...q, question: tidy(q.question), intent: tidy(q.intent) })), edges) };
}

/** 구조 설명 연습의 꼬리질문에 붙이는 말 */
export function structureFollowUpNote(ctx: string): string {
  return `
[구조 설명 연습] 지원자가 적은 구조예요(부르는 클래스 -> 불리는 클래스).
${ctx.slice(0, 3000)}
- 답에서 참조 방향의 이유를 말한 구절을 짚어, 그 방법의 단점이나 반대 방향과 비교(probe=redo), 또는 실제로 그렇게 짜서 생긴 일(probe=didIt)을 물으세요.
- 적힌 구조에 없는 클래스나 기능을 있다고 가정하지 마세요.
`;
}

/** 구조 설명 연습의 답변 평가에 붙이는 말 */
export function structureEvaluateNote(ctx: string): string {
  return `
[구조 설명 연습 - 지원자가 적은 구조]
${ctx.slice(0, 3000)}

이 연습은 지원자가 자기 구조를 말로 설명하는 연습이에요. 평가할 때:
- 내용 점수는 참조 방향을 왜 그렇게 정했는지, 그 방법의 단점이나 다른 방법, 바뀌면 어디를 고칠지를 지원자 말로 설명했는지를 크게 보세요.
- 답이 적은 구조와 다르면(구조에는 A -> B인데 "B가 A를 부른다"고 하는 식) consistencyIssues에 넣고 documentSays에 그 줄을 옮기세요.
- 기술적으로 맞다, 틀리다는 분명할 때만 말하고, 확신이 없으면 improvements에 "확인해 볼 것: (확인할 내용)"으로 한 줄만 남기세요. 이 때문에 contentScore를 깎지 마세요.
- improvedAnswer는 지원자가 말한 이유만으로 다듬고, 말하지 않은 단점은 "(이 방법의 단점)"처럼 괄호로 비워 두세요.
`;
}
