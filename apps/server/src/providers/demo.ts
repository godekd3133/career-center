import type { z } from 'zod';
import type { CardDraft, DiscoveryTurn, RoadmapPlan, AnswerFeedback, AnswerRecord, CompanyInsight, InterviewQuestion, InterviewTarget, ProviderStatus, SessionSummary, SpeechMetrics } from '@cc/core';
import { isHeadcountLine, postingSectionOf, writingHabits, type WritingHabits } from '@cc/core';
import type { AIProvider, StructuredTask } from './types.ts';

/**
 * 로그인/키 없이 화면 흐름을 체험하는 데모 제공자. 결과가 예시임을 화면에 명시한다.
 * 발화 지표(필러·시간·침묵)는 실제 측정값을 그대로 쓰고, 내용 평가만 규칙 기반으로 흉내낸다.
 */
export class DemoProvider implements AIProvider {
  readonly id = 'demo' as const;

  async status(): Promise<ProviderStatus> {
    return { id: this.id, label: '체험 모드', available: true, detail: 'AI 없이 흐름을 둘러봐요. 말하기는 실제로 재요.', webResearch: false };
  }

  async run<S extends z.ZodType>(task: StructuredTask<S>): Promise<z.infer<S>> {
    const input = task.input as Record<string, unknown>;
    switch (task.kind) {
      case 'postingImage':
        // 체험 예시에서는 그림을 읽지 않는다
        return { text: '', positions: [] } as z.infer<S>;
      case 'research':
        return demoInsight(input.target as InterviewTarget) as z.infer<S>;
      case 'questions':
        return { questions: demoQuestions(input.target as InterviewTarget, input.insight as CompanyInsight) } as z.infer<S>;
      case 'evaluate':
        return demoFeedback(input.question as InterviewQuestion, input.transcript as string, input.metrics as SpeechMetrics, input.typed === true) as z.infer<S>;
      case 'summary':
        return demoSummary(input.answers as AnswerRecord[], input.insight as CompanyInsight) as z.infer<S>;
      case 'discovery':
        return demoDiscovery(input.messages as { role: 'coach' | 'user'; text: string }[]) as z.infer<S>;
      case 'roadmap':
        return demoRoadmap(input as unknown as DemoRoadmapInput) as z.infer<S>;
      case 'reverse':
        return {
          items: [
            { question: '이 팀에 합류하면 첫 3개월 동안 어떤 일을 해내길 기대하시나요?', why: '빨리 기여하고 싶다는 마음이 드러나요.' },
            { question: '팀에서 일을 잘한다고 평가받는 분들은 어떤 공통점이 있나요?', why: '회사가 중요하게 여기는 기준에 관심을 보여 줘요.' },
            { question: '새로 온 분이 팀에 적응하도록 어떻게 도와주시나요?', why: '오래 함께하려는 태도로 보여요.' },
            { question: '요즘 팀이 가장 공들이고 있는 과제는 무엇인가요?', why: '지금 회사 상황을 궁금해하는 적극성이 보여요.' },
            { question: '오늘 제 답변 중에 더 듣고 싶으셨던 부분이 있을까요?', why: '피드백을 받아들이는 태도가 드러나요.' },
          ],
        } as z.infer<S>;
      case 'answerVersion': {
        const i = input as { company: string; kind: string; seconds: number };
        return {
          text: `안녕하세요. 저는 맡은 일을 끝까지 해내는 지원자입니다. 체험 모드라 예시로만 보여 드려요. AI를 고르면 제 경험 카드와 말투로 ${i.company}에 맞춘 ${i.kind}을 만들어 드려요.`,
          keywords: ['끝까지 해내는 사람', '대표 경험 하나', '회사에서 하고 싶은 일'],
          usedCards: [],
        } as z.infer<S>;
      }
      case 'docFollowUps': {
        const text = String((input as { docText: string }).docText);
        const sentences = text.split(/(?<=[.!?다요])\s+/).map((x) => x.trim()).filter((x) => x.length > 15).slice(0, 5);
        return {
          items: sentences.map((sentence) => ({
            sentence,
            question: /\d/.test(sentence) ? '이 숫자는 어떻게 쟀나요? 그 전과 비교하면 얼마나 달라졌나요?' : '여기서 본인이 직접 한 일은 무엇이었나요?',
            prepare: /\d/.test(sentence) ? '어떻게 쟀고 얼마 동안이었는지 한 문장으로 말할 수 있게 준비해 두세요.' : '팀이 아니라 내가 한 행동을 하나 골라 두세요.',
          })),
        } as z.infer<S>;
      }
      case 'debateSetup':
        return {
          topic: '신입 사원 교육은 온라인 강의 위주가 좋을까, 선배와 함께하는 현장 실습 위주가 좋을까?',
          background: '회사가 내년 신입 교육 방식을 정하려고 해요. 비용과 효과, 적응 속도를 함께 고려해 팀의 결론을 내 주세요.',
          participants: [
            { name: '지원자 A', stance: '온라인 강의가 비용과 일관성 면에서 낫다', personality: '숫자를 들어 말하길 좋아함' },
            { name: '지원자 B', stance: '현장 실습이 적응을 빠르게 한다', personality: '말이 빠르고 남의 말을 자주 끊음' },
            { name: '지원자 C', stance: '둘을 섞는 게 좋다', personality: '조용히 듣다가 정리함' },
          ],
        } as z.infer<S>;
      case 'debateTurn': {
        const i = input as { speaker: string; history: { speaker: string; text: string }[] };
        const lastMe = [...i.history].reverse().find((h) => h.speaker === '나');
        const lines: Record<string, string> = {
          '지원자 A': '저는 온라인 강의가 낫다고 봐요. 모두가 같은 내용을 같은 품질로 배울 수 있고, 비용도 훨씬 적게 들어요.',
          '지원자 B': '잠깐만요, 그런데 실제로 일을 해 봐야 빨리 적응하잖아요. 강의만 들으면 현업에서 막히는 경우가 많아요.',
          '지원자 C': '두 분 말씀 다 일리가 있는 것 같아요. 기본 지식은 강의로, 실무는 선배와 함께 익히는 방식은 어떨까요?',
        };
        return { utterance: lastMe ? `방금 말씀하신 부분, ${lastMe.text.slice(0, 18)}... 에 대해서는 저도 생각해 봤는데요. ${lines[i.speaker] ?? ''}` : lines[i.speaker] ?? '저도 한 말씀 드릴게요.' } as z.infer<S>;
      }
      case 'debateEvaluate':
        return {
          score: 60,
          summary: '체험 모드라 간단히만 봤어요. AI를 고르면 발언마다 자세히 봐 드려요.',
          listening: { level: 'partial', comment: '다른 사람 말을 받아 이어 갔는지는 AI를 고르면 볼 수 있어요.' },
          logic: { level: 'partial', comment: '주장과 이유를 함께 말하면 좋아요.' },
          collaboration: { level: 'partial', comment: '상대 의견에서 동의하는 부분을 먼저 짚어 보세요.' },
          leadership: { level: 'missing', comment: '마지막에 "그럼 이렇게 정리해 볼까요"로 흐름을 묶어 보세요.' },
          bestLine: '',
          improvements: ['상대 발언을 한 문장으로 요약한 뒤 내 의견을 말하기', '끼어드는 사람이 있으면 차분하게 "마저 말씀드리면"으로 이어 가기'],
        } as z.infer<S>;
      case 'questCard':
        return demoQuestCard(input as { questTitle: string; target: string; result: string }) as z.infer<S>;
    }
  }
}

