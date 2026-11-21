import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Globe, MessageCircleQuestion, Play, ShieldQuestion, Stamp } from 'lucide-react';
import {
  FOREIGN_DEFAULT_PICK,
  FOREIGN_INSIGHT,
  FOREIGN_PICK_MAX,
  FOREIGN_QUESTIONS,
  foreignSessionQuestions,
  PERSONAL_CARD,
  RE_ASK_LINES,
  SPEECH_PACE_LABEL,
  speechRateOf,
  VISA_CARD,
  type GlossaryWord,
  type SpeechPace,
} from '@cc/core';
import { saveSession, uid, useSettings } from '../lib/store.ts';
import { go } from '../lib/router.ts';
import { speak, stopSpeaking } from '../lib/voice.ts';
import { Coach } from '../components/Character.tsx';
import '../foreignAsk.css';

const PACES: SpeechPace[] = ['slow', 'normal', 'fast'];
const PACE_KEY = 'cc.foreignPace';

function readPace(): SpeechPace {
  try {
    const v = localStorage.getItem(PACE_KEY);
    return v === 'slow' || v === 'normal' || v === 'fast' ? v : 'slow';
  } catch {
    return 'slow';
  }
}

/**
 * 외국인 지원자 질문 연습: 손으로 적어 둔 질문 7개 중 5개를 골라 모의면접으로 이어 간다.
 * 질문 읽어 주기 속도를 고르고, 면접 화면에서는 어려운 단어를 눌러 쉬운 풀이를 본다 (core foreignAsk.ts)
 */
