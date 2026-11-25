import { companyName, withJosa } from './jobs.ts';

/**
 * 알림 문구. 같은 알림이 매번 똑같이 오면 금방 무시하게 돼서, 상황마다 몇 가지 말 중 하나를 고른다.
 * 고르는 기준은 알림 id라서 다시 예약해도 같은 알림은 같은 말로 온다 (예약을 맞출 때마다 문구가 바뀌지 않게).
 */

export interface NotifyCopy {
  title: string;
  body: string;
}

/** 문자열로 정하는 고르기. 같은 seed면 늘 같은 것을 고른다 */
export function pickBy<T>(list: readonly T[], seed: string): T {
  let h = 7;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) | 0;
  return list[Math.abs(h) % list.length];
}

type Line = (co: string) => NotifyCopy;

const DOC3: Line[] = [
  (co) => ({ title: `${co} 서류 마감 3일 전`, body: '자격요건에 맞춰 자소서를 한 번 더 다듬어 봐요.' }),
  (co) => ({ title: `${co} 서류, 사흘 남았어요`, body: '공고를 다시 읽고 빠진 경험이 없는지 볼까요?' }),
  (co) => ({ title: `${co} 마감까지 3일`, body: '오늘 초안을 끝내 두면 남은 이틀은 다듬기만 하면 돼요.' }),
];
const DOC1: Line[] = [
  (co) => ({ title: `내일 ${co} 서류 마감이에요`, body: '오늘 밤에 미리 제출해 두면 마음이 편해요.' }),
  (co) => ({ title: `${co} 서류, 내일까지예요`, body: '마감 날엔 사이트가 느려지기도 해요. 오늘 내 보는 건 어때요?' }),
  (co) => ({ title: `${co} 마감 하루 전`, body: '맞춤법이랑 글자 수만 한 번 더 확인해요.' }),
];
const DOC0: Line[] = [
  (co) => ({ title: `오늘 ${co} 서류 마감`, body: '마감 시각 전에 제출하고, 냈다면 앱에 표시해 주세요.' }),
  (co) => ({ title: `${co} 서류 마감 날이에요`, body: '제출 버튼까지 눌렀는지 한 번만 확인해요.' }),
  (co) => ({ title: `오늘이 ${co} 마감이에요`, body: '여기까지 온 것만으로도 잘했어요. 제출하고 표시해 두세요.' }),
];
const EVE: Line[] = [
  (co) => ({ title: `내일 ${co} 면접이에요`, body: '핵심 카드 한 장만 보고 푹 자요.' }),
  (co) => ({ title: `${co} 면접, 드디어 내일이에요`, body: '오늘은 새로 외우기보다 자기소개만 한 번 소리 내어 해요.' }),
  (co) => ({ title: `내일은 ${co} 면접 날`, body: '역질문 하나 골라 두고 일찍 쉬어요. 햄스터도 응원할게요.' }),
];
// 면접 날, 가는 길에 이어폰으로 하는 10분 연습으로 이어 준다 (#/morning/<id>)
const WARM: Line[] = [
  (co) => ({ title: `오늘 ${co} 면접, 가는 길에 10분만`, body: '이어폰을 끼고 질문 세 개에 답해 봐요. 그동안 준비한 것도 다시 들려 드려요.' }),
  (co) => ({ title: `${co} 면접 가는 길이죠?`, body: '화면은 안 봐도 돼요. 질문 세 개만 소리 내 답하면 목이 풀려요.' }),
  (co) => ({ title: `${co} 면접 전에 10분`, body: '어젯밤 답과 견줘 한 줄씩 알려 드릴게요. 이어폰만 준비해요.' }),
];
// 면접 날 저녁, 결과가 나오기 전에 가볍게. 받은 질문만 적으면 되는 일로 말한다
const DEBRIEF: Line[] = [
  (co) => ({ title: `${co} 면접, 수고 많았어요`, body: '결과 나오기 전에 받은 질문만 적어 둘까요? 1분이면 돼요.' }),
  (co) => ({ title: `${co} 면접 보고 오는 길이죠?`, body: '기억날 때 받은 질문만 몇 줄 적어 둬요. 나머지는 나중에 해도 돼요.' }),
  (co) => ({ title: `오늘 ${co} 면접 끝났어요`, body: '받은 질문을 적어 두면 다음 면접 때 내 기출이 돼요. 질문만 적으면 끝이에요.' }),
];

/** 서류 마감 알림. daysLeft는 3, 1, 0 */
export function deadlineCopy(company: string, daysLeft: 0 | 1 | 3, seed: string): NotifyCopy {
  return pickBy(daysLeft === 3 ? DOC3 : daysLeft === 1 ? DOC1 : DOC0, seed)(company);
}

export function interviewCopy(company: string, when: 'eve' | 'warm' | 'debrief', seed: string): NotifyCopy {
  return pickBy(when === 'eve' ? EVE : when === 'warm' ? WARM : DEBRIEF, seed)(company);
}

