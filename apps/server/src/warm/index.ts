import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { companyLooked, lookupCompany } from '../company/index.ts';
import { dartReady, npsReady, siteReady } from '../company/sources.ts';
import { companyChecked, companyKey, homepageFor, learnHomepage, logoFor } from '../logos.ts';
import { isPublic } from '../security.ts';
import { learnLogo } from '../yio.ts';
import { budgetAllows, canStart, countCompany, parseState, pickCompanies, rollState, skipKey, userIdle, waitAfter, WarmQueue, warmEnabled, warmLimits, type StartVerdict, type WarmItem, type WarmLimits, type WarmState } from './plan.ts';
import { noteSourceCall, runWarm, setWarmHooks, WarmBudgetError, type WarmSource } from './scope.ts';

/**
 * 캐시 데우기: 공고 목록에 나온 회사의 정보(국민연금, 전자공시)와 로고를 서버가 한가할 때 미리 받아 둔다.
 * 처음 회사 정보를 여는 사람이 오래 기다리지 않게 하려는 것.
 * - 응답은 기다리지 않는다. 목록 응답에서 회사 이름만 큐에 넣고 바로 돌아간다.
 * - 한 번에 한 회사, 회사 사이 간격, 시간당과 하루 상한, 공공 API 하루 한도의 일부만 쓴다 (규칙은 ./plan.ts).
 * - 사용자 요청이 들어와 있으면 새 호출을 시작하지 않고 기다린다.
 * - 상태는 숫자만 로그로 남긴다 (공개 서버라 바깥에 내보내지 않는다).
 */

const FILE = () => join(process.env.CC_DATA_HOME || join(process.cwd(), '.cache'), 'warm', 'state.json');
/** 목록 하나에서 데우는 회사 수 (위에 보이는 것부터) */
const PER_LIST = 30;

let limits: WarmLimits | null = null;
let state: WarmState | null = null;
let loading: Promise<void> | null = null;
let queue: WarmQueue | null = null;
let running = false;
let inflight = 0;
let lastActivity = 0;
/** 같은 이유로 멈춘 것을 하루에 한 번만 로그로 */
const told = new Set<string>();

const active = () => warmEnabled(process.env, isPublic());
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms).unref());

/** 사용자 요청을 센다 (데우기는 이게 0이고 조금 조용해진 뒤에만 새 호출을 시작한다) */
export function trackUserRequests(req: Request, res: Response, next: NextFunction) {
  if (req.path === '/health' || !active()) return next();
  inflight++;
  lastActivity = Date.now();
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    inflight--;
    lastActivity = Date.now();
  };
  res.on('finish', end);
  res.on('close', end);
  next();
}

async function waitTurn() {
  while (!userIdle(inflight, lastActivity, Date.now(), limits?.idleMs ?? 2000)) await sleep(500);
}

/** 오늘 날짜로 맞춘 상태 */
function today(): WarmState {
  const now = Date.now();
  state = rollState(state!, now);
  return state;
}

let saveTimer: NodeJS.Timeout | null = null;
function save(now = false) {
  if (saveTimer && !now) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(
    () => {
      saveTimer = null;
      const file = FILE();
      const tmp = `${file}.${process.pid}.tmp`;
      mkdir(join(file, '..'), { recursive: true })
        .then(() => writeFile(tmp, JSON.stringify(state)))
        .then(() => rename(tmp, file))
        .catch((err) => console.warn('[warm] 상태 저장 실패', (err as Error).message));
    },
    now ? 0 : 3000,
  );
  saveTimer.unref();
}

function onCall(source: WarmSource, warm: boolean) {
  if (!state || !limits) return;
  const s = today();
  if (warm) {
    if (!budgetAllows(s, source, limits)) throw new WarmBudgetError(source);
    s.calls[source].warm++;
  }
  s.calls[source].all++;
  save();
}

function start(): Promise<void> {
  loading ??= (async () => {
    limits = warmLimits();
    queue = new WarmQueue(limits.queueMax);
    let raw: unknown = null;
    try {
      raw = JSON.parse(await readFile(FILE(), 'utf8'));
    } catch {
      /* 처음 */
    }
    state = parseState(raw, Date.now());
    setWarmHooks({ onCall, waitTurn });
    console.log(`[warm] 켬: 하루 ${limits.daily}곳, 시간당 ${limits.hourly}곳, 간격 ${limits.gapMs}ms, 공공 API 한도의 ${Math.round(limits.share * 100)}%까지`);
  })();
  return loading;
}

/** 공고 목록 응답에 나온 회사들을 데우기 큐에 넣는다. 응답은 기다리지 않는다 */
export function warmFromJobs(jobs: readonly { company: string; location?: string; url?: string }[]) {
  if (!jobs.length || !active()) return;
  start()
    .then(() => {
      const now = Date.now();
      const s = today();
      for (const item of pickCompanies(jobs, companyKey, PER_LIST)) if (!skipKey(s, item.key, now)) queue!.add(item);
      void pump();
    })
    .catch((err) => console.warn('[warm]', (err as Error).message));
}