function demoInsight(target: InterviewTarget): CompanyInsight {
  const fromNotes = target.extraNotes
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /\?$|까요|니까|세요/.test(l))
    .slice(0, 5)
    .map((question) => ({ question, source: '내가 적은 질문' }));
  return {
    companySummary: `${target.company} ${target.role} 면접을 준비해요.`,
    talentTraits: [
      { trait: '주도성', description: '시키지 않아도 문제를 찾아 먼저 움직이는 사람', evidence: '', verified: false },
      { trait: '협업과 소통', description: '함께 일하는 사람과 목표를 맞추고 다툼을 잘 풀어 가는 사람', evidence: '', verified: false },
      { trait: '성장 지향', description: '실패에서 배우고 빨리 익히는 사람', evidence: '', verified: false },
    ],
    roleExpectations: [`${target.role} 일의 기본기`, '문제를 어떻게 풀었는지 설명하기', '성과를 숫자나 달라진 점으로 말하기'],
    pastQuestions: fromNotes,
    sources: [],
    caveats: '체험 모드라 회사를 따로 찾아보지 않고, 어느 회사에서나 보는 내용으로 채웠어요.',
  };
}

function demoQuestions(target: InterviewTarget, insight: CompanyInsight): InterviewQuestion[] {
  const base: Omit<InterviewQuestion, 'id'>[] = [
    { text: '1분 동안 간단히 자기소개 부탁드립니다.', category: 'intro', intent: '내 강점을 짧고 또렷하게 말하는지', traitsProbed: ['소통'], timeLimitSec: 60, fromPastQuestion: false, basis: null, askedBy: null },
    { text: `${target.company}의 ${target.role} 직무에 지원하신 이유는 무엇인가요?`, category: 'motivation', intent: '회사와 직무를 이해하고 있는지', traitsProbed: ['성장 지향'], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null },
    { text: '시키지 않았지만 스스로 문제를 찾아 해결했던 경험을 말씀해 주세요.', category: 'experience', intent: '주도성과 실행 과정', traitsProbed: ['주도성'], timeLimitSec: 120, fromPastQuestion: false, basis: null, askedBy: null },
    { text: '팀원과 의견이 크게 달랐던 경험과 어떻게 조율했는지 말씀해 주세요.', category: 'culture', intent: '의견이 부딪칠 때 어떻게 이야기하는지', traitsProbed: ['협업과 소통'], timeLimitSec: 120, fromPastQuestion: false, basis: null, askedBy: null },
    { text: '가장 크게 실패했던 경험과 그 뒤에 무엇을 바꾸었는지 말씀해 주세요.', category: 'experience', intent: '실패에서 무엇을 배웠는지', traitsProbed: ['성장 지향'], timeLimitSec: 120, fromPastQuestion: false, basis: null, askedBy: null },
    { text: '마지막으로 하고 싶은 말씀이 있으면 해주세요.', category: 'motivation', intent: '마지막 인상', traitsProbed: [], timeLimitSec: 45, fromPastQuestion: false, basis: null, askedBy: null },
  ];
  const past = insight.pastQuestions.slice(0, 2).map((p) => ({ text: p.question, category: 'past' as const, intent: '기출 질문', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: true, basis: '직접 메모해 두신 기출에서 나온 질문이에요', askedBy: null }));
  const list = [base[0], ...past, ...base.slice(1)].slice(0, Math.max(3, target.questionCount));
  if (list[list.length - 1] !== base[base.length - 1]) list[list.length - 1] = base[base.length - 1];
  return list.map((q, i) => ({ ...q, id: `q${i + 1}` }));
}

