import { ArrowLeft, Check, FileText, RotateCcw, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { addPastLetters, type Experience, type ImportedCardDraft, type ImportedLetterDraft, type PastLetter } from '@cc/core';
import { api } from '../../lib/api.ts';
import { uid, useSettings } from '../../lib/store.ts';
import { useJourney } from '../../lib/journey.ts';
import { extractText } from '../../lib/pdf.ts';
import { toast } from '../../lib/celebrate.ts';
import { go } from '../../lib/router.ts';
import { InlineWaiting } from '../../components/Waiting.tsx';
import { useBusy } from '../../lib/useBusy.ts';
import '../goal/formRewrite.css';
import './letterImport.css';

const MAX_CHARS = 60000;

type CardRow = ImportedCardDraft & { key: string; on: boolean };
type LetterRow = ImportedLetterDraft & { key: string; on: boolean };

/** 이미 있는 카드를 AI에 넘길 한 줄로 (같은 경험인지 보게) */
const cardLine = (c: Experience) => ({
  title: c.title,
  detail: [c.org && `${c.org}${c.period ? `, ${c.period}` : ''}`, c.situation, c.action, c.result].filter(Boolean).join(' / ').slice(0, 600),
});

/**
 * 예전 자소서로 경험 카드 만들기 (#/me/import, 공고에 맞춰 고치기에서 오면 #/me/import/<goalId>).
 * 1. 여러 회사에 낸 자소서를 한꺼번에 붙여 넣거나 PDF에서 글을 꺼낸다
 * 2. AI가 글에 적힌 경험만 카드 초안으로 만든다. 카드마다 확인하고 고친 뒤 고른 것만 저장한다
 * 3. 회사, 문항, 답은 프로필에 보관해서 공고에 맞춰 고치기의 "다른 회사에 쓴 답"에서 다시 찾는다
 */
export function LetterImportPage({ goalId }: { goalId?: string }) {
  const [settings] = useSettings();
  const j = useJourney();
  const { busy, error, run, cancel } = useBusy();
  const [text, setText] = useState('');
  const [reading, setReading] = useState(false);
  const [fileNote, setFileNote] = useState('');
  const [cards, setCards] = useState<CardRow[] | null>(null);
  const [letters, setLetters] = useState<LetterRow[]>([]);
  const goal = goalId ? j.goals.find((g) => g.id === goalId) : undefined;
  const back = goal ? { href: `#/goal/${goal.id}/tailor`, label: goal.company } : { href: '#/me/cards', label: '경험 카드' };

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setReading(true);
    setFileNote('');
    const notes: string[] = [];
    let added = '';
    for (const file of Array.from(files).slice(0, 10)) {
      try {
        const r = await extractText(file);
        if (!r.text) notes.push(`${file.name}에서 글자를 읽지 못했어요. 사진으로 된 PDF라면 내용을 복사해 붙여 넣어 주세요.`);
        else added += `\n\n${r.text}`;
        if (r.note) notes.push(r.note);
      } catch (e) {
        notes.push(`${file.name}: ${(e as Error).message}`);
      }
    }
    if (added) setText((t) => `${t.trim()}${added}`.trim());
    setFileNote(notes.join(' '));
    setReading(false);
  };

  const extract = () =>
    run(async (signal) => {
      const r = await api.letterImport({ provider: settings.provider, text: text.trim(), cards: j.cards.map(cardLine) }, signal);
      setCards(r.cards.map((c, i) => ({ ...c, key: `c${i}`, on: !c.sameAs })));
      setLetters(r.letters.map((l, i) => ({ ...l, key: `l${i}`, on: true })));
    });

  const pickedCards = (cards ?? []).filter((c) => c.on && c.title.trim());
  const pickedLetters = letters.filter((l) => l.on);

  const save = () => {
    const now = new Date().toISOString();
    const newCards: Experience[] = pickedCards.map((c) => ({
      id: uid(),
      title: c.title.trim(),
      org: c.org.trim(),
      period: c.period.trim(),
      situation: c.situation.trim(),
      action: c.action.trim(),
      result: c.result.trim(),
      skills: c.skills,
      origin: 'letter',
      createdAt: now,
    }));
    const incoming: PastLetter[] = pickedLetters.map((l) => ({ id: uid(), company: l.company.trim(), question: l.question.trim(), text: l.text, importedAt: now }));
    const { list, added } = addPastLetters(j.profile.pastLetters ?? [], incoming);
    j.setProfile({ ...j.profile, experiences: [...j.cards, ...newCards], pastLetters: list, updatedAt: now });
    const parts = [newCards.length ? `경험 카드 ${newCards.length}장을 만들었어요` : '', added ? `답 ${added}개를 보관했어요` : ''].filter(Boolean);
    toast(parts.join(', ') || '새로 저장한 건 없어요', goal ? '이제 공고에 맞춰 고칠 때 꺼내 쓸 수 있어요' : '공고에 맞춰 고치기에서 다시 찾을 수 있어요');
    go(back.href.slice(2));
  };

  const setCard = (key: string, patch: Partial<CardRow>) => setCards((list) => (list ?? []).map((c) => (c.key === key ? { ...c, ...patch } : c)));
  const setLetter = (key: string, patch: Partial<LetterRow>) => setLetters((list) => list.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  return (
    <div className="page narrow form-rewrite letter-import">
      <a href={back.href} className="back small">
        <ArrowLeft size={16} /> {back.label}
      </a>
      <h1>예전 자소서로 경험 카드 만들기</h1>
      <p className="muted">여러 회사에 낸 자소서를 한꺼번에 넣어 주세요. 글에 적힌 경험만 카드로 만들고, 적지 않은 숫자나 결과는 넣지 않아요.</p>

      {cards === null ? (
        <div className="cover-letter">
          <section className="fr-step">
            <h2>1. 자소서 넣기</h2>
            <p className="small muted">회사와 문항이 섞여 있어도 괜찮아요. 사람인이나 잡코리아에 낸 자소서는 지원 내역에서 복사하고, 한글 파일은 열어서 글을 복사해 주세요.</p>
            <textarea
              rows={14}
              value={text}
              maxLength={MAX_CHARS}
              placeholder={'예)\n토끼전자 지원 동기\n저는 카페에서 일하며...\n\n거북상사 성장 과정\n어릴 때부터...'}
              onChange={(e) => setText(e.target.value)}
              aria-label="예전에 쓴 자소서"
            />
            <div className="row li-tools">
              <label className="btn btn--ghost btn--sm">
                <FileText size={15} /> {reading ? '읽고 있어요' : 'PDF에서 가져오기'}
                <input type="file" accept=".pdf,.txt,.md" multiple hidden disabled={reading} onChange={(e) => void addFiles(e.currentTarget.files).then(() => (e.target.value = ''))} />
              </label>
              {j.profile.resumeText.trim() && !text.includes(j.profile.resumeText.trim().slice(0, 40)) && (
                <button className="btn btn--ghost btn--sm" onClick={() => setText((t) => `${t.trim()}\n\n${j.profile.resumeText.trim()}`.trim())}>
                  내 서류에 넣어 둔 글 가져오기
                </button>
              )}
              <span className="small muted">
                {text.length.toLocaleString()}자{text.length > MAX_CHARS * 0.9 ? `, ${MAX_CHARS.toLocaleString()}자까지 넣을 수 있어요` : ''}
              </span>
            </div>
            {fileNote && <p className="small muted">{fileNote}</p>}
            <p className="small muted">파일은 이 기기에서만 읽어요. 경험을 찾을 때만 글을 AI에 보내요.</p>
          </section>
          {error && <div className="alert">{error}</div>}
          {busy ? (
            <InlineWaiting text="자소서를 회사와 문항별로 나누고 경험을 찾고 있어요. 1~2분쯤 걸려요." onCancel={() => cancel()} />
          ) : (
            <button className="btn btn--primary" disabled={text.trim().length < 50 || reading} onClick={extract}>
              <Sparkles size={16} /> 경험 카드 뽑기
            </button>
          )}
        </div>
      ) : (
        <div className="cover-letter">
          <section className="fr-step">
            <h2>2. 경험 카드 확인하기</h2>
            {cards.length === 0 ? (
              <p className="small">글에서 카드로 만들 만한 경험을 찾지 못했어요. 다짐이나 성격 이야기보다 실제로 한 일이 적힌 글을 넣어 주세요.</p>
            ) : (
              <p className="small muted">카드마다 내용을 확인하고 고쳐 주세요. 고른 카드만 저장해요.</p>
            )}
            {cards.map((c) => (
              <div key={c.key} className={`li-card ${c.on ? 'on' : ''}`}>
                <div className="li-card-head">
                  <button className={`li-check ${c.on ? 'on' : ''}`} aria-pressed={c.on} aria-label={c.on ? '이 카드 빼기' : '이 카드 고르기'} onClick={() => setCard(c.key, { on: !c.on })}>
                    <Check size={16} />
                  </button>
                  <input className="li-title" value={c.title} aria-label="경험 이름" onChange={(e) => setCard(c.key, { title: e.target.value })} />
                </div>
                {c.sameAs && <p className="small li-same">이미 있는 '{c.sameAs}' 카드와 같은 경험이에요. 새로 만들지 않아도 돼요.</p>}
                {c.companies.length > 1 && <p className="small muted">{c.companies.join(', ')} 자소서에 함께 나와요</p>}
                {c.on && (
                  <>
                    <div className="grid2">
                      <label className="small">
                        어디서
                        <input value={c.org} onChange={(e) => setCard(c.key, { org: e.target.value })} />
                      </label>
                      <label className="small">
                        언제
                        <input value={c.period} onChange={(e) => setCard(c.key, { period: e.target.value })} />
                      </label>
                    </div>
                    {(
                      [
                        ['situation', '상황'],
                        ['action', '한 일'],
                        ['result', '결과'],
                      ] as const
                    ).map(([k, label]) => (
                      <label key={k} className="small">
                        {label}
                        <textarea rows={2} value={c[k]} placeholder={k === 'result' ? '자소서에 결과가 없었어요. 있었다면 적어 주세요' : ''} onChange={(e) => setCard(c.key, { [k]: e.target.value } as Partial<CardRow>)} />
                      </label>
                    ))}
                    {c.dropped.length > 0 && (
                      <p className="small li-dropped">자소서에 없는 내용({c.dropped.slice(0, 3).join(', ')})이 들어가서 그 문장은 뺐어요. 실제로 있었던 일이면 직접 적어 주세요.</p>
                    )}
                    {c.quotes.length > 0 && (
                      <details className="li-quotes">
                        <summary className="small">자소서에 쓴 문장 보기</summary>
                        {c.quotes.map((q) => (
                          <p key={q} className="small muted">"{q}"</p>
                        ))}
                      </details>
                    )}
                  </>
                )}
              </div>
            ))}
          </section>

          <section className="fr-step">
            <h2>3. 보관할 답</h2>
            {letters.length === 0 ? (
              <p className="small">회사와 문항별 답으로 나누지 못했어요. 그래도 고른 경험 카드는 저장할 수 있어요.</p>
            ) : (
              <p className="small muted">공고에 맞춰 고칠 때 다른 회사에 쓴 답으로 다시 찾을 수 있어요. 회사 이름이 비어 있으면 채워 주세요.</p>
            )}
            {letters.map((l) => (
              <div key={l.key} className={`li-letter ${l.on ? 'on' : ''}`}>
                <button className={`li-check ${l.on ? 'on' : ''}`} aria-pressed={l.on} aria-label={l.on ? '이 답 빼기' : '이 답 보관하기'} onClick={() => setLetter(l.key, { on: !l.on })}>
                  <Check size={16} />
                </button>
                <div className="grow">
                  <input className="li-company" value={l.company} placeholder="회사 이름" aria-label="회사 이름" onChange={(e) => setLetter(l.key, { company: e.target.value })} />
                  <strong className="small">{l.question || '문항 없음'}</strong>
                  <span className="small muted li-preview">{l.text.slice(0, 90)}</span>
                </div>
              </div>
            ))}
          </section>

          <div className="row fr-actions">
            <button className="btn btn--primary" disabled={!pickedCards.length && !pickedLetters.length} onClick={save}>
              {[pickedCards.length ? `카드 ${pickedCards.length}장 만들기` : '', pickedLetters.length ? `답 ${pickedLetters.length}개 보관하기` : ''].filter(Boolean).join(', ') || '저장할 것을 골라 주세요'}
            </button>
            <button
              className="btn btn--ghost btn--sm"
              onClick={() => {
                setCards(null);
                setLetters([]);
              }}
            >
              <RotateCcw size={15} /> 다시 넣기
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
