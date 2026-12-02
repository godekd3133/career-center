import { ArrowLeft, Camera, Check, ClipboardList, Copy, Crosshair, Download, FileText, Mic, Plus, RotateCcw, Sparkles, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { answeredIn, countBytes, countChars, coverLetterText, followUpsIn, letterQuote, nextLetterQuestion, isByteLimit, digestProfile, formRewriteText, type CharUnit, type Experience, type FormQuestionInput, type FormRewriteItem, type Goal, withJosa } from '@cc/core';
import { api } from '../../lib/api.ts';
import { uid, useSettings } from '../../lib/store.ts';
import { useJourney } from '../../lib/journey.ts';
import { toast } from '../../lib/celebrate.ts';
import { InlineWaiting } from '../../components/Waiting.tsx';
import { useBusy } from '../../lib/useBusy.ts';
import { makeDocx } from '../../lib/docx.ts';
import { saveFile } from '../../lib/download.ts';
import { startLetterPractice, useLetterQuestions } from '../../lib/letterPractice.ts';
import './formRewrite.css';
import '../../probeMap.css';
import { kv } from '../../lib/kv.ts';
import { DocJourneyBar } from '../../components/DocJourneyBar.tsx';
import { savedNote } from '../../lib/sync.ts';

type Ask = { question: string; limit: string; unit: CharUnit; min: string; limitText: string };
const MAX_PHOTOS = 4;

/** 양식 사진을 AI가 읽을 만한 크기의 JPEG로 줄인다 (너비 1400px, 세로로 긴 양식은 서버가 잘라 읽는다) */
async function shrinkPhoto(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1400 / bmp.width, 7000 / bmp.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return canvas.toDataURL('image/jpeg', 0.85);
}

const askOf = (q: FormQuestionInput): Ask => ({ question: q.question, limit: q.limit ? String(q.limit) : '', unit: q.unit, min: q.min ? String(q.min) : '', limitText: q.limitText ?? '' });
const inputOf = (a: Ask): FormQuestionInput => ({ question: a.question.trim(), limit: Number(a.limit) || 0, unit: a.unit, min: Number(a.min) || 0, limitText: a.limitText });

/**
 * 쓰기 전 입력(붙여 넣은 양식, 나눈 문항, 덧붙일 사실)은 이 기기에 잠깐 둔다.
 * 휴대폰에서 양식을 복사하러 다른 앱에 다녀오는 사이 앱이 다시 열려도 처음부터 하지 않게. 사진은 커서 두지 않는다
 */
type Mode = 'free' | 'form';
type Draft = { formText: string; asks: Ask[]; extraFacts: string; mode?: Mode; excluded?: string[]; freeLimit?: string };
/** 양식 없이 쓸 때 문항 자리에 두는 이름 */
const FREE_QUESTION = '자기소개서';
const draftKey = (goalId: string) => `cc.formdraft.${goalId}`;
function readDraft(goalId: string): Draft | null {
  try {
    return JSON.parse(kv.getItem(draftKey(goalId)) || 'null');
  } catch {
    return null;
  }
}
function writeDraft(goalId: string, d: Draft | null) {
  try {
    if (d && (d.formText.trim() || d.asks.length || d.extraFacts.trim() || d.excluded?.length || d.freeLimit || d.mode === 'form')) kv.setItem(draftKey(goalId), JSON.stringify(d));
    else kv.removeItem(draftKey(goalId));
  } catch {
    // 저장 공간이 없어도 화면은 그대로 쓴다
  }
}

/**
 * 자소서 쓰기 (#/goal/<id>/form).
 * 기본은 양식 없이 고른 경험 카드로 자소서 한 편을 쓴다. 받은 양식이 있으면 양식 글이나 사진에서
 * 문항과 글자 수를 나누고 문항마다 답을 쓴다. 경험 카드는 처음엔 모두 고른 채로 두고 뺄 것만 뺀다.
 * 자료에 없는 숫자나 성과는 서버 후처리가 걸러 내고, 모자란 문항은 무엇이 더 필요한지 알려 준다.
 */
export function FormRewritePage({ goal, update }: { goal: Goal; update: (patch: Partial<Goal>) => void }) {
  const [settings] = useSettings();
  const j = useJourney();
  const { busy, error, run, cancel } = useBusy();
  const [making, setMaking] = useState<'split' | 'all' | string | null>(null);
  const [draft] = useState(() => readDraft(goal.id));
  const [formText, setFormText] = useState(draft?.formText ?? '');
  const [photos, setPhotos] = useState<string[]>([]);
  const [asks, setAsks] = useState<Ask[]>(() => (draft?.asks ?? []).map((a) => ({ ...a, min: a.min ?? '', limitText: a.limitText ?? '' })));
  const [extraFacts, setExtraFacts] = useState(draft?.extraFacts ?? '');
  // 양식을 넣다 말았으면 양식 쓰기로, 아니면 경험으로 한 편 쓰기가 기본
  const [mode, setMode] = useState<Mode>(() => draft?.mode ?? (draft?.formText.trim() || draft?.asks.length ? 'form' : 'free'));
  const [excluded, setExcluded] = useState<string[]>(() => draft?.excluded ?? goal.formRewrite?.excludedCards ?? []);
  const [freeLimit, setFreeLimit] = useState(draft?.freeLimit ?? '');
  useEffect(() => {
    const t = setTimeout(() => writeDraft(goal.id, { formText, asks, extraFacts, mode, excluded, freeLimit }), 400);
    return () => clearTimeout(t);
  }, [goal.id, formText, asks, extraFacts, mode, excluded, freeLimit]);
  const fileRef = useRef<HTMLInputElement>(null);
  const items = goal.formRewrite?.items ?? [];
  const docMode: Mode = goal.formRewrite?.mode ?? 'form';

  // 뺀 카드는 지운 카드와 섞이지 않게 지금 있는 카드 기준으로만 센다
  const picked = j.cards.filter((c) => !excluded.includes(c.id));
  const profileDigest = digestProfile({ ...j.profile, experiences: picked });
  // 전에 쓴 자소서: 다른 목표에서 쓴 글 (이 화면에서 쓴 답은 다시 넣지 않는다)
  const past = j.goals.filter((g) => g.id !== goal.id).map(coverLetterText).filter(Boolean);
  const pastWriting = past.join('\n\n').slice(0, 40000);
  const pastCount = past.length;
  const hasResume = !!(j.profile.resumeText || j.profile.portfolioText).trim();
  const thin = picked.length === 0 && !hasResume && !pastWriting;
  const freeQuestion = (): FormQuestionInput => ({ question: FREE_QUESTION, limit: Number(freeLimit) || 0, unit: 'withSpaces', min: 0, limitText: '' });

  const addPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    try {
      const shrunk = await Promise.all([...files].slice(0, MAX_PHOTOS - photos.length).map(shrinkPhoto));
      setPhotos((p) => [...p, ...shrunk].slice(0, MAX_PHOTOS));
    } catch {
      toast('사진을 읽지 못했어요', 'JPG나 PNG 사진으로 다시 넣어 주세요');
    }
  };

  const split = () => {
    setMaking('split');
    return run(async (signal) => {
      const r = await api.formSplit({ provider: settings.provider, text: formText, images: photos }, signal);
      if (!r.questions.length) throw new Error('글로 답하는 문항을 찾지 못했어요. 문항을 직접 넣어 주세요.');
      setAsks(r.questions.map(askOf));
    });
  };

  const write = (questions: FormQuestionInput[], replaceId?: string, writeMode: Mode = replaceId ? docMode : mode) => {
    setMaking(replaceId ?? 'all');
    return run(async (signal) => {
      const r = await api.formRewrite(
        {
          provider: settings.provider,
          mode: writeMode,
          company: goal.company,
          role: goal.role,
          postingText: goal.postingText,
          traits: goal.research?.talentTraits.map((t) => `${t.trait}: ${t.description}`).join(' | ') ?? '',
          profileDigest,
          pastWriting,
          extraFacts,
          questions,
        },
        signal,
      );
      const writtenAt = new Date().toISOString();
      const made: FormRewriteItem[] = questions.map((q, i) => ({ id: uid(), ...q, text: r.items[i]?.text ?? '', usedFacts: r.items[i]?.usedFacts ?? [], missing: r.items[i]?.missing ?? '', writtenAt }));
      const next = replaceId ? items.map((it) => (it.id === replaceId ? { ...made[0], id: it.id } : it)) : made;
      update({ formRewrite: { items: next, mode: writeMode, excludedCards: excluded.filter((id) => j.cards.some((c) => c.id === id)), updatedAt: new Date().toISOString() } });
      // 다 썼으면 쓰기 전 입력은 치운다 ("처음부터 다시"는 저장된 답에서 문항과 고른 카드를 다시 꺼낸다)
      if (!replaceId) writeDraft(goal.id, null);
    });
  };

  const edit = (id: string, text: string) => goal.formRewrite && update({ formRewrite: { ...goal.formRewrite, items: items.map((it) => (it.id === id ? { ...it, text } : it)), updatedAt: new Date().toISOString() } });
  const copy = async (text: string, what = '복사했어요') => {
    try {
      await navigator.clipboard.writeText(text);
      toast(what, '지원서 칸에 붙여 넣으면 돼요');
    } catch {
      toast('복사하지 못했어요', '글을 길게 눌러 직접 복사해 주세요');
    }
  };
  const download = async () => {
    const paras = docMode === 'free' ? items.flatMap((it) => it.text.trim().split(/\n+/).map((text) => ({ text }))) : items.flatMap((it, i) => [
      { text: `${i + 1}. ${it.question}`, bold: true, gapBefore: i > 0 },
      ...(it.text.trim() ? it.text.trim().split(/\n+/) : ['(아직 쓰지 않았어요)']).map((text) => ({ text })),
    ]);
    const doc = docMode === 'free' ? '자기소개서' : '지원서';
    const r = await saveFile(await makeDocx([{ text: `${goal.company} ${goal.role} ${doc}`, bold: true }, ...paras]), `${goal.company}_${goal.role}_${doc}.docx`.replace(/[\\/:*?"<>|\s]+/g, '_'));
    if (r === 'shared' || r === 'downloaded') toast('Word 파일로 저장했어요', docMode === 'free' ? '내 말로 한 번 더 다듬어 주세요' : '원래 양식에 옮겨 붙이면 돼요');
  };
  const validAsks = asks.filter((a) => a.question.trim().length > 1);
  // 이 답을 쓴 뒤에 내 자료(경험, 이력서)가 바뀌었는지. 문항마다 따로 본다
  const freshSince = (at?: string) => !!at && !!j.profile.updatedAt && j.profile.updatedAt > at;

  return (
    <div className="page narrow form-rewrite">
      <a href={`#/goal/${goal.id}`} className="back small">
        <ArrowLeft size={16} /> {goal.company}
      </a>
      {goal.submittedLetter ? (
        <SentLetter goal={goal} update={update} />
      ) : (
        <>
      <h1>자소서 쓰기</h1>
      <p className="muted">
        고른 경험으로 {goal.company}에 낼 자소서를 써 드려요. 받은 양식이 있으면 문항마다 맞춰 써요. 내가 적지 않은 경험이나 숫자는 쓰지 않아요.
      </p>
      <DocJourneyBar here="posting" />
      <p className="small">
        이미 쓴 글을 냈다면 <a href={`#/goal/${goal.id}/letter`}>낸 자소서 붙여 넣기</a>
      </p>

      {items.length === 0 ? (
        <div className="cover-letter">
          <div className="seg seg--wide fr-mode" role="group" aria-label="쓰는 방식">
            {(['free', 'form'] as const).map((m) => (
              <button key={m} className={mode === m ? 'on' : ''} aria-pressed={mode === m} disabled={!!busy} onClick={() => setMode(m)}>
                {m === 'free' ? <Sparkles size={15} /> : <ClipboardList size={15} />} {m === 'free' ? '경험으로 쓰기' : '양식에 맞춰 쓰기'}
              </button>
            ))}
          </div>

          {mode === 'form' && (
            <div key="form" className="fr-mode-body">
            <section className="fr-step">
              <h2>양식 넣기</h2>
              <textarea rows={6} value={formText} placeholder={'양식의 문항을 붙여 넣어 주세요\n예) 1. 지원 동기를 적어 주세요. (공백 포함 700자)'} onChange={(e) => setFormText(e.target.value)} aria-label="양식 글" />
              {photos.length > 0 && (
                <div className="fr-photos">
                  {photos.map((src, i) => (
                    <span key={i} className="fr-photo">
                      <img src={src} alt={`양식 사진 ${i + 1}`} />
                      <button className="icon-btn" aria-label="이 사진 빼기" onClick={() => setPhotos(photos.filter((_, k) => k !== i))}>
                        <X size={14} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => void addPhotos(e.currentTarget.files).then(() => fileRef.current && (fileRef.current.value = ''))} />
              {busy && making === 'split' ? (
                <InlineWaiting text="양식에서 문항을 나누고 있어요. 30초쯤 걸려요." onCancel={() => cancel()} />
              ) : (
                <div className="row">
                  <button className="btn btn--ghost btn--sm" disabled={photos.length >= MAX_PHOTOS || !!busy} onClick={() => fileRef.current?.click()}>
                    <Camera size={15} /> 사진으로 넣기
                  </button>
                  <button className="btn btn--primary btn--sm" disabled={(formText.trim().length < 5 && !photos.length) || !!busy} onClick={split}>
                    <ClipboardList size={15} /> 문항 나누기
                  </button>
                </div>
              )}
            </section>

            <section className="fr-step">
              <h2>문항 확인하기</h2>
              {asks.length === 0 && <p className="small muted">문항을 나누면 여기 나와요. 직접 넣어도 돼요.</p>}
              {asks.map((a, i) => (
                <div key={i} className="cover-ask">
                  <textarea rows={2} value={a.question} placeholder="문항" onChange={(e) => setAsks(asks.map((x, k) => (k === i ? { ...x, question: e.target.value } : x)))} />
                  <div className="row">
                    <span className="fr-limit">
                    <input
                      className="cover-limit"
                      inputMode="numeric"
                      value={a.limit}
                      placeholder="글자 수 (없으면 비워 두기)"
                      aria-label="글자 수 제한"
                      onChange={(e) => setAsks(asks.map((x, k) => (k === i ? { ...x, limit: e.target.value.replace(/\D/g, '') } : x)))}
                    />
                    {a.limit && <span className="small muted">자까지</span>}
                    </span>
                    <div className="seg" role="group" aria-label="글자 수 세는 법">
                      {(['withSpaces', 'withoutSpaces'] as const).map((u) => (
                        <button key={u} className={a.unit === u ? 'on' : ''} aria-pressed={a.unit === u} onClick={() => setAsks(asks.map((x, k) => (k === i ? { ...x, unit: u } : x)))}>
                          {u === 'withSpaces' ? '공백 포함' : '공백 제외'}
                        </button>
                      ))}
                    </div>
                    <button className="icon-btn btn btn--ghost btn--sm" aria-label="이 문항 빼기" onClick={() => setAsks(asks.filter((_, k) => k !== i))}>
                      <X size={16} />
                    </button>
                  </div>
                  {/* 글자 수를 그대로 옮긴 문항은 조용히, 바이트를 바꿨거나 최소가 있으면 알려 준다 */}
                  {(isByteLimit(a.limitText) || a.min) && (
                    <p className="small muted fr-limit-note">
                      {isByteLimit(a.limitText) && <>양식에는 "{a.limitText}"라고 적혀 있어요{a.limit ? `. 한글 한 글자를 2바이트로 쳐서 ${a.limit}자로 맞췄어요` : ''}. </>}
                      {a.min && <>최소 {a.min}자는 넘게 써요.</>}
                    </p>
                  )}
                </div>
              ))}
              {asks.length < 10 && (
                <button className="btn btn--ghost btn--sm" onClick={() => setAsks([...asks, { question: '', limit: '', unit: 'withSpaces', min: '', limitText: '' }])}>
                  <Plus size={15} /> 문항 직접 넣기
                </button>
              )}
            </section>

            </div>
          )}

          <section className="fr-step">
            <h2>녹일 경험 고르기</h2>
            <CardPicker cards={j.cards} excluded={excluded} onChange={setExcluded} />
            <p className="small">
              {picked.length ? `경험 카드 ${picked.length}개` : '고른 경험 카드 없이'}
              {hasResume ? ', 이력서' : ''}
              {pastCount ? `, 전에 쓴 자소서 ${pastCount}개` : ''}로 써요.
              {thin && (
                <>
                  {' '}
                  아직 쓸 자료가 거의 없어요. <a href={`#/me/discover/doc/${goal.id}/form`}>대화로 경험 찾기</a>를 먼저 하면 훨씬 내 이야기다워져요.
                </>
              )}
            </p>
            {mode === 'free' && (
              <span className="fr-limit">
                <input className="cover-limit" inputMode="numeric" value={freeLimit} placeholder="글자 수 (비워 두면 1,500자쯤)" aria-label="글자 수 제한" onChange={(e) => setFreeLimit(e.target.value.replace(/\D/g, '').slice(0, 4))} />
                {freeLimit && <span className="small muted">자까지, 공백 포함</span>}
              </span>
            )}
            <textarea rows={3} value={extraFacts} placeholder={mode === 'free' ? '이번 자소서에만 더 넣고 싶은 사실이 있으면 적어 주세요 (선택)' : '이번 양식에만 더 넣고 싶은 사실이 있으면 적어 주세요 (선택)'} onChange={(e) => setExtraFacts(e.target.value)} aria-label="더 넣을 사실" />
          </section>

          {error && <div className="alert">{error}</div>}
          {busy && making === 'all' ? (
            <InlineWaiting text={mode === 'free' ? '고른 경험으로 자소서를 쓰고 있어요. 1분쯤 걸려요.' : '내 자료로 문항마다 쓰고 있어요. 1~2분 걸려요.'} onCancel={() => cancel()} />
          ) : mode === 'free' ? (
            <button className="btn btn--primary" disabled={thin || !!busy} onClick={() => write([freeQuestion()])}>
              <Sparkles size={16} /> 자소서 쓰기
            </button>
          ) : (
            <button className="btn btn--primary" disabled={!validAsks.length || !!busy} onClick={() => write(validAsks.map(inputOf))}>
              <Sparkles size={16} /> 문항마다 쓰기
            </button>
          )}
        </div>
      ) : (
        <div className="cover-letter">
          {error && <div className="alert">{error}</div>}
          {items.map((it, i) => (
            <div key={it.id} className="version">
              <strong className="cover-q">{docMode === 'free' ? `${goal.company} 자기소개서` : `${i + 1}. ${it.question}`}</strong>
              {busy && making === it.id ? (
                <InlineWaiting text="이 문항을 다시 쓰고 있어요. 1분쯤 걸려요." onCancel={() => cancel()} />
              ) : (
                <ItemText key={it.text} item={it} onSave={(text) => edit(it.id, text)} />
              )}
              <div className="row small">
                <button className="link-btn small" disabled={!it.text.trim()} onClick={() => copy(it.text)}>
                  <Copy size={13} /> 복사
                </button>
                <button className="link-btn small" disabled={!!busy} onClick={() => write([{ question: it.question, limit: it.limit, unit: it.unit, min: it.min, limitText: it.limitText }], it.id)}>
                  <RotateCcw size={13} /> 다시 쓰기
                </button>
              </div>
              {it.usedFacts.length > 0 && (
                <div className="chips">
                  {it.usedFacts.map((c) => (
                    <span key={c} className="chip static">
                      {c}
                    </span>
                  ))}
                </div>
              )}
              {it.missing && (
                <p className="small fr-missing">
                  {it.missing} <a href={`#/me/discover/doc/${goal.id}/form/${it.id}`}>대화로 채우기</a>
                  {/* 답을 쓴 뒤에 경험을 더 넣었으면 그걸로 다시 쓰게 한다 */}
                  {freshSince(it.writtenAt ?? goal.formRewrite?.updatedAt) && (
                    <button className="btn btn--primary btn--sm fr-refill" disabled={!!busy} onClick={() => write([{ question: it.question, limit: it.limit, unit: it.unit, min: it.min, limitText: it.limitText }], it.id)}>
                      <Sparkles size={14} /> 새로 넣은 경험으로 다시 쓰기
                    </button>
                  )}
                </p>
              )}
              <LetterAsks goal={goal} text={it.text} />
            </div>
          ))}
          <div className="row fr-actions">
            <button className="btn btn--sm" onClick={() => copy(docMode === 'free' ? items.map((it) => it.text.trim()).join('\n\n') : formRewriteText(items), '전체를 복사했어요')}>
              <Copy size={15} /> 전체 복사
            </button>
            <button className="btn btn--ghost btn--sm" onClick={() => void download()}>
              <Download size={15} /> Word로 내려받기
            </button>
            <button
              className="btn btn--ghost btn--sm"
              disabled={!!busy}
              onClick={() => {
                const before = goal.formRewrite;
                setMode(docMode);
                setExcluded(before?.excludedCards ?? []);
                if (docMode === 'form') setAsks(items.map(askOf));
                else setFreeLimit(items[0]?.limit ? String(items[0].limit) : '');
                update({ formRewrite: undefined });
                toast('글을 치웠어요', docMode === 'form' ? '문항과 경험을 고친 뒤 다시 써요' : '경험을 다시 고른 뒤 써요', { ms: 6000, action: { label: '되돌리기', run: () => update({ formRewrite: before }) } });
              }}
            >
              <FileText size={15} /> 처음부터 다시
            </button>
          </div>
          <p className="small">
            <a href={`#/goal/${goal.id}/tailor`}>공고에 맞춰 고치기</a>에서 문항마다 {withJosa(goal.company, '이', '가')} 보는 것이 잘 드러나는지 보고 고칠 곳을 고를 수 있어요.
          </p>
          <a className="card card--link probe-entry" href={`#/goal/${goal.id}/probe`}>
            <Crosshair size={20} aria-hidden />
            <span>
              <strong>면접관이 찌를 곳 보기</strong>
              <span className="small muted"> 숫자, 큰 말, "우리가 했다"처럼 면접관이 파고들 문장에 밑줄을 쳐 드려요. 내기 전에 메워 봐요.</span>
            </span>
          </a>
          <p className="muted small">{savedNote()} 내 말로 한 번 더 고친 뒤에 내 주세요.</p>
          <LetterNextCard goal={goal} update={update} />
        </div>
      )}
        </>
      )}
    </div>
  );
}

/** 이번 글에 녹일 경험 카드. 처음엔 모두 골라 두고, 누르면 빼거나 다시 넣는다 */
function CardPicker({ cards, excluded, onChange }: { cards: Experience[]; excluded: string[]; onChange: (ids: string[]) => void }) {
  if (!cards.length) return <p className="small muted">아직 경험 카드가 없어요. 이력서와 전에 쓴 자소서로 써요.</p>;
  const all = cards.every((c) => !excluded.includes(c.id));
  return (
    <div className="fr-cards">
      <div className="row fr-cards-head">
        <span className="small muted">
          {cards.length}개 중 {cards.filter((c) => !excluded.includes(c.id)).length}개 골랐어요
        </span>
        <button className="link-btn small" onClick={() => onChange(all ? cards.map((c) => c.id) : [])}>
          {all ? '모두 빼기' : '모두 고르기'}
        </button>
      </div>
      <div className="fr-card-list">
        {cards.map((c, i) => {
          const on = !excluded.includes(c.id);
          return (
            <button
              key={c.id}
              className={`fr-card ${on ? 'on' : ''}`}
              style={{ animationDelay: `${Math.min(i, 8) * 35}ms` }}
              aria-pressed={on}
              onClick={() => onChange(on ? [...excluded, c.id] : excluded.filter((id) => id !== c.id))}
            >
              <span className="fr-card-check" aria-hidden>
                <Check size={14} />
              </span>
              <span className="fr-card-text">
                <strong>{c.title}</strong>
                {(c.org || c.period) && <span className="small muted">{[c.org, c.period].filter(Boolean).join(', ')}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** 다른 곳에서 써서 낸 자소서. 고치지 않고 낸 그대로 보여 주고, 문장마다 나올 질문을 붙인다 */
function SentLetter({ goal, update }: { goal: Goal; update: (patch: Partial<Goal>) => void }) {
  const text = goal.submittedLetter?.text ?? '';
  return (
    <>
      <h1>{goal.company}에 낸 자소서</h1>
      <p className="muted">면접관은 이 글을 읽고 물어봐요. 내가 쓴 문장마다 나올 질문에 말로 답해 봐요.</p>
      <div className="cover-letter">
        <div className="version">
          <p className="fr-sent">{text}</p>
          <div className="row small">
            <a className="link-btn small" href={`#/goal/${goal.id}/letter`}>
              <FileText size={13} /> 고치거나 빼기
            </a>
          </div>
          <LetterAsks goal={goal} text={text} />
        </div>
        <LetterNextCard goal={goal} update={update} />
      </div>
    </>
  );
}

/** 고치는 동안은 화면에만 두고, 칸을 벗어날 때 저장한다. 글자 수는 공백 포함과 공백 제외를 함께 보여 준다 */
function ItemText({ item, onSave }: { item: FormRewriteItem; onSave: (text: string) => void }) {
  const [text, setText] = useState(item.text);
  const area = useRef<HTMLTextAreaElement>(null);
  // 휴대폰에서 칸 안을 따로 스크롤하지 않게 글 길이만큼 늘린다
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [text]);
  const c = countChars(text);
  const used = c[item.unit];
  const over = item.limit > 0 && used > item.limit;
  const short = !!item.min && text.trim().length > 0 && used < item.min;
  const unitName = item.unit === 'withSpaces' ? '공백 포함' : '공백 제외';
  return (
    <>
      <textarea ref={area} className="fr-answer" rows={4} value={text} placeholder="쓸 자료가 모자라서 비워 뒀어요. 직접 써도 돼요." onChange={(e) => setText(e.target.value)} onBlur={() => text !== item.text && onSave(text)} aria-label={item.question} />
      <span className="small fr-count">
        <span className={item.unit === 'withSpaces' ? 'fr-unit' : 'muted'}>공백 포함 {c.withSpaces.toLocaleString()}자</span>
        <span className={item.unit === 'withoutSpaces' ? 'fr-unit' : 'muted'}>공백 제외 {c.withoutSpaces.toLocaleString()}자</span>
        {item.limit > 0 && (
          <span className={over ? 'cover-over' : 'muted'}>
            {over ? `${unitName} ${item.limit.toLocaleString()}자 제한, ${(used - item.limit).toLocaleString()}자 줄여야 해요` : `${unitName} ${item.limit.toLocaleString()}자까지`}
          </span>
        )}
        {short && <span className="cover-over">최소 {item.min!.toLocaleString()}자까지 {(item.min! - used).toLocaleString()}자 더 써야 해요</span>}
        {isByteLimit(item.limitText) && <span className="muted">{countBytes(text).toLocaleString()}바이트 (양식: {item.limitText})</span>}
      </span>
    </>
  );
}

/** 문항 답 안의 내 문장에서 나온 면접 질문. 누르면 그 질문 하나만 바로 말로 답한다 */
function LetterAsks({ goal, text }: { goal: Goal; text: string }) {
  const [settings] = useSettings();
  const j = useJourney();
  const asks = followUpsIn(goal, text);
  if (!asks.length) return null;
  return (
    <ul className="fr-asks">
      {asks.map(({ item, index }) => {
        const done = answeredIn(j.sessions, goal.id, item.question);
        return (
          <li key={item.sentence}>
            <span className="fr-asks-quote small">“{letterQuote(item.sentence, 40)}”, 면접에서 이렇게 물어요</span>
            <strong>{item.question}</strong>
            <button className={`btn btn--sm ${done ? 'btn--ghost' : ''}`} onClick={() => startLetterPractice(goal, [{ item, index }], settings.provider)}>
              {done ? <Check size={14} /> : <Mic size={14} />} {done ? '답했어요, 다시 답하기' : '말로 답해 보기'}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** 자소서 끝: 면접관이 파고들 내 문장을 찾고, 아직 답하지 않은 질문 하나부터 말로 답한다 */
function LetterNextCard({ goal, update }: { goal: Goal; update: (patch: Partial<Goal>) => void }) {
  const [settings] = useSettings();
  const j = useJourney();
  const { list, make, busy, error, cancel } = useLetterQuestions(goal, update);
  const next = nextLetterQuestion(goal, j.sessions);
  return (
    <div className="fr-next">
      <strong>{list.length ? `내 자소서에서 나올 질문 ${list.length}개` : '면접관은 자소서에 쓴 문장부터 물어요'}</strong>
      <p className="small muted">
        {!list.length
          ? '내가 쓴 숫자와 "주도했다" 같은 말을 먼저 찾아 드릴게요. 문항마다 나올 질문이 붙어요.'
          : next
            ? `${next.total}개 중 ${next.answered}개에 말로 답했어요. 다음은 "${letterQuote(next.item.sentence)}" 문장이에요.`
            : '모두 말로 답했어요. 글을 고쳤다면 질문을 다시 뽑아 봐요.'}
      </p>
      {error && <div className="alert">{error}</div>}
      {busy ? (
        <InlineWaiting text="자소서를 문장마다 읽고 있어요. 1분쯤 걸려요." onCancel={() => cancel()} />
      ) : (
        <div className="row">
          {!list.length ? (
            <button className="btn btn--primary btn--sm" onClick={make}>
              <Sparkles size={15} /> 나올 질문 찾기
            </button>
          ) : next ? (
            <button className="btn btn--primary btn--sm" onClick={() => startLetterPractice(goal, [next], settings.provider)}>
              <Mic size={15} /> 이 질문 말로 답해 보기
            </button>
          ) : (
            <button className="btn btn--sm" onClick={make}>
              <RotateCcw size={15} /> 질문 다시 뽑기
            </button>
          )}
          <a className="btn btn--ghost btn--sm" href={`#/me/resume/${goal.id}`}>
            <FileText size={15} /> {goal.company}용 이력서도 만들기
          </a>
        </div>
      )}
    </div>
  );
}
