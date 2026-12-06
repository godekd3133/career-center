import { toast } from '../lib/celebrate.ts';
import { ArrowLeft, ChevronDown, Shuffle, ExternalLink, FileText, Lock, MessagesSquare, Mic, TrendingUp } from 'lucide-react';
import { Fragment, useMemo, useState } from 'react';
import { habitBook, habitCardLine, activeGoals, aptitudeDrillHref, cardHasFigure, inResume, isDevRole, kindOfWeakness, practiceQuestFor, weaknessQuestion, SLOT_LABEL, STAR_PROMPTS, toggleResume, topWeaknesses, weaknessStanding, MIN_WEAKNESS_SEEN, WEAKNESS_OFTEN_AT, WEAKNESS_TOP_AT, SHOP_ITEMS, WARDROBE, type Experience, type Slot, type WeaknessItem } from '@cc/core';
import { SeedIcon, Shop } from '../components/Shop.tsx';
import { useJourney } from '../lib/journey.ts';
import { assetImg, avatarSrc, bgSrc, Character, Coach, DEFAULT_AVATAR, itemSrc, LOOKS, STAGE_NAMES } from '../components/Character.tsx';
import { StatBars } from '../components/StatBars.tsx';
import { CardFill, CardStory } from '../components/CardPicture.tsx';
import { useStartPractice } from './Practice.tsx';
import { usePrefetchOpening } from '../lib/discoveryOpening.ts';
import { CardWizard } from '../components/CardWizard.tsx';
import { DocJourneyBar } from '../components/DocJourneyBar.tsx';
import { go } from '../lib/router.ts';
import { AiPrivacyNote } from '../components/AiPrivacyNote.tsx';
import { ReadmeSkeletonButton } from '../components/ReadmeSkeleton.tsx';
import { StandardResumeCard } from '../components/resume/StandardResumeCard.tsx';
import { GrowthCard } from '../components/GrowthCard.tsx';
import { PeerStrengths } from '../components/PeerStrengths.tsx';
import { MeHeadTitle } from '../components/StrengthTitle.tsx';
import { MenuList, type MenuRow as MenuRowT } from '../components/MenuList.tsx';
import { InfoSheet } from '../components/unfold/InfoSheet.tsx';
import '../numbers.css';
import '../components/checkout.css';
import '../storySplit.css';
import { safeHref } from '../lib/safeHref.ts';
import { updateProfile } from '../lib/store.ts';
import { isSubscribed, usePlan } from '../lib/plan.ts';

/** 구독 중이면 플랜 이름을 보여 준다 (이용권이 없는 기기에서는 서버에 묻지 않는다) */
function MyPlanBadge() {
  const { plan } = usePlan({ quiet: true });
  if (!plan || !isSubscribed(plan)) return null;
  const title = plan.products.plans.find((p) => p.id === plan.plan)?.title;
  return <span className="plan-badge me-plan-badge">{title} 구독 중</span>;
}
import '../habits.css';
import '../expList.css';

