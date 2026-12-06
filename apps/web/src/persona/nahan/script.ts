import type { CompanyInsight, InterviewSession } from '@cc/core';
import { answer, NEXT, q, Q, session, summary } from '../sessions.ts';

/**
 * 나한이 연습 기록 대본 7개 (오래된 것부터). 날짜는 nahan/seed.ts가 오늘에 맞춰 붙인다.
 * 1, 3, 5, 7: 오늘의 3분 면접. 2, 4, 6: 현대벤디스 1차 실무진 면접 준비.
 * 답 속 경험과 숫자는 아카이브 사례 그대로이고, 말버릇(빠른 말, "~것 같습니다")과 점수는 시연을 위해 지어냈다.
 */

export interface NahanScriptCtx {
  at: string;
  vendys: { id: string; posting: string; research: CompanyInsight };
}

const ROLE = 'B2B 세일즈 매니저';

const daily = (id: string, at: string, a: ReturnType<typeof answer>, s: ReturnType<typeof summary>, extra: { nextOne?: ReturnType<typeof NEXT.hedge>; focus?: ReturnType<typeof NEXT.hedge> } = {}) =>
  session({ id, createdAt: at, company: '오늘의 3분 면접', role: '기본기 연습', drill: 'daily', answers: [a], summary: s, ...extra });

/** 현대벤디스 꼬리질문: 82.3%를 어떻게 셌는지 묻는다 (다시 답하기 장면) */
export const VENDYS_PROBE_Q = '업셀링 성공률이 82.3%라고 했는데, 무엇을 분모로 센 숫자인가요?';

