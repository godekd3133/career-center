import type { Experience } from './types.ts';

/**
 * 포트폴리오 README의 "내가 맡은 부분" 뼈대: 경험 카드에 적힌 것만으로 짧고 건조한 마크다운을 만든다.
 * - 맡은 부분(예: 전투 시스템, UI)마다 한 일 두세 줄 자리를 두고, 카드에 없는 건 "(채울 것)"으로 비워 둔다
 * - 자소서 말투("팀워크를 발휘하여")는 빼고, 문장 끝은 "~함" 꼴로 줄인다. 새 사실은 더하지 않는다
 */

export const README_FILL = '(채울 것)';

/** 자소서에서 흔한, README에는 맞지 않는 꾸밈 말 */
const LETTER_FLUFF =
  /\s*(?:팀워크를\s*발휘하여|책임감을\s*가지고|열정(?:을\s*가지고|적으로)|적극적으로|주도적으로|성공적으로|원활하게|최선을\s*다해|끈기\s*있게|이를\s*통해[^.]*?(?:배웠|깨달았|느꼈)[^.]*)\s*/g;

/** "~했습니다", "~했어요", "~하였다" 같은 끝을 README 말투("~함")로 */
export function dryLine(sentence: string): string {
  let s = sentence.replace(LETTER_FLUFF, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/[.。!]+$/, '');
  s = s
    .replace(/(?:하였|했)(?:습니다|어요|다|음)$/, '함')
    .replace(/(?:되었|됐)(?:습니다|어요|다)$/, '됨')
    .replace(/(?:만들었)(?:습니다|어요|다)$/, '만듦')
    .replace(/(?:줄였)(?:습니다|어요|다)$/, '줄임')
    .replace(/(?:늘렸)(?:습니다|어요|다)$/, '늘림')
    .replace(/(?:맡았)(?:습니다|어요|다)$/, '맡음')
    .replace(/(?:입니다|이에요|예요)$/, '');
  // 그 밖의 지난 일("바꿨습니다", "옮겼어요")은 "바꿨음"처럼 끝만 줄인다
  const m = s.match(/([가-힣])(?:습니다|어요|다)$/);
  if (m && hasSsangSiot(m[1])) s = s.slice(0, s.length - m[0].length + 1) + '음';
  return s.trim();
}

/** 받침이 ㅆ인 글자인지 ("했", "꿨") */
function hasSsangSiot(ch: string): boolean {
  const code = ch.charCodeAt(0) - 0xac00;
  return code >= 0 && code < 11172 && code % 28 === 20;
}

/** 글을 문장으로 나눈다 (마침표, 줄바꿈, 목록 기호) */
export function readmeSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?。])\s+|\n+|(?:^|\s)[-•*]\s+/)
    .map((s) => s.trim())
    .filter((s) => (s.match(/[가-힣A-Za-z0-9]/g) ?? []).length >= 4);
}

/**
 * 경험 카드 하나로 README "내가 맡은 부분" 마크다운을 만든다.
 * parts: 사용자가 적은 맡은 부분 이름 ("전투 시스템, UI"). 비었으면 예시 이름을 괄호 빈칸으로 둔다.
 * 카드의 "한 일"은 부분이 하나면 그 아래에, 여러 개면 첫 부분 아래에 두고 나눠 옮기라는 주석을 단다
 */
export function readmeSkeleton(card: Pick<Experience, 'title' | 'org' | 'period' | 'role' | 'action' | 'result' | 'skills' | 'evidenceUrl'>, parts: string[] = []): string {
  const names = parts.map((p) => p.trim()).filter(Boolean).slice(0, 5);
  const did = readmeSentences(card.action ?? '').map(dryLine).filter(Boolean).slice(0, 6);
  const results = readmeSentences(card.result ?? '').map(dryLine).filter(Boolean).slice(0, 3);
  const meta = [card.org?.trim(), card.period?.trim()].filter(Boolean).join(', ');
  const out: string[] = ['## 내가 맡은 부분', ''];
  out.push(`- 프로젝트: ${card.title.trim() || README_FILL}${meta ? ` (${meta})` : ''}`);
  out.push(`- 역할: ${card.role?.trim() || README_FILL}`);
  out.push(`- 기술: ${card.skills?.length ? card.skills.join(', ') : README_FILL}`);
  if (card.evidenceUrl?.trim()) out.push(`- 결과물: ${card.evidenceUrl.trim()}`);
  out.push('');
  const heads = names.length ? names : ['(맡은 부분 1, 예: 전투 시스템)', '(맡은 부분 2, 예: UI)'];
  heads.forEach((h, i) => {
    out.push(`### ${h}`, '');
    if (i === 0 && did.length) {
      if (heads.length > 1) out.push('<!-- 경험 카드에 적은 한 일이에요. 맡은 부분마다 나눠 옮기세요 -->');
      for (const d of did) out.push(`- ${d}`);
      if (did.length < 2) out.push(`- ${README_FILL}`);
    } else {
      out.push(`- ${README_FILL}`, `- ${README_FILL}`);
    }
    out.push('');
  });
  out.push('### 결과', '');
  if (results.length) for (const r of results) out.push(`- ${r}`);
  else out.push(`- ${README_FILL}`);
  out.push('', '### 다시 한다면', '', `- ${README_FILL}`, '');
  return out.join('\n');
}

/** 맡은 부분 입력 ("전투 시스템, UI")을 나눈다 */
export function splitReadmeParts(text: string): string[] {
  return text
    .split(/[,，、/\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}
