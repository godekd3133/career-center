import { ArrowLeft, ExternalLink, MapPin } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { dday, vagueConditions, withJosa, type Goal } from '@cc/core';
import { CompanyMark, ddayTone } from '../../components/Jobs.tsx';
import { PostingImage } from '../../components/PostingImage.tsx';
import { InquiryCard } from '../../components/InquiryCard.tsx';
import { postingOriginal } from '../../lib/jobs.ts';
import './posting.css';
import { safeHref } from '../../lib/safeHref.ts';

interface Section {
  id: string;
  title: string;
  body: string;
}

// 붙여 넣은 공고에 흔한 머리말 ("■ 담당업무", "<자격요건>", "우대사항 :")
const HEADS: [RegExp, string][] = [
  [/^(주요|담당)\s?업무|^하는\s?일|^업무\s?내용/, '주요 업무'],
  [/^자격\s?요건|^지원\s?자격|^필수\s?(요건|사항|조건)/, '자격요건'],
  [/^우대\s?(사항|조건|요건)/, '우대사항'],
  [/^근무\s?(조건|환경|지역|형태)/, '근무 조건'],
  [/^(복리\s?후생|복지|혜택)/, '복지와 혜택'],
  [/^(전형|채용)\s?(절차|과정|방법)/, '채용 절차'],
  [/^(회사|기업)\s?소개/, '회사 소개'],
];

