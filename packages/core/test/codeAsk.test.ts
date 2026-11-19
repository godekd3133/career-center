import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanCodeQuestions, codeContext, codeFiles, codeSessionQuestions, isDevRole, isUnityRepo, markMine, parseRepoUrl, quoteInCode, settingFileCount, suggestFiles, trimCode, type CodeQuestion, type PickedCode } from '../src/codeAsk.ts';

test('GitHub 주소 여러 모양을 읽는다', () => {
  assert.deepEqual(parseRepoUrl('https://github.com/jaehyun/roguelike'), { owner: 'jaehyun', repo: 'roguelike' });
  assert.deepEqual(parseRepoUrl('github.com/jaehyun/roguelike.git'), { owner: 'jaehyun', repo: 'roguelike' });
  assert.deepEqual(parseRepoUrl('jaehyun/roguelike'), { owner: 'jaehyun', repo: 'roguelike' });
  assert.deepEqual(parseRepoUrl('https://github.com/team-a/rogue/tree/dev/Assets/Scripts/'), { owner: 'team-a', repo: 'rogue', branch: 'dev', path: 'Assets/Scripts' });
  assert.deepEqual(parseRepoUrl('git@github.com:team-a/rogue.git'), { owner: 'team-a', repo: 'rogue' });
  assert.equal(parseRepoUrl('https://gitlab.com/a/b'), null);
  assert.equal(parseRepoUrl('jaehyun'), null);
  assert.equal(parseRepoUrl('https://github.com/a b/c'), null);
});

const TREE = [
  { path: 'Assets', type: 'tree' },
  { path: 'ProjectSettings/ProjectSettings.asset', type: 'blob', size: 900 },
  { path: 'Assets/Scripts/Battle/BattleManager.cs', type: 'blob', size: 52000 },
  { path: 'Assets/Scripts/Battle/BattleManager.cs.meta', type: 'blob', size: 200 },
  { path: 'Assets/Scripts/UI/HpBar.cs', type: 'blob', size: 3000 },
  { path: 'Assets/Scripts/Enemy/Spawner.cs', type: 'blob', size: 8000 },
  { path: 'Assets/Plugins/DOTween/DOTween.cs', type: 'blob', size: 90000 },
  { path: 'Library/ScriptAssemblies/x.cs', type: 'blob', size: 1000 },
  { path: 'Assets/Scenes/Main.unity', type: 'blob', size: 300000 },
  { path: 'Assets/Prefabs/Boss.prefab', type: 'blob', size: 20000 },
  { path: 'Assets/Scripts/Gen/Proto.g.cs', type: 'blob', size: 40000 },
  { path: 'README.md', type: 'blob', size: 400 },
];

test('코드 파일만 큰 것부터 남기고 외부 패키지, 엔진 폴더, 자동 생성, meta는 뺀다', () => {
  const files = codeFiles(TREE);
  assert.deepEqual(
    files.map((f) => f.path),
    ['Assets/Scripts/Battle/BattleManager.cs', 'Assets/Scripts/Enemy/Spawner.cs', 'Assets/Scripts/UI/HpBar.cs'],
  );
  assert.deepEqual(codeFiles(TREE, 'Assets/Scripts/UI').map((f) => f.path), ['Assets/Scripts/UI/HpBar.cs']);
  assert.equal(isUnityRepo(TREE), true);
  assert.equal(isUnityRepo([{ path: 'src/main.ts', type: 'blob' }]), false);
  assert.equal(settingFileCount(TREE), 3);
});

test('내 커밋이 닿은 파일을 먼저 고른다', () => {
  const files = markMine(codeFiles(TREE), { 'Assets/Scripts/UI/HpBar.cs': 120, 'Assets/Scripts/Enemy/Spawner.cs': 30 });
  assert.deepEqual(suggestFiles(files), ['Assets/Scripts/UI/HpBar.cs', 'Assets/Scripts/Enemy/Spawner.cs']);
  // 내 커밋을 못 봤으면 큰 파일부터
  assert.equal(suggestFiles(codeFiles(TREE))[0], 'Assets/Scripts/Battle/BattleManager.cs');
});

test('긴 파일은 줄 단위로 자르고 잘랐다고 적는다', () => {
  const long = Array.from({ length: 2000 }, (_, i) => `int x${i} = ${i};`).join('\n');
  const r = trimCode(long, 1000);
  assert.equal(r.cut, true);
  assert.ok(r.text.length < 1100);
  assert.match(r.text, /길어서 보내지 않았어요/);
  assert.equal(trimCode('a\r\nb').text, 'a\nb');
});