export const NAHAN_SCRIPT: ((c: NahanScriptCtx) => InterviewSession)[] = [
  // 1. 첫 연습. 말이 빠르고 말끝을 흐린다
  (c) =>
    daily(
      'n-s01',
      c.at,
      answer({
        q: Q.result,
        text: '페이히어에서 인턴할 때 업셀링을 맡았던 것 같습니다. 처음에는 성공률이 많이 낮았는데 가게마다 맞춰서 제안하니까 많이 올랐던 것 같습니다. 그래서 팀에서도 좋게 봐 주셨던 것 같습니다.',
        spm: 412,
        content: 58,
        fit: 60,
        summary: '좋은 경험을 골랐는데 숫자와 바꾼 방법이 다 빠졌어요.',
        strength: '가장 강한 경험을 바로 꺼냈어요.',
        improve: '"많이 올랐던 것 같습니다" 대신 "12%에서 82.3%로"라고 말해 보세요.',
        concern: '얼마나 올랐는지, 무엇을 바꿨는지 들리지 않아요.',
        followUp: '얼마에서 얼마로 올랐나요?',
        traits: [['제안', 'partial']],
        awkward: [['많이 올랐던 것 같습니다', '12%에서 82.3%로 올랐습니다', '내가 잰 숫자는 흐리지 말고 단정하게 말하면 믿음을 줘요.']],
      }),
      summary({
        overall: 57,
        headline: '첫 답이에요. 숫자가 있는 경험인데 숫자를 말하지 않아 아까워요.',
        fix: { n: 1, quote: '많이 올랐던 것 같습니다', problem: '잰 숫자가 있는데 흐린 말로 끝냈어요.', rewrite: '업종별 패키지로 바꿔 제안해 성공률을 12%에서 82.3%로 올렸습니다.', why: '영업 면접은 결과를 숫자로 말하는지부터 봐요.' },
        priorities: ['결과는 숫자로', '"~것 같습니다" 줄이기', '조금 천천히'],
        nextOne: '"~했습니다"로 끝맺기',
        delivery: '말이 빠르고 "~것 같습니다"가 세 번 나왔어요.',
        plan: ['같은 질문에 내일 다시 답하기'],
        verdict: { level: 'notYet', reasons: ['결과가 숫자로 들리지 않아요.'], levelUp: '결과를 숫자로 말하기' },
      }),
      { nextOne: NEXT.hedge('n-s01') },
    ),

  // 2. 현대벤디스 첫 모의면접 (다정한 면접관)
  (c) =>
    session({
      id: 'n-s02',
      createdAt: c.at,
      company: '현대벤디스',
      role: ROLE,
      postingText: c.vendys.posting,
      insight: c.vendys.research,
      goalId: c.vendys.id,
      style: 'warm',
      focus: NEXT.hedge('n-s01'),
      nextOne: NEXT.result('n-s02'),
      answers: [
        answer({
          q: Q.intro60,
          text: '안녕하세요 나한이입니다. 저는 페이히어에서 가맹점 관리를 했고 지금은 쿠팡이츠에서 에이전시 영업건을 관리하고 있습니다. 파트너를 숫자로 관리하는 일을 해 왔던 것 같습니다. 현대벤디스에서도 기업 고객을 잘 관리하고 싶습니다.',
          spm: 404,
          content: 66,
          fit: 64,
          summary: '경력 두 곳을 잘 꺼냈지만 숫자가 하나도 없었어요.',
          strength: '"파트너를 숫자로 관리한다"는 한 줄이 좋았어요.',
          improve: '그 한 줄 뒤에 가맹점 약 100곳, 에이전시 15곳 같은 맡은 범위를 붙여 보세요.',
          traits: [['데이터 기반 세일즈', 'partial']],
        }),
        answer({
          q: q('q2', '현대벤디스에 지원하신 이유는 무엇인가요?', 'motivation', 90, '회사와 직무를 고른 이유', ['끝까지 성약']),
          text: '식권대장을 쓰는 회사가 많아서 관심이 생겼던 것 같습니다. 그리고 B2B 영업을 해 보고 싶었는데 신입도 지원할 수 있어서 지원하게 됐습니다.',
          spm: 398,
          long: 1,
          content: 55,
          fit: 52,
          result: false,
          summary: '회사를 고른 이유가 내 경험과 이어지지 않았어요.',
          strength: '서비스를 알고 있다는 점은 보였어요.',
          improve: '"신입도 지원할 수 있어서" 대신 페이히어에서 가맹점에 솔루션을 넣어 본 경험과 이어 보세요.',
          concern: '왜 이 회사여야 하는지가 약해요.',
          traits: [['끝까지 성약', 'missing']],
        }),
        answer({
          q: q('q3', '고객의 거절을 바꿔 본 경험이 있나요?', 'experience', 90, '거절 이유를 듣고 제안을 바꾸는지', ['데이터 기반 세일즈', '끝까지 성약']),
          text: '페이히어에서 업셀링 제안을 했는데 처음엔 성공률이 12% 정도였습니다. 거절 이유를 다시 들어 보니 비용보다 납부 방식이나 기기 이전이 부담이었던 것 같습니다. 그래서 업종별로 패키지를 묶고 분할납으로 바꿔서 82.3%까지 올렸습니다.',
          spm: 396,
          content: 78,
          fit: 76,
          summary: '거절 이유, 바꾼 제안, 숫자 결과가 다 들어갔어요.',
          strength: '거절 이유를 다시 들었다는 판단이 영업답게 들렸어요.',
          improve: '"부담이었던 것 같습니다"를 "부담이었습니다"로 단정해 보세요.',
          traits: [['데이터 기반 세일즈', 'strong'], ['끝까지 성약', 'partial']],
        }),
      ],
      summary: summary({
        overall: 66,
        headline: '경험은 단단한데 지원 동기에서 내 이야기가 빠졌어요.',
        fix: { n: 2, quote: '신입도 지원할 수 있어서 지원하게 됐습니다', problem: '지원 이유가 조건에서 멈췄어요.', rewrite: '가맹점에 솔루션을 넣고 계속 쓰게 만드는 일을 해 봤고, 이 일을 기업 고객에게 해 보고 싶어 지원했습니다.', why: '면접관은 왜 이 회사인지보다 왜 나인지를 먼저 들어요.' },
        priorities: ['지원 동기에 내 경험 붙이기', '자기소개에 맡은 범위 숫자', '말끝 단정하게'],
        nextOne: '마지막 문장을 결과로 끝내기',
        traits: [['데이터 기반 세일즈', 'strong'], ['끝까지 성약', 'partial']],
        delivery: '말이 아직 빨라요. "~것 같습니다"는 첫 연습보다 줄었어요.',
        plan: ['지원 동기를 내 경험으로 다시 써 보기'],
        verdict: { level: 'borderline', reasons: ['3번 거절을 바꾼 이야기는 좋았어요.', '2번 지원 동기가 조건에서 멈췄어요.'], levelUp: '지원 동기를 경험과 잇기' },
      }),
    }),

  // 3. 3분 면접. 1번과 같은 질문을 다시 답해서 비교된다
  (c) =>
    daily(
      'n-s03',
      c.at,
      answer({
        q: Q.result,
        text: '페이히어에서 업셀링 제안 성공률을 12%에서 82.3%로 올렸습니다. 거절 이유를 다시 들어 보니 비용보다 납부 방식과 기기 이전이 부담이었습니다. 그래서 업종마다 하드웨어와 소프트웨어를 묶어 제안하고 분할납과 1개월 무료체험을 붙였습니다. 3개월 동안 약 100건을 제안해 80건 넘게 성사했습니다.',
        spm: 378,
        content: 82,
        fit: 78,
        summary: '같은 질문인데 숫자, 원인, 바꾼 방법, 결과가 다 들어갔어요.',
        strength: '첫 문장에 결론과 숫자를 먼저 말했어요.',
        improve: '이 경험에서 배운 것을 한 문장으로 붙여 보세요.',
        traits: [['제안', 'strong']],
      }),
      summary({
        overall: 80,
        headline: '첫 연습 때와 같은 질문인데 숫자로 시작하는 답이 됐어요.',
        fix: { n: 1, quote: '80건 넘게 성사했습니다', problem: '배운 점이 없어 경험이 숫자에서 끝났어요.', rewrite: '그 뒤로 제안 전에 고객의 운영 방식부터 묻습니다.', why: '배운 점이 있어야 다음 고객에게도 쓸 수 있는 사람으로 보여요.' },
        priorities: ['배운 점 한 문장', '말속도 유지', '첫 문장에 결론'],
        nextOne: '마지막 문장을 결과로 끝내기',
        delivery: '"~것 같습니다"가 한 번도 나오지 않았어요. 말도 조금 느려졌어요.',
        plan: ['현대벤디스 모의면접에서 꼬리질문 받아 보기'],
        verdict: { level: 'pass', reasons: ['구조가 완성됐어요.'], levelUp: '배운 점을 직무와 잇기' },
      }),
      { focus: NEXT.hedge('n-s01') },
    ),

  // 4. 현대벤디스 꼬리를 무는 면접관. 82.3%의 분모를 묻고, 다시 답해서 나아졌다
  (c) => {
    const q3 = q('q3', VENDYS_PROBE_Q, 'experience', 90, '숫자를 어떻게 셌는지 아는지', ['데이터 기반 세일즈'], { followUp: { quote: '82.3%까지 올렸습니다', probe: 'result' } });
    return session({
      id: 'n-s04',
      createdAt: c.at,
      company: '현대벤디스',
      role: ROLE,
      postingText: c.vendys.posting,
      insight: c.vendys.research,
      goalId: c.vendys.id,
      style: 'deep',
      focus: NEXT.result('n-s02'),
      nextOne: NEXT.result('n-s04'),
      answers: [
        answer({
          q: Q.intro60,
          text: '안녕하세요 파트너를 숫자와 기준으로 관리해 온 나한이입니다. 페이히어에서 대형 가맹점 약 100곳을 맡아 업셀링 성공률을 12%에서 82.3%로 올렸고, 쿠팡이츠에서는 에이전시 15곳의 영업건을 검수해 입점까지 잇고 있습니다.',
          spm: 380,
          content: 80,
          fit: 78,
          summary: '맡은 범위와 숫자로 짧고 단단한 자기소개였어요.',
          strength: '경력마다 숫자를 붙였어요.',
          improve: '마지막에 현대벤디스에서 하고 싶은 일 한 줄을 붙여 보세요.',
          traits: [['데이터 기반 세일즈', 'strong']],
        }),
        answer({
          q: q('q2', '현대벤디스에 지원하신 이유는 무엇인가요?', 'motivation', 90, '회사와 직무를 고른 이유', ['끝까지 성약']),
          text: '저는 가맹점에 솔루션을 넣고 계속 쓰게 만드는 일을 해 봤습니다. 식권대장도 기업 고객이 도입한 뒤에 계속 쓰게 하는 게 중요한 서비스라고 생각해서 지원했습니다.',
          spm: 384,
          content: 72,
          fit: 74,
          summary: '내 경험과 회사가 이어졌어요.',
          strength: '도입 뒤까지 본다는 관점이 좋았어요.',
          improve: '"계속 쓰게 만드는 일" 뒤에 이탈 기준 2개 이야기를 한 줄 붙여 보세요.',
          traits: [['끝까지 성약', 'partial']],
        }),
        answer({
          q: q3,
          text: '음 그건 제가 제안한 건 중에 성사된 비율이었던 것 같습니다. 정확히는 다시 확인해 봐야 할 것 같습니다.',
          spm: 402,
          long: 1,
          content: 50,
          fit: 52,
          result: false,
          summary: '내가 말한 숫자를 어떻게 셌는지 바로 답하지 못했어요.',
          strength: '모른다고 꾸며 대지 않았어요.',
          improve: '분모와 분자, 기간을 한 문장으로 말할 수 있게 정리해 두세요.',
          concern: '서류에 쓴 숫자를 설명하지 못하면 숫자 전체가 의심받아요.',
          traits: [['데이터 기반 세일즈', 'missing']],
        }),
        answer({
          q: q3,
          text: '3개월 동안 제가 업셀링을 제안한 약 100건이 분모이고, 그중 실제로 도입이 성사된 건이 분자입니다. 업종별 패키지로 바꾸기 전 성공률은 12% 정도였고, 바꾼 뒤 82.3%였습니다. 성사된 건은 80건이 넘습니다.',
          spm: 372,
          content: 84,
          fit: 82,
          summary: '분모, 분자, 기간까지 한 번에 답했어요.',
          strength: '바꾸기 전과 뒤를 같은 기준으로 견줬어요.',
          improve: '이 숫자를 CRM 파이프라인으로 어떻게 볼지 한 줄 더해도 좋아요.',
          traits: [['데이터 기반 세일즈', 'strong']],
        }),
      ],
      summary: summary({
        overall: 72,
        headline: '숫자를 어떻게 셌는지 묻자 막혔고, 다시 답하기로 채웠어요.',
        fix: { n: 3, quote: '정확히는 다시 확인해 봐야 할 것 같습니다', problem: '서류에 쓴 숫자의 기준을 바로 말하지 못했어요.', rewrite: '3개월 동안 제안한 약 100건 중 도입이 성사된 비율이 82.3%입니다.', why: 'CRM 데이터로 영업하는 자리라 숫자를 어떻게 셌는지 꼭 물어요.' },
        priorities: ['서류 숫자마다 기준 한 줄', '지원 동기에 이탈 기준 붙이기', '말끝 단정하게'],
        nextOne: '마지막 문장을 결과로 끝내기',
        traits: [['데이터 기반 세일즈', 'strong'], ['끝까지 성약', 'partial']],
        delivery: '꼬리질문에서 말이 다시 빨라지고 "음"이 나왔어요.',
        plan: ['서류에 쓴 숫자 다섯 개의 기준 정리하기'],
        verdict: { level: 'borderline', reasons: ['다시 답한 3번은 좋았어요.', '첫 답에서 숫자 기준을 몰랐어요.'], levelUp: '숫자마다 센 기준 말하기' },
      }),
    });
  },

  // 5. 3분 면접. 쿠팡 SOP 이야기
  (c) =>
    daily(
      'n-s05',
      c.at,
      answer({
        q: q('daily', '기준이 자주 바뀌는 환경에서 일해 본 경험을 말해 주세요.', 'experience', 90, '내가 실제로 받을 질문에 미리 답해 보기'),
        text: '쿠팡이츠에서는 검수 기준과 프로모션이 거의 매주 바뀌었습니다. 조회와 반려 응대에는 정해진 SOP가 없어서, 문의 유형마다 조회 순서, 판단 기준, 예외, 후속 조치를 엑셀 탭 5개로 정리했습니다. 기준이 바뀔 때마다 고쳐 써서 같은 문의가 다시 와도 바로 같은 답을 줄 수 있었습니다.',
        spm: 376,
        content: 80,
        fit: 78,
        summary: '바뀌는 환경, 내가 만든 기준, 결과가 이어졌어요.',
        strength: '탭 5개라는 구체적인 모양이 들렸어요.',
        improve: '이 SOP를 팀이 같이 썼는지 한 문장 더해 보세요.',
        traits: [['변화 적응', 'strong']],
      }),
      summary({
        overall: 79,
        headline: '바뀌는 기준을 내가 붙잡은 방법이 잘 들렸어요.',
        fix: { n: 1, quote: '바로 같은 답을 줄 수 있었습니다', problem: '나 혼자 좋아진 걸로 끝났어요.', rewrite: '이 기준을 팀이 같이 보게 해서 누가 받아도 같은 답이 나갔습니다.', why: '현대벤디스는 유관부서와 함께 일하는 자리라 나눈 결과를 봐요.' },
        priorities: ['팀과 나눈 결과', '말속도 유지', '첫 문장에 결론'],
        nextOne: '마지막 문장을 결과로 끝내기',
        delivery: '말속도가 편한 쪽으로 내려왔어요.',
        plan: ['면접 전날 30분 연습'],
        verdict: { level: 'pass', reasons: ['상황과 행동이 분명했어요.'], levelUp: '팀 결과까지' },
      }),
      { focus: NEXT.result('n-s04') },
    ),

  // 6. 현대벤디스 무표정 면접관. 파이프라인 질문에서 쿠팡 흐름을 꺼냈다
  (c) =>
    session({
      id: 'n-s06',
      createdAt: c.at,
      company: '현대벤디스',
      role: ROLE,
      postingText: c.vendys.posting,
      insight: c.vendys.research,
      goalId: c.vendys.id,
      style: 'poker',
      focus: NEXT.result('n-s04'),
      nextOne: NEXT.hedge('n-s06'),
      answers: [
        answer({
          q: q('q1', '파이프라인에서 멈춘 건을 끝까지 끌고 간 경험을 말해 주세요.', 'experience', 90, '파이프라인 관리로 성약까지 가는지', ['끝까지 성약']),
          text: '쿠팡이츠에서 에이전시 15곳이 가져온 영업건을 검수해 등록하고 온보딩으로 넘깁니다. 장기 미라이브나 반려된 건은 그냥 두지 않고 이유를 확인해서 협력사가 할 일과 내부에서 할 일을 나눠 안내했습니다. 멈춘 건도 입점까지 잇는 게 제 역할이었습니다.',
          spm: 374,
          content: 78,
          fit: 82,
          summary: '파이프라인의 단계와 멈춘 건을 다루는 방법이 보였어요.',
          strength: '할 일을 협력사와 내부로 나눴다는 판단이 좋았어요.',
          improve: '멈췄다가 입점까지 간 건 하나를 예로 들어 보세요.',
          traits: [['끝까지 성약', 'strong']],
        }),
        answer({
          q: q('q2', 'CRM 데이터로 영업 우선순위를 정해 본 적 있나요?', 'experience', 90, '데이터로 우선순위를 정하는지', ['데이터 기반 세일즈']),
          text: '페이히어에서 대형 가맹점 약 100곳을 맡았을 때, 3일 이상 결제가 없거나 전주 같은 요일보다 매출이 30% 넘게 줄면 위험 신호로 정했습니다. 신호가 뜬 곳부터 연락해서 타사 제품과 함께 쓰던 매장의 이탈을 막았습니다.',
          spm: 370,
          content: 80,
          fit: 82,
          summary: '기준 두 개와 행동, 결과가 짧게 들어갔어요.',
          strength: '전주 같은 요일과 견준 이유까지 설계가 보였어요.',
          improve: '이 기준을 현대벤디스 고객사에 어떻게 쓸지 한 줄 붙여 보세요.',
          traits: [['데이터 기반 세일즈', 'strong']],
        }),
        answer({
          q: q('q3', '입사하면 첫 석 달 동안 무엇을 하고 싶나요?', 'motivation', 60, '입사 후 계획'),
          text: '먼저 도입한 고객사 중에 사용량이 줄어드는 곳을 찾는 기준을 만들어 보고 싶은 것 같습니다. 페이히어 때처럼 숫자가 꺾이기 전에 먼저 연락하겠습니다.',
          spm: 380,
          content: 74,
          fit: 76,
          summary: '내 경험을 입사 후 계획으로 이었어요.',
          strength: '이탈 기준 경험을 고객사 관리에 옮겼어요.',
          improve: '"보고 싶은 것 같습니다"를 "만들겠습니다"로 바꿔 보세요.',
          traits: [['끝까지 성약', 'partial']],
          awkward: [['만들어 보고 싶은 것 같습니다', '만들겠습니다', '계획은 단정하게 말해야 의지가 들려요.']],
        }),
      ],
      summary: summary({
        overall: 78,
        headline: '파이프라인과 데이터 질문 모두 내 경험으로 답했어요.',
        fix: { n: 3, quote: '만들어 보고 싶은 것 같습니다', problem: '입사 후 계획의 말끝이 흐려졌어요.', rewrite: '도입 고객사 중 사용량이 줄어드는 곳을 찾는 기준부터 만들겠습니다.', why: '계획은 단정할수록 이미 생각해 둔 사람으로 들려요.' },
        priorities: ['계획은 단정하게', '멈춘 건 예시 하나', '말속도 유지'],
        nextOne: '"~했습니다"로 끝맺기',
        traits: [['데이터 기반 세일즈', 'strong'], ['끝까지 성약', 'strong']],
        delivery: '무표정한 면접관 앞에서도 말속도가 흔들리지 않았어요.',
        plan: ['면접 전날 30분 연습에서 82.3% 질문 한 번 더'],
        verdict: { level: 'pass', reasons: ['JD의 파이프라인과 CRM 요건에 경험으로 답했어요.'], levelUp: '입사 후 계획을 단정하게' },
      }),
    }),

  // 7. 오늘의 3분 면접. 단점 질문
  (c) =>
    daily(
      'n-s07',
      c.at,
      answer({
        q: q('daily', '본인의 단점과 고치려고 한 노력을 말해 주세요.', 'experience', 90, '내가 실제로 받을 질문에 미리 답해 보기'),
        text: '효율을 좋아해서 여러 일을 한꺼번에 벌이다가 마무리가 덜 된 적이 있습니다. 그래서 지금은 시작하기 전에 우선순위부터 정합니다. 쿠팡이츠에서는 하루 업무를 시작할 때 오늘 마감인 반려 건부터 처리하고 자동화 시트 같은 일은 그다음에 합니다.',
        spm: 372,
        content: 78,
        fit: 74,
        summary: '단점과 고친 습관, 지금의 예가 이어졌어요.',
        strength: '지금 하루를 어떻게 시작하는지 구체적이었어요.',
        improve: '우선순위를 정한 뒤 달라진 점을 한 문장 더해 보세요.',
        traits: [['우선순위', 'strong']],
      }),
      summary({
        overall: 77,
        headline: '단점을 숨기지 않고 고친 습관까지 말했어요.',
        fix: { n: 1, quote: '자동화 시트 같은 일은 그다음에 합니다', problem: '고친 뒤 무엇이 나아졌는지 빠졌어요.', rewrite: '그래서 하루 마감 건을 먼저 끝내고 남는 시간에 개선 일을 합니다.', why: '단점 질문도 결과로 끝나야 고친 사람으로 들려요.' },
        priorities: ['고친 뒤 결과', '말속도 유지', '첫 문장에 결론'],
        nextOne: '마지막 문장을 결과로 끝내기',
        delivery: '"~것 같습니다"가 한 번도 나오지 않았어요.',
        plan: ['면접 전날 30분 연습'],
        verdict: { level: 'pass', reasons: ['단점과 고친 방법이 분명했어요.'], levelUp: '고친 뒤 결과까지' },
      }),
      { focus: NEXT.hedge('n-s06') },
    ),
];
