import { useMemo, useState } from 'react';
import { ArrowLeft, Code2, FileCode2, GitBranch, RotateCcw } from 'lucide-react';
import {
  CODE_KIND_LABEL,
  CODE_PICK_MAX,
  codeContext,
  codeFiles,
  codeSessionQuestions,
  CODE_INSIGHT,
  isDevRole,
  isUnityRepo,
  markMine,
  parseRepoUrl,
  parseStructure,
  settingFileCount,
  STRUCTURE_INSIGHT,
  STRUCTURE_KIND_LABEL,
  structureContext,
  structureNames,
  structureSessionQuestions,
  type StructureQuestion,
  suggestFiles,
  trimCode,
  type CodeFile,
  type CodeQuestion,
  type PickedCode,
  type RepoRef,
} from '@cc/core';
import { api } from '../lib/api.ts';
import { loadFile, loadRepo, touchedBy } from '../lib/github.ts';
import { saveSession, uid, useSettings } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { useBusy } from '../lib/useBusy.ts';
import { go } from '../lib/router.ts';
import { Coach } from '../components/Character.tsx';
import { InlineWaiting } from '../components/Waiting.tsx';
import '../codeAsk.css';
import { kv } from '../lib/kv.ts';

const LAST_KEY = 'cc.codeAsk.v1';
type Last = { url: string; login: string };
function readLast(): Last {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_KEY) ?? 'null') as Last | null;
    return v && typeof v.url === 'string' ? v : { url: '', login: '' };
  } catch {
    return { url: '', login: '' };
  }
}
function writeLast(v: Last) {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify(v));
  } catch {
    /* 이 기기에 못 남겨도 다시 적으면 된다 */
  }
}

/** 이력서나 포트폴리오에 적힌 GitHub 주소 하나 (처음 칸을 채워 두려고) */
function githubFromProfile(texts: string[]): string {
  for (const t of texts) {
    const m = t.match(/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+/);
    if (m) return m[0].replace(/[.,)]+$/, '');
  }
  return '';
}

const kb = (n: number) => (n < 1024 ? `${n}B` : `${Math.round(n / 1024)}KB`);

interface Loaded {
  ref: RepoRef;
  fullName: string;
  branch: string;
  files: CodeFile[];
  unity: boolean;
  settings: number;
  truncated: boolean;
  /** 아이디를 적었는데 그 아이디의 커밋이 없었는지 */
  noCommits: boolean;
  mineKnown: boolean;
}

/**
 * 내 코드로 기술면접: 공개 GitHub 저장소에서 파일을 고르면 면접관이 그 코드를 보고 "왜 이렇게 짰어요?"를 묻는다.
 * 저장소 목록과 파일은 앱이 GitHub에서 직접 받고, 서버로는 고른 파일만 보낸다. 질문은 모의면접으로 이어져
 * 꼬리질문("그럼 단점은요?")과 보고서가 그대로 붙는다 (core codeAsk.ts)
 */