/** 글로 쓴 답에서 보인 군말과 흐린 말끝을 고칠 말로 바꾼다 */
function writingNotes(h: WritingHabits): string[] {
  const notes: string[] = [];
  if (h.fillerTotal > 0) notes.push(`글에도 ${h.fillers.slice(0, 3).map((f) => `"${f.word}"`).join(', ')} 같은 군말이 ${h.fillerTotal}번 있어요. 소리 내어 답할 때 그대로 나오기 쉬워요.`);
  if (h.hedgeCount > 0) notes.push(`"~것 같아요"처럼 흐리게 끝낸 곳이 ${h.hedgeCount}번이에요. "~했어요"로 끝내면 더 자신 있게 들려요.`);
  return notes;
}

function demoFeedback(q: InterviewQuestion, transcript: string, m: SpeechMetrics, typed = false): AnswerFeedback {
  const habits = writingHabits(transcript);
  const hasNumber = /\d/.test(transcript);
  const hasResult = habits.hasResult;
  const hasAction = /(제가|직접|분석|제안|도입|만들|설계|진행)/.test(transcript);
  const hasSituation = /(당시|상황|프로젝트|팀에서|때)/.test(transcript);
  const length = transcript.length;
  const content = Math.min(95, 35 + (hasSituation ? 15 : 0) + (hasAction ? 20 : 0) + (hasResult ? 15 : 0) + (hasNumber ? 10 : 0) + Math.min(10, length / 40));
  const improvements: string[] = [];
  if (!hasResult) improvements.push('결과를 말하지 않았어요. "그래서 이렇게 바뀌었어요"로 끝내 보세요.');
  if (!hasNumber) improvements.push('숫자나 기간이 없어서 얼마나 달라졌는지 와닿지 않아요.');
  if (!hasAction) improvements.push('내가 직접 한 일이 잘 안 보여요. 팀 이야기보다 내가 한 행동을 중심으로 말해 보세요.');
  // 글로 답했으면 말하기 지표 대신 글에서 보인 습관만 짚는다
  improvements.push(...(typed ? writingNotes(habits) : m.notes).slice(0, 2));
  // 글 답변에는 소리가 없어 전달력을 잴 수 없다. 군말과 흐린 말끝만 덜어 낸 값을 두고, 적합도는 내용으로만 낸다
  const delivery = typed ? Math.max(0, 100 - Math.min(40, habits.fillerTotal * 10) - Math.min(30, habits.hedgeCount * 8)) : m.deliveryScore;
  return {
    contentScore: Math.round(content),
    deliveryScore: delivery,
    fitScore: typed ? Math.round(content) : Math.round((content + m.deliveryScore) / 2),
    summary: '체험 모드라 간단히만 봤어요. AI를 고르면 내용까지 꼼꼼히 봐 드려요.',
    structure: { hasSituation, hasAction, hasResult, comment: hasSituation && hasAction && hasResult ? '상황, 행동, 결과가 다 들어 있어요.' : '상황, 행동, 결과 중 빠진 게 있어요.' },
    traitFit: q.traitsProbed.map((trait) => ({ trait, level: hasAction ? 'partial' : 'missing', comment: '체험 모드라 간단히만 봤어요.' })),
    awkwardExpressions: [],
    consistencyIssues: [],
    spokenStyle: { soundsMemorized: false, comment: '체험 모드에서는 보지 않아요.' },
    strengths: [length > 150 ? '충분히 자세하게 답했어요.' : '짧고 간결하게 답했어요.'],
    improvements,
    improvedAnswer: 'AI를 고르면 내 말투는 그대로 두고 순서만 다듬은 답변을 보여 드려요.',
    interviewerNote: {
      impression: hasAction ? '본인이 한 일은 들렸지만 결과가 더 궁금하다' : '무엇을 했는지 구체적으로 더 듣고 싶다',
      liked: length > 150 ? '충분히 자세하게 설명했다' : '핵심만 짧게 말했다',
      concern: hasNumber ? '' : '성과를 숫자나 변화로 확인하고 싶다',
    },
    followUpQuestion: hasAction && !hasNumber ? '그 결과를 수치로 말씀해 주실 수 있을까요?' : null,
  };
}

