import { ArrowLeft, ExternalLink, MessagesSquare } from 'lucide-react';
import { useState } from 'react';
import { practiceQuestFor, profileCompleteness, STAR_PROMPTS, topWeaknesses, type Experience } from '@cc/core';
import { uid } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { avatarSrc, Character, Coach, DEFAULT_AVATAR, LOOKS, STAGE_NAMES } from '../components/Character.tsx';
import { StatBars } from '../components/StatBars.tsx';

export function MePage() {
  const j = useJourney();
  const comp = profileCompleteness(j.profile);
  const weak = topWeaknesses(j.weakness, 3);
  return (
    <div className="page">
      <section className="me-head card">
        <div className="me-char">
          <Character avatar={j.avatar ?? DEFAULT_AVATAR} stage={j.level.stage} size={124} />
        </div>
        <div className="grow">
          <div className="eyebrow">Lv.{j.level.level} {j.level.stageName}</div>
          <h1>{j.profile.name || '나'}</h1>
          <StatBars stats={j.stats} />
        </div>
      </section>
      <div className="me-links">
        <a className="card card--link" href="#/me/cards">
          <strong>경험 카드</strong>
          <span className="big-num">{j.cards.length}</span>
          <span className="muted small">면접에서 꺼낼 내 이야기</span>
        </a>
        <a className="card card--link" href="#/me/weakness">
          <strong>약점 지도</strong>
          <span className="big-num">{weak.length}</span>
          <span className="muted small">{weak[0] ? `${weak[0].label}부터 고쳐 봐요` : '모의면접을 하면 채워져요'}</span>
        </a>
        <a className="card card--link" href="#/me/profile">
          <strong>내 정보와 서류</strong>
          <span className="big-num">{comp.percent}%</span>
          <span className="muted small">{comp.missing.length ? `${comp.missing.length}개만 더 채우면 돼요` : '다 채웠어요'}</span>
        </a>
        <a className="card card--link" href="#/me/settings">
          <strong>설정</strong>
          <span className="muted small">AI 연결, 면접 진행 방식, 내 데이터</span>
        </a>
      </div>
    </div>
  );
}

const ORIGIN_LABEL: Record<string, string> = { discovery: '대화로 찾음', quest: '과제로 만듦', manual: '직접 씀', resume: '서류에서' };
const emptyCard = (): Experience => ({ id: uid(), title: '', org: '', period: '', situation: '', action: '', result: '', skills: [], origin: 'manual', createdAt: new Date().toISOString() });

