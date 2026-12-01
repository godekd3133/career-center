import { expect, test } from '@playwright/test';
import { enterRoom, mockApi, preload, readSession, seedInterview, setOffline, STT_TEXT, SUMMARY_FIX } from './support/app.ts';

const ANSWERS = [
  '저는 동아리 신청 폼을 쓰다가 절반 가까이가 중간에 그만둔다는 걸 보고 문항을 12개에서 5개로 줄였습니다. 그 결과 신청이 30명에서 52명으로 늘었습니다.',
  '카페에서 우유가 자주 남아서 제가 요일별 판매량을 엑셀로 정리해 주문표를 새로 만들었습니다. 버리는 우유가 일주일에 6개에서 1개로 줄었습니다.',
  '공모전에서 제가 화면 설계서 20장을 쓰고 개발 맡은 친구와 매주 어긋난 곳을 맞췄습니다. 기한 안에 시연까지 마치고 장려상을 받았습니다.',
];

test('글로 답하는 모의면접 3문항을 마치고 보고서를 본다', async ({ page }) => {
  const api = await mockApi(page, { stt: 'browser' });
  const id = await seedInterview(page, { typed: true, questionCount: 3 });
  await enterRoom(page);

  for (let i = 0; i < 3; i++) {
    await expect(page.getByText(`질문 ${i + 1} / 3`)).toBeVisible();
    await page.getByRole('textbox', { name: '답변 쓰기' }).fill(ANSWERS[i]);
    await page.getByRole('button', { name: '답변 보내기' }).click();
  }

  await expect(page.getByRole('heading', { name: '모든 질문에 답했어요' })).toBeVisible();
  await page.getByRole('button', { name: '보고서 보기' }).click();

  await expect(page).toHaveURL(new RegExp(`#/report/${id}`));
  await expect(page.getByText(SUMMARY_FIX).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.qreport')).toHaveCount(3);
  await expect(page.locator('.qreport').first().getByText('내용 82')).toBeVisible();

  const s = await readSession(page, id);
  expect(s.status).toBe('completed');
  expect(s.answers.map((a) => a.feedback?.contentScore)).toEqual([82, 82, 82]);
  expect(api.count('/api/evaluate')).toBe(3);
  expect(api.count('/api/voice/stt')).toBe(0);
});

test('말로 답하면 실제 녹음이 목소리 감지와 받아쓰기, 말하기 측정을 지나 평가까지 간다', async ({ page }) => {
  const api = await mockApi(page, { stt: 'server' });
  // 목소리 감지 모델(Silero VAD)을 실제로 받는지
  const vad: string[] = [];
  page.on('requestfinished', (r) => {
    if (r.url().includes('/vad/')) vad.push(new URL(r.url()).pathname);
  });
  const id = await seedInterview(page, { typed: false, questionCount: 1 });
  await enterRoom(page);

  await page.getByRole('button', { name: '답변 시작하기' }).click();
  await expect(page.getByRole('button', { name: '답변 끝내기' })).toBeVisible();
  // 가짜 마이크가 녹음 파일(약 4초)을 들려주는 동안 기다린다
  await page.waitForTimeout(5000);
  await page.getByRole('button', { name: '답변 끝내기' }).click();

  await expect(page.getByRole('heading', { name: '모든 질문에 답했어요' })).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await readSession(page, id)).answers[0]?.feedback?.contentScore ?? null).toBe(82);
  const [a] = (await readSession(page, id)).answers;
  expect(a.transcript).toBe(STT_TEXT);
  expect(a.metrics.durationSec).toBeGreaterThan(2);
  expect(a.metrics.charCount).toBeGreaterThan(10);
  // 녹음기가 모은 높낮이와 크기로 만든 목소리 데이터 (3초 넘게 말한 답에만 생긴다)
  expect(a.metrics.voice).toBeTruthy();
  expect(vad).toContain('/vad/silero_vad_v5.onnx');
  expect(a.offlinePending).toBeUndefined();
  expect(api.count('/api/voice/stt')).toBe(1);
  expect(api.count('/api/evaluate')).toBe(1);
  // 다시 듣기용 녹음이 이 기기에 남았는지
  const saved = await page.evaluate(async (sid) => {
    const m = '/src/lib/answerAudio.ts';
    const { listAnswerAudio } = await import(/* @vite-ignore */ m);
    return (await listAnswerAudio(sid)).length;
  }, id);
  expect(saved).toBe(1);

  await page.getByRole('button', { name: '보고서 보기' }).click();
  await expect(page.locator('.qreport .transcript').first()).toContainText(STT_TEXT);
  await expect(page.locator('.qreport').first().getByText('전달 82')).toBeVisible();
});

test('녹음 중 연결이 끊긴 답은 다시 연결되면 받아쓰기와 평가를 이어서 받는다', async ({ page, context }) => {
  const api = await mockApi(page, { stt: 'server' });
  const id = await seedInterview(page, { typed: false, questionCount: 2 });
  await enterRoom(page);
  // 끊긴 채로 보고서를 열 수 있게 보고서 화면을 미리 받아 둔다
  await preload(page, ['/src/pages/Report.tsx']);

  // 첫 질문: 녹음하는 사이 연결이 끊긴다
  await page.getByRole('button', { name: '답변 시작하기' }).click();
  await page.waitForTimeout(2500);
  await setOffline(context, api, true);
  await page.waitForTimeout(2000);
  await page.getByRole('button', { name: '답변 끝내기' }).click();

  // 다음 질문 화면에 녹음만 받아 뒀다는 한 줄
  await expect(page.getByText('질문 2 / 2')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('연결이 끊겨 녹음만 받아 뒀어요. 연결되면 이어서 볼게요.')).toBeVisible();
  const offline = (await readSession(page, id)).answers[0];
  expect(offline.transcript).toBe('');
  expect(offline.offlinePending).toMatchObject({ stt: true, eval: true });
  expect(api.count('/api/voice/stt')).toBe(0);
  expect(api.count('/api/evaluate')).toBe(0);

  // 두 번째 질문도 끊긴 채로 답하고 보고서로 간다
  await page.getByRole('button', { name: '답변 시작하기' }).click();
  await page.waitForTimeout(3000);
  await page.getByRole('button', { name: '답변 끝내기' }).click();
  await expect(page.getByRole('heading', { name: '모든 질문에 답했어요' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: '보고서 보기' }).click();
  await expect(page).toHaveURL(new RegExp(`#/report/${id}`));
  await expect(page.getByText('받아 적기와 평가를 기다리고 있어요.')).toHaveCount(2);

  // 다시 연결되면 저장된 녹음으로 받아쓰기 → 측정 → 평가, 그리고 전체 정리까지
  await setOffline(context, api, false);
  await expect.poll(async () => (await readSession(page, id)).answers.map((a) => a.feedback?.contentScore ?? null), { timeout: 30_000 }).toEqual([82, 82]);
  const back = await readSession(page, id);
  expect(back.answers.every((a) => a.transcript === STT_TEXT && !a.offlinePending)).toBe(true);
  expect(back.answers[0].metrics.charCount).toBeGreaterThan(10);
  await expect(page.getByText('받아 적기와 평가를 기다리고 있어요.')).toHaveCount(0);
  await expect(page.locator('.qreport .transcript').first()).toContainText(STT_TEXT);
  await expect(page.getByText(SUMMARY_FIX).first()).toBeVisible({ timeout: 30_000 });
  // 한 답에 한 번씩만 받아 적고 평가했다
  expect(api.count('/api/voice/stt')).toBe(2);
  expect(api.count('/api/evaluate')).toBe(2);
});