function demoSummary(answers: AnswerRecord[], insight: CompanyInsight): SessionSummary {
  const avgOf = (list: AnswerRecord[], f: (a: AnswerRecord) => number) => Math.round(list.reduce((s, a) => s + f(a), 0) / Math.max(1, list.length));
  // 말하기 지표는 말로 답한 문항에서만 낸다. 글로 답한 문항의 말버릇과 시간은 재지 않았다
  const spoken = answers.filter((a) => !a.typed);
  const typed = answers.filter((a) => a.typed);
  const content = avgOf(answers, (a) => a.feedback?.contentScore ?? 50);
  const delivery = avgOf(spoken, (a) => a.metrics.deliveryScore);
  const fillers = spoken.reduce((s, a) => s + a.metrics.fillerTotal, 0);
  const over = spoken.filter((a) => a.metrics.timeStatus === 'over').length;
  const written = typed.map((a) => writingHabits(a.transcript));
  const writtenFillers = written.reduce((s, h) => s + h.fillerTotal, 0);
  const writtenHedges = written.reduce((s, h) => s + h.hedgeCount, 0);

  // 내용에서 고칠 것: 결과를 말하지 않은 답, 숫자가 없는 답
  const noResult = answers.filter((a) => !(a.feedback?.structure?.hasResult ?? writingHabits(a.transcript).hasResult)).length;
  const noNumber = answers.filter((a) => !/\d/.test(a.transcript)).length;
  const contentPriorities = [
    noResult ? `${noResult}개 답변에서 결과를 말하지 않았어요. 마지막 문장을 "그래서 이렇게 바뀌었어요"로 끝내 보세요.` : '',
    noNumber ? `${noNumber}개 답변에 숫자나 기간이 없어요. 얼마나 달라졌는지 하나씩 넣어 보세요.` : '',
    '경험을 말할 땐 상황, 한 일, 결과 순서로 말해 보세요.',
  ].filter(Boolean);
  const writingPriorities = [
    writtenHedges >= 2 ? `"~것 같아요"로 흐리게 끝낸 곳이 ${writtenHedges}번이에요. "~했어요"로 끝내 보세요.` : '',
    writtenFillers > 0 ? `글에도 "음", "뭐랄까" 같은 군말이 ${writtenFillers}번 있었어요. 소리 내어 답할 때 그대로 나오기 쉬워요.` : '',
  ].filter(Boolean);
  const speechPriorities = spoken.length
    ? [
        fillers > 5 ? `"음", "어"가 ${fillers}번 나왔어요. 생각할 땐 말 대신 1초 쉬어 보세요.` : '말버릇은 거의 없었어요. 지금처럼만 하면 돼요.',
        over ? `${over}개 답변이 시간을 넘겼어요. 결론을 첫 문장에 말해 보세요.` : '시간은 잘 맞췄어요.',
      ]
    : [];
  // 말로 답한 문항에 고칠 말버릇이 있으면 그것부터, 아니면 내용에서 가장 급한 것부터
  const speechFirst = spoken.length > 0 && (fillers > 5 || over > 0);
  const topPriorities = (speechFirst ? [...speechPriorities, ...contentPriorities, ...writingPriorities] : [...contentPriorities.slice(0, -1), ...writingPriorities, ...speechPriorities, ...contentPriorities.slice(-1)]).slice(0, 3);

  const deliveryComment = spoken.length
    ? `전달력은 평균 ${delivery}점이에요. 말버릇은 ${fillers}번, 시간을 넘긴 답은 ${over}개였어요.${typed.length ? ` 글로 답한 ${typed.length}문항은 말버릇과 시간을 재지 않았어요.` : ''}`
    : `글로 답해서 말버릇과 시간은 재지 않았어요. 글에서 군말은 ${writtenFillers}번, 흐린 말끝은 ${writtenHedges}번 보였어요.`;
  return {
    overallScore: spoken.length ? Math.round((delivery + content) / 2) : content,
    headline: spoken.length ? '체험 모드로 정리했어요. 말하기 기록은 실제로 잰 값이에요.' : '체험 모드로 정리했어요. 글로 답해서 내용과 글 습관만 봤어요.',
    topPriorities,
    traitCoverage: insight.talentTraits.map((t) => ({ trait: t.trait, level: 'partial', comment: 'AI를 고르면 자세히 볼 수 있어요.' })),
    deliveryComment,
    nextPracticePlan: ['같은 질문에 다시 답하고 달라진 점 보기', '자주 꺼낼 경험 2개를 경험 카드로 정리하기'],
  };
}

