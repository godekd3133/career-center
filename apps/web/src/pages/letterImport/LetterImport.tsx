import { ArrowLeft, Check, FileText, FolderOpen, Laptop, RotateCcw, Sparkles } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import { addPastLetters, fileHeading, splitForImport, type Experience, type ImportedCardDraft, type ImportedLetterDraft, type PastLetter } from '@cc/core';
import { api } from '../../lib/api.ts';
import { uid, useSettings } from '../../lib/store.ts';
import { useJourney } from '../../lib/journey.ts';
import { canPickFolder, filesFromDrop, isLetterFile, isTouchDevice, LETTER_ACCEPT, MAX_LETTER_FILES, readLetterFile } from '../../lib/letterFiles.ts';
import { toast } from '../../lib/celebrate.ts';
import { go } from '../../lib/router.ts';
import { clearPendingRoute, pendingRoute } from '../../lib/startFlow.ts';
import { InlineWaiting } from '../../components/Waiting.tsx';
import { useBusy } from '../../lib/useBusy.ts';
import { AiPrivacyNote } from '../../components/AiPrivacyNote.tsx';
import '../goal/formRewrite.css';
import './letterImport.css';

/** 한 번에 AI에 보내는 글자 수 (서버 MAX_IMPORT_CHARS와 같다) */
const MAX_CHARS = 60000;
/** 길면 이만큼까지 나눠 보낸다 */
const MAX_PARTS = 4;

