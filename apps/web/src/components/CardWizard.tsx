import { ArrowLeft, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Experience } from '@cc/core';
import { uid } from '../lib/store.ts';
import '../cards.css';

interface Option {
  label: string;
  /** 경험 이름 추천에 쓰는 짧은 말 */
  short?: string;
  /** 이 일을 골랐을 때 미리 골라 둘 힘 */
  skill?: string;
}

const KINDS = ['아르바이트', '동아리나 학회', '팀 프로젝트', '인턴', '공모전', '봉사활동', '수업 과제', '개인 프로젝트'];

const SITUATIONS: Record<string, string[]> = {
  아르바이트: ['바쁜 시간마다 일손이 모자랐어요', '일하는 순서가 비효율적이었어요', '손님 불만이 자주 나왔어요', '재고나 정산에서 실수가 잦았어요', '새로 온 사람이 일을 배우기 어려웠어요'],
  '동아리나 학회': ['참여하는 사람이 점점 줄었어요', '행사를 처음부터 기획해야 했어요', '예산이 빠듯했어요', '사람들 의견이 자주 엇갈렸어요'],
  '팀 프로젝트': ['팀원끼리 의견이 달랐어요', '마감이 촉박했어요', '역할이 제대로 나뉘어 있지 않았어요', '처음 다뤄 보는 주제였어요'],
  인턴: ['처음 맡은 업무라 배울 게 많았어요', '반복 업무에 시간이 많이 들었어요', '정리되지 않은 자료가 많았어요', '여러 부서와 함께 일해야 했어요'],
  공모전: ['짧은 기간에 결과물을 내야 했어요', '아이디어를 처음부터 찾아야 했어요', '처음 해 보는 분야였어요', '팀원끼리 의견이 달랐어요'],
  봉사활동: ['도와야 할 일에 비해 손이 모자랐어요', '처음 만나는 사람들과 함께해야 했어요', '정해진 방식이 현장과 잘 맞지 않았어요'],
  '수업 과제': ['마감이 촉박했어요', '참여가 적은 팀원이 있었어요', '처음 다뤄 보는 주제였어요', '자료를 찾기 어려웠어요'],
  '개인 프로젝트': ['불편한 점을 직접 해결하고 싶었어요', '새로운 기술을 혼자 익혀야 했어요', '만든 걸 다른 사람도 써 보게 하고 싶었어요'],
};
const SITUATIONS_ANY = ['마감이 촉박했어요', '일하는 방식이 비효율적이었어요', '사람들 의견이 자주 엇갈렸어요', '처음 해 보는 일이었어요'];

const ACTIONS: Option[] = [
  {
    label: '더 나은 방식을 제안하고 직접 바꿨어요',
    short: '일하는 방식 바꾸기',
    skill: '주도성',
  },
  {
    label: '역할을 나누고 일정을 짰어요',
    short: '역할과 일정 정리',
    skill: '협업',
  },
  {
    label: '자료를 찾아 문제의 원인을 분석했어요',
    short: '원인 분석',
    skill: '분석',
  },
  {
    label: '필요한 도구나 자료를 직접 만들었어요',
    short: '필요한 도구 만들기',
    skill: '문제 해결',
  },
  {
    label: '사람들 사이에서 의견을 조율했어요',
    short: '의견 조율',
    skill: '소통',
  },
  {
    label: '모르는 걸 따로 공부해서 해결했어요',
    short: '공부해서 해결',
    skill: '끈기',
  },
  {
    label: '맡은 일을 빠짐없이 꼼꼼하게 챙겼어요',
    short: '꼼꼼하게 챙기기',
    skill: '꼼꼼함',
  },
];

const RESULTS = [
  '걸리는 시간이 줄었어요',
  '실수나 불만이 줄었어요',
  '성과가 눈에 띄게 올랐어요',
  '상을 받거나 칭찬을 들었어요',
  '끝까지 마무리해서 결과물을 냈어요',
  '다음 사람도 쓸 수 있는 방식으로 남았어요',
];

const SKILLS = ['문제 해결', '협업', '소통', '분석', '주도성', '꼼꼼함', '끈기', '고객 응대'];