export function MePage() {
  const j = useJourney();
  const weak = topWeaknesses(j.weakness, 3);
  // 내 말버릇 카드: 자소서 비교 없이 말한 기록만으로 가장 많이 쓴 말을 센다 (화면에서는 자소서까지 본다)
  const habits = useMemo(() => habitBook({ sessions: j.sessions, letters: [] }), [j.sessions]);
  return (
    <div className="page">
      <section className="me-head card">
        <div className="me-char-col">
          <div className="me-char">
            <Character avatar={j.avatar ?? DEFAULT_AVATAR} stage={j.level.stage} size={124} equip={j.equip} />
          </div>
          <MeHeadTitle />
        </div>
        <div className="grow">
          <div className="me-name-row">
            <h1>{j.profile.name || '나'}</h1>
            <span className="me-level">
              Lv.{j.level.level} {j.level.stageName}
            </span>
          </div>
          <StatBars stats={j.stats} />
        </div>
      </section>
      <GrowthCard place="me" />
      <PeerStrengths />
      <StandardResumeCard />
      {/* 나머지는 묶음마다 한 장 안에 줄로. 숫자와 한 줄만 보이고 자세한 건 들어가서 본다 */}
      <MenuList
        title="내 이야기"
        rows={[
          { key: 'portfolio', title: '마스터 포트폴리오', sub: '내 경험을 모두 모아 두고 회사마다 골라 맞춰요', value: `${j.cards.length}개`, sticker: itemSrc('certframe'), href: '#/me/portfolio' },
          { key: 'cards', title: '경험 카드', sub: j.cards.length <= 1 ? '이력서나 포트폴리오로 한 번에 채울 수 있어요' : '면접에서 꺼낼 내 이야기', value: `${j.cards.length}장`, sticker: itemSrc('certframe'), href: '#/me/cards' },
          { key: 'results', title: '지원 기록', sub: '결과와 그 전까지 한 연습', value: `${j.goals.filter((g) => (g.debriefs ?? []).length).length}곳`, sticker: itemSrc('gradcap'), href: '#/me/results' },
        ]}
      />
      <MenuList
        title="내 말하기"
        rows={[
          { key: 'weakness', title: '약점 지도', sub: weak[0] ? `${weak[0].label}부터 고쳐 봐요` : '모의면접을 하면 채워져요', value: weak.length ? `${weak.length}개` : undefined, sticker: itemSrc('roundglasses'), href: '#/me/weakness' },
          { key: 'habits', title: '내 말버릇', sub: habitCardLine(habits), value: habits.words[0] ? `${habits.words[0].count}번` : undefined, sticker: itemSrc('mic'), href: '#/me/habits' },
        ]}
      />
      <MenuList
        title="햄스터와 앱"
        rows={[
          { key: 'avatar', title: '햄스터 꾸미기', sub: '성장할 때마다 생기는 아이템', value: `${j.unlocked.length - 1}개`, sticker: itemSrc('beret'), href: '#/me/avatar' },
          { key: 'plan', title: 'AI와 구독', sub: '쓸 AI 고르기, 햄스터 힘, 플랜', value: <MyPlanBadge />, sticker: itemSrc('coffee'), href: '#/me/plan' },
          { key: 'settings', title: '설정', sub: '화면, 면접 진행, 알림, 내 데이터', sticker: itemSrc('headset'), href: '#/me/settings' },
        ]}
      />
    </div>
  );
}

