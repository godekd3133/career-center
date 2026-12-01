import { toast } from '../lib/celebrate.ts';
import { ArrowLeft, Check, FileText, Pencil, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  applyDiscoveryCards,
  cardInResume,
  discoveryCardRefs,
  joinPicks,
  leadProgress,
  removeDiscoveryCard,
  setCardInResume,
  togglePick,
  type CardEvent,
  type Experience,
  type Profile,
  type ResumeLead,
  type SessionCard,
} from '@cc/core';
import { api } from '../lib/api.ts';
import { uid } from '../lib/store.ts';
import { takeOpening, useDiscoveryArgs } from '../lib/discoveryOpening.ts';
import { useJourney } from '../lib/journey.ts';
import { DemoNote } from '../components/DemoNote.tsx';
import { Coach } from '../components/Character.tsx';
import { useBusy } from '../lib/useBusy.ts';
import '../cards.css';
import { safeHref } from '../lib/safeHref.ts';

interface Msg {
  role: 'coach' | 'user';
  text: string;
  events?: CardEvent[];
}

/** 경험 카드를 자소서에 붙일 문단으로 */
function cardParagraph(c: Pick<Experience, 'title' | 'situation' | 'action' | 'result'>) {
  return `[${c.title}]\n${[c.situation, c.action, c.result].filter(Boolean).join(' ')}`;
}

/** 서류 문단을 넣거나 바꾸거나 뺀다. 사용자가 서류에서 문단을 고쳤으면 건드리지 않는다 */
function swapParagraph(resumeText: string, before: string | undefined, after: string | undefined): string {
  if (before && resumeText.includes(before)) {
    const next = resumeText.replace(before, after ?? '');
    return next.replace(/\n{3,}/g, '\n\n').trim();
  }
  if (before || !after) return resumeText;
  return [resumeText.trim(), after].filter(Boolean).join('\n\n');
}

const EDIT_FIELDS = [
  ['title', '경험 이름'],
  ['org', '어디서'],
  ['period', '언제'],
  ['role', '내 역할'],
  ['situation', '어떤 상황이었나요'],
  ['action', '내가 한 일'],
  ['result', '결과'],
  ['evidenceUrl', '결과물 링크'],
] as const;

/**
 * 경험 발굴 인터뷰: 대화로 경험을 끌어내 경험 카드로 만든다.
 * - 상황, 한 일, 결과가 모이면(AI가 판단) 바로 카드로 저장하고 이력서 초안에도 넣는다. 되돌리기와 고치기를 함께 보여 준다
 * - 이후 답으로 같은 경험이 더 채워지면 새 카드 대신 그 카드를 고친다. 손으로 고친 칸은 덮어쓰지 않는다
 * - 이력서, 포트폴리오, 예전 자소서가 있으면 거기 적힌 경험부터 묻는다
 * forDocGoalId가 있으면 면접 연습의 "자소서에서 나올 질문"에서 온 것. 카드를 만들 때 서류에도 문단으로 넣는다
 * fromForm이면 양식 맞춤 쓰기의 "대화로 채우기"에서 온 것이라 끝나면 양식으로 돌려보낸다
 */