/** 한 줄이 칸의 머리말이면 칸 이름, 아니면 null */
function headOf(line: string): string | null {
  const t = line.trim();
  const bracket = t.match(/^\[([^\]]{2,20})\]$/);
  if (bracket) return bracket[1];
  if (t.length > 24) return null;
  const bare = t.replace(/^[■□●○◆◇▶▷★☆※•ㆍ·\-#*\d.)\s]+/, '').replace(/^[<〈【「(]|[>〉】」)]$/g, '').replace(/\s*[:：]\s*$/, '').trim();
  return HEADS.find(([re]) => re.test(bare) && bare.length <= 12)?.[1] ?? null;
}

/**
 * 원문 글을 [주요 업무] 같은 머리말로 나눈다 (원문 읽기 서버가 이렇게 붙여 준다).
 * 붙여 넣은 글은 흔한 머리말로 나누고, 머리말이 없으면 "공고 내용" 한 덩어리로 둔다.
 */
function splitSections(text: string): Section[] {
  const out: Section[] = [];
  let cur: Section | null = null;
  for (const line of text.split('\n')) {
    const head = headOf(line);
    if (head) {
      cur = { id: `sec-${out.length}`, title: head, body: '' };
      out.push(cur);
      continue;
    }
    if (!cur) {
      cur = { id: `sec-${out.length}`, title: '공고 내용', body: '' };
      out.push(cur);
    }
    cur.body += `${line}\n`;
  }
  // 같은 칸이 두 번 나오면 하나로 합친다. 앞 칸에 이미 있는 내용(원문과 목록 본문을 이어 붙인 경우)은 넣지 않는다
  const merged: Section[] = [];
  for (const s of out) {
    const body = s.body.replace(/\n{3,}/g, '\n\n').trim();
    if (!body) continue;
    const prev = merged.find((m) => m.title === s.title);
    if (!prev) merged.push({ ...s, body });
    else if (!prev.body.includes(body)) prev.body += `\n\n${body}`;
  }
  return merged;
}

/**
 * 목표에 담은 공고의 원문을 앱 안에서 보는 화면 (#/goal/<id>/posting).
 * 담아 둔 글을 먼저 보여 주고, 원문 서버에서 새로 읽어 오면 그 글과 그림으로 바꾼다.
 * 위의 탭을 누르면 주요 업무, 자격요건 같은 칸으로 바로 간다.
 */
export function PostingPage({ goal, onPosting }: { goal: Goal; onPosting: (text: string) => void }) {
  const posting = goal.posting;
  const [fresh, setFresh] = useState<{ text: string; images: string[] } | null>(null);
  const [state, setState] = useState<'reading' | 'done' | 'failed'>(posting ? 'reading' : 'done');
  const [active, setActive] = useState('');
  const [paste, setPaste] = useState('');
  const tabsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!posting) return;
    let alive = true;
    postingOriginal({ url: posting.url, company: goal.company, role: posting.role ?? goal.role })
      .then((r) => alive && (setFresh(r), setState('done')))
      .catch(() => alive && setState('failed'));
    return () => {
      alive = false;
    };
  }, [goal.id]);

  // 새로 읽은 원문이 더 길면 그걸 쓴다 (짧으면 담아 둔 글이 더 자세하다)
  const text = fresh && fresh.text.length >= goal.postingText.trim().length * 0.6 ? fresh.text : goal.postingText;
  const sections = splitSections(text);
  const images = fresh?.images ?? [];

  // 화면을 내리면 지금 보고 있는 칸의 탭을 켠다
  useEffect(() => {
    if (sections.length < 2) return;
    const io = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActive(top.target.id);
      },
      { rootMargin: '-140px 0px -55% 0px' },
    );
    sections.forEach((s) => {
      const el = document.getElementById(s.id);
      if (el) io.observe(el);
    });
    return () => io.disconnect();
  }, [text]);

  // 켜진 탭이 가려져 있으면 탭 줄을 옆으로 밀어 보이게 한다
  useEffect(() => {
    tabsRef.current?.querySelector('.on')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }, [active]);

  const jump = (id: string) => {
    setActive(id);
    document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };
  const d = posting ? dday(posting) : '';
  const tags = [posting?.location, posting?.career].filter(Boolean) as string[];
  // 근무 조건이 "협의"로 적혀 있으면 문의 문장을 위에, 아니면 원문 아래에 둔다
  const vague = vagueConditions(text).length > 0;
  const inquiry = text.trim() ? <InquiryCard key={vague ? 'top' : 'bottom'} goal={goal} postingText={text} /> : null;

  return (
    <div className="page narrow posting-page">
      <a href={`#/goal/${goal.id}`} className="back small">
        <ArrowLeft size={16} /> {goal.company}
      </a>
      <div className="posting-head">
        <CompanyMark company={goal.company} size={56} url={posting?.url} />
        <div>
          <div className="job-co">{goal.company}</div>
          <h1>{posting?.role ?? goal.role}</h1>
        </div>
      </div>
      {posting && (
        <div className="sheet-tags">
          {d && <span className={`dday ${ddayTone(d)}`}>{d}</span>}
          {tags.map((t) => (
            <span key={t} className="tag">
              {t === posting.location && <MapPin size={13} />} {t}
            </span>
          ))}
          <span className="tag">{posting.source}</span>
        </div>
      )}

      {vague && inquiry}

      {sections.length > 1 && (
        <div className="posting-tabs" ref={tabsRef} role="tablist" aria-label="공고 칸">
          {sections.map((s) => (
            <button key={s.id} role="tab" aria-selected={active === s.id} className={active === s.id ? 'on' : ''} onClick={() => jump(s.id)}>
              {s.title}
            </button>
          ))}
          {images.length > 0 && (
            <button role="tab" aria-selected={active === 'sec-images'} className={active === 'sec-images' ? 'on' : ''} onClick={() => jump('sec-images')}>
              공고 그림
            </button>
          )}
        </div>
      )}

      {state === 'reading' && (
        <p className="posting-reading small muted" role="status" aria-live="polite">
          <span className="dot-pulse" aria-hidden /> 채용 사이트에서 원문을 새로 읽고 있어요
        </p>
      )}

      {sections.map((s) => (
        <section key={s.id} id={s.id} className="posting-sec card">
          <h2>{s.title}</h2>
          <p>{s.body}</p>
        </section>
      ))}

      {images.length > 0 && (
        <section id="sec-images" className="posting-sec card posting-images" aria-label="공고 그림">
          <h2>공고 그림</h2>
          {images.map((src) => (
            <PostingImage key={src} src={src} alt={`${goal.company} 채용공고 그림`} />
          ))}
        </section>
      )}

      {!sections.length && !images.length && state !== 'reading' && (
        <div className="card posting-paste">
          <strong>{withJosa(posting?.source ?? '채용 사이트', '이', '가')} 원문 읽기를 막고 있어요</strong>
          <p className="small muted">채용 사이트에서 공고를 열어 본문을 복사해 붙여 넣으면, 여기서 칸별로 나눠 볼 수 있고 준비 과제에도 쓰여요.</p>
          <textarea rows={6} value={paste} placeholder="공고 본문을 붙여 넣어 주세요" onChange={(e) => setPaste(e.target.value)} />
          <button className="btn btn--primary" disabled={paste.trim().length < 20} onClick={() => onPosting(paste.trim())}>
            저장하기
          </button>
        </div>
      )}
      {state === 'failed' && !!sections.length && <p className="small muted">채용 사이트에서 새로 읽지 못해서, 저장해 둔 내용을 보여 드려요.</p>}

      {!vague && inquiry}

      {posting && safeHref(posting.url) && (
        <a className="btn btn--ghost posting-out" href={safeHref(posting.url)!} target="_blank" rel="noreferrer">
          {posting.source}에서 열기 <ExternalLink size={16} />
        </a>
      )}
    </div>
  );
}
