import { toast } from '../lib/celebrate.ts';
import { ArrowLeft } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { digestProfile, type CardDraft, type Experience } from '@cc/core';
import { api } from '../lib/api.ts';
import { uid, useSettings } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { DemoNote } from '../components/DemoNote.tsx';
import { Coach } from '../components/Character.tsx';
import { useBusy } from '../lib/useBusy.ts';

interface Msg {
  role: 'coach' | 'user';
  text: string;
  cards?: CardDraft[];
}

/** 경험 발굴 인터뷰: 대화로 경험을 끌어내 경험 카드로 만든다 */
export function DiscoverPage() {
  const [settings] = useSettings();
  const j = useJourney();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const { busy, error, run, cancel } = useBusy();
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const endRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);

  const ask = (history: Msg[]) =>
    run(async (signal) => {
      const turn = await api.discovery(
        {
          provider: settings.provider,
          messages: history.map(({ role, text }) => ({ role, text })),
          profileDigest: digestProfile({ ...j.profile, resumeText: j.profile.resumeText.slice(0, 3000), portfolioText: '' }),
          existingTitles: j.cards.map((c) => c.title),
          goalHint: j.goals[0] ? `${j.goals[0].company} ${j.goals[0].role}` : '',
        },
        signal,
      );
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
    j.setProfile({ ...j.profile, experiences: [...j.profile.experiences, card], updatedAt: new Date().toISOString() });
    setSaved(new Set(saved).add(key));
    toast('경험 카드가 생겼어요', `"${c.title}"`);
  };

  return (
    <div className="page narrow chat-page">
      <a href="#/me/cards" className="back small">
        <ArrowLeft size={16} /> 경험 카드
      </a>
      <h1>대화로 경험 찾기</h1>
      <p className="muted">편하게 답해 주세요. 이야기가 충분히 모이면 면접에서 꺼낼 경험 카드로 정리해 드려요.</p>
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
                  <div className="eyebrow">새 경험 카드</div>
                  <strong>{c.title}</strong>
                  <p className="small">
                    {c.situation} {c.action} {c.result}
                  </p>
                  {saved.has(key) ? (
                    <span className="small ok">저장했어요</span>
                  ) : (
                    <button className="btn btn--primary btn--sm" onClick={() => saveCard(c, key)}>
                      카드로 저장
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