/** 인적성, 과제 같은 다른 전형 */
export function eventCopy(company: string, name: string, test: boolean, when: 'eve' | 'warm', seed: string): NotifyCopy {
  const lines: NotifyCopy[] =
    when === 'eve'
      ? test
        ? [
            { title: `내일 ${company} ${name}`, body: '문제 유형만 한 번 훑고 일찍 자요.' },
            { title: `${company} ${name}, 내일이에요`, body: '시간 재고 몇 문제만 풀어 보면 감이 와요.' },
          ]
        : [
            { title: `내일 ${company} ${name}`, body: '핵심 카드 한 장만 보고 푹 자요.' },
            { title: `${company} ${name}, 내일이에요`, body: '준비한 이야기 하나만 떠올려 보고 쉬어요.' },
          ]
      : test
        ? [
            { title: `${company} ${name} 곧 시작해요`, body: '조용한 곳에서 기기와 신분증을 확인해요.' },
            { title: `${company} ${name} 곧이에요`, body: '충전기랑 인터넷부터 확인하고 물 한 잔 마셔요.' },
          ]
        : [
            { title: `${company} ${name} 곧 시작해요`, body: '자기소개부터 소리 내어 한 번 해 봐요.' },
            { title: `${company} ${name} 곧이에요`, body: '심호흡 한 번 하고, 첫 문장만 떠올려 봐요.' },
          ];
  return pickBy(lines, seed);
}

/** 매일 연습 알림. 요일마다 다른 말 (0 = 일요일) */
export const DAILY_COPY: readonly NotifyCopy[] = [
  { title: '일요일엔 가볍게 한 문제', body: '이번 주에 아쉬웠던 질문 하나만 다시 답해 봐요.' },
  { title: '오늘의 3분 면접', body: '딱 한 문제만 답해 봐요. 햄스터가 기다리고 있어요.' },
  { title: '3분이면 충분해요', body: '오늘 질문 하나 골라 뒀어요. 지금 답해 볼까요?' },
  { title: '햄스터가 질문을 들고 왔어요', body: '짧게 답해도 괜찮아요. 말해 보는 게 먼저예요.' },
  { title: '오늘도 한 문제 어때요?', body: '매일 조금씩 답하면 면접 날 말이 술술 나와요.' },
  { title: '금요일 3분 면접', body: '한 주 마무리로 자기소개 한 번 해 봐요.' },
  { title: '주말에도 3분만', body: '편한 자세로 한 문제만 답해 봐요.' },
];

export function dailyCopy(day: Date): NotifyCopy {
  return DAILY_COPY[day.getDay()];
}

interface JobLike {
  company: string;
  role: string;
}

/** 새 공고 알림 (서버 웹 푸시와 앱 알림이 같이 쓴다) */
export function newJobsCopy(jobs: JobLike[], seed: string): NotifyCopy {
  const top = jobs[0];
  const co = companyName(top.company);
  const n = jobs.length;
  const lines: NotifyCopy[] =
    n === 1
      ? [
          { title: '나와 맞는 새 공고가 올라왔어요', body: `${co}, ${top.role}` },
          { title: `${co}에서 공고가 올라왔어요`, body: `${top.role}. 나와 잘 맞아 보여요.` },
          { title: `${co} ${top.role}`, body: '방금 올라온 공고예요. 먼저 확인해 볼까요?' },
        ]
      : [
          { title: `나와 맞는 새 공고 ${n}개가 올라왔어요`, body: `${co}, ${top.role} 외 ${n - 1}개` },
          { title: `새 공고 ${n}개를 골라 뒀어요`, body: `가장 잘 맞는 건 ${co} ${withJosa(top.role, '이에요', '예요')}.` },
          { title: `${co} 포함 새 공고 ${n}개`, body: '마감 전에 한 번 훑어볼까요?' },
        ];
  return pickBy(lines, seed);
}

/** 아침 추천 공고 알림. jobs는 추천 순서대로, isNew는 새로 올라온 공고 */
export function jobDigestCopy(jobs: (JobLike & { isNew?: boolean })[], seed: string): NotifyCopy | null {
  const fresh = jobs.filter((j) => j.isNew);
  if (!fresh.length) return null;
  const top = fresh[0];
  const co = companyName(top.company);
  const n = fresh.length;
  const more = n > 1 ? ` 외 ${n - 1}개` : '';
  return pickBy(
    [
      { title: '오늘의 추천 공고', body: more ? `${co} ${top.role}${more}가 새로 올라왔어요.` : `${co} ${withJosa(top.role, '이', '가')} 새로 올라왔어요.` },
      { title: '좋은 아침이에요', body: `${co}에서 나와 맞는 공고가 올라왔어요. ${top.role}${more}` },
      { title: `오늘 볼 공고 ${n}개`, body: `제일 잘 맞는 건 ${co} ${withJosa(top.role, '이에요', '예요')}.` },
      { title: `${co} 공고 봤어요?`, body: `${top.role}. 마감 전에 한 번 확인해 봐요.` },
    ],
    seed,
  );
}