/** 이 서버에 키가 있는 공공 API (회사 하나를 데우려면 모두 예산이 남아 있어야 한다) */
const sources = (): WarmSource[] => [...(npsReady() ? (['nps'] as const) : []), ...(dartReady() ? (['dart'] as const) : [])];

function tell(verdict: StartVerdict) {
  if (verdict.ok) return;
  const key = `${today().day}:${verdict.reason}`;
  if (told.has(key)) return;
  told.add(key);
  const s = today();
  const why = verdict.reason === 'hourly' ? '시간당 상한' : verdict.reason === 'daily' ? '하루 상한' : '공공 API 예산';
  console.log(`[warm] ${why}에 닿아 쉼. 오늘 ${s.companies}곳, 큐 ${queue!.size}, 국민연금 ${s.calls.nps.warm}/${s.calls.nps.all}, 전자공시 ${s.calls.dart.warm}/${s.calls.dart.all} (데우기/전체)`);
}

async function pump() {
  if (running || !queue || !limits) return;
  running = true;
  try {
    while (queue.size) {
      await waitTurn();
      const now = Date.now();
      const verdict = canStart(today(), now, limits, sources());
      if (!verdict.ok) {
        tell(verdict);
        await sleep(waitAfter(verdict, now, limits.gapMs));
        continue;
      }
      const item = queue.take()!;
      if (skipKey(today(), item.key, now)) continue;
      const worked = await warmOne(item);
      if (worked) await sleep(limits.gapMs);
    }
  } finally {
    running = false;
  }
}

/** 원문 읽기 서버 예산이 로고 하나(최대 2번) 알아볼 만큼 남았는지. 없으면 로고만 건너뛴다 */
const readerLeft = () => !!state && !!limits && budgetAllows(today(), 'reader', limits, limits.perCompany.reader);

/** 회사 하나: 정보와 로고. 실제로 받아 온 게 있으면 true */
async function warmOne(item: WarmItem): Promise<boolean> {
  const t0 = Date.now();
  let info = '저장됨';
  let logo = '저장됨';
  let worked = false;
  let failed = false;
  let budgetHit = false;
  try {
    const run = await runWarm(async () => {
      if (!(await companyLooked(item.name))) {
        worked = true;
        const found = await lookupCompany(item.name, undefined, item.location, { candidatesOnly: true });
        info = found.status === 'many' ? `후보 ${found.total}곳` : found.status === 'found' ? '찾음' : '없음';
        // 회사 정보 화면과 같게: 채용 사이트로 홈페이지를 못 찾은 회사면 전자공시 홈페이지를 로고에 쓴다
        const dartHome = found.status === 'found' ? found.info.homepage : null;
        if (dartHome && (await companyChecked(item.name)) && !(await homepageFor(item.name))) await learnHomepage(item.name, dartHome).catch(() => undefined);
      }
      let got = await logoFor(item.name);
      // 홈페이지를 아직 모르면 원문 읽기 서버로 알아본다 (로고 경로와 같은 learnLogo, 하루 예산 안에서만)
      if (!got && siteReady() && readerLeft() && !(await companyChecked(item.name))) {
        worked = true;
        noteSourceCall('reader');
        noteSourceCall('reader');
        await learnLogo(item.name, item.url);
        got = await logoFor(item.name);
      }
      logo = got ? '있음' : '없음';
    });
    budgetHit = run.budgetHit;
    failed = run.failed && !run.budgetHit;
  } catch (err) {
    if (err instanceof WarmBudgetError) budgetHit = true;
    else {
      failed = true;
      console.warn('[warm]', item.name, (err as Error).message);
    }
  }
  const now = Date.now();
  let s = today();
  if (worked) s = countCompany(s, now);
  // 예산에 걸려 반쯤 받은 회사는 표시하지 않는다 (다음 목록에 나오면 다시)
  if (failed) s = { ...s, failed: { ...s.failed, [item.key]: now } };
  else if (!budgetHit) s = { ...s, done: { ...s.done, [item.key]: now } };
  state = s;
  save();
  if (worked) {
    const why = budgetHit ? ' (예산에 걸려 멈춤)' : failed ? ' (실패, 하루 쉼)' : '';
    console.log(`[warm] ${item.name}: 정보 ${info}, 로고 ${logo}, ${((now - t0) / 1000).toFixed(1)}초${why}. 오늘 ${s.companies}/${limits!.daily}곳, 큐 ${queue!.size}, 국민연금 ${s.calls.nps.warm}건, 전자공시 ${s.calls.dart.warm}건`);
  }
  return worked;
}

