import type { CompanyInsight, QuestionCategory } from './schemas.ts';
import type { InterviewTarget, SessionQuestion } from './types.ts';

/**
 * 외국인 지원자 질문 연습: 왜 한국에서, 비자, 언제까지, "외국인 직원은 금방 그만두던데", 회식, 한국어 업무,
 * 그리고 일부러 길고 빠르게 묻는 업무 질문까지. 질문은 AI가 만들지 않고 여기 손으로 적어 둔 고정 질문을 쓴다.
 * - 질문마다 어려울 만한 단어와 쉬운 한국어 풀이(glossary)를 함께 둔다. 면접 화면에서 눌러 본다
 * - 질문 읽어 주기 속도를 고른다(천천히, 보통, 빠르게). 다른 연습의 속도는 바뀌지 않는다
 * - 연애, 결혼, 나이 같은 개인 질문은 연습 질문으로 만들지 않고 대처 안내만 보여 준다
 * - 술을 얼마나 마시는지 묻는 질문은 만들지 않는다. 회식 자리에 함께하는지만 묻는다
 */

export interface GlossaryWord {
  /** 질문에 나오는 말 그대로 */
  word: string;
  /** 쉬운 한국어 풀이 */
  easy: string;
}

export interface ForeignQuestion {
  id: string;
  /** 고르는 화면에 보이는 짧은 이름 */
  label: string;
  text: string;
  category: QuestionCategory;
  /** 면접관이 이 질문으로 진짜 걱정하는 것 (사용자에게 보여 줌) */
  worry: string;
  /** 답변 평가와 꼬리질문이 볼 것 */
  check: string;
  glossary: GlossaryWord[];
  timeLimitSec: number;
}