type StepId = 'kind' | 'org' | 'period' | 'situation' | 'action' | 'result' | 'skills' | 'title' | 'review';
const STEPS: StepId[] = ['kind', 'org', 'period', 'situation', 'action', 'result', 'skills', 'title', 'review'];

interface Draft {
  kind: string;
  org: string;
  period: string;
  situation: string;
  action: string;
  result: string;
  skills: string[];
  title: string;
}

/** 글씨가 사라졌다가 다음 화면이 떠오르게: 나가는 동안 잠깐 기다렸다 바꾼다 */
const FADE_MS = 220;

/**
 * 경험 카드를 질문 하나씩 골라 가며 만든다. 고를 게 없으면 직접 적을 수 있다.
 */
export function CardWizard({ orgs, onSave, onClose }: { orgs: string[]; onSave: (c: Experience) => void; onClose: () => void }) {
  const [d, setD] = useState<Draft>({
    kind: '',
    org: '',
    period: '',
    situation: '',
    action: '',
    result: '',
    skills: [],
    title: '',
  });
  const [i, setI] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const timer = useRef<number>();
  const picking = useRef(false);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const step = STEPS[i];
  const go = (n: number) => {
    if (leaving || n < 0 || n >= STEPS.length) return;
    setLeaving(true);
    timer.current = window.setTimeout(() => {
      setI(n);
      setLeaving(false);
    }, FADE_MS);
  };
  const next = () => go(i + 1);
  /** 하나 고르면 고른 표시를 잠깐 보여 주고 넘어간다 */
  const pick = (patch: Partial<Draft>) => {
    if (leaving || picking.current) return;
    picking.current = true;
    setD((prev) => ({ ...prev, ...patch }));
    timer.current = window.setTimeout(() => {
      picking.current = false;
      next();
    }, 160);
  };

  const year = new Date().getFullYear();
  const periods = [`${year}년`, `${year - 1}년`, `${year - 2}년`, `${year - 3}년`];
  const actionOpt = ACTIONS.find((a) => a.label === d.action);
  const where = d.org ? `${d.org} ${d.kind}` : d.kind;
  const titles = [
    ...new Set([actionOpt?.short && where ? `${where}에서 ${actionOpt.short}` : '', actionOpt?.short && d.org ? `${d.org}에서 ${actionOpt.short}` : '', where ? `${where} 경험` : ''].filter(Boolean)),
  ];

  const save = () => {
    const sentence = (s: string) => (s && !/[.!?]$/.test(s) ? `${s}.` : s);
    onSave({
      id: uid(),
      title: d.title.trim() || titles[0] || '새 경험',
      org: d.org.trim(),
      period: d.period.trim(),
      situation: sentence(d.situation.trim()),
      action: sentence(d.action.trim()),
      result: sentence(d.result.trim()),
      skills: d.skills,
      origin: 'manual',
      createdAt: new Date().toISOString(),
    });
  };

  const view = (() => {
    switch (step) {
      case 'kind':
        return (
          <Pick
            title="어떤 경험을 적어 볼까요?"
            help="가장 먼저 떠오르는 걸 골라 주세요."
            options={KINDS}
            value={d.kind}
            onPick={(v) => pick({ kind: v })}
            customLabel="다른 경험이에요"
            placeholder="예: 학생회, 교환학생"
          />
        );
      case 'org':
        return (
          <Write
            title="어디서 했어요?"
            help="회사, 가게, 동아리 이름이면 돼요. 밝히기 어려우면 건너뛰어도 괜찮아요."
            value={d.org}
            placeholder="예: 동네 카페, 학교 영상 동아리"
            chips={orgs}
            onChange={(v) => setD({ ...d, org: v })}
            onNext={next}
            skip
          />
        );
      case 'period':
        return <Pick title="언제였어요?" options={periods} value={d.period} onPick={(v) => pick({ period: v })} customLabel="직접 적을게요" placeholder="예: 2025년 여름방학" />;
      case 'situation':
        return (
          <Pick
            title="그때 어떤 상황이었어요?"
            help="가장 비슷한 걸 고르고, 다르면 직접 적어 주세요."
            options={SITUATIONS[d.kind] ?? SITUATIONS_ANY}
            value={d.situation}
            onPick={(v) => pick({ situation: v })}
            customLabel="직접 적을게요"
            placeholder="예: 주말마다 대기 줄이 길어 손님이 그냥 돌아갔어요"
          />
        );
      case 'action':
        return (
          <Pick
            title="그래서 내가 한 일은요?"
            help="팀이 아니라 내가 직접 한 일로 골라 주세요."
            options={ACTIONS.map((a) => a.label)}
            value={d.action}
            onPick={(v) => {
              const skill = ACTIONS.find((a) => a.label === v)?.skill;
              pick({
                action: v,
                skills: skill && !d.skills.length ? [skill] : d.skills,
              });
            }}
            customLabel="직접 적을게요"
            placeholder="예: 주문을 미리 받는 종이를 만들어 줄을 줄였어요"
          />
        );
      case 'result':
        return (
          <Pick
            title="결과는 어땠어요?"
            help="숫자로 말할 수 있으면 직접 적어 주세요. 훨씬 잘 들려요."
            options={RESULTS}
            value={d.result}
            onPick={(v) => pick({ result: v })}
            customLabel="숫자로 적을게요"
            placeholder="예: 대기 시간이 10분에서 4분으로 줄었어요"
          />
        );
      case 'skills':
        return <Multi title="이 경험에서 어떤 힘이 보여요?" help="두세 개면 충분해요." options={SKILLS} value={d.skills} onChange={(v) => setD({ ...d, skills: v })} onNext={next} />;
      case 'title':
        return (
          <Write
            title="카드 이름을 정해 볼까요?"
            help="나중에 한눈에 알아볼 수 있으면 돼요."
            value={d.title}
            placeholder={titles[0] ?? '예: 카페 주문 줄 줄이기'}
            chips={titles}
            onChange={(v) => setD({ ...d, title: v })}
            onNext={next}
          />
        );
      case 'review':
        return (
          <div className="wiz-q">
            <h2 className="wiz-in">이렇게 정리했어요</h2>
            <p className="muted wiz-in">저장한 뒤에도 언제든 고칠 수 있어요.</p>
            <div className="card xcard wiz-in">
              <h3>{d.title.trim() || titles[0] || '새 경험'}</h3>
              {(d.org || d.period) && <div className="muted small">{[d.org, d.period].filter(Boolean).join(', ')}</div>}
              <dl className="star-list">
                <dt>상황</dt>
                <dd>{d.situation || <span className="muted">비어 있어요</span>}</dd>
                <dt>한 일</dt>
                <dd>{d.action || <span className="muted">비어 있어요</span>}</dd>
                <dt>결과</dt>
                <dd>{d.result || <span className="muted">비어 있어요</span>}</dd>
              </dl>
              {d.skills.length > 0 && (
                <div className="chips">
                  {d.skills.map((s) => (
                    <span key={s} className="chip static">
                      {s}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <button className="btn btn--primary wiz-next wiz-in" onClick={save}>
              경험 카드 저장하기
            </button>
          </div>
        );
    }
  })();

  return (
    <div className="card wiz">
      <div className="wiz-top">
        <button className="btn btn--ghost icon-btn" aria-label="이전" disabled={i === 0 || leaving} onClick={() => go(i - 1)}>
          <ArrowLeft size={20} />
        </button>
        <div className="wiz-bar" aria-label={`${STEPS.length}단계 중 ${i + 1}단계`}>
          <span style={{ width: `${((i + 1) / STEPS.length) * 100}%` }} />
        </div>
        <button className="btn btn--ghost icon-btn" aria-label="그만 만들기" onClick={onClose}>
          <X size={20} />
        </button>
      </div>
      <div key={step} className={`wiz-body ${leaving ? 'leaving' : ''}`}>
        {view}
      </div>
    </div>
  );
}

/** 하나 고르기. 마지막 칸을 누르면 직접 적는 칸이 열린다 */
function Pick({
  title,
  help,
  options,
  value,
  onPick,
  customLabel,
  placeholder,
}: {
  title: string;
  help?: string;
  options: string[];
  value: string;
  onPick: (v: string) => void;
  customLabel: string;
  placeholder: string;
}) {
  const custom = !!value && !options.includes(value);
  const [writing, setWriting] = useState(custom);
  const [text, setText] = useState(custom ? value : '');
  return (
    <div className="wiz-q">
      <h2 className="wiz-in">{title}</h2>
      {help && <p className="muted wiz-in">{help}</p>}
      <div className="choices">
        {options.map((o, k) => (
          <button key={o} className={`choice wiz-in ${value === o ? 'selected' : ''}`} style={{ ['--i' as string]: k }} onClick={() => onPick(o)}>
            {o}
          </button>
        ))}
        {writing ? (
          <div className="wiz-custom wiz-in" style={{ ['--i' as string]: options.length }}>
            <textarea
              rows={2}
              autoFocus
              value={text}
              placeholder={placeholder}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && text.trim()) {
                  e.preventDefault();
                  onPick(text.trim());
                }
              }}
            />
            <button className="btn btn--primary" disabled={!text.trim()} onClick={() => onPick(text.trim())}>
              다음
            </button>
          </div>
        ) : (
          <button className="choice choice--ghost wiz-in" style={{ ['--i' as string]: options.length }} onClick={() => setWriting(true)}>
            {customLabel}
          </button>
        )}
      </div>
    </div>
  );
}

/** 여러 개 고르기. 없는 건 더할 수 있다 */
function Multi({ title, help, options, value, onChange, onNext }: { title: string; help?: string; options: string[]; value: string[]; onChange: (v: string[]) => void; onNext: () => void }) {
  const [text, setText] = useState('');
  const all = [...options, ...value.filter((v) => !options.includes(v))];
  const toggle = (o: string) => onChange(value.includes(o) ? value.filter((v) => v !== o) : [...value, o]);
  const add = () => {
    const t = text.trim();
    if (t && !value.includes(t)) onChange([...value, t]);
    setText('');
  };
  return (
    <div className="wiz-q">
      <h2 className="wiz-in">{title}</h2>
      {help && <p className="muted wiz-in">{help}</p>}
      <div className="chips wiz-chips">
        {all.map((o, k) => (
          <button key={o} className={`chip wiz-in ${value.includes(o) ? 'selected' : ''}`} style={{ ['--i' as string]: k }} onClick={() => toggle(o)}>
            {o}
          </button>
        ))}
      </div>
      <div className="row wiz-add wiz-in">
        <input
          value={text}
          placeholder="다른 힘이 있으면 적어 주세요"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              add();
            }
          }}
        />
        <button className="btn btn--ghost" disabled={!text.trim()} onClick={add}>
          더하기
        </button>
      </div>
      <button className="btn btn--primary wiz-next wiz-in" onClick={onNext}>
        {value.length ? '다음' : '건너뛰기'}
      </button>
    </div>
  );
}

