import { Pause, Play } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { markWritingHabits, shakySpans, type AnswerRecord } from '@cc/core';
import { getAnswerAudioUrl } from '../../lib/answerAudio.ts';
import '../../voiceData.css';

/** 이 길이 넘게 쉰 곳만 받아 적은 글 사이에 표시한다 (말하기 분석의 긴 끊김과 같다) */
const MARK_PAUSE_MS = 2500;

/** 이 답의 녹음 주소. 없으면 null. 화면을 떠나면 주소를 풀어 준다 */
export function useAnswerAudio(sessionId: string, questionId: string, attempt: number): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    let made: string | null = null;
    void getAnswerAudioUrl(sessionId, questionId, attempt).then((u) => {
      if (!live) {
        if (u) URL.revokeObjectURL(u);
        return;
      }
      made = u;
      setUrl(u);
    });
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
      setUrl(null);
    };
  }, [sessionId, questionId, attempt]);
  return url;
}

/** "내 답 듣기": 녹음이 이 기기에 남아 있을 때만 보인다 */
export function AnswerPlayback({ url, audioRef }: { url: string; audioRef: RefObject<HTMLAudioElement> }) {
  const [playing, setPlaying] = useState(false);
  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) void a.play().catch(() => setPlaying(false));
    else a.pause();
  };
  return (
    <div className="answer-play">
      <button className="btn btn--sm" onClick={toggle} aria-pressed={playing}>
        {playing ? <Pause size={15} /> : <Play size={15} />} {playing ? '멈추기' : '내 답 듣기'}
      </button>
      <audio ref={audioRef} src={url} preload="metadata" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
    </div>
  );
}

const sec = (ms: number) => `${(Math.round(ms / 100) / 10).toFixed(1)}초`;

/** 글 안의 흐린 말끝, 말버릇, 되풀이한 말을 칠한다 */
function marked(text: string, repeats: string[], key: string): ReactNode[] {
  const hits: { start: number; end: number; cls: string; title: string }[] = [];
  let at = 0;
  for (const s of markWritingHabits(text)) {
    if (s.kind) hits.push({ start: at, end: at + s.text.length, cls: s.kind === 'hedge' ? 'hedge' : '', title: s.kind === 'hedge' ? '흐린 말끝' : '말버릇' });
    at += s.text.length;
  }
  for (const r of repeats) {
    let i = text.indexOf(r);
    while (i >= 0) {
      if (!hits.some((h) => i < h.end && i + r.length > h.start)) hits.push({ start: i, end: i + r.length, cls: 'rep', title: '되풀이한 말' });
      i = text.indexOf(r, i + r.length);
    }
  }
  hits.sort((a, b) => a.start - b.start);
  const out: ReactNode[] = [];
  let pos = 0;
  hits.forEach((h, n) => {
    if (h.start < pos) return;
    if (h.start > pos) out.push(text.slice(pos, h.start));
    out.push(
      <mark key={`${key}-${n}`} className={h.cls} title={h.title}>
        {text.slice(h.start, h.end)}
      </mark>,
    );
    pos = h.end;
  });
  if (pos < text.length) out.push(text.slice(pos));
  return out;
}

type Mark = { at: number; kind: 'pause' | 'filled'; label: string; title: string };

/** 받아쓰기 조각 시각이 있는 말 답인지 (이 화면에서 끊김과 머뭇거림을 제자리에 표시할 수 있는지) */
export const hasTimeline = (a: AnswerRecord) => !a.typed && a.segments.length > 0 && a.segments.some((s) => s.endMs > 0);

/**
 * 받아 적은 답을 말한 순서대로 보여 주고, 긴 끊김(‖ 2.8초)과 "음~" 같은 머뭇거림 소리를 그 자리에 끼운다.
 * 흐린 말끝, 말버릇, 되풀이한 말은 글에 칠한다. 녹음이 있으면 표시를 눌러 그 부분부터 들을 수 있다.
 * 목소리가 튀게 떨린 곳(voiceData의 tremor.spikes)과 겹친 조각은 물결 밑줄로 짚는다
 */
export function AnswerTimeline({ a, onSeek }: { a: AnswerRecord; onSeek?: (ms: number) => void }) {
  const segs = a.segments;
  const marks: Mark[] = [
    ...a.pauses.filter((p) => p.startMs > 0 && p.durationMs >= MARK_PAUSE_MS).map((p) => ({ at: p.startMs, kind: 'pause' as const, label: `‖ ${sec(p.durationMs)}`, title: `${sec(p.durationMs)} 쉬었어요` })),
    ...(a.filledPauses ?? []).map((f) => ({ at: f.startMs, kind: 'filled' as const, label: '음~', title: `머뭇거리는 소리 ${sec(f.durationMs)}` })),
  ].sort((x, y) => x.at - y.at);
  const repeats = a.metrics.wordsMeasured === false ? [] : a.metrics.repetitions;
  // 표시마다 그 시각 바로 뒤에 시작하는 조각 앞에 둔다 (마지막 조각 뒤면 끝에)
  const before = (i: number) => marks.filter((m) => m.at < segs[i].startMs && (i === 0 || m.at >= segs[i - 1].startMs));
  const tail = marks.filter((m) => m.at >= segs[segs.length - 1].startMs);
  const shaky = shakySpans(a.metrics.voice);
  const isShaky = (i: number) => shaky.some((x) => x.startMs < segs[i].endMs && x.endMs > segs[i].startMs);
  const anyShaky = segs.some((_, i) => isShaky(i));
  const chip = (m: Mark, k: string) =>
    onSeek ? (
      <button key={k} type="button" className={`tl-mark tl-mark--${m.kind}`} title={`${m.title}. 눌러서 여기부터 듣기`} onClick={() => onSeek(m.at)}>
        {m.label}
      </button>
    ) : (
      <span key={k} className={`tl-mark tl-mark--${m.kind}`} title={m.title}>
        {m.label}
      </span>
    );
  return (
    <>
      <blockquote className="transcript tl">
        {segs.map((s, i) => (
          <span key={i}>
            {before(i).map((m, k) => chip(m, `${i}-${k}`))}
            {isShaky(i) ? (
              <span className="tl-shaky" title="목소리가 떨린 곳">
                {marked(s.text, repeats, `s${i}`)}
              </span>
            ) : (
              marked(s.text, repeats, `s${i}`)
            )}{' '}
          </span>
        ))}
        {tail.map((m, k) => chip(m, `t-${k}`))}
      </blockquote>
      {anyShaky && (
        <p className="tl-shaky-legend small muted">
          <span className="tl-shaky">물결 밑줄</span>을 친 곳에서 목소리가 떨렸어요.
          {onSeek && (
            <button type="button" className="link-btn small" onClick={() => onSeek(shaky[0].startMs)}>
              처음 떨린 곳 듣기
            </button>
          )}
        </p>
      )}
    </>
  );
}
