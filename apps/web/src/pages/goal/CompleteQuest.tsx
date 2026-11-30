import { useState } from 'react';
import { applyQuestToGaps, gapChange, submissionOk, type Experience, type Goal, type Quest, type QuestSubmission } from '@cc/core';
import { confetti, toast } from '../../lib/celebrate.ts';
import { api } from '../../lib/api.ts';
import { uid, useSettings } from '../../lib/store.ts';
import { useJourney } from '../../lib/journey.ts';
import { InlineWaiting } from '../../components/Waiting.tsx';
import { useBusy } from '../../lib/useBusy.ts';
import { DemoQuestFill } from '../../lib/demoSlots.ts';
import { savedNote } from '../../lib/sync.ts';

const PROOF_HINT: Record<string, string> = {
  cert: '자격증 이름과 합격일을 적어 주세요.',
  portfolio: '결과물 링크와 내가 맡은 역할을 적어 주세요.',
  experience: '어떤 상황에서 무엇을 했고 어떻게 됐는지 적어 주세요.',
  study: '배운 것을 세 줄로 적어 주세요.',
};

/** 퀘스트 종류에 맞는 결과물을 받고, 경험 카드나 자격증으로 내 정보에 반영한다 */
export function CompleteQuest({ goal, q, onDone }: { goal: Goal; q: Quest; onDone: (patch: Partial<Quest>) => void }) {
  const [settings] = useSettings();
  const j = useJourney();
  const [openForm, setOpenForm] = useState(false);
  const [f, setF] = useState({ name: q.title.replace(/\s*(자격증)?\s*따기$/, '').replace(/^"|"$/g, ''), date: '', url: '', summary: '', role: '', period: '', text: '', learned: '' });
  const [draft, setDraft] = useState<Experience | null>(null);
  const { busy, error, run, cancel } = useBusy();
  const now = () => new Date().toISOString();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  // 갭(공고 해독)도 함께 갱신
  const finish = (patch: Partial<Quest>, card?: Experience) => {
    const doneQuest = { ...q, ...patch } as Quest;
    let change = { covered: 0, improved: 0 };
    if (goal.roadmap) {
      const roadmap = applyQuestToGaps(goal.roadmap, doneQuest, card);
      change = gapChange(goal.roadmap, roadmap);
      j.setGoals((list) => list.map((g) => (g.id === goal.id ? { ...g, roadmap } : g)));
    }
    onDone(patch);
    confetti();
    toast(
      '과제를 끝냈어요!',
      change.covered > 0
        ? `나와 비교하기에서 채운 곳이 ${change.covered}개 늘었어요`
        : change.improved > 0
          ? '비어 있던 곳이 조금 채워졌어요'
          : card
            ? '경험 카드도 생겼어요'
            : '실행력이 올랐어요',
    );
  };

  if (q.category === 'practice')
    return (
      <div className="row">
        <a className="btn btn--sm" href={`#/goal/${goal.id}/practice`}>
          모의면접 하러 가기
        </a>
        {q.weaknessKey && <span className="small muted">고칠 점이 다시 나오지 않아야 끝나요.</span>}
      </div>
    );

  const submitCert = () => {
    const certifications = [...(j.profile.certifications ?? []), { name: f.name.trim(), date: f.date, questId: q.id }];
    j.setProfile({ ...j.profile, certifications, updatedAt: now() });
    finish({ status: 'done', doneAt: now(), submission: { kind: 'cert', name: f.name.trim(), date: f.date } });
  };

  const submitStudy = () => finish({ status: 'done', doneAt: now(), result: f.learned, submission: { kind: 'study', learned: f.learned.trim(), url: f.url.trim() } });

  const resultText =
    q.category === 'portfolio'
      ? `결과물: ${f.url}\n한 줄 설명: ${f.summary}\n내 역할: ${f.role}\n기간: ${f.period}`
      : `${f.text}${f.url ? `\n링크: ${f.url}` : ''}`;

  const makeCard = () =>
    run(async (signal) => {
      const d = await api.questCard({ provider: settings.provider, questTitle: q.title, questWhy: q.why, target: q.target, result: resultText, company: goal.company, role: goal.role }, signal);
      setDraft({ id: uid(), ...d, period: d.period || f.period, origin: 'quest', questId: q.id, evidenceUrl: f.url.trim() || undefined, createdAt: now() });
    });

  const saveCard = () => {
    if (!draft) return;
    j.setProfile({ ...j.profile, experiences: [...j.profile.experiences, draft], updatedAt: now() });
    const submission =
      q.category === 'portfolio'
        ? ({ kind: 'portfolio', url: f.url.trim(), summary: f.summary, role: f.role, period: f.period } as const)
        : ({ kind: 'experience', text: f.text, url: f.url.trim() } as const);
    finish({ status: 'done', doneAt: now(), result: resultText, cardId: draft.id, submission }, draft);
  };

  if (!openForm)
    return (
      <button className="btn btn--sm" onClick={() => setOpenForm(true)}>
        결과물 내기
      </button>
    );

  if (draft)
    return (
      <div className="card-draft">
        <p className="small muted">면접에서 꺼낼 수 있게 경험 카드로 정리했어요. 고칠 곳이 있으면 고쳐 주세요.</p>
        <Field label="카드 이름">
          <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
        </Field>
        {(['situation', 'action', 'result'] as const).map((k) => (
          <Field key={k} label={{ situation: '상황', action: '내가 한 일', result: '결과' }[k]}>
            <textarea rows={2} value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
          </Field>
        ))}
        <button className="btn btn--primary btn--sm" onClick={saveCard}>
          경험 카드로 저장하기
        </button>
      </div>
    );

  // 성장(실행력) 계산과 같은 기준: 한두 글자나 빈 링크로는 끝나지 않는다
  const proof: QuestSubmission =
    q.category === 'cert'
      ? { kind: 'cert', name: f.name, date: f.date }
      : q.category === 'portfolio'
        ? { kind: 'portfolio', url: f.url, summary: f.summary, role: '', period: '' }
        : q.category === 'study'
          ? { kind: 'study', learned: f.learned, url: f.url }
          : { kind: 'experience', text: f.text, url: f.url };
  const valid = submissionOk(proof);
  const typedSomething = !!(f.name || f.url || f.summary || f.learned || f.text).trim();
  const need =
    q.category === 'cert' ? '자격증 이름과 합격한 달을 적어 주세요.' : q.category === 'portfolio' ? '링크와 함께, 무엇을 만들었는지 한두 문장(20자 이상) 적어 주세요.' : q.category === 'study' ? '배운 것을 두세 문장(40자 이상)으로 적어 주세요. 정리한 글 링크가 있으면 20자면 돼요.' : '한 일을 두세 문장(40자 이상)으로 적거나 링크를 넣어 주세요.';

  return (
    <div className="card-draft">
      <p className="small">{PROOF_HINT[q.category]}</p>
      {DemoQuestFill && <DemoQuestFill onFill={(text) => setF({ ...f, text, learned: text })} />}
      {q.category === 'cert' && (
        <>
          <Field label="자격증 이름">
            <input value={f.name} onChange={set('name')} />
          </Field>
          <Field label="합격한 달">
            <input type="month" value={f.date} onChange={set('date')} />
          </Field>
        </>
      )}
      {q.category === 'portfolio' && (
        <>
          <Field label="결과물 링크">
            <input value={f.url} placeholder="https://" onChange={set('url')} />
          </Field>
          <Field label="무엇을 만들었나요?">
            <input value={f.summary} placeholder="한 줄로 적어 주세요" onChange={set('summary')} />
          </Field>
          <div className="grid2">
            <Field label="내가 맡은 역할">
              <input value={f.role} onChange={set('role')} />
            </Field>
            <Field label="걸린 기간">
              <input value={f.period} placeholder="예: 2주" onChange={set('period')} />
            </Field>
          </div>
        </>
      )}
      {q.category === 'experience' && (
        <>
          <Field label="한 일">
            <textarea rows={4} value={f.text} placeholder="어떤 상황이었고, 내가 무엇을 했고, 어떻게 됐나요?" onChange={set('text')} />
          </Field>
          <Field label="관련 링크 (있으면)">
            <input value={f.url} placeholder="https://" onChange={set('url')} />
          </Field>
        </>
      )}
      {q.category === 'study' && (
        <>
          <Field label="배운 것">
            <textarea rows={3} value={f.learned} placeholder={'1. \n2. \n3. '} onChange={set('learned')} />
          </Field>
          <Field label="수료증이나 정리한 글 링크 (있으면)">
            <input value={f.url} placeholder="https://" onChange={set('url')} />
          </Field>
        </>
      )}
      {error && <div className="alert">{error}</div>}
      {typedSomething && !valid && <p className="muted small">{need}</p>}
      <div className="row">
        {q.category === 'cert' ? (
          <button className="btn btn--primary btn--sm" disabled={!valid} onClick={submitCert}>
            자격증 추가하기
          </button>
        ) : q.category === 'study' ? (
          <button className="btn btn--primary btn--sm" disabled={!valid} onClick={submitStudy}>
            끝내기
          </button>
        ) : busy ? (
          <InlineWaiting text="경험 카드로 정리하고 있어요. 1분쯤 걸려요." onCancel={() => cancel()} />
        ) : (
          <button className="btn btn--primary btn--sm" disabled={!valid} onClick={makeCard}>
            경험 카드 만들기
          </button>
        )}
        <button className="btn btn--ghost btn--sm" onClick={() => setOpenForm(false)}>
          나중에 하기
        </button>
      </div>
      <p className="muted small">내가 낸 결과물은 {savedNote()}</p>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="quest-field">
      <span>{label}</span>
      {children}
    </label>
  );
}
