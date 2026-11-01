import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Circle, Diamond, Square, Triangle } from 'lucide-react';
import {
  EMOTION_LABEL,
  GAMES,
  MEMORY_ROUNDS,
  MEMORY_START,
  REWARD_PICKS,
  REWARD_START,
  SWITCH_RULE_TEXT,
  checkMemory,
  emotionTrials,
  gameInfo,
  memoryRound,
  nextMemoryLevel,
  openDeck,
  rewardGame,
  scoreEmotion,
  scoreMemory,
  scoreReward,
  scoreSwitch,
  switchAnswer,
  switchTrials,
  type Emotion,
  type GameId,
  type MemoryLog,
  type Side,
  type SwitchResponse,
} from '@cc/core';
import { Coach } from '../components/Character.tsx';
import { FaceSvg } from '../components/ExamVisual.tsx';
import { confetti } from '../lib/celebrate.ts';
import { uid, useTests } from '../lib/store.ts';
import '../exam.css';

const BEST_KEY = 'cc.games.best.v1';

/** 게임 최고 점수는 이 기기에서만 기억한다 */
function readBest(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) || '{}') as Record<string, number>;
  } catch {
    return {};
  }
}
function saveBest(id: GameId, score: number): boolean {
  const best = readBest();
  if ((best[id] ?? -1) >= score) return false;
  try {
    localStorage.setItem(BEST_KEY, JSON.stringify({ ...best, [id]: score }));
  } catch {
    // 저장이 막혀 있어도 게임은 계속한다
  }
  return true;
}

interface Outcome {
  score: number;
  lines: string[];
  tip: string;
}