export function DiscoverPage({ forDocGoalId, fromForm, formItemId }: { forDocGoalId?: string; fromForm?: boolean; formItemId?: string }) {
  const j = useJourney();
  const docGoal = forDocGoalId ? j.goals.find((g) => g.id === forDocGoalId) : undefined;
  const formItem = formItemId ? docGoal?.formRewrite?.items.find((it) => it.id === formItemId) : undefined;
  const args = useDiscoveryArgs(forDocGoalId, formItem ? `"${formItem.question.slice(0, 120)}" ${formItem.missing.slice(0, 160)}` : undefined);
  const forDoc = !!forDocGoalId;
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [multi, setMulti] = useState(true);
  const [picked, setPicked] = useState<string[]>([]);
  const [leads, setLeads] = useState<ResumeLead[]>([]);
  const [undone, setUndone] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Experience | null>(null);
  const { busy, error, run, cancel } = useBusy();
  const endRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  // 이 대화에서 다룬 카드와, 서류에 넣은 문단
  const session = useRef<Record<string, SessionCard>>({});
  const paragraphs = useRef<Record<string, string>>({});
  // 되돌린 카드 이름: AI가 같은 카드를 다시 만들지 않게
  const undoneTitles = useRef<Set<string>>(new Set());
  // 응답을 기다리는 사이에 바뀐 카드도 넘기도록 지금 카드를 들고 있는다
  const cardsRef = useRef(j.cards);
  cardsRef.current = j.cards;

  /** AI가 준 카드를 바로 저장하거나 고친다 */
  const applyCards = (cards: Parameters<typeof applyDiscoveryCards>[1]): CardEvent[] => {
    if (!cards.length) return [];
    let events: CardEvent[] = [];
    j.setProfile((prev: Profile) => {
      const r = applyDiscoveryCards(prev, cards, session.current, { newId: uid });
      session.current = r.session;
      events = r.events;
      let resumeText = r.profile.resumeText;
      if (forDoc)
        for (const e of r.events) {
          const c = r.profile.experiences.find((x) => x.id === e.cardId);
          if (!c) continue;
          const next = cardParagraph(c);
          resumeText = swapParagraph(resumeText, paragraphs.current[c.id], next);
          paragraphs.current[c.id] = next;
        }
      return r.events.length ? { ...r.profile, resumeText, updatedAt: new Date().toISOString() } : prev;
    });
    const made = events.filter((e) => e.kind === 'made');
    if (made.length) toast(forDoc ? '서류에 넣었어요' : '경험 카드를 만들었어요', `"${made[0]!.title}"`);
    return events;
  };

  const ask = (history: Msg[]) =>
    run(async (signal) => {
      // 첫 질문은 경험 카드 화면에서 미리 받아 둔 것이 있으면 바로 쓴다
      const ready = history.length === 0 ? await takeOpening(args)?.catch(() => undefined) : undefined;
      if (signal.aborted) return;
      // 카드 목록은 이 대화에서 만들고 고친 것까지 지금 값으로 넘긴다
      const thisChat = new Set(Object.keys(session.current));
      const cards = discoveryCardRefs(cardsRef.current, thisChat);
      const turn =
        ready ??
        (await api.discovery({ ...args, cards, existingTitles: cards.map((c) => c.title), messages: history.map(({ role, text }) => ({ role, text })) }, signal));
      const events = applyCards((turn.cards ?? []).filter((c) => !undoneTitles.current.has(c.title.trim())));
      setMsgs([...history, { role: 'coach', text: turn.reply, events }]);
      setSuggestions(turn.suggestions ?? []);
      setMulti(turn.multi ?? true);
      setPicked([]);
      // 이번에 새로 만든 카드를 가리키는 lead(new0, new1)는 저장한 카드 id로 바꾼다
      const fresh = (turn.cards ?? []).filter((c) => !c.updates);
      const made = events.filter((e) => e.kind === 'made');
      const idOf = (cardId: string) => {
        const k = /^new(\d+)$/.exec(cardId);
        if (!k) return cardId;
        const title = fresh[Number(k[1])]?.title.trim();
        return made.find((e) => e.title === title)?.cardId ?? '';
      };
      if (turn.leads?.length) setLeads(turn.leads.map((l) => ({ ...l, cardId: idOf(l.cardId) })));
    });

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void ask([]);
  }, []);
  useEffect(() => {
    // 최신 브라우저에서는 scroll 메서드가 Promise를 돌려주므로 반환값을 넘기지 않는다
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [msgs, busy]);

  const answer = joinPicks(picked, input);
  const send = () => {
    const t = answer.trim();
    if (!t || busy) return;
    const history = [...msgs, { role: 'user' as const, text: t }];
    setMsgs(history);
    setInput('');
    setPicked([]);
    setSuggestions([]);
    void ask(history);
  };

  const undo = (id: string) => {
    const title = j.cards.find((x) => x.id === id)?.title.trim();
    if (title) undoneTitles.current.add(title);
    j.setProfile((prev: Profile) => {
      const resumeText = forDoc ? swapParagraph(prev.resumeText, paragraphs.current[id], undefined) : prev.resumeText;
      return { ...removeDiscoveryCard(prev, id), resumeText, updatedAt: new Date().toISOString() };
    });
    delete session.current[id];
    delete paragraphs.current[id];
    setUndone(new Set(undone).add(id));
    if (editing?.id === id) setEditing(null);
  };

  const saveEdit = () => {
    if (!editing?.title.trim()) return;
    const card = { ...editing, evidenceUrl: editing.evidenceUrl?.trim() || undefined, role: editing.role?.trim() || undefined };
    j.setProfile((prev: Profile) => {
      const old = prev.experiences.find((x) => x.id === card.id);
      let resumeText = prev.resumeText;
      if (forDoc && old) {
        const next = cardParagraph(card);
        resumeText = swapParagraph(resumeText, paragraphs.current[card.id], next);
        paragraphs.current[card.id] = next;
      }
      return { ...prev, resumeText, experiences: prev.experiences.map((x) => (x.id === card.id ? card : x)), updatedAt: new Date().toISOString() };
    });
    setEditing(null);
  };

  const toggleResume = (id: string) => j.setProfile((prev: Profile) => ({ ...setCardInResume(prev, id, !cardInResume(prev, id)), updatedAt: new Date().toISOString() }));

  const progress = leadProgress(leads, j.cards);
  const hasDocs = !!args.sources;
  const lastEventAt = msgs.reduce((at, m, i) => (m.events?.length ? i : at), -1);

  return (
    <div className="page narrow chat-page">
      {forDoc ? (
        <a href={fromForm ? `#/goal/${forDocGoalId}/form` : `#/goal/${forDocGoalId}`} className="back small">
          <ArrowLeft size={16} /> {fromForm ? '자소서 쓰기' : docGoal ? `${docGoal.company} 면접 연습` : '면접 연습'}
        </a>
      ) : (
        <a href="#/me/cards" className="back small">
          <ArrowLeft size={16} /> 경험 카드
        </a>
      )}
      <h1>{forDoc ? '대화로 서류 채우기' : '대화로 경험 찾기'}</h1>
      <p className="muted">
        {forDoc
          ? '편하게 답해 주세요. 이야기가 모이면 문단으로 정리해서 이력서와 자기소개서에 바로 넣어 드려요.'
          : '편하게 답해 주세요. 이야기가 모이면 경험 카드를 바로 만들고 이력서에도 넣어 드려요.'}
      </p>
      <DemoNote what="내 답에 맞춰 되묻고 경험 카드를 다듬어 드려요" />
      {progress.total > 0 && (
        <div className="disc-progress" aria-label={`서류에서 찾은 경험 ${progress.total}개 중 ${progress.filled}개를 채웠어요`}>
          <FileText size={16} />
          <span className="small">
            서류에서 찾은 경험 {progress.total}개 중 <b>{progress.filled}개</b>를 채웠어요
          </span>
          <span className="disc-bar">
            <span style={{ width: `${(progress.filled / progress.total) * 100}%` }} />
          </span>
        </div>
      )}
      {!hasDocs && !forDoc && (
        <div className="card disc-docs">
          <p className="small" style={{ margin: 0 }}>
            이력서나 예전 자소서가 있으면 거기 적힌 경험부터 물어볼게요.
          </p>
          <div className="row">
            <a className="btn btn--sm" href="#/me/profile/docs">
              이력서 넣기
            </a>
            <a className="btn btn--sm btn--ghost" href="#/me/import">
              예전 자소서 가져오기
            </a>
          </div>
        </div>
      )}
      <div className="chat">
        {msgs.map((m, i) => (
          <div key={i} className={`bubble-row ${m.role}`}>
            <div className="bubble-line">
              {m.role === 'coach' && <Coach pose={m.events?.length ? 'cheer' : 'note'} size={44} />}
              <div className="bubble">{m.text}</div>
            </div>
            {m.events?.map((e) => {
              const c = j.cards.find((x) => x.id === e.cardId);
              const gone = undone.has(e.cardId) || !c;
              if (gone)
                return (
                  <div key={`${i}-${e.cardId}`} className="card card-preview disc-card gone">
                    <span className="small muted">"{e.title}" 카드를 되돌렸어요</span>
                  </div>
                );
              const isEditing = editing?.id === c.id;
              return (
                <div key={`${i}-${e.cardId}`} className={`card card-preview disc-card ${e.kind}`}>
                  <div className="eyebrow">{e.kind === 'made' ? (forDoc ? '서류에 넣었어요' : '경험 카드를 만들었어요') : '카드를 고쳤어요'}</div>
                  {e.kind === 'updated' && e.line && <p className="small disc-line">{e.line}</p>}
                  {isEditing ? (
                    <div className="form disc-edit">
                      {EDIT_FIELDS.map(([k, label]) => (
                        <label key={k}>
                          {label}
                          {k === 'situation' || k === 'action' || k === 'result' ? (
                            <textarea rows={2} value={editing[k] ?? ''} onChange={(ev) => setEditing({ ...editing, [k]: ev.target.value })} />
                          ) : (
                            <input value={editing[k] ?? ''} onChange={(ev) => setEditing({ ...editing, [k]: ev.target.value })} />
                          )}
                        </label>
                      ))}
                      <div className="row">
                        <button className="btn btn--primary btn--sm" disabled={!editing.title.trim()} onClick={saveEdit}>
                          저장하기
                        </button>
                        <button className="btn btn--ghost btn--sm" onClick={() => setEditing(null)}>
                          취소
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <strong>{c.title}</strong>
                      {(c.org || c.period || c.role) && <p className="small muted disc-meta">{[c.org, c.period, c.role].filter(Boolean).join(', ')}</p>}
                      <p className="small">
                        {c.situation} {c.action} {c.result}
                      </p>
                      {c.evidenceUrl &&
                        (safeHref(c.evidenceUrl) ? (
                          <a className="small disc-link" href={safeHref(c.evidenceUrl)!} target="_blank" rel="noreferrer">
                            {c.evidenceUrl}
                          </a>
                        ) : (
                          <span className="small disc-link">{c.evidenceUrl}</span>
                        ))}
                      {i === lastEventAt || e.kind === 'made' ? (
                        <div className="row disc-actions">
                          {!forDoc && (
                            <button className={`disc-resume ${cardInResume(j.profile, c.id) ? 'on' : ''}`} aria-pressed={cardInResume(j.profile, c.id)} onClick={() => toggleResume(c.id)}>
                              <span className="disc-check">{cardInResume(j.profile, c.id) && <Check size={13} strokeWidth={3} />}</span>
                              이력서에 넣기
                            </button>
                          )}
                          <button className="btn btn--ghost btn--sm" onClick={() => setEditing({ ...c })}>
                            <Pencil size={14} /> 고치기
                          </button>
                          {e.kind === 'made' && (
                            <button className="btn btn--ghost btn--sm" onClick={() => undo(c.id)}>
                              <Undo2 size={14} /> 되돌리기
                            </button>
                          )}
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        ))}
        {busy && (
          <div className="bubble-row coach">
            <div className="bubble-line">
              <Coach pose="think" size={44} />
              <div className="bubble typing">
                <span />
                <span />
                <span />
              </div>
            </div>
            <button className="link-btn small" onClick={() => cancel('기다리지 않고 멈췄어요.')}>
              그만두기
            </button>
          </div>
        )}
        {forDoc && Object.keys(paragraphs.current).length > 0 && !busy && (
          <a className="btn btn--sm doc-back" href={fromForm ? `#/goal/${forDocGoalId}/form` : `#/goal/${forDocGoalId}`}>
            {fromForm ? '양식으로 돌아가 다시 쓰기' : '이 서류로 나올 질문 보러 가기'}
          </a>
        )}
        <div ref={endRef} />
      </div>
      {error && (
        <div className="alert">
          {error}{' '}
          <button className="btn btn--sm" onClick={() => ask(msgs)}>
            다시 시도
          </button>
        </div>
      )}
      <div className="composer">
        {suggestions.length > 0 && (
          <>
            <p className="small muted disc-hint">{multi ? '맞는 걸 모두 골라 주세요' : '하나만 골라 주세요'}</p>
            <div className="disc-picks" role={multi ? 'group' : 'radiogroup'}>
              {suggestions.map((s) => {
                const on = picked.includes(s);
                return (
                  <button
                    key={s}
                    className={`disc-pick ${on ? 'on' : ''}`}
                    role={multi ? 'checkbox' : 'radio'}
                    aria-checked={on}
                    onClick={() => setPicked(togglePick(picked, s, multi))}
                  >
                    <span className={`disc-check ${multi ? '' : 'round'}`}>{on && <Check size={14} strokeWidth={3} />}</span>
                    <span>{s}</span>
                  </button>
                );
              })}
            </div>
          </>
        )}
        <div className="row">
          <textarea
            rows={2}
            value={input}
            placeholder={picked.length ? '더 하고 싶은 말이 있으면 적어 주세요' : '자유롭게 적어 주세요'}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
          />
          <button className="btn btn--primary" disabled={busy || !answer.trim()} onClick={send}>
            보내기
          </button>
        </div>
      </div>
    </div>
  );
}