const squashTitle = (s: string) => s.replace(/[\s.,!?'"]/g, '');

/** 나눠 보낸 결과 합치기. 제목이 같은 카드는 하나로 두고 회사만 모은다 */
function mergeParts(parts: { cards: ImportedCardDraft[]; letters: ImportedLetterDraft[] }[]) {
  const cards: ImportedCardDraft[] = [];
  for (const c of parts.flatMap((p) => p.cards)) {
    const same = cards.find((x) => squashTitle(x.title) === squashTitle(c.title));
    if (same) same.companies = [...new Set([...same.companies, ...c.companies])];
    else cards.push({ ...c });
  }
  return { cards, letters: parts.flatMap((p) => p.letters) };
}

type FileLine = { name: string; fail?: string };

type CardRow = ImportedCardDraft & { key: string; on: boolean };
type LetterRow = ImportedLetterDraft & { key: string; on: boolean };

/** 이미 있는 카드를 AI에 넘길 한 줄로 (같은 경험인지 보게) */
const cardLine = (c: Experience) => ({
  title: c.title,
  detail: [c.org && `${c.org}${c.period ? `, ${c.period}` : ''}`, c.situation, c.action, c.result].filter(Boolean).join(' / ').slice(0, 600),
});

/** 이미 있는 경험에 비어 있는 칸만 채운다. 사용자가 적어 둔 글은 덮어쓰지 않는다 */
function fillBlanks(c: Experience, d: ImportedCardDraft): Experience {
  const pick = (mine: string | undefined, found: string) => (mine?.trim() ? mine : found.trim());
  return {
    ...c,
    org: pick(c.org, d.org),
    period: pick(c.period, d.period),
    situation: pick(c.situation, d.situation),
    action: pick(c.action, d.action),
    result: pick(c.result, d.result),
    skills: [...new Set([...(c.skills ?? []), ...d.skills])],
  };
}

/** 같은 경험으로 묶였을 때 실제로 채워지는 칸 수 */
const blanksFilled = (c: Experience | undefined, d: ImportedCardDraft) =>
  c ? (['org', 'period', 'situation', 'action', 'result'] as const).filter((k) => !c[k]?.trim() && d[k].trim()).length : 0;

/**
 * 내 서류로 경험 채우기 (#/me/import, 처음 시작에서 오면 #/me/import/start, 공고에 맞춰 고치기에서 오면 #/me/import/<goalId>).
 * 1. 이력서, 포트폴리오, 여러 회사에 낸 자소서를 한꺼번에 붙여 넣거나, PDF, 워드, 한글 파일(폴더째도)에서 이 기기 안에서 글을 꺼낸다
 * 2. AI가 글에 적힌 경험만 초안으로 만든다. 이미 있는 경험과 같으면 그 경험의 빈 칸만 채운다. 확인하고 고친 뒤 고른 것만 저장한다
 * 3. 자소서의 회사, 문항, 답은 프로필에 보관해서 공고에 맞춰 고치기의 "다른 회사에 쓴 답"에서 다시 찾는다
 * 4. 내 정보와 서류의 원문 칸이 비어 있으면 넣은 글을 거기에도 둔다 (면접 질문과 대화가 이 글을 본다)
 */
export function LetterImportPage({ goalId }: { goalId?: string }) {
  const [settings] = useSettings();
  const j = useJourney();
  const { busy, error, run, cancel } = useBusy();
  const [text, setText] = useState('');
  const [reading, setReading] = useState<{ at: number; of: number } | null>(null);
  const [fileNote, setFileNote] = useState('');
  const [fileLines, setFileLines] = useState<FileLine[]>([]);
  const [dragging, setDragging] = useState(false);
  const [sending, setSending] = useState<{ at: number; of: number } | null>(null);
  const [partNote, setPartNote] = useState('');
  const readNames = useRef(new Set<string>());
  const [touch] = useState(isTouchDevice);
  const [folderOk] = useState(canPickFolder);
  const [cards, setCards] = useState<CardRow[] | null>(null);
  const [letters, setLetters] = useState<LetterRow[]>([]);
  const fromStart = goalId === 'start';
  const goal = goalId && !fromStart ? j.goals.find((g) => g.id === goalId) : undefined;
  const back = goal ? { href: `#/goal/${goal.id}/tailor`, label: goal.company } : fromStart ? { href: '#/today', label: '오늘' } : { href: '#/me/cards', label: '경험 카드' };
  const [saved, setSaved] = useState<string | null>(null);
  const myDocs = [j.profile.resumeText.trim(), j.profile.portfolioText.trim()].filter((t) => t && !text.includes(t.slice(0, 40)));

  /** 파일을 이 기기에서 읽어 글 뒤에 붙인다. 파일마다 이름을 머리줄로 달아 AI가 회사별로 나누기 쉽게 한다 */
  const addFiles = async (picked: File[]) => {
    const all = picked.filter((f) => isLetterFile(f.webkitRelativePath || f.name) || /\.doc$/i.test(f.name));
    if (!all.length) {
      if (picked.length) setFileNote('읽을 수 있는 파일이 없어요. 한글, 워드, PDF 파일을 넣어 주세요.');
      return;
    }
    const fresh = all.filter((f) => !readNames.current.has(`${f.name}:${f.size}`)).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    const files = fresh.slice(0, MAX_LETTER_FILES);
    const notes: string[] = [];
    if (fresh.length < all.length) notes.push(`이미 넣은 파일 ${all.length - fresh.length}개는 건너뛰었어요.`);
    if (fresh.length > files.length) notes.push(`한 번에 ${MAX_LETTER_FILES}개까지 읽어요. 나머지 ${fresh.length - files.length}개는 한 번 더 넣어 주세요.`);
    const lines: FileLine[] = [];
    let added = '';
    setFileNote('');
    for (let i = 0; i < files.length; i++) {
      setReading({ at: i + 1, of: files.length });
      const r = await readLetterFile(files[i]);
      if ('fail' in r) {
        lines.push({ name: r.name, fail: r.fail });
        continue;
      }
      readNames.current.add(`${files[i].name}:${files[i].size}`);
      lines.push({ name: r.name });
      added += `\n\n${fileHeading(r.name)}\n${r.text}`;
      if (r.note) notes.push(`${r.name}: ${r.note}`);
    }
    if (added) setText((t) => `${t.trim()}${added}`.trim());
    setFileLines((prev) => [...prev, ...lines]);
    setFileNote(notes.join(' '));
    setReading(null);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (reading) return;
    void filesFromDrop(e.dataTransfer).then(addFiles);
  };

  const parts = splitForImport(text, MAX_CHARS);
  const sendParts = parts.slice(0, MAX_PARTS);

  const extract = () =>
    run(async (signal) => {
      setPartNote('');
      const done: { cards: ImportedCardDraft[]; letters: ImportedLetterDraft[] }[] = [];
      try {
        for (let i = 0; i < sendParts.length; i++) {
          setSending(sendParts.length > 1 ? { at: i + 1, of: sendParts.length } : null);
          done.push(await api.letterImport({ provider: settings.provider, text: sendParts[i], cards: j.cards.map(cardLine) }, signal));
        }
      } catch (e) {
        // 앞 조각은 받았는데 뒤에서 멈췄으면, 받은 것까지는 보여 준다
        if (!done.length || signal.aborted) throw e;
        setPartNote(`${sendParts.length}번 중 ${done.length}번째까지만 받았어요. 나머지는 다시 넣기로 한 번 더 보내 주세요.`);
      } finally {
        setSending(null);
      }
      if (parts.length > sendParts.length) setPartNote((n) => n || `글이 길어서 앞 ${(MAX_CHARS * MAX_PARTS).toLocaleString()}자 정도만 보냈어요. 나머지는 저장한 뒤 다시 넣어 주세요.`);
      const r = mergeParts(done);
      setCards(r.cards.map((c, i) => ({ ...c, key: `c${i}`, on: !c.sameAs || blanksFilled(sameCard(c.sameAs), c) > 0 })));
      setLetters(r.letters.map((l, i) => ({ ...l, key: `l${i}`, on: true })));
    });

  const sameCard = (title: string) => (title ? j.cards.find((x) => x.title === title) : undefined);
  const pickedCards = (cards ?? []).filter((c) => c.on && c.title.trim());
  const pickedLetters = letters.filter((l) => l.on);

  const save = () => {
    const now = new Date().toISOString();
    const filled = new Map(pickedCards.filter((c) => sameCard(c.sameAs)).map((c) => [sameCard(c.sameAs)!.id, c]));
    const newCards: Experience[] = pickedCards.filter((c) => !sameCard(c.sameAs)).map((c) => ({
      id: uid(),
      title: c.title.trim(),
      org: c.org.trim(),
      period: c.period.trim(),
      situation: c.situation.trim(),
      action: c.action.trim(),
      result: c.result.trim(),
      skills: c.skills,
      origin: c.companies.length ? 'letter' : 'resume',
      createdAt: now,
    }));
    const incoming: PastLetter[] = pickedLetters.map((l) => ({ id: uid(), company: l.company.trim(), question: l.question.trim(), text: l.text, importedAt: now }));
    const { list, added } = addPastLetters(j.profile.pastLetters ?? [], incoming);
    const kept = j.cards.map((c) => (filled.has(c.id) ? fillBlanks(c, filled.get(c.id)!) : c));
    const raw = text.trim();
    j.setProfile({
      ...j.profile,
      experiences: [...kept, ...newCards],
      pastLetters: list,
      ...(!j.profile.resumeText.trim() && raw ? { resumeText: raw } : {}),
      updatedAt: now,
    });
    const parts = [newCards.length ? `경험 ${newCards.length}개를 만들었어요` : '', filled.size ? `${filled.size}개는 있던 경험에 더했어요` : '', added ? `자소서 답 ${added}개를 보관했어요` : ''].filter(Boolean);
    const summary = parts.join(', ') || '새로 저장한 건 없어요';
    if (fromStart) {
      setSaved(summary);
      return;
    }
    toast(summary, goal ? '이제 공고에 맞춰 고칠 때 꺼내 쓸 수 있어요' : '빈 곳은 대화로 경험 찾기에서 이어서 물어볼게요');
    go(back.href.slice(2));
  };

  const setCard = (key: string, patch: Partial<CardRow>) => setCards((list) => (list ?? []).map((c) => (c.key === key ? { ...c, ...patch } : c)));
  const setLetter = (key: string, patch: Partial<LetterRow>) => setLetters((list) => list.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  return (
    <div className="page narrow form-rewrite letter-import">
      <a href={back.href} className="back small">
        <ArrowLeft size={16} /> {back.label}
      </a>
      <h1>내 서류로 경험 채우기</h1>
      <p className="muted">이력서, 포트폴리오, 예전에 낸 자소서를 한꺼번에 넣어 주세요. 글에 적힌 경험만 꺼내고, 적지 않은 숫자나 결과는 넣지 않아요.</p>

      {saved !== null ? (
        <StartDone summary={saved} />
      ) : cards === null ? (
        <div className="cover-letter">
          <section className="fr-step">
            <h2>1. 서류 넣기</h2>
            <p className="small muted">서류가 섞여 있어도 괜찮아요. 한글, 워드, PDF 파일은 여러 개를 한 번에 고르거나 폴더째 끌어다 놓으면 돼요. 사람인이나 잡코리아에 낸 자소서는 지원 내역에서 복사해 주세요.</p>
            {touch && (
              <p className="small li-laptop">
                <Laptop size={16} aria-hidden /> 서류가 노트북에 있다면 노트북에서 열어 보세요. 한글 파일을 폴더째 한 번에 넣을 수 있어요.
              </p>
            )}
            <div
              className={`li-drop ${dragging ? 'on' : ''}`}
              onDragOver={(e) => {
                if (!Array.from(e.dataTransfer.types).includes('Files')) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
                setDragging(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
              }}
              onDrop={onDrop}
            >
              <textarea
                rows={14}
                value={text}
                maxLength={MAX_CHARS * MAX_PARTS}
                placeholder={'예)\n경력: 토끼카페 매니저 (2024.03~2025.02)\n- 재고 정리 방식을 바꿔 폐기량 줄임\n\n거북상사 지원 동기\n저는 카페에서 일하며...'}
                onChange={(e) => setText(e.target.value)}
                aria-label="이력서, 포트폴리오, 자소서"
              />
              {dragging && (
                <div className="li-drop-hint" aria-hidden>
                  <FolderOpen size={28} />
                  <strong>여기에 놓으면 바로 읽어요</strong>
                </div>
              )}
            </div>
            <div className="row li-tools">
              <label className="btn btn--ghost btn--sm">
                <FileText size={15} /> {reading ? `읽고 있어요 (${reading.at}/${reading.of})` : '파일 고르기'}
                <input type="file" accept={LETTER_ACCEPT} multiple hidden disabled={!!reading} onChange={(e) => void addFiles(Array.from(e.currentTarget.files ?? [])).then(() => (e.target.value = ''))} />
              </label>
              {folderOk && !touch && (
                <label className="btn btn--ghost btn--sm">
                  <FolderOpen size={15} /> 폴더 고르기
                  <input
                    type="file"
                    multiple
                    hidden
                    disabled={!!reading}
                    {...({ webkitdirectory: '' } as Record<string, string>)}
                    onChange={(e) => void addFiles(Array.from(e.currentTarget.files ?? [])).then(() => (e.target.value = ''))}
                  />
                </label>
              )}
              {myDocs.length > 0 && (
                <button className="btn btn--ghost btn--sm" onClick={() => setText((t) => [t.trim(), ...myDocs].filter(Boolean).join('\n\n'))}>
                  내 서류에 넣어 둔 글 가져오기
                </button>
              )}
              <span className="small muted">
                {text.length.toLocaleString()}자
                {parts.length > MAX_PARTS
                  ? `, 앞 ${(MAX_CHARS * MAX_PARTS).toLocaleString()}자 정도까지 보낼 수 있어요`
                  : parts.length > 1
                    ? `, 길어서 ${parts.length}번에 나눠 보내요`
                    : ''}
              </span>
            </div>
            {fileLines.length > 0 && <FileSummary lines={fileLines} />}
            {fileNote && <p className="small muted">{fileNote}</p>}
            <p className="small muted">파일은 이 기기에서만 읽고 어디에도 올리지 않아요. 경험을 찾을 때만 글을 AI에 보내요.</p>
            <AiPrivacyNote />
          </section>
          {error && <div className="alert">{error}</div>}
          {busy ? (
            <InlineWaiting
              text={sending ? `글이 길어서 나눠 보내고 있어요 (${sending.at}/${sending.of}). 한 번에 1~2분쯤 걸려요.` : '서류에서 경험을 찾고 있어요. 1~2분쯤 걸려요.'}
              onCancel={() => cancel()}
            />
          ) : (
            <button className="btn btn--primary" disabled={text.trim().length < 50 || !!reading} onClick={extract}>
              <Sparkles size={16} /> 경험 꺼내기
            </button>
          )}
        </div>
      ) : (
        <div className="cover-letter">
          <section className="fr-step">
            <h2>2. 경험 확인하기</h2>
            {partNote && <p className="small li-dropped">{partNote}</p>}
            {cards.length === 0 ? (
              <p className="small">글에서 경험을 찾지 못했어요. 다짐이나 성격 이야기보다 실제로 한 일이 적힌 글을 넣어 주세요.</p>
            ) : (
              <p className="small muted">하나씩 확인하고 고쳐 주세요. 고른 것만 저장해요. 비어 있는 칸은 나중에 대화로 채울 수 있어요.</p>
            )}
            {cards.map((c) => (
              <div key={c.key} className={`li-card ${c.on ? 'on' : ''}`}>
                <div className="li-card-head">
                  <button className={`li-check ${c.on ? 'on' : ''}`} aria-pressed={c.on} aria-label={c.on ? '이 경험 빼기' : '이 경험 고르기'} onClick={() => setCard(c.key, { on: !c.on })}>
                    <Check size={16} />
                  </button>
                  <input className="li-title" value={c.title} aria-label="경험 이름" onChange={(e) => setCard(c.key, { title: e.target.value })} />
                </div>
                {sameCard(c.sameAs) && (
                  <p className="small li-same">
                    {blanksFilled(sameCard(c.sameAs), c) > 0 ? `이미 있는 '${c.sameAs}'와 같은 경험이에요. 고르면 새로 만들지 않고 그 경험의 빈 칸만 채워요.` : `이미 있는 '${c.sameAs}'와 같은 경험이에요. 더 채울 칸이 없어요.`}
                  </p>
                )}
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
                        <textarea rows={2} value={c[k]} placeholder={k === 'result' ? '서류에 결과가 없었어요. 있었다면 적어 주세요' : ''} onChange={(e) => setCard(c.key, { [k]: e.target.value } as Partial<CardRow>)} />
                      </label>
                    ))}
                    {c.dropped.length > 0 && (
                      <p className="small li-dropped">서류에 없는 내용({c.dropped.slice(0, 3).join(', ')})이 들어가서 그 문장은 뺐어요. 실제로 있었던 일이면 직접 적어 주세요.</p>
                    )}
                    {c.quotes.length > 0 && (
                      <details className="li-quotes">
                        <summary className="small">서류에 쓴 문장 보기</summary>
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

          {letters.length > 0 && (
          <section className="fr-step">
            <h2>3. 보관할 자소서 답</h2>
            <p className="small muted">공고에 맞춰 고칠 때 다른 회사에 쓴 답으로 다시 찾을 수 있어요. 회사 이름이 비어 있으면 채워 주세요.</p>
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
          )}

          <div className="row fr-actions">
            <button className="btn btn--primary" disabled={!pickedCards.length && !pickedLetters.length} onClick={save}>
              {[pickedCards.length ? `경험 ${pickedCards.length}개 저장하기` : '', pickedLetters.length ? `답 ${pickedLetters.length}개 보관하기` : ''].filter(Boolean).join(', ') || '저장할 것을 골라 주세요'}
            </button>
            <button
              className="btn btn--ghost btn--sm"
              onClick={() => {
                setCards(null);
                setLetters([]);
                setPartNote('');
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

/** 읽은 파일과 못 읽은 파일 */
function FileSummary({ lines }: { lines: FileLine[] }) {
  const failed = lines.filter((l) => l.fail);
  const ok = lines.length - failed.length;
  return (
    <div className="li-files" role="status">
      <p className="small">
        {ok > 0 ? `파일 ${ok}개를 읽었어요.` : '아직 읽은 파일이 없어요.'}
        {failed.length > 0 && ` ${failed.length}개는 글을 꺼내지 못했어요.`}
      </p>
      {failed.length > 0 && (
        <ul className="small">
          {failed.map((l, i) => (
            <li key={`${l.name}${i}`}>
              <strong>{l.name}</strong> {l.fail}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** 처음 시작에서 서류를 넣고 저장한 뒤: 대화로 더 채우거나 다음으로 */
function StartDone({ summary }: { summary: string }) {
  const leave = () => {
    const after = pendingRoute();
    clearPendingRoute();
    go(after ?? 'today');
  };
  return (
    <div className="card li-done">
      <h2>{summary}</h2>
      <p className="muted">서류에 짧게 적힌 경험은 햄스터가 몇 가지 물어보고 더 채워 드려요. 나중에 나 탭에서 서류를 더 넣어도 돼요.</p>
      <div className="row">
        <button className="btn btn--primary" onClick={() => go('me/discover')}>
          대화로 더 채우기
        </button>
        <button className="btn btn--ghost" onClick={leave}>
          다음에 할게요
        </button>
      </div>
    </div>
  );
}