export function GamePage({ id }: { id: string }) {
  const info = gameInfo(id);
  const [phase, setPhase] = useState<'intro' | 'play' | 'done'>('intro');
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [newBest, setNewBest] = useState(false);
  const [seed, setSeed] = useState(() => Date.now() % 1_000_000);
  const [tests, setTests] = useTests();
  // 이 게임의 지난 기록 (방금 한 판은 빼고)
  const past = tests.filter((t) => t.kind === 'game' && (t.detail as { game?: string } | null)?.game === info?.id);

  if (!info)
    return (
      <div className="page narrow">
        <a href="#/practice" className="back small">
          <ArrowLeft size={16} /> 연습
        </a>
        <p>찾는 게임이 없어요.</p>
      </div>
    );

  const done = (o: Outcome) => {
    setOutcome(o);
    setNewBest(saveBest(info.id, o.score));
    // 기록으로 남겨 지난번과 비교할 수 있게 한다
    setTests((list) => [{ id: uid(), kind: 'game' as const, createdAt: new Date().toISOString(), score: o.score, detail: { game: info.id } }, ...list].slice(0, 100));
    setPhase('done');
    if (o.score >= 80) confetti();
  };
  const again = () => {
    setSeed(Date.now() % 1_000_000);
    setOutcome(null);
    setPhase('play');
  };
  const nextGame = GAMES[(GAMES.indexOf(info) + 1) % GAMES.length];

  return (
    <div className="page narrow game">
      <a href="#/practice" className="back small game-back">
        <ArrowLeft size={16} /> 연습
      </a>
      {phase === 'intro' && (
        <div className="game-stage game-intro">
          <span className="game-chip">{info.skill}</span>
          <h1>{info.title}</h1>
          <Coach pose="wave" size={150} />
          <p className="game-how">{info.how}</p>
          <p className="game-sub">{info.minutes}분이면 끝나요. 최고 점수 {readBest()[info.id] ?? '-'}점</p>
          <button className="btn btn--lg game-cta" onClick={() => setPhase('play')}>
            시작하기
          </button>
        </div>
      )}
      {phase === 'play' && (
        <div className="game-stage" key={seed}>
          {info.id === 'memory' && <MemoryGame seed={seed} onDone={done} />}
          {info.id === 'switch' && <SwitchGame seed={seed} onDone={done} />}
          {info.id === 'emotion' && <EmotionGame seed={seed} onDone={done} />}
          {info.id === 'reward' && <RewardGame seed={seed} onDone={done} />}
        </div>
      )}
      {phase === 'done' && outcome && (
        <div className="game-stage game-result">
          <span className="game-chip">{info.title}</span>
          <Coach pose={outcome.score >= 70 ? 'cheer' : 'think'} size={140} />
          <div className="game-score">
            {outcome.score}
            <span>점</span>
          </div>
          {newBest && <div className="game-best">최고 점수를 새로 세웠어요</div>}
          {past.length > 1 && (
            <p className="game-history">
              {past[0].score - past[1].score > 0 ? `지난번보다 ${past[0].score - past[1].score}점 올랐어요. ` : past[0].score === past[1].score ? '지난번과 같은 점수예요. ' : ''}
              지금까지 {past.length}번 했고, 최근 기록은 {past
                .slice(0, 5)
                .map((t) => t.score)
                .join(', ')}
              점이에요.
            </p>
          )}
          <ul className="game-lines">
            {outcome.lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <div className="game-tip">{outcome.tip}</div>
          <button className="btn btn--lg game-cta" onClick={again}>
            한 번 더 하기
          </button>
          <a className="game-link" href={`#/practice/aptitude/game/${nextGame.id}`}>
            다음 게임: {nextGame.title}
          </a>
        </div>
      )}
    </div>
  );
}

function Progress({ at, total }: { at: number; total: number }) {
  return (
    <div className="game-progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={at}>
      <div style={{ width: `${(at / total) * 100}%` }} />
    </div>
  );
}

// ───────── 도형 위치 기억 ─────────

const MEMORY_ICONS = [Circle, Square, Triangle, Diamond];

function MemoryGame({ seed, onDone }: { seed: number; onDone: (o: Outcome) => void }) {
  const [round, setRound] = useState(0);
  const [level, setLevel] = useState(MEMORY_START);
  const [stage, setStage] = useState<'show' | 'input' | 'judge'>('show');
  const [taps, setTaps] = useState<number[]>([]);
  const [log, setLog] = useState<MemoryLog[]>([]);
  const [lastOk, setLastOk] = useState(false);
  // 빠르게 연달아 눌러도 앞의 누름을 잃지 않게 ref로 모은다
  const tapsRef = useRef<number[]>([]);
  const r = memoryRound(seed, round, level);

  useEffect(() => {
    setStage('show');
    setTaps([]);
    tapsRef.current = [];
    const t = window.setTimeout(() => setStage('input'), 900 + level * 350);
    return () => window.clearTimeout(t);
  }, [round]);

  const tap = (cell: number) => {
    if (stage !== 'input' || tapsRef.current.includes(cell) || tapsRef.current.length >= r.cells.length) return;
    const next = [...tapsRef.current, cell];
    tapsRef.current = next;
    setTaps(next);
    if (next.length < r.cells.length) return;
    const ok = checkMemory(r.cells, next).ok;
    const nextLog = [...log, { level, ok }];
    setLog(nextLog);
    setLastOk(ok);
    setStage('judge');
    window.setTimeout(() => {
      if (round + 1 >= MEMORY_ROUNDS) {
        const s = scoreMemory(nextLog);
        onDone({
          score: s.score,
          lines: [`한 번에 도형 ${s.best}개까지 기억했어요.`, `${MEMORY_ROUNDS}판 중 ${nextLog.filter((l) => l.ok).length}판을 맞혔어요.`],
          tip: s.best >= 6 ? '기억력이 좋아요. 실제 검사에서는 도형 모양까지 함께 물을 수 있으니 모양도 같이 봐 두세요.' : '칸을 하나씩 외우기보다 "ㄱ자", "대각선"처럼 덩어리로 묶어 보면 더 많이 기억할 수 있어요.',
        });
        return;
      }
      setLevel(nextMemoryLevel(level, ok));
      setRound(round + 1);
    }, 900);
  };

  return (
    <>
      <Progress at={round} total={MEMORY_ROUNDS} />
      <div className="game-head">
        <span>
          {round + 1} / {MEMORY_ROUNDS}판
        </span>
        <span>도형 {r.cells.length}개</span>
      </div>
      <p className="game-say" aria-live="polite">
        {stage === 'show' ? '자리를 기억해요' : stage === 'input' ? `도형이 있던 칸을 눌러요 (${taps.length}/${r.cells.length})` : lastOk ? '맞았어요!' : '아쉬워요, 다시 해 봐요'}
      </p>
      <div className="mem-grid" style={{ gridTemplateColumns: `repeat(${r.size}, 1fr)` }}>
        {Array.from({ length: r.size * r.size }, (_, cell) => {
          const target = r.cells.includes(cell);
          const Icon = MEMORY_ICONS[cell % MEMORY_ICONS.length];
          const shown = stage === 'show' && target;
          const tapped = taps.includes(cell);
          const judge = stage === 'judge' ? (target ? 'hit' : tapped ? 'miss' : '') : '';
          return (
            <button key={cell} className={`mem-cell ${shown ? 'show' : ''} ${tapped && stage === 'input' ? 'tapped' : ''} ${judge}`} onClick={() => tap(cell)} disabled={stage !== 'input'} aria-label={`${Math.floor(cell / r.size) + 1}줄 ${(cell % r.size) + 1}칸`}>
              {(shown || (stage === 'judge' && target)) && <Icon size={26} strokeWidth={2.6} />}
            </button>
          );
        })}
      </div>
    </>
  );
}

// ───────── 규칙 바꾸기 ─────────

function SwitchGame({ seed, onDone }: { seed: number; onDone: (o: Outcome) => void }) {
  const [trials] = useState(() => switchTrials(seed));
  const [i, setI] = useState(0);
  const [res, setRes] = useState<SwitchResponse[]>([]);
  const [flash, setFlash] = useState<'ok' | 'ng' | null>(null);
  const shownAt = useRef(Date.now());
  const answered = useRef(-1);
  const t = trials[i];

  const answer = (side: Side | null) => {
    if (answered.current === i) return;
    answered.current = i;
    const nextRes = [...res, { side, ms: Date.now() - shownAt.current }];
    setRes(nextRes);
    setFlash(side === switchAnswer(t) ? 'ok' : 'ng');
    window.setTimeout(() => {
      setFlash(null);
      if (i + 1 >= trials.length) {
        const s = scoreSwitch(trials, nextRes);
        onDone({
          score: s.score,
          lines: [`${s.total}문제 중 ${s.correct}문제를 맞혔어요.`, `맞힌 문제는 평균 ${(s.avgMs / 1000).toFixed(1)}초 걸렸어요.`, s.switchCost > 0 ? `규칙이 바뀐 직후엔 ${(s.switchCost / 1000).toFixed(1)}초 더 걸렸어요.` : '규칙이 바뀌어도 속도가 그대로였어요.'],
          tip: s.switchCost > 300 ? '카드 색을 먼저 보고, 규칙을 속으로 한 번 말한 뒤 숫자를 보면 바뀐 직후의 실수가 줄어요.' : '전환이 빨라요. 정확도를 지키면서 조금 더 빠르게 눌러 봐요.',
        });
        return;
      }
      setI(i + 1);
      shownAt.current = Date.now();
    }, 280);
  };

  // 3초 안에 못 누르면 놓친 것으로 넘어간다
  useEffect(() => {
    const timer = window.setTimeout(() => answer(null), 3000);
    return () => window.clearTimeout(timer);
  }, [i]);

  const rule = SWITCH_RULE_TEXT[t.rule];
  return (
    <>
      <Progress at={i} total={trials.length} />
      <div className="game-head">
        <span>
          {i + 1} / {trials.length}
        </span>
        <span>흰 카드는 홀짝, 노랑 카드는 크기</span>
      </div>
      <div className={`sw-card sw-card--${t.rule} ${flash ?? ''}`} aria-live="polite">
        <span className="sw-rule">{rule.name}</span>
        <span className="sw-digit">{t.digit}</span>
      </div>
      <div className="sw-buttons">
        {(['left', 'right'] as Side[]).map((side) => (
          <button key={side} className="sw-btn" onClick={() => answer(side)}>
            <span className={t.rule === 'parity' ? 'on' : ''}>{SWITCH_RULE_TEXT.parity[side]}</span>
            <span className={t.rule === 'size' ? 'on' : ''}>{SWITCH_RULE_TEXT.size[side]}</span>
          </button>
        ))}
      </div>
    </>
  );
}

// ───────── 감정 맞히기 ─────────

function EmotionGame({ seed, onDone }: { seed: number; onDone: (o: Outcome) => void }) {
  const [trials] = useState(() => emotionTrials(seed));
  const [i, setI] = useState(0);
  const [picks, setPicks] = useState<{ emotion: Emotion | null; ms: number }[]>([]);
  const [chosen, setChosen] = useState<Emotion | null>(null);
  const shownAt = useRef(Date.now());
  const t = trials[i];

  const answered = useRef(-1);

  const pick = (e: Emotion) => {
    if (answered.current === i) return;
    answered.current = i;
    setChosen(e);
    const next = [...picks, { emotion: e, ms: Date.now() - shownAt.current }];
    setPicks(next);
    window.setTimeout(() => {
      setChosen(null);
      if (i + 1 >= trials.length) {
        const s = scoreEmotion(trials, next);
        onDone({
          score: s.score,
          lines: [`${s.total}문제 중 ${s.correct}문제를 맞혔어요.`, s.missed.length ? `${s.missed.map((m) => EMOTION_LABEL[m]).join(', ')}을 헷갈렸어요.` : '모든 감정을 잘 읽었어요.'],
          tip: '놀람과 두려움은 눈이 커지는 건 같지만, 두려움은 눈썹 안쪽이 올라가고 입꼬리가 처져요. 눈썹과 입꼬리를 함께 보면 덜 헷갈려요.',
        });
        return;
      }
      setI(i + 1);
      shownAt.current = Date.now();
    }, 650);
  };

  return (
    <>
      <Progress at={i} total={trials.length} />
      <div className="game-head">
        <span>
          {i + 1} / {trials.length}
        </span>
        <span>{t.kind === 'face' ? '표정 보기' : '상황 읽기'}</span>
      </div>
      <div className="emo-stage">
        {t.kind === 'face' ? <FaceSvg face={t.face} label="표정을 보고 감정을 골라 주세요" /> : <p className="emo-story">{t.text}</p>}
      </div>
      <p className="game-say">{t.kind === 'face' ? '이 얼굴은 어떤 마음일까요?' : '이때 어떤 마음이 들까요?'}</p>
      <div className="emo-choices">
        {t.choices.map((e) => (
          <button key={e} className={`emo-btn ${chosen ? (e === t.emotion ? 'right' : e === chosen ? 'wrong' : '') : ''}`} onClick={() => pick(e)}>
            {EMOTION_LABEL[e]}
          </button>
        ))}
      </div>
    </>
  );
}

// ───────── 보상 고르기 ─────────

function RewardGame({ seed, onDone }: { seed: number; onDone: (o: Outcome) => void }) {
  const [game] = useState(() => rewardGame(seed));
  const [picks, setPicks] = useState<number[]>([]);
  const [coins, setCoins] = useState(REWARD_START);
  const [last, setLast] = useState<{ deck: number; gain: number; loss: number } | null>(null);
  const picksRef = useRef<number[]>([]);

  const open = (deck: number) => {
    if (picksRef.current.length >= REWARD_PICKS) return;
    const nth = picksRef.current.filter((d) => d === deck).length;
    const o = openDeck(game, deck, nth);
    const next = [...picksRef.current, deck];
    picksRef.current = next;
    setPicks(next);
    setCoins((c) => c + o.gain - o.loss);
    setLast({ deck, ...o });
    if (next.length >= REWARD_PICKS) {
      window.setTimeout(() => {
        const s = scoreReward(game, next);
        onDone({
          score: s.score,
          lines: [`코인 ${s.coins.toLocaleString()}개로 끝났어요 (${s.gained >= 0 ? '+' : ''}${s.gained.toLocaleString()}).`, `처음 10번은 꾸준한 상자를 ${s.early}%, 마지막 10번은 ${s.late}% 골랐어요.`],
          tip: s.learned > 0 ? '결과를 보고 고르는 법을 바꿨어요. 실제 검사도 정답보다 "배우며 바꾸는 모습"을 보는 경우가 많아요.' : '큰 보상만 주는 상자는 가끔 크게 잃어요. 몇 번 열어 보고 길게 남는 상자로 옮겨 가 보세요.',
        });
      }, 700);
    }
  };

  return (
    <>
      <Progress at={picks.length} total={REWARD_PICKS} />
      <div className="game-head">
        <span>
          {Math.min(picks.length + 1, REWARD_PICKS)} / {REWARD_PICKS}번째
        </span>
        <span className="rw-coins">코인 {coins.toLocaleString()}</span>
      </div>
      <p className="game-say" aria-live="polite">
        {last ? (
          <>
            {last.deck + 1}번 상자: <b className="rw-gain">+{last.gain}</b>
            {last.loss > 0 && <b className="rw-loss"> −{last.loss}</b>}
          </>
        ) : (
          '상자를 골라 열어 보세요'
        )}
      </p>
      <div className="rw-decks">
        {[0, 1, 2, 3].map((d) => (
          <button key={d} className={`rw-deck rw-deck--${d} ${last?.deck === d ? 'opened' : ''}`} onClick={() => open(d)} disabled={picks.length >= REWARD_PICKS}>
            <span className="rw-lid" />
            <span className="rw-no">{d + 1}</span>
          </button>
        ))}
      </div>
    </>
  );
}
