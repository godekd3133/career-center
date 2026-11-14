import { toast } from '../lib/celebrate.ts';
import { ArrowLeft } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { CardDraft, Experience } from '@cc/core';
import { api } from '../lib/api.ts';
import { uid } from '../lib/store.ts';
import { takeOpening, useDiscoveryArgs } from '../lib/discoveryOpening.ts';
import { useJourney } from '../lib/journey.ts';
import { DemoNote } from '../components/DemoNote.tsx';
import { Coach } from '../components/Character.tsx';
import { useBusy } from '../lib/useBusy.ts';
import '../cards.css';

interface Msg {
  role: 'coach' | 'user';
  text: string;
  cards?: CardDraft[];
}

/** 경험 카드를 자소서에 붙일 문단으로 */
function cardParagraph(c: CardDraft) {
  return `[${c.title}]\n${[c.situation, c.action, c.result].filter(Boolean).join(' ')}`;
}

/**
 * 경험 발굴 인터뷰: 대화로 경험을 끌어내 경험 카드로 만든다.
 * forDocGoalId가 있으면 면접 연습의 "자소서에서 나올 질문"에서 온 것. 카드를 저장할 때 서류에도 문단으로 넣는다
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
  const { busy, error, run, cancel } = useBusy();
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const endRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);

  const ask = (history: Msg[]) =>
    run(async (signal) => {
      // 첫 질문은 경험 카드 화면에서 미리 받아 둔 것이 있으면 바로 쓴다
      const ready = history.length === 0 ? await takeOpening(args)?.catch(() => undefined) : undefined;
      if (signal.aborted) return;
      const turn = ready ?? (await api.discovery({ ...args, messages: history.map(({ role, text }) => ({ role, text })) }, signal));
      setMsgs([...history, { role: 'coach', text: turn.reply, cards: turn.cards }]);
      setSuggestions(turn.suggestions);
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

  const send = (text: string) => {
    const t = text.trim();
    if (!t || busy) return;
    const history = [...msgs, { role: 'user' as const, text: t }];
    setMsgs(history);
    setInput('');
    setSuggestions([]);
    void ask(history);
  };

  const saveCard = (c: CardDraft, key: string) => {
    const card: Experience = { id: uid(), ...c, origin: 'discovery', createdAt: new Date().toISOString() };
    const resumeText = forDoc ? [j.profile.resumeText.trim(), cardParagraph(c)].filter(Boolean).join('\n\n') : j.profile.resumeText;
    j.setProfile({ ...j.profile, resumeText, experiences: [...j.profile.experiences, card], updatedAt: new Date().toISOString() });
    setSaved(new Set(saved).add(key));
    toast(forDoc ? '서류에 넣었어요' : '경험 카드가 생겼어요', `"${c.title}"`);
  };

  return (
    <div className="page narrow chat-page">
      {forDoc ? (
        <a href={fromForm ? `#/goal/${forDocGoalId}/form` : `#/goal/${forDocGoalId}`} className="back small">
          <ArrowLeft size={16} /> {fromForm ? '양식에 맞춰 쓰기' : docGoal ? `${docGoal.company} 면접 연습` : '면접 연습'}
        </a>
      ) : (
        <a href="#/me/cards" className="back small">
          <ArrowLeft size={16} /> 경험 카드
        </a>
      )}
      <h1>{forDoc ? '대화로 서류 채우기' : '대화로 경험 찾기'}</h1>
      <p className="muted">
        {forDoc
          ? '편하게 답해 주세요. 이야기가 모이면 문단으로 정리해서 이력서와 자기소개서에 넣어 드려요.'
          : '편하게 답해 주세요. 이야기가 충분히 모이면 면접에서 꺼낼 경험 카드로 정리해 드려요.'}
      </p>
      <DemoNote what="내 답에 맞춰 되묻고 경험 카드를 다듬어 드려요" />
      <div className="chat">
        {msgs.map((m, i) => (
          <div key={i} className={`bubble-row ${m.role}`}>
            <div className="bubble-line">
              {m.role === 'coach' && <Coach pose={m.cards?.length ? 'cheer' : 'note'} size={44} />}
              <div className="bubble">{m.text}</div>
            </div>
            {m.cards?.map((c, k) => {
              const key = `${i}-${k}`;
              return (
                <div key={key} className="card card-preview">
                  <div className="eyebrow">{forDoc ? '서류에 넣을 문단' : '새 경험 카드'}</div>
                  <strong>{c.title}</strong>
                  <p className="small">
                    {c.situation} {c.action} {c.result}
                  </p>
                  {saved.has(key) ? (
                    <span className="small ok">{forDoc ? '서류에 넣었어요' : '저장했어요'}</span>
                  ) : (
                    <button className="btn btn--primary btn--sm" onClick={() => saveCard(c, key)}>
                      {forDoc ? '서류에 넣기' : '카드로 저장'}
                    </button>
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
        {forDoc && saved.size > 0 && !busy && (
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
          <div className="chips">
            {suggestions.map((s) => (
              <button key={s} className="chip" onClick={() => send(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        <div className="row">
          <textarea
            rows={2}
            value={input}
            placeholder="자유롭게 적어 주세요"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(input);
              }
            }}
          />
          <button className="btn btn--primary" disabled={busy || !input.trim()} onClick={() => send(input)}>
            보내기
          </button>
        </div>
      </div>
    </div>
  );
}