export const FOREIGN_QUESTIONS: ForeignQuestion[] = [
  {
    id: 'why-korea',
    label: '왜 한국에서',
    text: '유학생분들이 많이 지원하시는데, 그중에서도 굳이 한국에서 일하려는 이유가 뭐예요?',
    category: 'motivation',
    worry: '"한국 문화가 좋아서"는 다른 유학생도 다 하는 말이에요. 이 사람만의 이유가 있어야 오래 일할 거라고 믿을 수 있어요.',
    check: '"한국 드라마가 좋아서", "한국 문화에 관심이 많아서"처럼 누구나 하는 말에서 멈추지 않고, 전공이나 아르바이트나 겪은 일처럼 지원자만의 이야기가 하나 들어 있는지 봐 주세요. 그 이야기가 이 일과 이어지면 좋게 보세요.',
    glossary: [
      { word: '지원하시는데', easy: '회사에 들어오고 싶다고 서류를 내는데' },
      { word: '그중에서도', easy: '많은 사람 가운데에서' },
      { word: '굳이', easy: '다른 방법도 있는데 일부러' },
    ],
    timeLimitSec: 90,
  },
  {
    id: 'visa',
    label: '비자',
    text: '채용되시면 비자는 어떻게 하실 계획이세요? 회사에서 따로 챙겨야 하는 게 있나요?',
    category: 'culture',
    worry: '비자 때문에 입사가 늦어지거나 회사 일이 많아질까 봐 걱정해요. 지원자가 절차를 알고 있는지 보고 싶어요.',
    check: '지금 비자와 남은 기간, 바꿀 비자, 지원자가 직접 할 일과 회사가 준비할 서류를 짧게 나눠 말하는지 봐 주세요. 모르는 조건을 지어내지 않고 "정확한 조건은 출입국에 확인해 두겠습니다"처럼 말하는 것은 좋게 보세요. 비자 조건이나 숫자를 평가에서 새로 지어내지 마세요.',
    glossary: [
      { word: '채용되시면', easy: '합격해서 회사에 들어오게 되면' },
      { word: '계획', easy: '앞으로 어떻게 할지 정해 둔 것' },
      { word: '챙겨야', easy: '신경 써서 준비해야' },
    ],
    timeLimitSec: 60,
  },
  {
    id: 'how-long',
    label: '언제까지',
    text: '한국에서는 언제까지 일하실 생각이세요? 몇 년 하다가 본국으로 돌아가시는 건 아니죠?',
    category: 'motivation',
    worry: '일을 가르쳐 놓았는데 1~2년 뒤에 떠날까 봐 걱정해요.',
    check: '"평생 다니겠습니다" 같은 지킬 수 없는 약속보다, 몇 년 동안 무엇을 해 보고 싶은지처럼 이 회사에서 쌓고 싶은 일로 답하는지 봐 주세요.',
    glossary: [
      { word: '생각이세요', easy: '계획이에요' },
      { word: '본국', easy: '내가 태어난 나라' },
    ],
    timeLimitSec: 60,
  },
  {
    id: 'quit-bias',
    label: '"금방 그만두던데요"',
    text: '솔직히 외국인 직원분들은 금방 그만두시는 경우가 많던데, 그 부분은 어떻게 생각하세요?',
    category: 'culture',
    worry: '오래 일할지와 함께, 듣기 불편한 말에 어떻게 반응하는지도 봐요. 화를 내지 않고 차분하게 답하는지가 궁금해요.',
    check: '화내거나 "저는 안 그래요"로만 끝내지 않고, 그런 걱정이 생길 수 있다고 먼저 받아들인 뒤 내가 오래 일할 이유를 사실 하나로 보여 주는지 봐 주세요. 편견에 대해 지원자를 탓하는 말은 하지 마세요.',
    glossary: [
      { word: '솔직히', easy: '숨기지 않고 말하면' },
      { word: '그만두시는', easy: '회사를 나가는' },
      { word: '경우', easy: '그런 일이 생기는 때' },
    ],
    timeLimitSec: 60,
  },
  {
    id: 'hoesik',
    label: '회식',
    text: '저희가 회식이 좀 있는 편인데, 회식 자리는 괜찮으세요?',
    category: 'culture',
    worry: '팀 사람들과 잘 어울릴지 궁금해요. 술을 마시는지가 아니라 자리에 함께하는지가 궁금한 거예요.',
    check: '술을 못 마시거나 안 마셔도 자리에는 함께한다는 뜻이 전해지는지 봐 주세요. 술을 못 마신다는 말을 사과하듯 하지 않아도 괜찮다고 보세요. 술을 얼마나 마시는지는 묻지도 평가하지도 마세요.',
    glossary: [
      { word: '회식', easy: '회사 사람들이 일 끝나고 같이 밥 먹는 자리' },
      { word: '있는 편인데', easy: '자주 있는 쪽인데' },
    ],
    timeLimitSec: 60,
  },
  {
    id: 'korean-work',
    label: '한국어로 메일과 전화',
    text: '업무 메일이나 거래처 전화를 한국어로 하셔야 할 때가 많은데, 괜찮으시겠어요?',
    category: 'experience',
    worry: '한국어로 일하다 실수해서 거래처와 문제가 생길까 봐 걱정해요.',
    check: '"네, 괜찮습니다"나 한국어 시험 등급만 말하고 끝내지 않고, 한국어로 해 본 일(아르바이트, 학교 일 같은)이나 실수를 줄이는 방법(통화 뒤 메일로 다시 확인하기 같은)을 하나라도 말하는지 봐 주세요.',
    glossary: [
      { word: '업무', easy: '회사에서 하는 일' },
      { word: '거래처', easy: '우리 회사와 물건이나 돈을 주고받는 다른 회사' },
    ],
    timeLimitSec: 60,
  },
  {
    id: 'fast-check',
    label: '길고 빠른 업무 질문',
    text: '입사하시면 해외 거래처 관리랑 선적 서류 쪽도 같이 보셔야 되는데, 처음엔 좀 정신없으실 수도 있거든요, 괜찮으시겠어요?',
    category: 'situation',
    worry: '일을 정확히 알아듣는지 봐요. 못 알아들었는데 "네, 괜찮습니다"라고만 하면 나중에 일에서 실수할까 봐 걱정해요.',
    check:
      '이 질문은 일부러 길고 빠르게 물었어요. 바로 "네"라고 하지 않고 들은 단어를 넣어 "선적 서류도 같이 본다는 말씀이 맞나요?"처럼 되물어 확인했는지를 가장 크게 보세요. 되물었다면 좋게 보세요. 되묻지 않고 "네, 괜찮습니다"로만 끝냈다면 improvements 첫 줄에서 그 점을 짚고 들은 단어를 넣어 되묻는 문장 예를 하나 보여 주세요.',
    glossary: [
      { word: '입사하시면', easy: '회사에 들어가서 일을 시작하면' },
      { word: '거래처 관리', easy: '함께 일하는 회사와 연락하고 챙기는 일' },
      { word: '선적 서류', easy: '물건을 배로 보낼 때 쓰는 서류' },
      { word: '정신없으실', easy: '일이 많아서 바쁘고 힘드실' },
    ],
    timeLimitSec: 60,
  },
];