export function ForeignAskPage() {
  const [settings] = useSettings();
  const [picked, setPicked] = useState<string[]>(FOREIGN_DEFAULT_PICK);
  const [pace, setPace] = useState<SpeechPace>(readPace);
  // 화면을 떠나면 들어 보던 소리를 멈춘다
  useEffect(() => () => stopSpeaking(), []);

  const toggle = (id: string) => {
    if (picked.includes(id)) setPicked(picked.filter((x) => x !== id));
    else if (picked.length < FOREIGN_PICK_MAX) setPicked([...picked, id]);
  };

  const choosePace = (p: SpeechPace) => {
    setPace(p);
    try {
      localStorage.setItem(PACE_KEY, p);
    } catch {
      /* 기억하지 못해도 이번 연습에는 쓴다 */
    }
  };

  const listen = () => {
    const sample = FOREIGN_QUESTIONS.find((q) => q.id === 'fast-check') ?? FOREIGN_QUESTIONS[0];
    void speak(sample.text, 'warm', 0, 'ko', speechRateOf({ speechPace: pace }));
  };

  const start = () => {
    const qs = foreignSessionQuestions(picked);
    if (!qs.length) return;
    stopSpeaking();
    const id = uid();
    saveSession({
      id,
      createdAt: new Date().toISOString(),
      provider: settings.provider,
      target: {
        company: '외국인 지원자 질문',
        role: '기본기 연습',
        jobPostingText: '',
        extraNotes: '',
        interviewType: 'personality',
        questionCount: qs.length,
        foreignApplicant: true,
        speechPace: pace,
      },
      insight: FOREIGN_INSIGHT,
      questions: qs,
      answers: [],
      status: 'in-progress',
      kind: 'drill',
      drill: 'foreign',
    });
    go(`interview/${id}`);
  };

  return (
    <div className="page narrow foreign-ask">
      <a href="#/practice" className="back small">
        <ArrowLeft size={16} /> 연습
      </a>
      <div className="foreign-hero">
        <Coach pose="wave" size={110} />
        <div>
          <h1>외국인 지원자 질문 연습</h1>
          <p className="lead">한국 면접에서 외국인 지원자가 자주 받는 질문이에요. 질문마다 면접관이 진짜 걱정하는 것을 알면 답이 쉬워져요.</p>
        </div>
      </div>

      <section className="foreign-step">
        <h2>연습할 질문 고르기</h2>
        <p className="muted small foreign-note">
          {FOREIGN_PICK_MAX}개까지 골라요. 지금 {picked.length}개 골랐어요.
        </p>
        <ul className="foreign-questions">
          {FOREIGN_QUESTIONS.map((q) => {
            const on = picked.includes(q.id);
            const full = !on && picked.length >= FOREIGN_PICK_MAX;
            return (
              <li key={q.id}>
                {/* 버튼 대신 label: 앱에서도 질문 글을 길게 눌러 복사할 수 있게 */}
                <label className={`card foreign-q ${on ? 'on' : ''} ${full ? 'full' : ''}`}>
                  <input type="checkbox" className="sr-only" checked={on} disabled={full} onChange={() => toggle(q.id)} />
                  <span className="foreign-check" aria-hidden>
                    {on && <Check size={16} strokeWidth={3} />}
                  </span>
                  <span className="foreign-q-body">
                    <span className="foreign-label">{q.label}</span>
                    <strong>{q.text}</strong>
                    <span className="muted small">{q.worry}</span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="foreign-step">
        <h2>질문 읽어 주는 속도</h2>
        <p className="muted small foreign-note">천천히로 시작해서 익숙해지면 빠르게로 바꿔 봐요. 실제 면접관은 빠르게 말하는 경우가 많아요.</p>
        <div className="seg" role="radiogroup" aria-label="읽어 주는 속도">
          {PACES.map((p) => (
            <button key={p} role="radio" aria-checked={pace === p} className={pace === p ? 'on' : ''} onClick={() => choosePace(p)}>
              {SPEECH_PACE_LABEL[p]}
            </button>
          ))}
        </div>
        <button className="btn btn--ghost btn--sm foreign-listen" onClick={listen}>
          <Play size={15} /> 이 속도로 들어 보기
        </button>
      </section>

      <div className="card foreign-tip">
        <strong className="foreign-tip-head">
          <MessageCircleQuestion size={18} aria-hidden /> 못 알아들었다면 "네"보다 되묻기
        </strong>
        <p className="small">들은 단어를 넣어 되물으면 잘 듣고 있다는 뜻이 전해져요. 연습에서 되묻는 말로 답하면 면접관이 이어서 다시 설명해 줘요. 질문 다시 듣기 버튼도 있어요.</p>
        <ul className="foreign-lines">
          {RE_ASK_LINES.map((l) => (
            <li key={l}>"{l}"</li>
          ))}
        </ul>
      </div>

      <button className="btn btn--primary btn--lg foreign-start" disabled={!picked.length} onClick={start}>
        {picked.length}개 질문으로 연습 시작
      </button>

      <div className="card foreign-tip">
        <strong className="foreign-tip-head">
          <Stamp size={18} aria-hidden /> {VISA_CARD.title}
        </strong>
        <ul className="foreign-lines plain">
          {VISA_CARD.lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        <p className="small foreign-source">{VISA_CARD.source}</p>
        <p className="small">
          {VISA_CARD.askLine}
          <br />
          <span className="foreign-say">"{VISA_CARD.answer}"</span>
        </p>
      </div>

      <div className="card foreign-tip">
        <strong className="foreign-tip-head">
          <ShieldQuestion size={18} aria-hidden /> {PERSONAL_CARD.title}
        </strong>
        <ul className="foreign-lines plain">
          {PERSONAL_CARD.lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        <p className="small">
          <span className="foreign-say">"{PERSONAL_CARD.example}"</span>
        </p>
      </div>
    </div>
  );
}

/** 면접 화면의 질문 아래: 어려울 만한 단어를 누르면 쉬운 한국어 풀이가 보인다. 풀이 글은 길게 눌러 복사할 수 있다 */
export function GlossaryChips({ words }: { words: GlossaryWord[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const shown = open === null ? null : words[open];
  return (
    <div className="glossary">
      <div className="glossary-words" role="group" aria-label="어려운 단어 풀이">
        {words.map((w, i) => (
          <button key={w.word} className={`glossary-word ${open === i ? 'on' : ''}`} aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
            {w.word}
          </button>
        ))}
      </div>
      {shown && (
        <p className="glossary-easy" aria-live="polite">
          <strong>{shown.word}</strong> {shown.easy}
        </p>
      )}
    </div>
  );
}

/** 연습 탭 아래쪽 입구. 국적 정보가 없어서 늘 보여 준다 */
export function ForeignAskEntry() {
  return (
    <a className="card card--link foreign-entry" href="#/practice/foreign">
      <Globe size={22} aria-hidden />
      <span className="task-body">
        <strong>외국인 지원자 질문 연습</strong>
        <span className="muted small">비자, 언제까지 일할지, 회식처럼 외국인 지원자가 자주 받는 질문을 천천히 들으며 연습해요.</span>
      </span>
    </a>
  );
}