export function CardsPage() {
  const j = useJourney();
  const [editing, setEditing] = useState<Experience | null>(null);
  const save = () => {
    if (!editing?.title.trim()) return;
    const others = j.cards.filter((c) => c.id !== editing.id);
    j.setProfile({ ...j.profile, experiences: [...others, editing], updatedAt: new Date().toISOString() });
    setEditing(null);
  };
  const remove = (id: string) => {
    if (confirm('이 경험 카드를 지울까요?')) j.setProfile({ ...j.profile, experiences: j.cards.filter((c) => c.id !== id) });
  };
  return (
    <div className="page">
      <a href="#/me" className="back small">
        <ArrowLeft size={16} /> 나
      </a>
      <div className="section-head">
        <h1>경험 카드</h1>
        <button className="btn btn--ghost btn--sm" onClick={() => setEditing(emptyCard())}>
          직접 쓰기
        </button>
      </div>
      <a href="#/me/discover" className="card card--link discover-cta">
        <span className="task-icon ti-discovery">
          <MessagesSquare size={24} strokeWidth={2.2} />
        </span>
        <span>
          <strong>대화로 경험 찾기</strong>
          <span className="muted small"> 이력서에 쓸 게 없다고 느껴도 괜찮아요. 몇 가지 질문에 답하면 카드가 만들어져요.</span>
        </span>
      </a>
      {editing && (
        <div className="card form">
          <label>
            경험 이름
            <input value={editing.title} placeholder="카페 아르바이트 재고 정리 방식 바꾸기" onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
          </label>
          <div className="grid2">
            <label>
              어디서
              <input value={editing.org} onChange={(e) => setEditing({ ...editing, org: e.target.value })} />
            </label>
            <label>
              언제
              <input value={editing.period} placeholder="2025년 봄" onChange={(e) => setEditing({ ...editing, period: e.target.value })} />
            </label>
          </div>
          {(['situation', 'action', 'result'] as const).map((k) => (
            <label key={k}>
              {STAR_PROMPTS[k]}
              <textarea rows={2} value={editing[k]} onChange={(e) => setEditing({ ...editing, [k]: e.target.value })} />
            </label>
          ))}
          <div className="row">
            <button className="btn btn--primary" disabled={!editing.title.trim()} onClick={save}>
              저장
            </button>
            <button className="btn btn--ghost" onClick={() => setEditing(null)}>
              취소
            </button>
          </div>
        </div>
      )}
      {(j.profile.certifications?.length ?? 0) > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>자격증</h3>
          <div className="chips">
            {j.profile.certifications!.map((c) => (
              <span key={`${c.name}-${c.date}`} className="chip static">
                {c.name}
                {c.date ? ` ${c.date}` : ''}
              </span>
            ))}
          </div>
        </div>
      )}
      <div className="card-grid">
        {j.cards.map((c) => (
          <div key={c.id} className="card xcard">
            <div className="row spread">
              <span className="chip static">{ORIGIN_LABEL[c.origin ?? 'manual']}</span>
              <span className="row">
                <button className="link-btn small" onClick={() => setEditing(c)}>
                  고치기
                </button>
                <button className="link-btn small" onClick={() => remove(c.id)}>
                  지우기
                </button>
              </span>
            </div>
            <h3>{c.title}</h3>
            {(c.org || c.period) && <div className="muted small">{[c.org, c.period].filter(Boolean).join(', ')}</div>}
            {c.evidenceUrl && (
              <a className="small" href={c.evidenceUrl} target="_blank" rel="noreferrer">
                내가 낸 결과물 보기 <ExternalLink size={14} />
              </a>
            )}
            <dl className="star-list">
              <dt>상황</dt>
              <dd>{c.situation || <span className="muted">비어 있어요</span>}</dd>
              <dt>한 일</dt>
              <dd>{c.action || <span className="muted">비어 있어요</span>}</dd>
              <dt>결과</dt>
              <dd>{c.result || <span className="muted">결과를 채우면 더 설득력 있어요</span>}</dd>
            </dl>
            {c.traits && c.traits.length > 0 && (
              <div className="chips">
                {c.traits.map((t) => (
                  <span key={t} className="chip static">
                    {t}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export function WeaknessPage() {
  const j = useJourney();
  const items = Object.values(j.weakness).filter((w) => w.hits > 0).sort((a, b) => b.severity - a.severity);
  return (
    <div className="page narrow">
      <a href="#/me" className="back small">
        <ArrowLeft size={16} /> 나
      </a>
      <h1>약점 지도</h1>
      <p className="muted">모의면접을 할 때마다 자동으로 바뀌어요. 고치면 줄어들어요.</p>
      {items.length === 0 ? (
        <div className="empty card">
          <Coach pose="think" size={100} />
          <p>모의면접을 한 번 하면 여기에 나만의 약점 지도가 생겨요.</p>
          <a className="btn btn--primary" href="#/goals">
            모의면접 하러 가기
          </a>
        </div>
      ) : (
        <div className="stack">
          {items.map((w) => (
            <div key={w.key} className="card weak">
              <div className="row spread">
                <strong>{w.label}</strong>
                <span className={`sev ${w.severity >= 67 ? 'hi' : w.severity >= 34 ? 'mid' : 'lo'}`}>{w.severity >= 67 ? '자주 나와요' : w.severity >= 34 ? '가끔 나와요' : '거의 고쳤어요'}</span>
              </div>
              <div className="dots" aria-label="지난 답변들에서 나타났는지">
                {w.history.map((h, i) => (
                  <span key={i} className={h.hit ? 'hit' : 'ok'} />
                ))}
              </div>
              <p className="small muted">{practiceQuestFor(w).title}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function AvatarPage() {
  const j = useJourney();
  const a = j.avatar ?? DEFAULT_AVATAR;
  return (
    <div className="page narrow">
      <a href="#/me" className="back small">
        <ArrowLeft size={16} /> 나
      </a>
      <h1>내 햄스터 고르기</h1>
      <p className="muted">준비를 해낼 때마다 옷차림이 바뀌어요. 지금은 {j.level.stageName} 단계예요.</p>
      <div className="avatar-edit">
        <div className="avatar-stage">
          <Character avatar={a} stage={j.level.stage} size={220} />
        </div>
        <div className="looks" role="radiogroup" aria-label="햄스터 털 색">
          {LOOKS.map((l) => (
            <button key={l.id} role="radio" aria-checked={a.look === l.id} className={`look ${a.look === l.id ? 'on' : ''}`} onClick={() => j.setAvatar({ look: l.id })}>
              <img src={avatarSrc(l.id, 0)} alt="" width={64} height={96} />
              <span className="small">{l.label}</span>
            </button>
          ))}
        </div>
      </div>
      <h3>이렇게 자라요</h3>
      <div className="evolution">
        {STAGE_NAMES.map((name, i) => (
          <div key={name} className={`evo ${i <= j.level.stage ? 'reached' : ''}`}>
            <Character avatar={a} stage={i} size={96} still />
            <span className="small">{name}</span>
          </div>
        ))}
      </div>
      <p className="muted small">경험 카드를 채우고, 준비 과제를 끝내고, 모의면접 점수가 오르면 자라요. 접속만 해서는 자라지 않아요.</p>
    </div>
  );
}
