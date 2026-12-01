import { useEffect, useMemo, useState } from 'react';
import { goalLetterText, habitBook, type Goal, type HabitBook, type Morph, type Profile } from '@cc/core';
import { useJourney } from './journey.ts';
import { kv } from './kv.ts';
import { analyzeMorphs } from './voice.ts';

/**
 * 내 말버릇 화면이 쓰는 데이터. 계산은 모두 @cc/core의 habitBook이 한다.
 * - 말 쪽: 저장된 면접 기록(연습 탭 기록 포함)
 * - 글 쪽: 목표마다 낸 자소서와 예전 자소서. 서버에 형태소 분석기가 있으면 자소서 글을 한 번 나눠 기기에 두고 다시 쓴다
 *   (글이 바뀌면 다시 나눈다). 기다리는 동안은 글자로 센 값을 먼저 보여 준다
 * 서버로 보내는 것은 자소서 글뿐이고, 이미 있는 /api/speech/morphs를 그대로 쓴다
 */

/** 자소서 형태소를 둘 곳. 동기화와 백업에는 넣지 않고, 모두 삭제하면 함께 지워진다 (cc.로 시작) */
const MORPH_KEY = 'cc.habitMorphs.v1';
/** 형태소 분석기가 한 번에 받는 글 길이 (서버 /api/speech/morphs와 같다) */
const MORPH_MAX_CHARS = 20000;

/** 목표 자소서와 예전 자소서. 같은 글은 한 번만 */
export function lettersOf(goals: Goal[], profile: Profile): { text: string; label: string }[] {
  const all = [
    ...goals.map((g) => ({ text: goalLetterText(g), label: `${g.company} 자소서` })),
    ...(profile.pastLetters ?? []).map((l) => ({ text: l.text, label: `${l.company} 자소서` })),
  ];
  const seen = new Set<string>();
  return all.filter((l) => {
    const key = l.text.trim();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** 글이 바뀌었는지 알아볼 짧은 지문 */
function fingerprint(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return `${(h >>> 0).toString(36)}:${text.length}`;
}

function cachedMorphs(text: string): Morph[] | undefined {
  try {
    const saved = JSON.parse(kv.getItem(MORPH_KEY) || 'null') as { id: string; morphs: Morph[] } | null;
    return saved?.id === fingerprint(text) && Array.isArray(saved.morphs) ? saved.morphs : undefined;
  } catch {
    return undefined;
  }
}

function saveMorphs(text: string, morphs: Morph[]) {
  try {
    kv.setItem(MORPH_KEY, JSON.stringify({ id: fingerprint(text), morphs }));
  } catch {
    // 저장 공간이 모자라면 다음에 다시 나눈다
  }
}

export function useHabitBook(): { book: HabitBook; loadingLetters: boolean; journey: ReturnType<typeof useJourney> } {
  const journey = useJourney();
  const { goals, profile, sessions } = journey;
  const letters = useMemo(() => lettersOf(goals, profile), [goals, profile]);
  const joined = useMemo(() => letters.map((l) => l.text.trim()).join('\n\n'), [letters]);
  const [morphs, setMorphs] = useState<Morph[] | undefined>(() => cachedMorphs(joined));
  const [loadingLetters, setLoading] = useState(false);

  useEffect(() => {
    let alive = true;
    const cached = cachedMorphs(joined);
    setMorphs(cached);
    // 앞서 글이 바뀌어 끊긴 요청이 있었어도 기다림 표시를 남기지 않는다
    setLoading(false);
    if (cached || !joined || joined.length > MORPH_MAX_CHARS) return;
    setLoading(true);
    // 서버에 형태소 분석기가 없으면 null이 온다. 그때는 글자로 센 값을 그대로 둔다
    void analyzeMorphs(joined)
      .then((m) => {
        if (!alive || !m?.length) return;
        saveMorphs(joined, m);
        setMorphs(m);
      })
      .catch(() => undefined)
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [joined]);

  const book = useMemo(() => habitBook({ sessions, letters, letterMorphs: morphs }), [sessions, letters, morphs]);
  return { book, loadingLetters, journey };
}