/** 직접 적기. 고를 만한 게 있으면 위에 띄운다 */
function Write({
  title,
  help,
  value,
  placeholder,
  chips,
  onChange,
  onNext,
  skip,
}: {
  title: string;
  help?: string;
  value: string;
  placeholder: string;
  chips: string[];
  onChange: (v: string) => void;
  onNext: () => void;
  skip?: boolean;
}) {
  return (
    <div className="wiz-q">
      <h2 className="wiz-in">{title}</h2>
      {help && <p className="muted wiz-in">{help}</p>}
      {chips.length > 0 && (
        <div className="choices">
          {chips.map((c, k) => (
            <button
              key={c}
              className={`choice wiz-in ${value === c ? 'selected' : ''}`}
              style={{ ['--i' as string]: k }}
              onClick={() => {
                onChange(c);
                window.setTimeout(onNext, 160);
              }}
            >
              {c}
            </button>
          ))}
        </div>
      )}
      <input
        className="wiz-input wiz-in"
        style={{ ['--i' as string]: chips.length }}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && (value.trim() || skip)) {
            e.preventDefault();
            onNext();
          }
        }}
      />
      <button className="btn btn--primary wiz-next wiz-in" style={{ ['--i' as string]: chips.length + 1 }} disabled={!skip && !value.trim() && !placeholder} onClick={onNext}>
        {value.trim() || !skip ? '다음' : '건너뛰기'}
      </button>
    </div>
  );
}
