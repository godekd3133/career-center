import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeContext, type PickedCode } from '@cc/core';
import { cleanCodeQuestionsOut, codeEvaluateNote, codeFollowUpNote, codeQuestionsPrompt } from '../src/codeAsk.ts';
import { evaluatePrompt, followUpPrompt } from '../src/prompts.ts';

const MGR = `public class BattleManager : MonoBehaviour {
  public static BattleManager Instance;
  [SerializeField] float bossPhaseHp = 0.5f;
  void Update() { foreach (var e in FindObjectsOfType<Enemy>()) e.Tick(); }
}`;
const files: PickedCode[] = [
  { path: 'Assets/Scripts/BattleManager.cs', text: MGR, mine: true, note: '보스 체력 비율은 프리팹에서 정해요' },
  { path: 'Assets/Scripts/HpBar.cs', text: 'public class HpBar { public Image fill; }', mine: false, note: '' },
];

test('코드 질문 프롬프트: 코드, 메모, 팀원 파일 안내, Unity 설정 질문', () => {
  const p = codeQuestionsPrompt({ repo: 'team-a/rogue', role: '게임 클라이언트 개발', company: '', unity: true, files });
  assert.match(p, /public static BattleManager Instance/);
  assert.match(p, /지원자 메모: 보스 체력 비율은 프리팹에서 정해요/);
  assert.match(p, /팀원이 주로 짠 파일\)"이라고 적힌 파일은 짚지 마세요/);
  assert.match(p, /setting:/);
  const plain = codeQuestionsPrompt({ repo: 'me/app', role: '', company: '', unity: false, files: [{ ...files[0], note: '' }] });
  assert.doesNotMatch(plain, /setting:/);
  assert.doesNotMatch(plain, /팀원이 주로 짠/);
});

test('AI 질문을 다듬는다: 이스케이프와 가운뎃점, 없는 줄 버리기', () => {
  const out = cleanCodeQuestionsOut(
    {
      questions: [
        { kind: 'structure', file: 'Assets/Scripts/BattleManager.cs', quote: 'public static BattleManager Instance', question: 'BattleManager를 싱글톤·static으로 두신 이유가 있어요?', intent: '설계 이유' },
        { kind: 'perf', file: 'Assets/Scripts/BattleManager.cs', quote: 'GetComponent<Rigidbody>()', question: '여기서 GetComponent는요?', intent: '성능' },
      ],
    },
    files,
  );
  assert.equal(out.questions.length, 1);
  assert.equal(out.questions[0].question, 'BattleManager를 싱글톤, static으로 두신 이유가 있어요?');
});

const target = { company: 'team-a/rogue 코드', role: '게임 클라이언트 개발', jobPostingText: '', extraNotes: '', interviewType: 'technical' as const, questionCount: 5, codeContext: codeContext(files, { repo: 'team-a/rogue', unity: true }) };
const question = { id: 'code1', text: 'BattleManager를 싱글톤으로 두신 이유가 있어요?', category: 'technical' as const, intent: '설계 이유', traitsProbed: ['구조'], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null };

test('코드 면접이면 꼬리질문과 평가에 코드와 규칙이 붙는다', () => {
  const fu = followUpPrompt({ target, question, transcript: '어디서든 꺼내 쓰려고 그렇게 했어요.' });
  assert.match(fu, /내 코드로 기술면접/);
  assert.match(fu, /public static BattleManager Instance/);
  const metrics = { durationSec: 30, timeLimitSec: 90, timeStatus: 'ok', overBySec: 0, charCount: 20, syllablesPerMin: 300, paceStatus: 'ok', fillers: [], fillerTotal: 0, fillerPerMin: 0, repetitions: [], longPauses: 0, deliveryScore: 80 } as never;
  const ev = evaluatePrompt({ target, insight: { talentTraits: [], roleExpectations: [] } as never, question, transcript: '편해서요.', metrics, profileDigest: '' });
  assert.match(ev, /확인해 볼 것/);
  assert.match(ev, /public static BattleManager Instance/);
  // 코드 면접이 아니면 붙지 않는다
  const plain = followUpPrompt({ target: { ...target, codeContext: undefined }, question, transcript: '편해서요.' });
  assert.doesNotMatch(plain, /내 코드로 기술면접/);
  assert.ok(codeFollowUpNote('x'.repeat(20000)).length < 11000);
  assert.ok(codeEvaluateNote('x'.repeat(50000)).length < 27000);
});
