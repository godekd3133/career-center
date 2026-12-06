import { toast } from '../lib/celebrate.ts';
import { ArrowLeft, ArrowRight, Check, FileText, Mic, Pencil, RotateCcw, Square, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  applyDiscoveryCards,
  goalLetterWritten,
  nextDocGoal,
  cardInResume,
  DISCOVERY_STAGES,
  discoveryCardRefs,
  EXPERIENCE_GAP_LINE,
  experienceLoopFocus,
  experienceLoopPick,
  retryHref,
  joinPicks,
  leadProgress,
  removeDiscoveryCard,
  setCardInResume,
  togglePick,
  type CardEvent,
  type DiscoveryStage,
  type DiscoveryVisual,
  type Experience,
  type Profile,
  type ResumeLead,
  type SessionCard,
} from '@cc/core';
import { api } from '../lib/api.ts';
import { getSession, saveSession, uid } from '../lib/store.ts';
import { kv } from '../lib/kv.ts';
import { AnswerRecorder, micErrorMessage } from '../lib/recorder.ts';
import { transcribeAnswer } from '../lib/voice.ts';
import { DocJourneyBar } from '../components/DocJourneyBar.tsx';
import { takeOpening, useDiscoveryArgs } from '../lib/discoveryOpening.ts';
import { useJourney } from '../lib/journey.ts';
import { DemoNote } from '../components/DemoNote.tsx';
import { Coach } from '../components/Character.tsx';
import { useBusy } from '../lib/useBusy.ts';
import '../cards.css';
import { CardStory, CompareBars, numOf } from '../components/CardPicture.tsx';
import { safeHref } from '../lib/safeHref.ts';

