import { resolve } from 'node:path';
import { z } from 'zod';
import { JobInterest, PostingFromImage } from '@cc/core';
import { companyChecked, homepageFor, learnHomepage, logoFor } from '../logos.ts';
import { ProviderError } from '../providers/types.ts';
import { lookupCompany } from '../company/index.ts';
import { warmFromJobs } from '../warm/index.ts';
import { cleanCompanyReport, CompanyReport, companyReportPrompt, SYSTEM_COMPANY_REPORT, unknownCompanyPrompt } from '../company/report.ts';
import { careerBoardJobs, companyJobs, jobDetail, learnLogo, originalOf, recommendJobs, searchJobs, yioStatus } from '../yio.ts';
import { SYSTEM_COACH } from '../prompts.ts';
import { safeFetch } from '../safeFetch.ts';
import type { Express } from 'express';
import { ProviderIdSchema, route, sliceTall } from './shared.ts';

/** 공고, 회사 로고, 회사 정보 */
export function jobsRoutes(app: Express) {
  // ───────── 공고 검색 (YIO가 모은 공고, 읽기 전용) ─────────
  app.get('/api/jobs/status', async (_req, res) => res.json(await yioStatus()));
  app.get('/api/jobs/search', async (req, res, next) => {
    try {
      const q = z
        .object({ q: z.string().max(100).default(''), career: z.string().max(20).optional(), location: z.string().max(20).optional(), cursor: z.string().max(600).optional() })
        .parse(req.query);
      // 첫 쪽이면, 검색어와 이름이 같은 회사가 직접 낸 공고도 따로 모아 준다
      const [result, company, careers] = await Promise.all([
        searchJobs(q.q, { career: q.career, location: q.location, cursor: q.cursor }),
        q.cursor ? Promise.resolve([]) : companyJobs(q.q),
        // 회사 이름이 아니면(예: 영업관리), 회사 채용 사이트 공고 중 검색어가 들어간 것도 함께
        q.cursor ? Promise.resolve({ jobs: [], pending: false }) : careerBoardJobs('', q.q),
      ]);
      const known = new Set(company.map((j) => j.id));
      // 목록에 나온 회사의 정보와 로고를 뒤에서 미리 받아 둔다 (응답은 기다리지 않는다)
      warmFromJobs([...company, ...result.jobs, ...careers.jobs]);
      res.json({ ...result, company, careers: careers.jobs.filter((j) => !known.has(j.id)) });
    } catch (err) {
      next(err);
    }
  });
  // 회사 채용 사이트(대기업, 공공기관, 외국계, 스타트업)에 지금 열린 공고를 한꺼번에
  app.get('/api/jobs/careers', async (req, res, next) => {
    try {
      const q = z.object({ group: z.enum(['대기업', '공공기관', '외국계', '스타트업', '']).default(''), q: z.string().max(60).default('') }).parse(req.query);
      const boards = await careerBoardJobs(q.group, q.q);
      warmFromJobs(boards.jobs);
      res.json(boards);
    } catch (err) {
      next(err);
    }
  });
  // ───────── 그림으로 올린 채용공고 읽기 ─────────
  // 채용 사이트의 공고 그림만 받는다 (아무 주소나 서버가 대신 받지 않게)
  const POSTING_IMAGE_HOST = /(^|\.)(jobkorea\.co\.kr|saramin\.co\.kr|saraminimage\.co\.kr|wanted\.co\.kr|jumpit\.co\.kr|incruit\.com|jobplanet\.co\.kr)$/;
  // 리다이렉트로 가는 곳마다 같은 목록과 내부 주소를 다시 확인하고, 받는 도중 5MB를 넘으면 끊는다 (safeFetch)
  async function downloadPostingImage(url: string): Promise<{ data: Buffer; mediaType: string } | null> {
    try {
      const u = new URL(url);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
      // 채용 사이트 그림은 https로도 열리므로 https로 받는다
      u.protocol = 'https:';
      if (!POSTING_IMAGE_HOST.test(u.hostname)) return null;
      const res = await safeFetch(u.toString(), { userAgent: 'CareerCenterBot/0.1', accept: 'image/*', maxBytes: 5_000_000, timeoutMs: 15000, allowHost: (h) => POSTING_IMAGE_HOST.test(h) });
      const type = res.type.split(';')[0].trim().toLowerCase();
      if (res.status < 200 || res.status >= 300 || !/^image\/(jpeg|png|gif|webp)$/.test(type)) return null;
      return res.body.length > 0 ? { data: res.body, mediaType: type } : null;
    } catch {
      return null;
    }
  }

  app.post(
    '/api/posting-image',
    route(z.object({ provider: ProviderIdSchema, company: z.string().max(200), role: z.string().max(200), images: z.array(z.string().url().max(600)).min(1).max(6) }), async (b, p) => {
      const downloaded = (await Promise.all(b.images.map(downloadPostingImage))).filter((x): x is { data: Buffer; mediaType: string } => !!x);
      // 세로로 아주 긴 공고 그림은 AI가 줄여 보느라 글씨를 못 읽어서, 읽을 수 있는 크기로 잘라 넘긴다
      const images = (await Promise.all(downloaded.map(sliceTall))).flat().slice(0, 10);
      if (!images.length) throw new ProviderError('공고 그림을 받지 못했어요. 원문에서 직접 확인해 주세요.', 422);
      return p.run({
        kind: 'postingImage',
        system: SYSTEM_COACH,
        prompt: `${b.company}의 "${b.role}" 채용공고를 그림으로 올린 것이에요. 그림에 적힌 공고 내용을 글로 옮겨 주세요. 그림에 없는 내용은 지어내지 말고, 문장은 고치지 말고 그대로 옮겨 주세요. 여러 직무를 함께 뽑는 공고면 직무마다 positions에 넣어 주세요.`,
        schema: PostingFromImage,
        images,
        input: b,
      });
    }),
  );

  // 회사 로고 (회사 홈페이지 아이콘이나 채용 사이트의 회사 로고). 모르면 404, 화면은 첫 글자로 보여 준다
  app.get('/api/logo', async (req, res, next) => {
    try {
      const company = z.string().min(1).max(120).parse(req.query.company);
      const postingUrl = z.string().max(600).optional().parse(req.query.url);
      let logo = await logoFor(company);
      // 아직 알아보지 않은 회사면, 화면에 보인 공고나 회사 이름으로 홈페이지와 로고를 알아본다 (잠깐만 기다리고 나머지는 뒤에서)
      if (!logo && !(await companyChecked(company))) {
        await Promise.race([learnLogo(company, postingUrl), new Promise((r) => setTimeout(r, 8000))]);
        logo = await logoFor(company);
      }
      if (!logo) {
        // 알아보는 중일 수 있어서 오래 기억하지 않게 한다
        res.setHeader('Cache-Control', (await companyChecked(company)) ? 'public, max-age=3600' : 'no-store');
        return res.status(404).end();
      }
      res.setHeader('Content-Type', logo.type);
      res.setHeader('Cache-Control', 'public, max-age=604800');
      // SVG 안의 스크립트가 실행되지 않게 막는다
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.end(logo.data);
    } catch (err) {
      next(err);
    }
  });
  app.get('/api/jobs/detail/:id', async (req, res, next) => {
    try {
      const job = await jobDetail(z.string().min(1).max(180).parse(req.params.id));
      if (!job) return res.status(404).json({ error: '공고를 찾지 못했어요. 이미 마감됐을 수 있어요.' });
      res.json({ job });
    } catch (err) {
      next(err);
    }
  });
  // 목표에 담아 둔 공고의 원문을 다시 읽는다 (앱 안 원문 화면). 공고 주소와 회사, 직무만 받는다
  app.get('/api/jobs/original', async (req, res, next) => {
    try {
      const q = z.object({ url: z.string().url().max(600), company: z.string().trim().min(1).max(120), role: z.string().trim().max(200).default('') }).parse(req.query);
      const original = await originalOf(q);
      if (!original) return res.status(404).json({ error: '원문을 읽어 오지 못했어요. 채용 사이트에서 열어 볼 수 있어요.' });
      res.json(original);
    } catch (err) {
      next(err);
    }
  });
  // 공고 회사의 정보 (국민연금 가입 정보, 금융감독원 전자공시). 이름이 맞는 곳이 여러 곳이면 후보를 돌려주고, 고른 것(pick)으로 다시 묻는다
  // 회사 보고서: 회사 정보(국민연금 가입 정보, 전자공시 재무)를 AI가 풀어 쓴다. 누를 때만 쓰고, 자료는 화면이 아니라 서버가 다시 모은다
  app.post(
    '/api/company/report',
    route(
      z.object({ provider: ProviderIdSchema, name: z.string().trim().min(1).max(120), pick: z.string().max(60).optional(), location: z.string().max(200).default(''), role: z.string().max(200).default(''), posting: z.string().max(8000).default('') }),
      async (b, p) => {
        const found = b.pick === 'none' ? ({ status: 'none' } as const) : await lookupCompany(b.name, b.pick, b.location);
        // 공개 자료를 못 찾은 회사(사용자가 "여기에는 없어요"를 고른 경우 포함)는 공고 글로 확인할 것을 정리한다
        if (found.status !== 'found') {
          if (found.status === 'many') throw new ProviderError('먼저 어느 회사인지 골라 주세요.', 409);
          const report = await p.run({ kind: 'companyReport', system: SYSTEM_COMPANY_REPORT, prompt: unknownCompanyPrompt(b.name, b.location, b.role, b.posting), schema: CompanyReport, input: b });
          return cleanCompanyReport(report, { finance: [], revenueText: null, employees: null });
        }
        const report = await p.run({ kind: 'companyReport', system: SYSTEM_COMPANY_REPORT, prompt: companyReportPrompt(found.info, b.role), schema: CompanyReport, input: b });
        return cleanCompanyReport(report, found.info);
      },
    ),
  );
  app.get('/api/company', async (req, res, next) => {
    try {
      const q = z.object({ name: z.string().trim().min(1).max(120), pick: z.string().max(60).optional(), location: z.string().max(200).optional() }).parse(req.query);
      const found = await lookupCompany(q.name, q.pick, q.location);
      // 채용 사이트로 알아봤는데 홈페이지를 못 찾은 회사면, 전자공시에 적힌 홈페이지를 로고 찾는 데 쓴다
      const dartHome = found.status === 'found' ? found.info.homepage : null;
      if (dartHome && (await companyChecked(q.name)) && !(await homepageFor(q.name))) await learnHomepage(q.name, dartHome).catch(() => undefined);
      res.json(found);
    } catch (err) {
      next(err);
    }
  });
  // 내 직무와 기술에 맞는 공고. 사용자 정보 중 관심 직무, 기술, 경력 단계만 받는다
  app.post('/api/jobs/recommend', async (req, res, next) => {
    try {
      const jobs = await recommendJobs(JobInterest.parse(req.body.interest));
      warmFromJobs(jobs);
      res.json({ jobs });
    } catch (err) {
      next(err);
    }
  });
}