// ───────── 1단계 체험용 ─────────

const DISCOVERY_SCRIPT = [
  { reply: '반가워요! 거창한 경력이 아니어도 괜찮아요. 최근 1년 동안 가장 시간을 많이 쓴 활동이 뭐였나요?', suggestions: ['아르바이트', '조별과제나 동아리', '개인 프로젝트', '딱히 없는 것 같아요'] },
  { reply: '좋아요. 그 활동에서 "이건 좀 불편하다" 싶었던 장면이 있었나요? 어떤 상황이었는지 들려주세요.', suggestions: ['일이 자꾸 밀렸어요', '사람들 사이에 오해가 있었어요', '방법이 비효율적이었어요'] },
  { reply: '그때 직접 해본 게 있다면 무엇이었나요? 작은 것도 좋아요.', suggestions: ['정리 방식을 바꿨어요', '먼저 이야기를 꺼냈어요', '도구를 만들어 봤어요'] },
  { reply: '해보고 나서 뭐가 달라졌나요? 숫자가 아니어도 주변 반응이나 변화를 말해 주세요.', suggestions: ['시간이 줄었어요', '칭찬을 들었어요', '실수가 줄었어요'] },
];

function demoDiscovery(messages: { role: 'coach' | 'user'; text: string }[]): DiscoveryTurn {
  const userTurns = messages.filter((m) => m.role === 'user').map((m) => m.text);
  const step = userTurns.length % DISCOVERY_SCRIPT.length;
  const cards: CardDraft[] = [];
  if (userTurns.length > 0 && userTurns.length % 4 === 0) {
    const [activity, situation, action, result] = userTurns.slice(-4);
    cards.push({ title: `${activity.slice(0, 20)}에서 ${action.slice(0, 16)}`, org: activity.slice(0, 30), period: '', situation, action, result, skills: [], traits: ['문제 해결'] });
  }
  const turn = DISCOVERY_SCRIPT[step];
  return {
    reply: cards.length ? `방금 이야기를 경험 카드로 정리했어요. 다른 장면도 하나 더 떠올려 볼까요? ${DISCOVERY_SCRIPT[0].reply.replace('반가워요! ', '')}` : turn.reply,
    cards,
    suggestions: turn.suggestions,
  };
}