/** 처음에 골라 두는 질문 (5개) */
export const FOREIGN_DEFAULT_PICK = ['why-korea', 'visa', 'quit-bias', 'hoesik', 'fast-check'];
export const FOREIGN_PICK_MAX = 5;

/** 고른 질문을 모의면접 질문으로. 목록 순서를 지키고 5개까지. intent에 면접관 걱정과 평가가 볼 것을 넣는다 */
export function foreignSessionQuestions(ids: string[]): SessionQuestion[] {
  const picked = new Set(ids);
  return FOREIGN_QUESTIONS.filter((q) => picked.has(q.id))
    .slice(0, FOREIGN_PICK_MAX)
    .map((q) => ({
      id: `fx-${q.id}`,
      text: q.text,
      category: q.category,
      intent: `면접관이 걱정하는 것: ${q.worry} ${q.check}`,
      traitsProbed: ['한국어로 뜻 전하기', '오래 일할 이유'],
      timeLimitSec: q.timeLimitSec,
      fromPastQuestion: false,
      basis: null,
      askedBy: null,
      glossary: q.glossary.map((g) => ({ ...g })),
    }));
}

/** 질문 읽어 주기 속도 */
export type SpeechPace = 'slow' | 'normal' | 'fast';
export const SPEECH_PACE_LABEL: Record<SpeechPace, string> = { slow: '천천히', normal: '보통', fast: '빠르게' };
const PACE_RATE: Record<SpeechPace, number> = { slow: 0.8, normal: 1, fast: 1.2 };

/** 면접에서 질문을 읽을 빠르기 (1이 보통). 속도를 고르지 않은 면접은 늘 1 */
export function speechRateOf(target: Pick<InterviewTarget, 'speechPace'>): number {
  return target.speechPace ? PACE_RATE[target.speechPace] : 1;
}

export const FOREIGN_INSIGHT: CompanyInsight = {
  companySummary: '외국인 지원자가 한국 면접에서 자주 받는 질문을 연습해요.',
  talentTraits: [],
  roleExpectations: ['못 알아들은 말은 들은 단어를 넣어 되물어 확인하기', '외운 어려운 단어 대신 내 말로 뜻 전하기', '오래 일할 이유를 내 이야기로 말하기'],
  pastQuestions: [],
  sources: [],
  caveats: '',
};

/** E-7 비자로 바꿀 때 회사가 하는 일. 확실한 일반 사실만 쓰고 숫자 요건은 쓰지 않는다 */
export const VISA_CARD = {
  title: 'E-7 비자로 바꿀 때 회사가 하는 일',
  lines: [
    'E-7은 한국 회사에서 전문적인 일을 하는 외국인이 받는 비자예요.',
    '보통 지원자가 출입국에 체류자격 변경을 신청하고, 회사는 고용 계약서와 회사 서류를 준비해 줘요.',
    '회사 규모, 맡는 일, 임금 같은 조건이 있어서 모든 회사와 모든 일에 되는 건 아니에요.',
  ],
  source: '정확한 조건은 하이코리아(www.hikorea.go.kr)나 외국인종합안내센터 1345에서 확인해요.',
  askLine: '"그거 복잡하지 않아요?"라고 물으면',
  answer: '신청은 제가 직접 해요. 회사에서 준비해 주실 서류는 제가 미리 확인해서 목록으로 정리해 드릴게요.',
};

/** 연애, 결혼, 나이 같은 개인 질문 대처 안내 (연습 질문으로 만들지 않는다) */
export const PERSONAL_CARD = {
  title: '연애, 결혼, 나이 같은 질문을 받았다면',
  lines: ['채용절차법에서는 회사가 직무와 상관없는 혼인 여부, 가족 같은 정보를 묻지 않게 되어 있어요. 그래서 연습 질문에는 넣지 않았어요.', '그래도 받았다면 웃으면서 짧게 넘기고 일 이야기로 돌아오면 돼요.'],
  example: '그건 개인적인 거라서요, 대신 제가 이 일을 하고 싶은 이유를 말씀드려도 될까요?',
};

/** 못 알아들었을 때 쓰는 말 */
export const RE_ASK_LINES = ['죄송한데, 한 번만 다시 말씀해 주시겠어요?', '선적 서류도 같이 본다는 말씀이 맞나요?', '조금만 천천히 말씀해 주실 수 있을까요?'];
