import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Mic, PencilLine, X } from 'lucide-react';
import {
  GAP_ANSWER_RANGE,
  GAP_LENGTH_COPY,
  gapLengthVerdict,
  gapSessionQuestions,
  gapSituationReady,
  GENERIC_INSIGHT,
  speakSeconds,
  toughDigest,
  type GapAnswer,
  type GapSituation,
  type Goal,
  type InterviewTarget,
} from '@cc/core';
import { api } from '../lib/api.ts';
import { saveSession, uid, useSettings } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { go } from '../lib/router.ts';
import { useBusy } from '../lib/useBusy.ts';
import { InlineWaiting } from './Waiting.tsx';
import { AiPrivacyNote } from './AiPrivacyNote.tsx';
import '../gapAnswer.css';

/** 내 상황과 같이 만든 답. 이 기기에만 둔다 (목표마다, 연습 탭은 하나) */
const STORE_KEY = 'cc.gapAnswer.v1';
type Saved = { situation: GapSituation; result: GapAnswer | null; mine: string };
const EMPTY: Saved = { situation: { did: '', prepared: '', ready: '' }, result: null, mine: '' };
function readSaved(slot: string): Saved {
  try {
    return (JSON.parse(localStorage.getItem(STORE_KEY) || '{}') as Record<string, Saved>)[slot] ?? EMPTY;
  } catch {
    return EMPTY;
  }
}
function writeSaved(slot: string, value: Saved) {
  try {
    const all = JSON.parse(localStorage.getItem(STORE_KEY) || '{}') as Record<string, Saved>;
    localStorage.setItem(STORE_KEY, JSON.stringify({ ...all, [slot]: value }));
  } catch {
    // 저장하지 못해도 이번 화면에서는 그대로 쓴다
  }
}

/**
 * 공백기 첫 질문 30초와 이어지는 질문.
 * 내 상황을 짧게 묻고 → 거짓말 없이 할 수 있는 30초 답을 같이 만들고(내 말로 고치기, 길이 재기) → 그 답과 되물음 2~3개를 모의면접으로 소리 내어 연습한다.
 */
