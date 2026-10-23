import { useEffect, useRef, useState } from 'react';
import { digestProfile, type CompanyInsight, type InterviewQuestion, type InterviewTarget } from '@cc/core';
import { api } from '../lib/api.ts';
import { saveSession, uid, useProfile, useSettings } from '../lib/store.ts';
import { go } from '../lib/router.ts';
import { ProviderPicker } from '../components/ProviderPicker.tsx';
import { InsightView } from '../components/InsightView.tsx';

type Stage = 'form' | 'researching' | 'review' | 'generating';

export function SetupPage() {
  const [profile] = useProfile();
  const [settings, setSettings] = useSettings();
  const [target, setTarget] = useState<InterviewTarget>({
    company: '',
    role: profile.desiredRoles[0] ?? '',
    jobPostingText: '',
    extraNotes: '',
    interviewType: 'mixed',
    questionCount: 6,
  });
  const [stage, setStage] = useState<Stage>('form');
  const [insight, setInsight] = useState<CompanyInsight | null>(null);
  const [error, setError] = useState('');
  const abort = useRef<AbortController | null>(null);
  const digest = digestProfile(profile);
  const update = (patch: Partial<InterviewTarget>) => setTarget({ ...target, ...patch });
  useEffect(() => window.scrollTo(0, 0), [stage]);

  const research = async () => {
    setError('');
    setStage('researching');
    abort.current = new AbortController();
    try {
      setInsight(await api.research(settings.provider, target, digest, abort.current.signal));
      setStage('review');
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message);
      setStage('form');
    }
  };

  const start = async () => {
    if (!insight) return;
    setError('');
    setStage('generating');
    abort.current = new AbortController();
    try {
      const { questions } = await api.questions(settings.provider, target, insight, digest, abort.current.signal);
      const id = uid();
      saveSession({
        id,
        createdAt: new Date().toISOString(),
        provider: settings.provider,
        target,
        insight,
        questions: questions as InterviewQuestion[],
        answers: [],
        status: 'in-progress',
      });
      go(`interview/${id}`);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message);
      setStage('review');
    }
  };

  const cancel = () => {
    abort.current?.abort();
    setStage(insight ? 'review' : 'form');
  };

  if (stage === 'researching' || stage === 'generating')
    return (
      <div className="page center">
        <div className="loader" />
        <h2>{stage === 'researching' ? `${target.company}의 인재상과 기출을 조사하고 있어요` : '면접 질문을 만들고 있어요'}</h2>
        <p className="muted">
          {stage === 'researching' ? '공식 채용 페이지·공고·공개 후기를 찾아 출처와 함께 정리합니다. 1~3분 걸릴 수 있어요.' : '인재상마다 확인 질문을 넣고, 내 경험을 짚는 질문을 만듭니다.'}
        </p>
        <button className="btn btn--ghost" onClick={cancel}>
          취소
        </button>
      </div>
    );

  if (stage === 'review' && insight)
    return (
      <div className="page">
        <div className="eyebrow">2단계 · 조사 결과 확인</div>
        <h1>
          {target.company} · {target.role}
        </h1>
        {error && <div className="alert">{error}</div>}
        <div className="card">
          <InsightView insight={insight} />
        </div>
        <div className="row">
          <button className="btn btn--ghost" onClick={() => setStage('form')}>
            정보 수정
          </button>
          <button className="btn btn--primary btn--lg" onClick={start}>
            이 내용으로 질문 {target.questionCount}개 만들기
          </button>
        </div>
      </div>
    );

  const ready = target.company.trim() && target.role.trim();
  return (
    <div className="page">
      <div className="eyebrow">1단계 · 면접 설정</div>
      <h1>어떤 면접을 준비하나요?</h1>
      {error && <div className="alert">{error}</div>}
      <div className="card form">
        <div className="grid2">
          <label>
            회사
            <input value={target.company} placeholder="예: 토스, 카카오, 넥슨" onChange={(e) => update({ company: e.target.value })} />
          </label>
          <label>
            직무
            <input value={target.role} placeholder="예: 서버 개발자, 서비스 기획" onChange={(e) => update({ role: e.target.value })} />
          </label>
        </div>
        <div className="grid2">
          <label>
            면접 유형
            <select value={target.interviewType} onChange={(e) => update({ interviewType: e.target.value as InterviewTarget['interviewType'] })}>
              <option value="mixed">종합 (인성 + 직무)</option>
              <option value="personality">인성·컬처핏 위주</option>
              <option value="technical">직무·기술 위주</option>
            </select>
          </label>
          <label>
            질문 수
            <select value={target.questionCount} onChange={(e) => update({ questionCount: Number(e.target.value) })}>
              {[4, 5, 6, 8, 10].map((n) => (
                <option key={n} value={n}>
                  {n}개 (약 {Math.round(n * 1.8)}분)
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          채용공고 내용 <span className="muted small">(선택 · 붙여넣으면 질문이 정확해져요)</span>
          <textarea rows={5} value={target.jobPostingText} placeholder="주요 업무, 자격 요건, 우대 사항 등을 붙여넣으세요" onChange={(e) => update({ jobPostingText: e.target.value })} />
        </label>
        <label>
          알고 있는 인재상·기출 질문 메모 <span className="muted small">(선택 · 한 줄에 하나)</span>
          <textarea rows={3} value={target.extraNotes} placeholder="예: 우리 회사 서비스를 개선한다면 무엇을 바꾸겠습니까?" onChange={(e) => update({ extraNotes: e.target.value })} />
        </label>
        <p className="muted small">{digest ? '✓ 내 정보(경험·서류)를 반영합니다.' : '내 정보 없이 진행합니다. 직무·인성 중심 질문이 나와요.'}</p>
      </div>

      <h2>AI 연결</h2>
      <ProviderPicker value={settings.provider} onChange={(provider) => setSettings({ ...settings, provider })} />

      <div className="row">
        <button className="btn btn--primary btn--lg" disabled={!ready} onClick={research}>
          인재상·기출 조사하기
        </button>
      </div>
    </div>
  );
}
