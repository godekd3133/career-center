import { useState } from 'react';
import { Mic, RotateCcw, Languages } from 'lucide-react';
import { digestProfile, ENGLISH_INTRO, type EnglishIntroKind, type Goal } from '@cc/core';
import { api } from '../lib/api.ts';
import { useSettings } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { useBusy } from '../lib/useBusy.ts';
import { InlineWaiting } from './Waiting.tsx';

type Draft = { kind: EnglishIntroKind; text: string; keywords: string[]; unsure: string[]; tooLong: boolean };

/**
 * 영어 자기소개 30초, 1분. 한국어 자기소개 버전과 경험 카드로 초안을 만들고, 사용자가 읽고 고친 뒤 저장한다.
 * 외워 말하지 않도록 저장한 뒤에는 키워드를 먼저 보여 주고 전체 문장은 접어 둔다.
 */
export function EnglishIntro({ goal, update, onPractice }: { goal: Goal; update: (patch: Partial<Goal>) => void; onPractice: (kind: EnglishIntroKind) => void }) {
  const [settings] = useSettings();
  const j = useJourney();
  const { busy, error, run, cancel } = useBusy();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [making, setMaking] = useState<EnglishIntroKind | null>(null);
  const saved = goal.englishAnswers ?? {};

  const make = (kind: EnglishIntroKind) => {
    setMaking(kind);
    setDraft(null);
    return run(async (signal) => {
      const k = ENGLISH_INTRO[kind];
      const korean = goal.answers?.[k.koreanKind]?.text ?? goal.answers?.intro60?.text ?? goal.answers?.intro30?.text ?? '';
      const r = await api.answerVersionEn({ provider: settings.provider, company: goal.company, role: goal.role, seconds: k.seconds, question: k.question, koreanVersion: korean, profileDigest: digestProfile(j.profile) }, signal);
      if (signal.aborted) return;
      setDraft({ kind, text: r.text, keywords: r.keywords, unsure: r.unsure, tooLong: r.tooLong });
    });
  };

  const save = () => {
    if (!draft) return;
    update({ englishAnswers: { ...saved, [draft.kind]: { text: draft.text.trim(), keywords: draft.keywords, updatedAt: new Date().toISOString() } } });
    setDraft(null);
  };

  const hasKorean = !!(goal.answers?.intro30 || goal.answers?.intro60);
  return (
    <div className="en-intro">
      <h3>영어 자기소개</h3>
      <p className="muted small">
        {hasKorean ? '위 한국어 자기소개와 경험 카드로 영어 초안을 만들어요.' : '경험 카드로 영어 초안을 만들어요. 한국어 자기소개를 먼저 만들면 더 잘 맞아요.'} 읽어 보고 사실과 다른 곳은 고친 뒤 저장해 주세요.
      </p>
      {error && <div className="alert">{error}</div>}
      <div className="versions">
        {(Object.keys(ENGLISH_INTRO) as EnglishIntroKind[]).map((kind) => {
          const a = saved[kind];
          const mine = draft?.kind === kind ? draft : null;
          return (
            <div key={kind} className="version">
              <div className="row spread">
                <strong>{ENGLISH_INTRO[kind].label}</strong>
                {a && !mine && !(busy && making === kind) && (
                  <button className="link-btn small" disabled={busy} onClick={() => make(kind)}>
                    <RotateCcw size={13} /> 다시 만들기
                  </button>
                )}
              </div>
              {busy && making === kind && <InlineWaiting text="내 자기소개를 영어로 옮기고 있어요. 1분쯤 걸려요." onCancel={() => cancel()} />}
              {mine ? (
                <div className="en-draft">
                  <span className="opt-label">초안이에요. 확인하고 저장해 주세요</span>
                  <textarea rows={6} value={mine.text} onChange={(e) => setDraft({ ...mine, text: e.target.value })} aria-label={`${ENGLISH_INTRO[kind].label} 초안`} lang="en" />
                  {mine.unsure.length > 0 && <p className="small warn-text">내 자기소개와 경험 카드에 없는 숫자가 있어요: {mine.unsure.join(', ')}. 맞는 숫자인지 확인해 주세요.</p>}
                  {mine.tooLong && <p className="small muted">{ENGLISH_INTRO[kind].seconds}초 안에 말하기엔 조금 길어요. 한 문장쯤 줄여 보세요.</p>}
                  <div className="chips">
                    {mine.keywords.map((k) => (
                      <span key={k} className="chip static" lang="en">
                        {k}
                      </span>
                    ))}
                  </div>
                  <div className="row">
                    <button className="btn btn--primary btn--sm" disabled={!mine.text.trim()} onClick={save}>
                      이대로 저장하기
                    </button>
                    <button className="btn btn--ghost btn--sm" onClick={() => setDraft(null)}>
                      저장하지 않기
                    </button>
                  </div>
                </div>
              ) : a ? (
                <>
                  <p className="small muted">외우지 말고 키워드만 떠올리며 말해 보세요.</p>
                  <div className="chips">
                    {a.keywords.map((k) => (
                      <span key={k} className="chip static" lang="en">
                        {k}
                      </span>
                    ))}
                  </div>
                  <details>
                    <summary>전체 문장 보기</summary>
                    <p className="improved" lang="en">
                      {a.text}
                    </p>
                  </details>
                  <button className="btn btn--primary btn--sm" onClick={() => onPractice(kind)}>
                    <Mic size={15} /> 영어로 {ENGLISH_INTRO[kind].seconds}초 말해 보기
                  </button>
                </>
              ) : busy && making === kind ? null : (
                <button className="btn btn--sm" disabled={busy} onClick={() => make(kind)}>
                  <Languages size={15} /> 영어 초안 만들기
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