export function CardsPage() {
  const j = useJourney();
  usePrefetchOpening();
  const [editing, setEditing] = useState<Experience | null>(null);
  const [making, setMaking] = useState(false);
  // 개발 직무를 준비하면 카드마다 포트폴리오 README "내가 맡은 부분" 뼈대를 만들 수 있다
  const dev = j.profile.desiredRoles.some(isDevRole) || j.goals.some((g) => !g.archivedAt && isDevRole(g.role));
  const add = (card: Experience) => {
    j.setProfile({ ...j.profile, experiences: [...j.cards, card], updatedAt: new Date().toISOString() });
    toast('경험 카드가 생겼어요', `"${card.title}"`, { action: { label: '이력서에서 보기', run: () => go('me/resume') } });
    setMaking(false);
  };
  const save = () => {
    if (!editing?.title.trim()) return;
    const others = j.cards.filter((c) => c.id !== editing.id);
    j.setProfile({ ...j.profile, experiences: [...others, editing], updatedAt: new Date().toISOString() });
    toast('경험 카드를 저장했어요');
    setEditing(null);
  };
  // 묻고 지운 뒤 잠깐 되돌릴 수 있게 한다. 되돌릴 때는 지금 프로필을 다시 읽어 원래 자리에 넣는다
  const remove = (id: string) => {
    const index = j.cards.findIndex((c) => c.id === id);
    if (index < 0 || !confirm('이 경험 카드를 지울까요?')) return;
    const gone = j.cards[index];
    j.setProfile({ ...j.profile, experiences: j.cards.filter((c) => c.id !== id) });
    toast('경험 카드를 지웠어요', `"${gone.title}"`, {
      ms: 6000,
      action: {
        label: '되돌리기',
        run: () => updateProfile((p) => (p.experiences.some((c) => c.id === id) ? p : { ...p, experiences: [...p.experiences.slice(0, index), gone, ...p.experiences.slice(index)] })),
      },
    });
  };
  return (
    <div className="page">
      <a href="#/me" className="back small">
        <ArrowLeft size={16} /> 나
      </a>
      <div className="section-head">
        <h1>경험 카드</h1>
        {!making && (
          <span className="row">
            {j.cards.length > 1 && (
              <a className="btn btn--ghost btn--sm" href="#/me/import">
                서류로 채우기
              </a>
            )}
            <button
              className="btn btn--ghost btn--sm"
              onClick={() => {
                setEditing(null);
                setMaking(true);
              }}
            >
              골라서 만들기
            </button>
          </span>
        )}
      </div>
      {!making && <DocJourneyBar here="experience" />}
      {/* 카드를 더 만들고 쓰는 길은 한 장 안에 줄로. 카드가 거의 없으면 예전 자소서로 한 번에 뽑는 길이 먼저 */}
      {making ? (
        <CardWizard orgs={[...new Set(j.cards.map((c) => c.org.trim()).filter(Boolean))].slice(0, 3)} onSave={add} onClose={() => setMaking(false)} />
      ) : (
        <MenuList
          rows={[
            ...(j.cards.length <= 1 ? [{ key: 'import', title: '내 서류로 경험 채우기', sub: '이력서, 포트폴리오, 예전 자소서를 넣으면 적힌 경험을 꺼내 드려요', icon: <FileText size={18} />, href: '#/me/import', accent: true }] : []),
            { key: 'discover', title: '대화로 경험 찾기', sub: '질문에 답하다 보면 카드가 만들어져요', sticker: itemSrc('coffee'), href: '#/me/discover' },
            ...(j.cards.length > 0 && activeGoals(j.goals).length >= 2
              ? [{ key: 'split', title: '회사마다 앞세울 경험 보기', sub: `목표 ${activeGoals(j.goals).length}곳마다 꺼낼 카드와 카드를 쓴 곳`, icon: <Shuffle size={18} />, href: '#/goals/split' }]
              : []),
          ]}
        />
      )}
      <AiPrivacyNote />
      <div className="xgroups" style={making ? { display: 'none' } : undefined}>
        {groupByOrg(j.cards).map((g) => {
          // 묶음 안 기간이 모두 같으면 머리에 한 번만 쓴다
          const samePeriod = g.cards.every((c) => c.period === g.cards[0].period) ? g.cards[0].period : '';
          return (
            <section key={g.org || '-'} className="xgroup">
              <header className="xgroup-head">
                <h2>{g.org || '어디서 했는지 안 적은 경험'}</h2>
                <span className="muted small">{samePeriod || `${g.cards.length}개`}</span>
              </header>
              <div className="xgroup-box">
                {g.cards.map((c) =>
                  editing?.id === c.id ? (
                    <div key={c.id} className="form xrow-edit">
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
                    {(['situation', 'criteria', 'action', 'collab', 'result'] as const).map((k) => (
                      <label key={k}>
                        {k === 'criteria' ? '일하며 세운 기준이나 순서가 있었나요?' : k === 'collab' ? '누구와 어떻게 나눠서 했나요?' : STAR_PROMPTS[k]}
                        <textarea rows={k === 'criteria' || k === 'collab' ? 2 : 3} value={editing[k] ?? ''} onChange={(e) => setEditing({ ...editing, [k]: e.target.value })} />
                      </label>
                    ))}
                    <label>
                      맡은 범위
                      <input value={editing.scope ?? ''} placeholder="가맹점 약 100곳 관리" onChange={(e) => setEditing({ ...editing, scope: e.target.value })} />
                    </label>
                    <div className="grid3">
                      <label>
                        숫자 이름
                        <input value={editing.metric?.label ?? ''} placeholder="제안 성공률" onChange={(e) => setEditing({ ...editing, metric: { before: '', after: '', ...editing.metric, label: e.target.value } })} />
                      </label>
                      <label>
                        바뀌기 전
                        <input value={editing.metric?.before ?? ''} placeholder="12%" onChange={(e) => setEditing({ ...editing, metric: { label: '', after: '', ...editing.metric, before: e.target.value } })} />
                      </label>
                      <label>
                        바뀐 뒤
                        <input value={editing.metric?.after ?? ''} placeholder="82.3%" onChange={(e) => setEditing({ ...editing, metric: { label: '', before: '', ...editing.metric, after: e.target.value } })} />
                      </label>
                    </div>
                    <div className="row">
                      <button className="btn btn--primary" disabled={!editing.title.trim()} onClick={save}>
                        저장하기
                      </button>
                      <button className="btn btn--ghost" onClick={() => setEditing(null)}>
                        취소
                      </button>
                    </div>
                    </div>
                  ) : (
                    <ExperienceRow key={c.id} c={c} dev={dev} hidePeriod={!!samePeriod} onEdit={() => setEditing(c)} onRemove={() => remove(c.id)} />
                  ),
                )}
              </div>
            </section>
          );
        })}
      </div>
      {!making && (j.profile.certifications?.length ?? 0) > 0 && (
        <div className="card me-certs">
          <h3 style={{ marginTop: 0 }}>자격증</h3>
          <p className="muted small">눌러서 이력서에 넣거나 뺄 수 있어요.</p>
          <div className="chips">
            {j.profile.certifications!.map((c) => (
              <button key={`${c.name}-${c.date}`} className={`chip ${inResume(j.profile, 'cert', c.name) ? 'selected' : ''}`} onClick={() => j.setProfile(toggleResume(j.profile, 'cert', c.name))}>
                {c.name}
                {c.date ? ` ${c.date}` : ''}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** "2024.06 - 2024.09"에서 앞 날짜를 숫자로 (최근 것이 위로 오게) */
function periodKey(period: string): number {
  const m = period.match(/(\d{4})\D?(\d{1,2})?/);
  return m ? Number(m[1]) * 100 + Number(m[2] ?? 0) : 0;
}

/** 경험을 회사(어디서)별로 묶는다. 묶음 안과 묶음끼리 모두 최근 것이 위, 회사를 안 적은 것은 맨 아래 */
function groupByOrg(cards: Experience[]): { org: string; cards: Experience[] }[] {
  const map = new Map<string, Experience[]>();
  for (const c of cards) {
    const k = c.org.trim();
    map.set(k, [...(map.get(k) ?? []), c]);
  }
  const groups = [...map].map(([org, list]) => ({ org, cards: [...list].sort((a, b) => periodKey(b.period) - periodKey(a.period)) }));
  return groups.sort((a, b) => (!a.org ? 1 : !b.org ? -1 : periodKey(b.cards[0].period) - periodKey(a.cards[0].period)));
}

/** 경험 한 줄. 접으면 제목, 결과 한 줄, 오른쪽 숫자. 펼치면 이야기와 버튼 */
function ExperienceRow({ c, dev, hidePeriod, onEdit, onRemove }: { c: Experience; dev: boolean; hidePeriod?: boolean; onEdit: () => void; onRemove: () => void }) {
  const j = useJourney();
  const [open, setOpen] = useState(false);
  const inRes = inResume(j.profile, 'experience', c.id);
  const m = c.metric;
  const showPeriod = !!c.period && !hidePeriod;
  return (
    <div className={`xrow ${open ? 'open' : ''}`}>
      <button className="xrow-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="xrow-text">
          <strong className="xrow-title">{c.title}</strong>
          {/* 대부분 이력서에 들어가 있으니 안 넣은 것만 짚는다 */}
          {(showPeriod || !inRes) && (
            <span className="xrow-sub">
              {showPeriod && <span>{c.period}</span>}
              {!inRes && <span className="xrow-out">이력서에 안 넣었어요</span>}
            </span>
          )}
          {!open && <span className="xrow-result">{c.result || '결과를 채우면 더 설득력 있어요'}</span>}
        </span>
        {m?.after && (
          <span className="xrow-num">
            <strong>{m.after}</strong>
            {m.label && <span>{m.label}</span>}
          </span>
        )}
        <ChevronDown size={18} className="xrow-chev" aria-hidden />
      </button>
      {open && (
        <div className="xrow-body">
          <CardStory c={c} />
          <CardFill c={c} />
          {c.traits && c.traits.length > 0 && (
            <div className="chips">
              {c.traits.map((t) => (
                <span key={t} className="chip static">
                  {t}
                </span>
              ))}
            </div>
          )}
          <div className="xrow-actions">
            <button className={`btn btn--sm ${inRes ? '' : 'btn--primary'}`} onClick={() => j.setProfile(toggleResume(j.profile, 'experience', c.id))}>
              {inRes ? '이력서에서 빼기' : '이력서에 넣기'}
            </button>
            <button className="btn btn--sm" onClick={onEdit}>
              고치기
            </button>
            {cardHasFigure(c) && (
              <a className="link-btn small" href={`#/practice/numbers/card/${c.id}`}>
                <TrendingUp size={14} /> 이 숫자 파고들기
              </a>
            )}
            {safeHref(c.evidenceUrl) && (
              <a className="link-btn small" href={safeHref(c.evidenceUrl)!} target="_blank" rel="noreferrer">
                내가 낸 결과물 보기 <ExternalLink size={14} />
              </a>
            )}
            {dev && <ReadmeSkeletonButton card={c} />}
            <button className="link-btn small xrow-remove" onClick={onRemove}>
              지우기
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** 약점 지도에서 내 말버릇 화면으로 이어 줄 항목 (말버릇, 흐린 말끝, 말이 막힘) */
const HABIT_KEYS = new Set(['speech:filler', 'speech:hedge', 'speech:stutter']);

/** 약점 하나를 자세히: 지난 답마다 걸렸는지, 몇 번 중 몇 번인지, 고칠 것, 바로 연습 */
function WeaknessSheet({ w, s, onClose, onStart }: { w: WeaknessItem; s: ReturnType<typeof weaknessStanding>; onClose: () => void; onStart: () => void }) {
  const kind = kindOfWeakness(w.key);
  const hits = w.history.filter((h) => h.hit).length;
  return (
    <InfoSheet title={w.label} sub={`지난 답변 ${w.history.length}개 중 ${hits}개에서 보였어요`} onClose={onClose}>
      <div className="dots weak-dots weak-dots--big" aria-label="지난 답변들에서 나타났는지">
        {w.history.map((h, i) => (
          <span key={i} className={h.hit ? 'hit' : 'ok'} />
        ))}
      </div>
      <p className="small muted">왼쪽이 오래된 답이에요. 분홍 점이 이 약점이 보인 답이에요.</p>
      {s.settled && <p>{s.score >= WEAKNESS_OFTEN_AT ? '아직 자주 나와요. 먼저 고쳐 보면 좋아요.' : s.score >= WEAKNESS_TOP_AT ? '가끔 나와요. 한두 번 더 연습하면 줄어들어요.' : '거의 고쳤어요. 이대로만 가면 돼요.'}</p>}
      <div className="weak-quest">
        <strong>다음에 해 볼 것</strong>
        <span>{practiceQuestFor(w).title}</span>
      </div>
      {kind ? (
        <a className="btn btn--primary" href={aptitudeDrillHref([kind])}>
          이 유형 다시 풀기
        </a>
      ) : (
        <button className="btn btn--primary" onClick={onStart}>
          <Mic size={16} /> 이 약점 질문으로 3분 면접 보기
        </button>
      )}
      {HABIT_KEYS.has(w.key) && (
        <a className="small habit-link" href="#/me/habits">
          내 말버릇 보기
        </a>
      )}
    </InfoSheet>
  );
}

/** openKey: 주소로 바로 연 약점 (#/me/weakness/<key>). 오늘 할 일과 담아 둔 연습 과제에서 온다 */
export function WeaknessPage({ openKey: initialKey }: { openKey?: string } = {}) {
  const j = useJourney();
  const start = useStartPractice();
  // 본 수가 적은 약점(MIN_WEAKNESS_SEEN번 아래)은 "아직 더 봐야 해요"로 따로 둔다. 순서는 본 수를 따진 점수(Wilson 아래 끝)로
  const ranked = Object.values(j.weakness)
    .filter((w) => w.hits > 0)
    .map((w) => ({ w, s: weaknessStanding(w) }))
    .sort((a, b) => b.s.score - a.s.score || b.w.hits - a.w.hits);
  const settled = ranked.filter((x) => x.s.settled);
  // 줄을 누르면 그 약점을 아래 창에서 자세히 보고, 거기서 연습을 시작한다
  const [openKey, setOpenKey] = useState<string | null>(initialKey ?? null);
  // 약점 하나가 한 줄: 이름, 지난 답들의 점, 고칠 것 한 줄, 오른쪽에 얼마나 자주 나오는지. 누르면 바로 연습
  const weakRow = (w: (typeof ranked)[number]['w'], s: (typeof ranked)[number]['s']): MenuRowT => {
    const kind = kindOfWeakness(w.key);
    return {
      key: w.key,
      title: w.label,
      sub: (
        <>
          <span className="dots weak-dots" aria-label="지난 답변들에서 나타났는지">
            {w.history.map((h, i) => (
              <span key={i} className={h.hit ? 'hit' : 'ok'} />
            ))}
          </span>
          {practiceQuestFor(w).title}
        </>
      ),
      value: s.settled ? (
        <span className={`sev ${s.score >= WEAKNESS_OFTEN_AT ? 'hi' : s.score >= WEAKNESS_TOP_AT ? 'mid' : 'lo'}`}>{s.score >= WEAKNESS_OFTEN_AT ? '자주 나와요' : s.score >= WEAKNESS_TOP_AT ? '가끔 나와요' : '거의 고쳤어요'}</span>
      ) : (
        <span className="sev lo">
          {s.seen}번 중 {s.hits}번
        </span>
      ),
      onClick: () => setOpenKey(w.key),
    };
  };
  const opened = ranked.find((x) => x.w.key === openKey);
  return (
    <div className="page narrow">
      <a href="#/me" className="back small">
        <ArrowLeft size={16} /> 나
      </a>
      <h1>약점 지도</h1>
      <p className="muted">모의면접을 할 때마다 자동으로 바뀌어요. 고치면 줄어들어요.</p>
      {ranked.length === 0 ? (
        <div className="empty card">
          <Coach pose="think" size={100} />
          <p>모의면접을 한 번 하면 여기에 나만의 약점 지도가 생겨요.</p>
          <a className="btn btn--primary" href="#/practice">
            3분 면접 하러 가기
          </a>
        </div>
      ) : (
        <>
          <MenuList rows={settled.map(({ w, s }) => weakRow(w, s))} />
          {settled.some(({ w }) => HABIT_KEYS.has(w.key)) && (
            <a className="small habit-link weak-habit" href="#/me/habits">
              내 말버릇 자세히 보기
            </a>
          )}
          <MenuList
            title="아직 더 봐야 해요"
            rows={ranked.filter((x) => !x.s.settled).map(({ w, s }) => weakRow(w, s))}
            note={`한두 번 걸린 것만으로는 버릇인지 알기 어려워요. 비슷한 답을 ${MIN_WEAKNESS_SEEN}번은 해 봐야 자주 나오는지 알려 드릴게요.`}
          />
          {opened && <WeaknessSheet w={opened.w} s={opened.s} onClose={() => setOpenKey(null)} onStart={() => start([weaknessQuestion(opened.w, j.sessions)], '약점 질문 3분 면접', 'weakness')} />}
        </>
      )}
    </div>
  );
}

export function AvatarPage() {
  const j = useJourney();
  const a = j.avatar ?? DEFAULT_AVATAR;
  const [tab, setTab] = useState<'closet' | 'shop' | 'fur'>(() => (location.hash.includes('shop') ? 'shop' : 'closet'));
  // 상점에서 고른 아이템은 사기 전에 무대에서 먼저 입어 본다
  const [trying, setTrying] = useState<string | null>(null);
  const tryItem = trying ? SHOP_ITEMS.find((s) => s.id === trying) : undefined;
  const [slot, setSlot] = useState<Slot>('hat');
  const have = new Set(j.unlocked.map((w) => w.id));
  const equip = j.equip;
  const toggle = (id: string, s: Slot) => {
    const next = { ...equip };
    if (next[s] === id) delete next[s];
    else next[s] = id;
    j.setAvatar({ ...a, equip: next });
  };
  const shown = tab === 'shop' && tryItem ? { ...equip, [tryItem.slot]: tryItem.id } : equip;
  const bg = shown.bg ?? 'room';
  const items = WARDROBE.filter((w) => w.slot === slot);
  return (
    <div className="page narrow">
      <a href="#/me" className="back small">
        <ArrowLeft size={16} /> 나
      </a>
      <h1>햄스터 꾸미기</h1>
      <div className="row dress-head">
        <p className="muted">준비를 해낼 때마다 아이템이 생기고, 해바라기씨로 상점에서 살 수도 있어요. 지금 {j.unlocked.length - 1}개를 모았어요.</p>
        <button className="dress-seeds" onClick={() => setTab('shop')} aria-label={`해바라기씨 ${j.seeds}개, 상점 열기`}>
          <SeedIcon size={16} /> {j.seeds.toLocaleString('ko-KR')}
        </button>
      </div>
      <div className="dress-stage" style={{ ['--stage-bg' as string]: `url(${bgSrc(bg)})`, position: 'relative' }}>
        {tab === 'shop' && tryItem && <span className="dress-try" key={tryItem.id}>입어 보는 중: {tryItem.name}</span>}
        <Character avatar={a} stage={j.level.stage} size={230} equip={shown} />
      </div>
      <div className="seg seg--wide" role="tablist">
        <button role="tab" aria-selected={tab === 'closet'} className={tab === 'closet' ? 'on' : ''} onClick={() => setTab('closet')}>
          옷장
        </button>
        <button role="tab" aria-selected={tab === 'shop'} className={tab === 'shop' ? 'on' : ''} onClick={() => setTab('shop')}>
          상점
        </button>
        <button role="tab" aria-selected={tab === 'fur'} className={tab === 'fur' ? 'on' : ''} onClick={() => setTab('fur')}>
          털 색
        </button>
      </div>
      {tab === 'shop' ? (
        <Shop j={j} trying={trying} onTry={setTrying} />
      ) : tab === 'fur' ? (
        <>
          <div className="looks" role="radiogroup" aria-label="햄스터 털 색">
            {LOOKS.map((l) => (
              <button key={l.id} role="radio" aria-checked={a.look === l.id} className={`look ${a.look === l.id ? 'on' : ''}`} onClick={() => j.setAvatar({ ...a, look: l.id })}>
                <img {...assetImg(avatarSrc(l.id, 0), 64)} alt="" width={64} height={96} loading="lazy" decoding="async" />
                <span className="small">{l.label}</span>
              </button>
            ))}
          </div>
          <h3>이렇게 자라요</h3>
          <div className="evolution">
            {STAGE_NAMES.map((name, i) => (
              <div key={name} className={`evo ${i <= j.level.stage ? 'reached' : ''}`}>
                <Character avatar={a} stage={i} size={96} still equip={{}} />
                <span className="small">{name}</span>
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="chips slot-chips">
            {(Object.keys(SLOT_LABEL) as Slot[]).map((s) => (
              <button key={s} className={`chip ${slot === s ? 'selected' : ''}`} onClick={() => setSlot(s)}>
                {SLOT_LABEL[s]}
                <span className="slot-count">{WARDROBE.filter((w) => w.slot === s && have.has(w.id)).length}</span>
              </button>
            ))}
          </div>
          <div className="closet">
            {items.map((w) => {
              const owned = have.has(w.id);
              const on = equip[w.slot] === w.id || (w.slot === 'bg' && !equip.bg && w.id === 'room');
              return (
                <button key={w.id} className={`item ${owned ? '' : 'locked'} ${on ? 'on' : ''}`} disabled={!owned} onClick={() => toggle(w.id, w.slot)}>
                  <span className={`item-img ${w.slot === 'bg' ? 'item-bg' : ''}`}>
                    <img {...assetImg(w.slot === 'bg' ? bgSrc(w.id) : itemSrc(w.id), 72)} alt="" loading="lazy" decoding="async" />
                    {!owned && <Lock size={20} className="item-lock" />}
                  </span>
                  <strong className="small">{w.name}</strong>
                  <span className="item-how">{owned ? (on ? '입고 있어요' : '눌러서 입기') : w.how}</span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