interface DemoRoadmapInput {
  goal: { company: string; role: string; postingText: string };
  cards: { title: string; summary?: string }[];
  weaknesses: string[];
}

// 낱말 겹침을 볼 때 빼는 흔한 말
const STOP = new Set(['경험', '이상', '있는', '있으신', '가능한', '관련', '능력', '업무', '대한', '통한', '위한', '보유', '사용', '해본', '분', '및', '또는']);
const TRAIT_WORDS: Record<string, RegExp> = {
  주도성: /먼저|제안|주도|스스로|직접|처음으로|바꿨|바꾸|개선|만들었/,
  '협업과 소통': /팀|함께|소통|의견|협업|동료|오해|설득|조율|회의|대화/,
};

function words(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^0-9a-z가-힣#+]+/)
      // 끝에 붙은 조사를 대충 떼어 낸다
      .map((w) => w.replace(/(으로|에서|에게|과|와|을|를|이|가|은|는|의|로|에)$/, ''))
      .filter((w) => w.length >= 2 && !STOP.has(w)),
  );
}

/** 카드마다 낱말이 가장 많이 겹치는 요건 하나에만 붙인다. 겹치는 곳이 없으면 붙이지 않는다 */
function matchCards(requirements: RoadmapPlan['requirements'], cards: DemoRoadmapInput['cards']): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const c of cards) {
    const text = `${c.title} ${c.summary ?? ''}`;
    const cw = words(text);
    let best: { target: string; score: number } | null = null;
    for (const r of requirements) {
      const score = r.kind === 'trait' ? (TRAIT_WORDS[r.text]?.test(text) ? 1 : 0) : [...words(`${r.text} ${r.sourceQuote ?? ''}`)].filter((w) => cw.has(w)).length * 2;
      if (score > 0 && (!best || score > best.score)) best = { target: r.text, score };
    }
    if (best) out.set(best.target, [...(out.get(best.target) ?? []), c.title]);
  }
  return out;
}