export function CodeAskPage() {
  const j = useJourney();
  const [settings] = useSettings();
  const last = useMemo(readLast, []);
  const [url, setUrl] = useState(() => last.url || githubFromProfile([j.profile.portfolioText, j.profile.resumeText]));
  const [login, setLogin] = useState(last.login);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [onlyMine, setOnlyMine] = useState(true);
  const [find, setFind] = useState('');
  const [sent, setSent] = useState<PickedCode[]>([]);
  const [questions, setQuestions] = useState<CodeQuestion[] | null>(null);
  const { busy, error, run, cancel } = useBusy();
  const [busyText, setBusyText] = useState('');
  const role = j.profile.desiredRoles.find(isDevRole) ?? j.goals.find((g) => !g.archivedAt && isDevRole(g.role))?.role ?? j.profile.desiredRoles[0] ?? '개발';
  const ref = parseRepoUrl(url);
  // GitHub 파일로 묻기, 또는 구조를 글로 적고 묻기 (화이트보드 대신)
  const [mode, setMode] = useState<'files' | 'structure'>('files');

  const open = () =>
    run(async (signal) => {
      if (!ref) return;
      setBusyText('저장소 파일 목록을 받는 중이에요.');
      const repo = await loadRepo(ref, signal);
      const who = (login.trim() || ref.owner).replace(/^@/, '');
      let touched: Record<string, number> = {};
      let noCommits = false;
      try {
        setBusyText('내 커밋이 닿은 파일을 찾는 중이에요.');
        touched = await touchedBy(ref, repo.branch, who, signal);
        noCommits = Object.keys(touched).length === 0;
      } catch (e) {
        if ((e as Error).name === 'AbortError') throw e;
        // 커밋을 못 봐도 파일은 고를 수 있다
        noCommits = true;
      }
      if (signal.aborted) return;
      const all = markMine(codeFiles(repo.tree, ref.path), touched);
      const mineKnown = all.some((f) => (f.mine ?? 0) > 0);
      setLoaded({ ref, fullName: repo.fullName, branch: repo.branch, files: all, unity: isUnityRepo(repo.tree), settings: settingFileCount(repo.tree), truncated: repo.truncated, noCommits: noCommits && !!login.trim(), mineKnown });
      setPicked(suggestFiles(all));
      setOnlyMine(mineKnown);
      setQuestions(null);
      writeLast({ url: url.trim(), login: login.trim() });
    });

  const toggle = (path: string) => setPicked((p) => (p.includes(path) ? p.filter((x) => x !== path) : p.length >= CODE_PICK_MAX ? p : [...p, path]));

  const make = () =>
    run(async (signal) => {
      if (!loaded || !picked.length) return;
      setBusyText('고른 파일을 받는 중이에요.');
      const texts = await Promise.all(picked.map((p) => loadFile(loaded.ref, loaded.branch, p, signal)));
      if (signal.aborted) return;
      const byPath = new Map(loaded.files.map((f) => [f.path, f]));
      const files: PickedCode[] = picked.map((p, i) => ({
        path: p,
        text: trimCode(texts[i]).text,
        // 내 커밋을 못 봤으면 모두 내 파일로 본다
        mine: loaded.mineKnown ? (byPath.get(p)?.mine ?? 0) > 0 : true,
        note: (notes[p] ?? '').trim(),
      }));
      setBusyText('코드를 읽고 면접관 질문을 고르는 중이에요.');
      const out = await api.codeQuestions({ provider: settings.provider, repo: loaded.fullName, role, company: '', unity: loaded.unity, files }, signal);
      if (signal.aborted) return;
      setSent(files);
      setQuestions(out.questions);
    });

  const start = () => {
    if (!loaded || !questions?.length) return;
    const qs = codeSessionQuestions(questions);
    const id = uid();
    saveSession({
      id,
      createdAt: new Date().toISOString(),
      provider: settings.provider,
      target: {
        company: `${loaded.fullName.split('/').pop()} 코드`,
        role,
        jobPostingText: '',
        extraNotes: '',
        interviewType: 'technical',
        questionCount: qs.length,
        interviewerStyle: 'deep',
        codeContext: codeContext(sent, { repo: loaded.fullName, unity: loaded.unity }),
      },
      insight: CODE_INSIGHT,
      questions: qs,
      answers: [],
      status: 'in-progress',
      kind: 'drill',
      drill: 'code',
    });
    go(`interview/${id}`);
  };

  const shown = useMemo(() => {
    if (!loaded) return [];
    const q = find.trim().toLowerCase();
    // 내가 많이 고친 파일, 큰 파일 순서. 고를 때 줄이 움직이지 않게 고른 파일을 따로 올리지 않는다
    return loaded.files
      .filter((f) => (!onlyMine || !loaded.mineKnown || (f.mine ?? 0) > 0 || picked.includes(f.path)) && (!q || f.path.toLowerCase().includes(q)))
      .sort((a, b) => (b.mine ?? 0) - (a.mine ?? 0) || b.size - a.size)
      .slice(0, 80);
  }, [loaded, onlyMine, find, picked]);

  const waiting = busy && <InlineWaiting text={busyText} onCancel={() => cancel('기다리지 않고 멈췄어요.')} />;
  const failed = error && !busy && <div className="alert">{error}</div>;

  return (
    <div className="page narrow code-ask">
      <a href="#/practice" className="back small">
        <ArrowLeft size={16} /> 연습
      </a>
      <div className="code-hero">
        <Coach pose="note" size={110} />
        <div>
          <h1>내 코드로 기술면접</h1>
          <p className="lead">면접관은 포트폴리오 코드를 보고 "왜 이렇게 짰어요?"를 물어요. 내 저장소에서 파일을 고르면, 그 코드를 보고 질문 5개를 만들어 드릴게요.</p>
        </div>
      </div>

      {!loaded && (
        <div className="seg seg--wide code-mode" role="tablist">
          <button role="tab" aria-selected={mode === 'files'} className={mode === 'files' ? 'on' : ''} onClick={() => setMode('files')}>
            내 코드 파일로
          </button>
          <button role="tab" aria-selected={mode === 'structure'} className={mode === 'structure' ? 'on' : ''} onClick={() => setMode('structure')}>
            구조를 글로 적고 묻기
          </button>
        </div>
      )}

      {!loaded && mode === 'structure' && <StructurePractice role={role} />}

      {!loaded && mode === 'files' && (
        <section className="card code-step">
          <label className="code-field">
            <span>GitHub 저장소 주소</span>
            <input value={url} inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="github.com/아이디/저장소" onChange={(e) => setUrl(e.target.value)} />
          </label>
          {url.trim() && !ref && <p className="small code-warn">GitHub 저장소 주소를 넣어 주세요. 예: github.com/아이디/저장소</p>}
          <label className="code-field">
            <span>내 GitHub 아이디</span>
            <input value={login} autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder={ref ? ref.owner : '팀 저장소면 적어 주세요'} onChange={(e) => setLogin(e.target.value)} />
            <small className="muted">팀 저장소면 적어 주세요. 내 커밋이 닿은 파일만 먼저 보여 드리고, 팀원이 짠 코드는 묻지 않아요.</small>
          </label>
          <button className="btn btn--primary" disabled={!ref || busy} onClick={() => void open()}>
            파일 불러오기
          </button>
          {waiting}
          {failed}
          <p className="small muted code-privacy">고른 파일만 읽고, 저장소의 다른 파일은 보내지 않아요. 비공개 저장소는 아직 읽을 수 없어요.</p>
        </section>
      )}

      {loaded && !questions && (
        <section className="code-step">
          <div className="code-repo">
            <Code2 size={18} aria-hidden />
            <strong>{loaded.fullName}</strong>
            {loaded.unity && <span className="badge code-badge">Unity</span>}
            <button className="link-btn small" onClick={() => setLoaded(null)}>
              바꾸기
            </button>
          </div>
          {loaded.unity && loaded.settings > 0 && <p className="small muted code-note">씬과 프리팹 설정 파일 {loaded.settings}개는 읽지 않아요. 그 값에 달린 코드는 추측하지 않고 "인스펙터에서 정하셨어요?"라고 물어볼게요.</p>}
          {loaded.noCommits && <p className="small code-note">이 아이디로 올린 최근 커밋을 찾지 못해서 모든 파일을 보여 드려요.</p>}
          {loaded.truncated && <p className="small muted code-note">저장소가 커서 파일 목록 일부만 받았어요. 폴더 주소(…/tree/브랜치/폴더)를 넣으면 그 폴더만 볼 수 있어요.</p>}
          {loaded.files.length === 0 ? (
            <div className="card">
              <p className="small">면접에서 물을 만한 코드 파일을 찾지 못했어요. 다른 저장소나 폴더 주소를 넣어 주세요.</p>
            </div>
          ) : (
            <>
              <div className="code-tools">
                {loaded.mineKnown && (
                  <label className="toggle small">
                    <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} /> 내가 고친 파일만
                  </label>
                )}
                <input className="code-find" value={find} placeholder="파일 이름으로 찾기" onChange={(e) => setFind(e.target.value)} />
              </div>
              <p className="small code-count">
                {picked.length}/{CODE_PICK_MAX}개 골랐어요
              </p>
              <ul className="code-files">
                {shown.map((f) => {
                  const on = picked.includes(f.path);
                  const cut = f.path.lastIndexOf('/');
                  return (
                    <li key={f.path} className={on ? 'on' : ''}>
                      <label className="code-file">
                        <input type="checkbox" checked={on} disabled={!on && picked.length >= CODE_PICK_MAX} onChange={() => toggle(f.path)} />
                        <span className="code-file-name">
                          {cut > 0 && <span className="muted">{f.path.slice(0, cut + 1)}</span>}
                          <b>{f.path.slice(cut + 1)}</b>
                        </span>
                        <span className="code-file-meta small muted">
                          {(f.mine ?? 0) > 0 && <span className="code-mine">내가 더한 줄 {f.mine}</span>}
                          {kb(f.size)}
                        </span>
                      </label>
                      {on && <input className="code-file-note" value={notes[f.path] ?? ''} maxLength={200} placeholder="알려 줄 것 (예: 수치는 프리팹에서 정해요)" onChange={(e) => setNotes({ ...notes, [f.path]: e.target.value })} />}
                    </li>
                  );
                })}
              </ul>
              <div className="code-go">
                <button className="btn btn--primary btn--lg" disabled={!picked.length || busy} onClick={() => void make()}>
                  질문 만들기
                </button>
                {waiting}
                {failed}
                <p className="small muted code-privacy">고른 {picked.length}개 파일만 면접관에게 보내요.</p>
              </div>
            </>
          )}
        </section>
      )}

      {loaded && questions && (
        <section className="code-step">
          {questions.length === 0 ? (
            <div className="card">
              <p className="small">이 파일들에서 물을 곳을 고르지 못했어요. 클래스가 더 큰 파일이나 내가 많이 짠 파일을 골라 주세요.</p>
            </div>
          ) : (
            <>
              <h2>면접관이 물을 질문</h2>
              <ol className="code-questions">
                {questions.map((q, i) => (
                  <li key={i} className="card">
                    <span className="code-kind">{CODE_KIND_LABEL[q.kind]}</span>
                    <strong>{q.question}</strong>
                    <span className="code-where small muted">
                      <FileCode2 size={14} aria-hidden /> {q.file.split('/').pop()} <code>{q.quote}</code>
                    </span>
                  </li>
                ))}
              </ol>
              <p className="small muted code-note">답하면 면접관이 내 말을 집어 "그럼 단점은요?"처럼 한 번 더 물어요. 확신이 없는 기술 판단은 맞다, 틀리다 대신 확인해 볼 것으로 남겨요.</p>
              <button className="btn btn--primary btn--lg code-start" onClick={start}>
                면접 시작하기
              </button>
            </>
          )}
          <button className="btn btn--ghost btn--sm" onClick={() => setQuestions(null)}>
            <RotateCcw size={14} /> 다른 파일로 다시 만들기
          </button>
        </section>
      )}
    </div>
  );
}

