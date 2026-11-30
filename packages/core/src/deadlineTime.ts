/**
 * 공고 마감 시각 읽기. jobs.ts(dday)와 savedDeadline.ts가 함께 쓰라고 따로 둔다 (서로 import하면 순환이 생긴다).
 */

// ───────── 마감 시각 읽기 ─────────

// 마감을 말하는 줄. "까지"는 날짜나 시각 바로 뒤에 붙은 것만 본다
const DUE_KEY = /마감|접수\s*(기간|기한|일시|일정)|원서\s*접수|지원\s*(기간|기한|마감)|모집\s*(기간|마감)|제출\s*(기간|기한|마감)|채용\s*기간|(\d|시|분)\s*까지/;
// 일하는 시간이나 다른 전형 일정을 말하는 줄은 마감 시각이 아니다
const NOT_DUE = /근무|업무\s*시간|출근|퇴근|휴게|교대|주간|야간|면접|발표|교육|설명회|운영\s*시간|상담\s*시간|점심/;
const TIME = /(오전|오후|낮|저녁|밤|새벽|AM|PM)?\s*(\d{1,2})\s*(?::\s*(\d{2})|시(?!간)\s*(?:(\d{1,2})\s*분|(반))?)\s*(AM|PM)?/gi;

/** 한 줄에서 마지막 시각을 'HH:MM'으로 ("10.13 09:00 ~ 10.24 18:00"이면 끝 시각). 없으면 null */
function lastTime(line: string): string | null {
  let out: string | null = null;
  for (const m of line.matchAll(TIME)) {
    const ampm = (m[1] ?? m[6] ?? '').toUpperCase();
    let h = Number(m[2]);
    const min = m[3] ? Number(m[3]) : m[4] ? Number(m[4]) : m[5] ? 30 : 0;
    // 날짜 "2026.10.24" 같은 숫자가 시로 읽히지 않게, 콜론이나 "시"가 붙은 것만 TIME이 잡는다
    if (h > 24 || min > 59) continue;
    if (/오후|저녁|밤|PM/.test(ampm) && h < 12) h += 12;
    if (/오전|AM|새벽/.test(ampm) && h === 12) h = 0;
    out = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  }
  if (!out) return null;
  // 밤 12시(24:00, 00:00, 23:59)는 하루 끝으로 본다
  return out === '24:00' || out === '00:00' ? '23:59' : out;
}

/**
 * 공고 원문에서 마감 시각을 읽는다: "접수기간 : 10.13 ~ 10.24(금) 18:00", "마감 오후 6시", "10월 24일 15시까지".
 * 근무 시간("09:00 ~ 18:00")처럼 마감이 아닌 시각은 버린다. 찾지 못하면 null.
 */
export function deadlineTime(text: string | null | undefined): string | null {
  const lines = (text ?? '').replace(/\r/g, '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!DUE_KEY.test(line) || (NOT_DUE.test(line) && !/마감/.test(line))) continue;
    const t = lastTime(line);
    if (t) return t;
    // "[접수기간]"처럼 머리말만 있는 줄이면 바로 다음 줄을 본다
    const next = lines[i + 1] ?? '';
    if (line.trim().length <= 16 && !NOT_DUE.test(next)) {
      const n = lastTime(next);
      if (n) return n;
    }
  }
  return null;
}

/** 공고의 마감 시각: 공고 서버가 읽어 둔 값, 마감일에 붙은 시각, 원문 순서로. 모르면 null */
export function deadlineTimeOf(job: { deadline: string | null; postingText?: string; deadlineTime?: string | null }): string | null {
  if (job.deadlineTime) return job.deadlineTime;
  const iso = job.deadline?.match(/^\d{4}-\d{2}-\d{2}[T ](\d{2}):(\d{2})/);
  if (iso && job.deadline) {
    const d = new Date(job.deadline);
    const t = Number.isNaN(d.getTime()) ? `${iso[1]}:${iso[2]}` : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    if (t !== '00:00' && t !== '23:59') return t;
  }
  return deadlineTime(job.postingText);
}