function demoRoadmap({ goal, cards, weaknesses }: DemoRoadmapInput): RoadmapPlan {
  const candidates = goal.postingText
    .split('\n')
    .map((l) => l.replace(/^[\s\-•*·]+/, '').trim())
    .filter((l) => l.length >= 8 && l.length <= 80 && !isHeadcountLine(l));
  // 자격요건 구역 문장을 먼저, 주요 업무나 절차 문장은 뒤로 미룬다
  const rank = (l: string) => ({ required: 0, preferred: 1 } as Record<string, number>)[postingSectionOf(l, goal.postingText) ?? ''] ?? 2;
  const lines = candidates
    .map((l, i) => ({ l, i, r: rank(l) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.l)
    .slice(0, 4);
  const requirements: RoadmapPlan['requirements'] = [
    ...lines.map((l) => ({ text: l, kind: 'requirement' as const, sourceQuote: l, meaning: '이 일을 실제로 해 본 경험이 있는지 보고 싶어 해요' })),
    { text: '주도성', kind: 'trait' as const, sourceQuote: null, meaning: '시키지 않아도 먼저 문제를 찾아 움직이는 사람을 원해요' },
    { text: '협업과 소통', kind: 'trait' as const, sourceQuote: null, meaning: '다른 사람과 의견을 맞춰 가며 일할 수 있는지 봐요' },
  ];
  const matched = matchCards(requirements, cards);
  return {
    requirements,
    gaps: requirements.map((r) => {
      const cardTitles = matched.get(r.text) ?? [];
      return { target: r.text, coverage: cardTitles.length ? 'weak' : 'none', cardTitles, comment: '' };
    }),
    quests: [
      ...lines.slice(0, 1).map((l) => ({ title: '이 요건을 보여 줄 미니 프로젝트를 만들어 GitHub에 올리기', doneWhen: '저장소 링크와 한 줄 설명', why: '공고에 적힌 요건이라 면접에서 꼭 확인하는 부분이에요.', category: 'portfolio' as const, target: l, sourceQuote: l, links: [], effort: '2주', round: '서류' as const })),
      // 자격증 예시는 데이터베이스를 다루는 직무에만 보여 준다
      ...(/데이터|백엔드|서버|DB|SQL|분석/i.test(goal.role)
        ? lines.slice(1, 2).map((l) => ({ title: 'SQLD 자격증 따기', doneWhen: '자격증 이름과 합격일', why: '데이터베이스를 다룰 줄 안다는 걸 가장 빨리 보여 줄 수 있어요.', category: 'cert' as const, target: l, sourceQuote: null, links: [{ title: '데이터자격검정', url: 'https://www.dataq.or.kr' }], effort: '1달', round: '서류' as const }))
        : []),
      { title: '동아리나 팀에서 먼저 제안해서 바꿔 본 일 하나 해 보기', doneWhen: '어떤 일을 했는지 적은 글', why: '주도성을 보여 줄 장면이 있으면 인성 질문에서 훨씬 편해져요.', category: 'experience' as const, target: '주도성', sourceQuote: null, links: [], effort: '1주', round: '면접' as const },
      { title: `${goal.role.replace(/\[[^\]]*\]\s*|\([^)]*\)/g, '').trim() || goal.role} 면접에 자주 나오는 주제 세 가지를 골라 말로 설명해 보기`, doneWhen: '주제마다 설명 세 줄', why: '직무 지식 질문은 외운 답보다 내 말로 풀어 설명할 수 있는지를 봐요.', category: 'study' as const, target: lines[2] ?? '직무 지식', sourceQuote: null, links: [], effort: '3일', round: '면접' as const },
      ...(weaknesses.length ? [{ title: '"음" 없이 1분 자기소개 3번 해 보기', doneWhen: '이 과제를 담은 뒤 모의면접 한 번 하기', why: '지난 연습에서 반복된 말버릇을 줄여요.', category: 'practice' as const, target: weaknesses[0], sourceQuote: null, links: [], effort: '10분', round: '면접' as const }] : []),
    ],
  };
}

function demoQuestCard({ questTitle, target, result }: { questTitle: string; target: string; result: string }): CardDraft {
  return { title: questTitle.replace(/ 만들기$/, ''), org: '', period: '', situation: `"${target}" 요건을 채우려고 시작했어요`, action: result, result: '', skills: [], traits: [target] };
}