export function GapAnswerCard({
  question = '',
  gapLine = '',
  goal,
  company = '',
  role = '',
  postingText = '',
  makeTarget,
  onClose,
}: {
  question?: string;
  gapLine?: string;
  goal?: Goal;
  company?: string;
  role?: string;
  postingText?: string;
  makeTarget?: (extra: Partial<InterviewTarget>) => InterviewTarget;
  onClose: () => void;
}) {
  const [settings] = useSettings();
  const j = useJourney();
  const slot = goal?.id ?? 'any';
  const [saved, setSavedState] = useState<Saved>(() => readSaved(slot));
  const [editing, setEditing] = useState(!saved.result);
  const { busy, error, run, cancel } = useBusy();
  const save = (next: Saved) => {
    setSavedState(next);
    writeSaved(slot, next);
  };
  const s = saved.situation;
  // 목록 아래에서 눌러 열어도 보이게 이 카드로 내려온다
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    box.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
  }, [question]);
  const setSituation = (patch: Partial<GapSituation>) => save({ ...saved, situation: { ...s, ...patch } });

  const make = () =>
    run(async (signal) => {
      const r = await api.gapAnswer({ provider: settings.provider, digest: toughDigest(j.profile), gapLine, question, did: s.did, prepared: s.prepared, ready: s.ready, company, role, postingText }, signal);
      if (signal.aborted) return;
      save({ situation: s, result: r, mine: r.draft });
      setEditing(false);
    });

  const practice = () => {
    if (!saved.result) return;
    const questions = gapSessionQuestions({ question: saved.result.question, myAnswer: saved.mine, followUps: saved.result.followUps });
    const id = uid();
    if (goal?.research && makeTarget) {
      saveSession({ id, createdAt: new Date().toISOString(), provider: settings.provider, target: makeTarget({ questionCount: questions.length }), insight: goal.research, questions, answers: [], status: 'in-progress', goalId: goal.id, kind: 'goal' });
    } else {
      saveSession({
        id,
        createdAt: new Date().toISOString(),
        provider: settings.provider,
        target: { company: company || '공백기 답 연습', role: role || j.profile.desiredRoles[0] || '기본기 연습', jobPostingText: postingText, extraNotes: '', interviewType: 'personality', questionCount: questions.length, interviewerStyle: 'warm' },
        insight: goal?.research ?? GENERIC_INSIGHT,
        questions,
        answers: [],
        status: 'in-progress',
        kind: 'drill',
        drill: 'gap',
      });
    }
    go(`interview/${id}`);
  };

  return (
    <div className="gap-card" ref={box}>
      <div className="gap-head">
        <strong>공백기 첫 질문, 30초 답 같이 만들기</strong>
        <button className="link-btn gap-close" aria-label="닫기" onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      {question && <p className="gap-q">"{question}"</p>}

      {editing || !saved.result ? (
        <>
          <p className="small muted">모범 답안은 외우다 잊어요. 내가 실제로 한 일로만 만들게요. 적은 것만 답에 들어가고, 없는 건 괄호로 비워 둬요.</p>
          <label className="gap-field">
            <span>쉬는 동안 한 일</span>
            <textarea rows={2} value={s.did} placeholder="예: 아이를 키웠어요. 동네 가게 장부를 가끔 봐 줬어요." onChange={(e) => setSituation({ did: e.target.value })} />
          </label>
          <label className="gap-field">
            <span>다시 일하려고 준비한 것</span>
            <textarea rows={2} value={s.prepared} placeholder="예: 더존 강의를 듣고 있어요. 바뀐 세법을 다시 보고 있어요." onChange={(e) => setSituation({ prepared: e.target.value })} />
          </label>
          <label className="gap-field">
            <span>
              언제부터, 어떤 시간에 일할 수 있는지 <span className="muted">(적고 싶을 때만)</span>
            </span>
            <textarea rows={2} value={s.ready} placeholder="예: 다음 달부터 출근할 수 있어요. 9시부터 6시까지 괜찮아요." onChange={(e) => setSituation({ ready: e.target.value })} />
          </label>
          <AiPrivacyNote />
          {error && <div className="alert">{error}</div>}
          {busy ? (
            <InlineWaiting text="내가 적은 말로 30초 답을 만들고 있어요." onCancel={() => cancel()} />
          ) : (
            <div className="row">
              <button className="btn btn--primary btn--sm" disabled={!gapSituationReady(s)} onClick={make}>
                30초 답 만들기 <ArrowRight size={14} />
              </button>
              {saved.result && (
                <button className="btn btn--ghost btn--sm" onClick={() => setEditing(false)}>
                  만든 답으로 돌아가기
                </button>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          <label className="gap-field">
            <span>내 30초 답 (내 말투로 고쳐 주세요)</span>
            <textarea rows={5} value={saved.mine} onChange={(e) => save({ ...saved, mine: e.target.value })} />
          </label>
          <LengthMeter text={saved.mine} />
          {saved.result.followUps.length > 0 && (
            <div className="gap-follow">
              <b>이 답을 들으면 이어서 물을 수 있어요</b>
              <ol>
                {saved.result.followUps.map((f) => (
                  <li key={f.id}>
                    <strong>{f.text}</strong>
                    {f.intent && <span className="small muted">{f.intent}</span>}
                    {f.direction.length > 0 && <span className="small">{f.direction.join(' → ')}</span>}
                  </li>
                ))}
              </ol>
            </div>
          )}
          <div className="row">
            <button className="btn btn--primary btn--sm" disabled={!saved.mine.trim()} onClick={practice}>
              <Mic size={15} /> {saved.result.followUps.length ? `첫 질문과 되물음 ${Math.min(3, saved.result.followUps.length)}개` : '첫 질문'} 소리 내어 연습
            </button>
            <button className="btn btn--ghost btn--sm" onClick={() => setEditing(true)}>
              <PencilLine size={14} /> 내 상황 다시 적기
            </button>
          </div>
          <p className="small muted">첫 질문은 45초 안에, 되물음은 1분 안에 답해 봐요. 외운 문장을 그대로 읽지 않아도 흐름만 같으면 돼요.</p>
        </>
      )}
    </div>
  );
}

/** 30초 안팎과 지금 내 답 길이를 나란히 보여 준다 */
function LengthMeter({ text }: { text: string }) {
  const sec = speakSeconds(text);
  const verdict = gapLengthVerdict(sec);
  const MAX = 60;
  const pct = (n: number) => `${Math.min(100, (n / MAX) * 100)}%`;
  return (
    <div className={`gap-meter gap-meter--${verdict}`}>
      <div className="gap-meter-row small">
        <span>
          소리 내어 읽으면 <b>약 {sec}초</b>
        </span>
        <span className="muted">
          알맞은 길이 {GAP_ANSWER_RANGE.min}~{GAP_ANSWER_RANGE.max}초
        </span>
      </div>
      <div className="gap-meter-bar" role="img" aria-label={`지금 답은 약 ${sec}초, 알맞은 길이는 ${GAP_ANSWER_RANGE.min}초에서 ${GAP_ANSWER_RANGE.max}초`}>
        <span className="gap-meter-zone" style={{ left: pct(GAP_ANSWER_RANGE.min), width: pct(GAP_ANSWER_RANGE.max - GAP_ANSWER_RANGE.min) }} />
        <span className="gap-meter-fill" style={{ width: pct(sec) }} />
      </div>
      <p className="small gap-meter-copy">{GAP_LENGTH_COPY[verdict]}</p>
    </div>
  );
}