/** 연습 탭에서 여는 입구. 개발 직무를 준비할 때만 보인다 */
export function CodeAskEntry() {
  return (
    <a className="card card--link code-entry" href="#/practice/code">
      <Code2 size={22} aria-hidden />
      <span className="task-body">
        <strong>내 코드로 기술면접</strong>
        <span className="muted small">GitHub 파일을 고르거나 클래스 구조를 글로 적으면, 면접관이 "이 클래스는 왜 싱글톤이에요? 단점은요?"처럼 물어요.</span>
      </span>
    </a>
  );
}

const STRUCTURE_LAST_KEY = 'cc.structureAsk.v1';
const STRUCTURE_EXAMPLE = 'BattleManager -> EnemySpawner, UIManager\nEnemySpawner -> ObjectPool\nUIManager -> PlayerData // 체력 표시';
function readStructureDraft(): { project: string; text: string } {
  try {
    const v = JSON.parse(kv.getItem(STRUCTURE_LAST_KEY) ?? 'null') as { project: string; text: string } | null;
    return v && typeof v.text === 'string' ? v : { project: '', text: '' };
  } catch {
    return { project: '', text: '' };
  }
}
function writeStructureDraft(v: { project: string; text: string }) {
  try {
    kv.setItem(STRUCTURE_LAST_KEY, JSON.stringify(v));
  } catch {
    /* 이 기기에 못 남겨도 다시 적으면 된다 */
  }
}