interface Msg {
  role: 'coach' | 'user';
  text: string;
  events?: CardEvent[];
  /** 질문과 함께 보여 준 그림 (지원자가 말한 것만) */
  visual?: DiscoveryVisual;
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

/** 대화를 이 기기에 둔다. 화면을 떠났다 와도, 앱을 껐다 켜도 하던 데서 이어 간다 */
const CHAT_KEY = 'cc.discover.chat.v1';
/** 이보다 오래된 대화는 새로 시작한다 */
const CHAT_KEEP_MS = 14 * 24 * 60 * 60 * 1000;

interface SavedChat {
  at: number;
  msgs: Msg[];
  suggestions: string[];
  multi: boolean;
  leads: ResumeLead[];
  stage?: DiscoveryStage;
  topic?: string;
  numLabel?: string | null;
  how?: HowAsk | null;
  session: Record<string, SessionCard>;
  paragraphs: Record<string, string>;
  undoneTitles: string[];
}

function chatKey(goalId?: string, itemId?: string) {
  return [CHAT_KEY, goalId ?? 'me', itemId ?? ''].join(':');
}

function readChat(key: string): SavedChat | null {
  try {
    const raw = kv.getItem(key);
    if (!raw) return null;
    const c = JSON.parse(raw) as SavedChat;
    if (!Array.isArray(c.msgs) || !c.msgs.length || Date.now() - (c.at ?? 0) > CHAT_KEEP_MS) return null;
    return c;
  } catch {
    return null;
  }
}

function writeChat(key: string, c: SavedChat | null) {
  try {
    if (c) kv.setItem(key, JSON.stringify(c));
    else kv.removeItem(key);
  } catch {
    /* 저장하지 못해도 대화는 이어 간다 */
  }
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
export function DiscoverPage({ forDocGoalId, fromForm, formItemId, fromSessionId }: { forDocGoalId?: string; fromForm?: boolean; formItemId?: string; fromSessionId?: string }) {
  const j = useJourney();
  const docGoal = forDocGoalId ? j.goals.find((g) => g.id === forDocGoalId) : undefined;
  const formItem = formItemId ? docGoal?.formRewrite?.items.find((it) => it.id === formItemId) : undefined;
  // 모의면접 결과에서 왔으면 약했던 답과 그 경험. 그 경험에서 빈 것부터 묻는다
  const [loop] = useState(() => {
    const s = fromSessionId ? getSession(fromSessionId) : undefined;
    return s ? experienceLoopPick(s, j.cards) : null;
  });
  const focus = formItem
    ? `지금은 이 자소서 문항에 쓸 경험을 찾고 있어요. 이것부터 물어 주세요: "${formItem.question.slice(0, 120)}" ${formItem.missing.slice(0, 160)}`
    : loop
      ? experienceLoopFocus(loop)
      : undefined;
  const args = useDiscoveryArgs(forDocGoalId, focus);
  const forDoc = !!forDocGoalId;
  const key = chatKey(forDocGoalId, formItemId ?? (fromSessionId ? `loop-${fromSessionId}` : undefined));
  const [saved] = useState(() => readChat(key));
  const [msgs, setMsgs] = useState<Msg[]>(saved?.msgs ?? []);
  const [input, setInput] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>(saved?.suggestions ?? []);
  const [multi, setMulti] = useState(saved?.multi ?? true);
  const [picked, setPicked] = useState<string[]>([]);
  const [leads, setLeads] = useState<ResumeLead[]>(saved?.leads ?? []);
  // 지금 묻는 단계와 경험. 한 경험을 경험 고르기 → 상황 → 한 일 → 결과 → 더 깊이 순서로 묻는다
  const [stage, setStage] = useState<DiscoveryStage | null>(saved?.stage ?? null);
  const [topic, setTopic] = useState(saved?.topic ?? '');
  // 결과 단계에서 숫자를 물으면 전과 후 두 칸으로 받는다
  const [numLabel, setNumLabel] = useState<string | null>(saved?.numLabel ?? null);
  const [before, setBefore] = useState('');
  const [after, setAfter] = useState('');
  // 글 말고 다른 방법으로 답하기: 객관식, 순서 놓기, 다섯 칸 눈금, 내 몫 비율
  const [how, setHow] = useState<HowAsk | null>(saved?.how ?? null);
  const [order, setOrder] = useState<string[]>([]);
  const [level, setLevel] = useState<number | null>(null);
  const [share, setShare] = useState<number | null>(null);
  const [undone, setUndone] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Experience | null>(null);
  const { busy, error, run, cancel } = useBusy();
  const endRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  // 아래에 붙은 입력칸이 보기 때문에 높아져도 코치 질문이 그 뒤에 가리지 않게, 입력칸 높이만큼 띄워서 스크롤한다
  useEffect(() => {
    const el = composerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let last = 0;
    const ro = new ResizeObserver(() => {
      // 휴대폰에서는 입력칸 아래에 탭 막대가 있어서, 입력칸 위쪽부터 화면 아래까지를 잰다
      const h = Math.round(Math.max(el.offsetHeight, window.innerHeight - el.getBoundingClientRect().top)) + 12;
      if (h === last) return;
      last = h;
      pageRef.current?.style.setProperty('--composer-h', `${h}px`);
      // 입력칸이 커져 마지막 질문을 덮으면 그만큼 다시 내린다
      endRef.current?.scrollIntoView({ block: 'end' });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // 이 대화에서 다룬 카드와, 서류에 넣은 문단
  const session = useRef<Record<string, SessionCard>>(saved?.session ?? {});
  const paragraphs = useRef<Record<string, string>>(saved?.paragraphs ?? {});
  // 되돌린 카드 이름: AI가 같은 카드를 다시 만들지 않게
  const undoneTitles = useRef<Set<string>>(new Set(saved?.undoneTitles ?? []));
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
    // 모의면접 결과에서 왔으면 그 면접의 돌아보기에 "경험을 채웠다"를 남긴다. 다음 할 일이 그 질문 다시 답하기로 넘어간다
    const s = fromSessionId && events.length ? getSession(fromSessionId) : undefined;
    if (s && !s.loopReview?.filledAt) saveSession({ ...s, loopReview: { ...s.loopReview, filledAt: new Date().toISOString() } });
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
      setMsgs([...history, { role: 'coach', text: turn.reply, events, visual: turn.visual?.kind && turn.visual.kind !== 'none' ? turn.visual : undefined }]);
      setNumLabel(turn.input === 'beforeAfter' ? (turn.inputLabel ?? '') : null);
      setBefore('');
      setAfter('');
      setHow(howOf(turn));
      clearHow();
      setSuggestions(turn.suggestions ?? []);
      setMulti(turn.multi ?? true);
      setPicked([]);
      if (turn.stage) setStage(turn.stage);
      setTopic(turn.topic ?? '');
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
    // 이어 하는 대화: 마지막이 내 답이면(답을 기다리다 떠났으면) 다시 묻고, 아니면 그대로 이어 간다
    if (!msgs.length || msgs[msgs.length - 1]!.role === 'user') void ask(msgs);
  }, []);
  // 대화가 바뀔 때마다 이 기기에 둔다
  useEffect(() => {
    if (!msgs.length) return;
    writeChat(key, {
      at: Date.now(),
      msgs,
      suggestions,
      multi,
      leads,
      stage: stage ?? undefined,
      topic,
      numLabel,
      how,
      session: session.current,
      paragraphs: paragraphs.current,
      undoneTitles: [...undoneTitles.current],
    });
  }, [msgs, suggestions, multi, leads, undone, stage, topic, numLabel, how]);

  /** 처음부터 다시: 만든 카드는 그대로 두고 대화만 새로 */
  const restart = () => {
    cancel();
    stopVoice(true);
    writeChat(key, null);
    session.current = {};
    paragraphs.current = {};
    undoneTitles.current = new Set();
    setMsgs([]);
    setSuggestions([]);
    setLeads([]);
    setStage(null);
    setTopic('');
    setNumLabel(null);
    setHow(null);
    setPicked([]);
    setInput('');
    setUndone(new Set());
    void ask([]);
  };

  // 말로 답하기: 받아 적은 말을 입력칸에 넣고, 고친 뒤 보낸다
  const [recording, setRecording] = useState(false);
  const [hearing, setHearing] = useState(false);
  const [micErr, setMicErr] = useState('');
  const rec = useRef<AnswerRecorder | null>(null);
  const typedBefore = useRef('');
  useEffect(() => () => rec.current?.cancel(), []);
  const startVoice = async () => {
    setMicErr('');
    typedBefore.current = input.trim();
    const join = (said: string) => [typedBefore.current, said.trim()].filter(Boolean).join(' ');
    const r = new AnswerRecorder((u) => setInput(join(`${u.transcript} ${u.interim}`)), setMicErr);
    rec.current = r;
    try {
      await r.start();
      setRecording(true);
    } catch (e) {
      rec.current = null;
      setMicErr(`${micErrorMessage(e)} 글로 적어도 돼요.`);
    }
  };
  const stopVoice = async (drop = false) => {
    const r0 = rec.current;
    if (!r0) return;
    rec.current = null;
    setRecording(false);
    if (drop) {
      r0.cancel();
      return;
    }
    setHearing(true);
    try {
      const r = await r0.stop();
      const server = await transcribeAnswer(r.audio).catch(() => null);
      const heard = (server?.text || r.transcript).trim();
      if (heard) setInput([typedBefore.current, heard].filter(Boolean).join(' '));
      else setMicErr('목소리가 잘 들리지 않았어요. 다시 말하거나 글로 적어 주세요.');
    } catch {
      setMicErr('받아 적지 못했어요. 다시 말하거나 글로 적어 주세요.');
    } finally {
      setHearing(false);
    }
  };
  useEffect(() => {
    // 최신 브라우저에서는 scroll 메서드가 Promise를 돌려주므로 반환값을 넘기지 않는다
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [msgs, busy, suggestions]);

  // 전과 후 숫자 칸에 적은 것은 한 문장으로 붙여 보낸다
  const numLine = numLabel !== null && (before.trim() || after.trim()) ? `${numLabel || '숫자'}: 전 ${before.trim() || '모름'}, 후 ${after.trim() || '모름'}` : '';
  const howLine = how ? howAnswer(how, { order, level, share }) : '';
  const answer = [numLine, howLine, joinPicks(picked, input)].filter((x) => x.trim()).join('. ');
  function clearHow() {
    setOrder([]);
    setLevel(null);
    setShare(null);
  }
  const send = (said?: string) => {
    const t = (said ?? answer).trim();
    if (!t || busy || recording || hearing) return;
    const history = [...msgs, { role: 'user' as const, text: t }];
    setMsgs(history);
    setInput('');
    setPicked([]);
    setSuggestions([]);
    setBefore('');
    setAfter('');
    setNumLabel(null);
    setHow(null);
    clearHow();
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
  // 기다리는 동안 몇 초 지났는지. 길어지면 무엇을 하는 중인지 한 줄로 알린다
  const [waited, setWaited] = useState(0);
  useEffect(() => {
    setWaited(0);
    if (!busy) return;
    const t = setInterval(() => setWaited((w) => w + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);
  const lastSaid = [...msgs].reverse().find((m) => m.role === 'user')?.text.trim() ?? '';
  const waitLine =
    waited < 4
      ? ''
      : !lastSaid
        ? '내 서류와 카드를 읽고 첫 질문을 고르고 있어요'
        : waited < 12
          ? `"${lastSaid.length > 24 ? `${lastSaid.slice(0, 24)}…` : lastSaid}"를 카드에 맞춰 보고 있어요`
          : '면접관이 더 물어볼 만한 걸 고르고 있어요. 조금만 기다려 주세요';
  // 이 대화에서 만든 카드 (되돌린 것 빼고). 하나라도 있으면 다음 걸음을 보여 준다
  const madeHere = Object.keys(session.current).filter((id) => !undone.has(id) && j.cards.some((c) => c.id === id)).length;
  const docGoal2 = nextDocGoal(j.goals);
  const hasDocs = !!args.sources;
  const lastEventAt = msgs.reduce((at, m, i) => (m.events?.length ? i : at), -1);

  return (
    <div className="page narrow chat-page" ref={pageRef}>
      {forDoc ? (
        <a href={fromForm ? `#/goal/${forDocGoalId}/form` : `#/goal/${forDocGoalId}`} className="back small">
          <ArrowLeft size={16} /> {fromForm ? '자소서 쓰기' : docGoal ? `${docGoal.company} 면접 연습` : '면접 연습'}
        </a>
      ) : fromSessionId ? (
        <a href={`#/report/${fromSessionId}`} className="back small">
          <ArrowLeft size={16} /> 모의면접 결과
        </a>
      ) : (
        <a href="#/me/cards" className="back small">
          <ArrowLeft size={16} /> 경험 카드
        </a>
      )}
      <h1>{forDoc ? '대화로 서류 채우기' : loop?.card ? `'${loop.card.title}' 더 꺼내기` : '대화로 경험 찾기'}</h1>
      <p className="muted">
        {forDoc
          ? '편하게 답해 주세요. 이야기가 모이면 문단으로 정리해서 이력서와 자기소개서에 바로 넣어 드려요.'
          : loop?.card
            ? '편하게 답해 주세요. 새로 나온 이야기는 이 경험 카드에 바로 고쳐 넣어 드려요.'
            : '편하게 답해 주세요. 이야기가 모이면 경험 카드를 바로 만들고 이력서에도 넣어 드려요.'}
      </p>
      {loop ? (
        <div className="card disc-loop">
          <span className="small muted">모의면접 {loop.n}번 답</span>
          <strong>{EXPERIENCE_GAP_LINE[loop.gap]}</strong>
          <span className="small muted">{loop.card ? '이 경험에서 빈 곳부터 물어볼게요. 채우면 카드가 고쳐지고, 다음 서류와 면접에 그대로 쓰여요.' : '이 질문에 쓸 경험 카드가 없었어요. 대화로 하나 만들어 둬요.'}</span>
        </div>
      ) : (
        !forDoc && <DocJourneyBar here="experience" />
      )}
      <DemoNote what="내 답에 맞춰 되묻고 경험 카드를 다듬어 드려요" />
      {saved && msgs.length > 1 && (
        <div className="row disc-resume-chat">
          <span className="small muted">지난번 대화에 이어서 물어볼게요.</span>
          <button className="link-btn small" onClick={restart} disabled={busy && msgs.length === 0}>
            <RotateCcw size={13} /> 처음부터 하기
          </button>
        </div>
      )}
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
            이력서, 포트폴리오, 예전 자소서가 있으면 거기 적힌 경험부터 꺼내 두고 빈 곳만 물어볼게요.
          </p>
          <div className="row">
            <a className="btn btn--sm" href="#/me/import">
              서류로 경험 채우기
            </a>
          </div>
        </div>
      )}
      <div className="chat">
        {msgs.map((m, i) => (
          <div key={i} className={`bubble-row ${m.role}`}>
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
                  <div className="disc-card-top">
                    <span className="disc-card-badge" aria-hidden>
                      {e.kind === 'made' ? <Check size={13} strokeWidth={3} /> : <Pencil size={12} strokeWidth={2.5} />}
                    </span>
                    <span className="disc-card-what">{e.kind === 'made' ? (forDoc ? '서류에 넣었어요' : '경험 카드를 만들었어요') : '카드를 고쳤어요'}</span>
                  </div>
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
                      <h3 className="disc-card-title">{c.title}</h3>
                      {(c.org || c.period || c.role) && <p className="small muted disc-meta">{[c.org, c.period, c.role].filter(Boolean).join(', ')}</p>}
                      <CardStory c={c} />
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
            {/* 카드를 먼저, 다음 질문을 그 아래에: 입력칸 바로 위에 지금 답할 질문이 오게 */}
            {m.visual && <DiscVisual v={m.visual} onPick={i === msgs.length - 1 && !busy ? (what) => send(`${what} 이야기할게요`) : undefined} />}
            <div className="bubble-line">
              {m.role === 'coach' && <Coach pose={m.events?.length ? 'cheer' : 'note'} size={44} />}
              <div className="bubble">{m.text}</div>
            </div>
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
            {waitLine && <p className="small muted disc-wait">{waitLine}</p>}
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
        <div ref={endRef} className="disc-end" />
      </div>
      {error && (
        <div className="alert">
          {error}{' '}
          <button className="btn btn--sm" onClick={() => ask(msgs)}>
            다시 시도
          </button>
        </div>
      )}
      <div className="composer" ref={composerRef}>
        {stage && msgs.length > 0 && <StageBar stage={stage} topic={topic} busy={busy} onNext={() => send('다른 경험 이야기할게요')} />}
        {loop && fromSessionId && madeHere > 0 && !busy && !recording ? (
          <div className="disc-next">
            <span className="small">
              {loop.card ? '경험 카드를 채웠어요' : `이번 대화로 카드 ${madeHere}개를 모았어요`}
            </span>
            {/* 그 면접 결과 안에서 다시 답해야 처음 답과 나란히 비교된다 */}
            <a className="disc-next-link primary" href={retryHref(fromSessionId, loop.questionId)}>
              {loop.n}번 질문 다시 답하기 <ArrowRight size={14} />
            </a>
          </div>
        ) : !forDoc && madeHere > 0 && !busy && !recording && (
          <div className="disc-next">
            <span className="small">
              이번 대화로 카드 <b>{madeHere}개</b>를 모았어요
            </span>
            <a className="disc-next-link" href="#/me/resume">
              이력서 보기
            </a>
            <a className="disc-next-link primary" href={docGoal2 ? `#/goal/${docGoal2.id}/${goalLetterWritten(docGoal2) ? 'tailor' : 'form'}` : '#/jobs'}>
              {docGoal2 ? `${docGoal2.company} 자소서에 쓰기` : '공고 골라 맞추기'} <ArrowRight size={14} />
            </a>
          </div>
        )}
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
        {numLabel !== null && (
          <div className="disc-num">
            {numLabel && <span className="small">{numLabel}</span>}
            <div className="disc-num-row">
              <label>
                <span className="small muted">바뀌기 전</span>
                <input value={before} placeholder="예: 하루 20개" onChange={(e) => setBefore(e.target.value)} />
              </label>
              <ArrowRight size={18} aria-hidden className="disc-num-arrow" />
              <label>
                <span className="small muted">바뀐 뒤</span>
                <input value={after} placeholder="예: 하루 5개" onChange={(e) => setAfter(e.target.value)} />
              </label>
            </div>
            {(before.trim() || after.trim()) && <CompareBars c={{ label: '', before: before.trim() || '?', after: after.trim() || '?' }} />}
          </div>
        )}
        {how && !busy && (
          <HowPanel
            how={how}
            order={order}
            level={level}
            share={share}
            onChoose={(x) => send(x)}
            onOrder={setOrder}
            onLevel={setLevel}
            onShare={setShare}
          />
        )}
        {micErr && <p className="small alert">{micErr}</p>}
        <div className="row">
          <textarea
            rows={2}
            value={input}
            readOnly={recording || hearing}
            placeholder={recording ? '듣고 있어요. 다 말하면 멈춤을 눌러 주세요' : hearing ? '받아 적는 중이에요' : picked.length ? '더 하고 싶은 말이 있으면 적어 주세요' : '말하거나 자유롭게 적어 주세요'}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
          />
          {recording ? (
            <button className="btn spoken-rec" onClick={() => void stopVoice()} aria-label="다 말했어요">
              <Square size={15} /> 멈춤
            </button>
          ) : (
            <button className="btn btn--ghost" onClick={() => void startVoice()} disabled={hearing} aria-label="말로 답하기">
              <Mic size={16} />
            </button>
          )}
          <button className="btn btn--primary" disabled={busy || recording || hearing || !answer.trim()} onClick={() => send()}>
            보내기
          </button>
        </div>
      </div>
    </div>
  );
}

/** 글 말고 다른 방법으로 답하기 */
interface HowAsk {
  input: 'choice' | 'order' | 'scale' | 'share';
  label: string;
  options: string[];
  low: string;
  high: string;
}

function howOf(t: { input?: string; inputLabel?: string; options?: string[]; scale?: { low: string; high: string } }): HowAsk | null {
  const input = t.input;
  if (input !== 'choice' && input !== 'order' && input !== 'scale' && input !== 'share') return null;
  return { input, label: t.inputLabel ?? '', options: t.options ?? [], low: t.scale?.low ?? '', high: t.scale?.high ?? '' };
}

/** 고른 것을 코치에게 보낼 한 문장으로. 객관식은 누르면 바로 보내서 여기 없다 */
function howAnswer(h: HowAsk, v: { order: string[]; level: number | null; share: number | null }): string {
  if (h.input === 'order' && v.order.length) return `순서는 ${v.order.join(' → ')}${v.order.length < h.options.length ? ' (나머지는 잘 모르겠어요)' : ''}`;
  if (h.input === 'scale' && v.level) return `${h.label || '정도'}: 다섯 칸 중 ${v.level}칸 (${v.level <= 2 ? h.low : v.level >= 4 ? h.high : '중간쯤'})`;
  if (h.input === 'share' && v.share !== null) return `${h.label || '내 몫'}: ${v.share}%쯤`;
  return '';
}

function HowPanel({
  how,
  order,
  level,
  share,
  onChoose,
  onOrder,
  onLevel,
  onShare,
}: {
  how: HowAsk;
  order: string[];
  level: number | null;
  share: number | null;
  onChoose: (x: string) => void;
  onOrder: (x: string[]) => void;
  onLevel: (x: number) => void;
  onShare: (x: number) => void;
}) {
  return (
    <div className={`disc-how ${how.input}`}>
      {how.label && <span className="small disc-how-label">{how.label}</span>}
      {how.input === 'choice' && (
        <div className="disc-choices" role="radiogroup">
          {how.options.map((x, i) => (
            <button key={x} className="disc-choice" role="radio" aria-checked={false} style={{ animationDelay: `${i * 60}ms` }} onClick={() => onChoose(x)}>
              <span className="disc-choice-n">{String.fromCharCode(65 + i)}</span>
              <span>{x}</span>
            </button>
          ))}
        </div>
      )}
      {how.input === 'order' && (
        <>
          <span className="small muted">먼저 한 일부터 눌러 주세요</span>
          <ol className="disc-order-set" aria-label="정한 순서">
            {how.options.map((_, i) => (
              <li key={i} className={order[i] ? 'on' : ''}>
                <span className="disc-flow-n">{i + 1}</span>
                <span>{order[i] ?? ''}</span>
              </li>
            ))}
          </ol>
          <div className="disc-order-left">
            {how.options
              .filter((x) => !order.includes(x))
              .map((x) => (
                <button key={x} className="chip" onClick={() => onOrder([...order, x])}>
                  {x}
                </button>
              ))}
            {order.length > 0 && (
              <button className="link-btn small" onClick={() => onOrder(order.slice(0, -1))}>
                하나 되돌리기
              </button>
            )}
          </div>
        </>
      )}
      {how.input === 'scale' && (
        <div className="disc-scale">
          <div className="disc-scale-dots" role="radiogroup">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} role="radio" aria-checked={level === n} aria-label={`다섯 칸 중 ${n}칸`} className={`disc-scale-dot ${level !== null && n <= level ? 'on' : ''} ${level === n ? 'at' : ''}`} onClick={() => onLevel(n)}>
                {n}
              </button>
            ))}
          </div>
          <div className="disc-scale-ends small muted">
            <span>{how.low}</span>
            <span>{how.high}</span>
          </div>
        </div>
      )}
      {how.input === 'share' && (
        <div className="disc-share-ask">
          <ShareRing parts={[{ label: '나', n: share ?? 50 }, { label: '함께한 사람', n: 100 - (share ?? 50) }]} faded={share === null} />
          <label className="disc-share-slider">
            <span className="small muted">밀어서 골라 주세요</span>
            <input type="range" min={0} max={100} step={5} value={share ?? 50} onChange={(e) => onShare(Number(e.target.value))} aria-label={how.label || '내 몫'} />
            <span className="disc-share-ends small muted">
              <span>함께한 사람이 거의 다</span>
              <span>거의 나 혼자</span>
            </span>
          </label>
        </div>
      )}
    </div>
  );
}

/** 몫을 고리로. 첫 칸이 나 */
function ShareRing({ parts, faded = false }: { parts: { label: string; n: number }[]; faded?: boolean }) {
  const total = parts.reduce((a, p) => a + p.n, 0) || 1;
  const r = 34;
  const len = 2 * Math.PI * r;
  let at = 0;
  return (
    <div className={`disc-ring ${faded ? 'faded' : ''}`}>
      <svg viewBox="0 0 88 88" width="88" height="88" aria-hidden>
        <circle cx="44" cy="44" r={r} className="disc-ring-bg" />
        {parts.map((p, i) => {
          const d = (p.n / total) * len;
          const el = <circle key={p.label} cx="44" cy="44" r={r} className={`disc-ring-seg s${i}`} strokeDasharray={`${d} ${len - d}`} strokeDashoffset={-at} />;
          at += d;
          return el;
        })}
      </svg>
      <strong className="disc-ring-n">{Math.round((parts[0]!.n / total) * 100)}%</strong>
      <ul className="disc-ring-legend small">
        {parts.map((p, i) => (
          <li key={p.label}>
            <span className={`disc-ring-key s${i}`} aria-hidden />
            {p.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 지금 묻는 단계. 한 경험을 다섯 단계로 묻고, 어디쯤인지와 다음에 물을 것을 보여 준다 */
function StageBar({ stage, topic, busy, onNext }: { stage: DiscoveryStage; topic: string; busy: boolean; onNext: () => void }) {
  const at = DISCOVERY_STAGES.findIndex((s) => s.id === stage);
  const now = DISCOVERY_STAGES[at];
  return (
    <div className="disc-stages" aria-label={`${topic ? `${topic}, ` : ''}${at + 1}단계 ${now?.label ?? ''}`}>
      <div className="disc-stages-head">
        <span className="small">
          {topic ? <b>{topic}</b> : '어떤 경험을 이야기할지 고르는 중'}
          {now && <span className="muted"> {now.hint}</span>}
        </span>
        {stage !== 'pick' && (
          <button className="link-btn small" onClick={onNext} disabled={busy}>
            다른 경험으로
          </button>
        )}
      </div>
      <ol className="disc-stage-row">
        {DISCOVERY_STAGES.map((s, i) => (
          <li key={s.id} className={i < at ? 'done' : i === at ? 'now' : ''} aria-current={i === at ? 'step' : undefined}>
            <span className="disc-stage-dot">{i < at ? <Check size={11} strokeWidth={3} /> : i + 1}</span>
            <span className="disc-stage-label">{s.label}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}



/** 질문과 함께 그리는 그림: 한 일의 순서, 전과 후 숫자, 경험 연표(눌러서 고르기) */
function DiscVisual({ v, onPick }: { v: DiscoveryVisual; onPick?: (what: string) => void }) {
  return (
    <figure className={`card disc-visual ${v.kind}`}>
      {v.title && <figcaption className="small muted">{v.title}</figcaption>}
      {v.kind === 'flow' && (
        <ol className="disc-flow">
          {v.steps.map((s, i) => (
            <li key={`${i}-${s}`} style={{ animationDelay: `${i * 90}ms` }}>
              <span className="disc-flow-n">{i + 1}</span>
              <span>{s}</span>
            </li>
          ))}
        </ol>
      )}
      {v.kind === 'compare' && <CompareBars c={v.compare.label === v.title ? { ...v.compare, label: '' } : v.compare} />}
      {v.kind === 'points' && (
        <ul className="disc-points">
          {v.points.map((x, i) => (
            <li key={`${i}-${x}`} style={{ animationDelay: `${i * 80}ms` }}>
              {x}
            </li>
          ))}
        </ul>
      )}
      {v.kind === 'people' && (
        <ul className="disc-people">
          {v.people.map((x, i) => (
            <li key={`${i}-${x.who}`} className={i === 0 ? 'me' : ''} style={{ animationDelay: `${i * 80}ms` }}>
              <span className="disc-people-who">{x.who}</span>
              <span className="disc-people-did">{x.did}</span>
            </li>
          ))}
        </ul>
      )}
      {v.kind === 'draft' && (
        <ol className="disc-draft">
          {(
            [
              ['상황', v.draft.situation],
              ['한 일', v.draft.action],
              ['결과', v.draft.result],
            ] as const
          ).map(([k, x], i) => (
            <li key={k} className={x ? 'filled' : 'empty'} style={{ animationDelay: `${i * 80}ms` }}>
              <span className="disc-draft-k">
                {x ? <Check size={12} strokeWidth={3} /> : null}
                {k}
              </span>
              <span className="disc-draft-v">{x || '아직 비어 있어요'}</span>
            </li>
          ))}
        </ol>
      )}
      {v.kind === 'share' && <ShareRing parts={v.parts.map((x) => ({ label: `${x.label} ${x.pct}`, n: numOf(x.pct)?.n ?? 0 }))} />}
      {v.kind === 'tradeoff' && (
        <div className="disc-tradeoff">
          <div className="disc-tradeoff-picked">
            <span className="disc-tradeoff-k">
              <Check size={12} strokeWidth={3} /> 고른 방법
            </span>
            <strong>{v.picked.what}</strong>
            {v.picked.why && <span className="small">{v.picked.why}</span>}
          </div>
          <ul className="disc-tradeoff-dropped">
            {v.dropped.map((x, i) => (
              <li key={`${i}-${x.what}`} style={{ animationDelay: `${120 + i * 80}ms` }}>
                <span className="disc-tradeoff-k">버린 방법</span>
                <s>{x.what}</s>
                {x.why && <span className="small muted">{x.why}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {v.kind === 'timeline' && (
        <ol className="disc-timeline">
          {v.items.map((x, i) => (
            <li key={`${i}-${x.what}`} style={{ animationDelay: `${i * 70}ms` }}>
              <span className="disc-tl-dot" aria-hidden />
              {onPick ? (
                <button className="disc-tl-item" onClick={() => onPick(x.what)}>
                  {x.when && <span className="small muted">{x.when}</span>}
                  <strong>{x.what}</strong>
                </button>
              ) : (
                <span className="disc-tl-item">
                  {x.when && <span className="small muted">{x.when}</span>}
                  <strong>{x.what}</strong>
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
    </figure>
  );
}