const MGR = `public class BattleManager : MonoBehaviour {
  public static BattleManager Instance;
  [SerializeField] float bossPhaseHp = 0.5f;
  void Awake() { Instance = this; }
  void Update() { foreach (var e in FindObjectsOfType<Enemy>()) e.Tick(); }
}`;
const HP = `public class HpBar : MonoBehaviour { public Image fill; }`;
const files: PickedCode[] = [
  { path: 'Assets/Scripts/Battle/BattleManager.cs', text: MGR, mine: true, note: '보스 체력 비율은 프리팹에서 정해요' },
  { path: 'Assets/Scripts/UI/HpBar.cs', text: HP, mine: false, note: '' },
];
const q = (o: Partial<CodeQuestion>): CodeQuestion => ({ kind: 'structure', file: 'Assets/Scripts/Battle/BattleManager.cs', quote: 'public static BattleManager Instance', question: 'BattleManager를 왜 싱글톤으로 하셨어요?', intent: '구조', ...o });

test('코드에 없는 줄, 받지 않은 파일, 팀원 파일, 같은 줄을 짚은 질문은 버리고 구조부터 성능 순서로 둔다', () => {
  const out = cleanCodeQuestions(
    [
      q({ kind: 'perf', quote: 'FindObjectsOfType<Enemy>()', question: '매 프레임 FindObjectsOfType를 부르면 어떻게 될까요?' }),
      q({}),
      q({ quote: 'public static  BattleManager Instance', question: '같은 줄 다시' }),
      q({ quote: 'EnemyPool.Get()', question: '풀링은 어떻게 하셨어요?' }),
      q({ file: 'Assets/Scripts/Net/Socket.cs', quote: 'Connect()', question: '소켓은요?' }),
      q({ file: 'Assets/Scripts/UI/HpBar.cs', quote: 'public Image fill', question: 'HpBar는요?' }),
      q({ kind: 'setting', file: 'BattleManager.cs', quote: '[SerializeField] float bossPhaseHp = 0.5f;', question: '이 값은 인스펙터에서 정하셨어요?' }),
    ],
    files,
  );
  assert.deepEqual(
    out.map((x) => x.kind),
    ['structure', 'setting', 'perf'],
  );
  // 짧게 쓴 파일 이름도 받은 경로로 맞춘다
  assert.equal(out[1].file, 'Assets/Scripts/Battle/BattleManager.cs');
});

test('내 파일이 하나도 없으면(내 커밋을 안 봤으면) 모든 파일을 묻는다', () => {
  const all = files.map((f) => ({ ...f, mine: false }));
  const out = cleanCodeQuestions([q({ file: 'Assets/Scripts/UI/HpBar.cs', quote: 'public Image fill', question: 'HpBar는 왜 Image를 직접 들고 있어요?' })], all);
  assert.equal(out.length, 1);
});

test('줄 번호와 메모를 붙인 코드 묶음, 모의면접 질문으로 바꾸기', () => {
  const ctx = codeContext(files, { repo: 'team-a/rogue', unity: true });
  assert.match(ctx, /Unity 프로젝트/);
  assert.match(ctx, /   2\| {3}public static BattleManager Instance;/);
  assert.match(ctx, /지원자 메모: 보스 체력 비율은 프리팹에서 정해요/);
  assert.match(ctx, /HpBar\.cs \(팀원이 주로 짠 파일\)/);
  const qs = codeSessionQuestions([q({})]);
  assert.equal(qs[0].id, 'code1');
  assert.equal(qs[0].category, 'technical');
  assert.equal(qs[0].intent, '구조');
  assert.equal(qs[0].basis, 'Battle/BattleManager.cs의 public static BattleManager Instance');
  assert.ok(quoteInCode('public static BattleManager Instance', MGR));
  assert.ok(!quoteInCode('ab', MGR));
});

test('개발 직무인지', () => {
  for (const r of ['게임 클라이언트 개발', '서버 프로그래머', 'Unity 개발자', '백엔드', 'iOS 개발']) assert.ok(isDevRole(r), r);
  for (const r of ['영업관리', '마케팅', '게임 기획', '']) assert.ok(!isDevRole(r), r);
});