/**
 * 구조를 글로 적고 묻기: 클래스와 누가 누구를 부르는지 몇 줄 적으면 면접관이 화살표 하나를 집어 "이건 왜 이쪽을 참조해요?"를 묻는다.
 * 막히는 건 그림이 아니라 화살표를 왜 그렇게 그었는지 말하는 것이라, 그리기 도구 없이 글로만 받는다 (core structureAsk.ts)
 */
function StructurePractice({ role }: { role: string }) {
  const [settings] = useSettings();
  const draft = useMemo(readStructureDraft, []);
  const [project, setProject] = useState(draft.project);
  const [text, setText] = useState(draft.text);
  const [questions, setQuestions] = useState<StructureQuestion[] | null>(null);
  const { busy, error, run, cancel } = useBusy();
  const edges = useMemo(() => parseStructure(text), [text]);
  const names = structureNames(edges);
  const arrows = edges.reduce((n, e) => n + e.to.length, 0);

  const make = () =>
    run(async (signal) => {
      if (!edges.length) return;
      writeStructureDraft({ project, text });
      const out = await api.structureQuestions({ provider: settings.provider, structure: text, role, project: project.trim() }, signal);
      if (signal.aborted) return;
      setQuestions(out.questions);
    });

  const start = () => {
    if (!questions?.length) return;
    const qs = structureSessionQuestions(questions);
    const id = uid();
    saveSession({
      id,
      createdAt: new Date().toISOString(),
      provider: settings.provider,
      target: {
        company: project.trim() ? `${project.trim()} 구조` : '내 프로젝트 구조',
        role,
        jobPostingText: '',
        extraNotes: '',
        interviewType: 'technical',
        questionCount: qs.length,
        interviewerStyle: 'deep',
        structureContext: structureContext(edges, project),
      },
      insight: STRUCTURE_INSIGHT,
      questions: qs,
      answers: [],
      status: 'in-progress',
      kind: 'drill',
      drill: 'structure',
    });
    go(`interview/${id}`);
  };

  if (questions)
    return (
      <section className="code-step">
        {questions.length === 0 ? (
          <div className="card">
            <p className="small">적은 화살표에서 물을 곳을 고르지 못했어요. 클래스를 몇 개 더 적거나, 서로 부르는 곳을 적어 주세요.</p>
          </div>
        ) : (
          <>
            <h2>면접관이 물을 질문</h2>
            <ol className="code-questions">
              {questions.map((q, i) => (
                <li key={i} className="card">
                  <span className="code-kind">{STRUCTURE_KIND_LABEL[q.kind]}</span>
                  <strong>{q.question}</strong>
                  <span className="code-where small muted">
                    <GitBranch size={14} aria-hidden /> <code>{q.from} -&gt; {q.to}</code>
                  </span>
                </li>
              ))}
            </ol>
            <p className="small muted code-note">답하면 면접관이 내 말을 집어 "반대로 했다면요?"처럼 한 번 더 물어요.</p>
            <button className="btn btn--primary btn--lg code-start" onClick={start}>
              면접 시작하기
            </button>
          </>
        )}
        <button className="btn btn--ghost btn--sm" onClick={() => setQuestions(null)}>
          <RotateCcw size={14} /> 구조 고쳐서 다시 만들기
        </button>
      </section>
    );

  return (
    <section className="card code-step">
      <p className="small">면접에서 막히는 건 그림보다 "화살표를 왜 그렇게 그었는지" 말하는 거예요. 클래스와 누가 누구를 부르는지를 한 줄에 하나씩 적어 주세요.</p>
      <label className="code-field">
        <span>프로젝트 이름</span>
        <input value={project} maxLength={100} placeholder="졸업 작품 이름 (안 적어도 돼요)" onChange={(e) => setProject(e.target.value)} />
      </label>
      <label className="code-field">
        <span>구조</span>
        <textarea className="structure-text" rows={7} value={text} spellCheck={false} autoCapitalize="off" autoCorrect="off" placeholder={STRUCTURE_EXAMPLE} onChange={(e) => setText(e.target.value)} />
        <small className="muted">"부르는 클래스 -&gt; 불리는 클래스" 모양이에요. 여러 개는 쉼표로, 메모는 // 뒤에 적어요.</small>
      </label>
      {text.trim() && <p className={`small ${edges.length ? 'muted' : 'code-warn'}`}>{edges.length ? `클래스 ${names.length}개, 화살표 ${arrows}개를 읽었어요.` : '화살표(->)가 있는 줄을 찾지 못했어요. 예: BattleManager -> UIManager'}</p>}
      <button className="btn btn--primary" disabled={!edges.length || busy} onClick={() => void make()}>
        질문 만들기
      </button>
      {busy && <InlineWaiting text="적은 구조를 읽고 면접관 질문을 고르는 중이에요." onCancel={() => cancel('기다리지 않고 멈췄어요.')} />}
      {error && !busy && <div className="alert">{error}</div>}
    </section>
  );
}
