import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

/**
 * 웹 화면 E2E (Playwright, 크롬만). 저장소 맨 위에서 npm run test:e2e
 * - 웹 개발 서버(vite)를 따로 띄우고, /api 요청은 테스트가 가로채 정해 둔 답을 준다. API 서버와 AI 키가 없어도 돈다
 * - 마이크는 크롬 가짜 장치로 e2e/fixtures/answer-ko.wav를 되풀이해 들려준다 (실제 녹음, 목소리 감지, 말하기 측정을 지난다)
 */
const PORT = Number(process.env.CC_E2E_PORT || 4490);
const wav = fileURLToPath(new URL('./e2e/fixtures/answer-ko.wav', import.meta.url));

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    permissions: ['microphone'],
    // 움직임 줄이기: 앱이 애니메이션을 끄므로 숨 쉬듯 커지는 마이크 버튼도 바로 누를 수 있다
    contextOptions: { reducedMotion: 'reduce' },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`, '--autoplay-policy=no-user-gesture-required'],
        },
      },
    },
  ],
  webServer: {
    command: `node ../../node_modules/vite/bin/vite.js --config vite.e2e.config.ts --host 127.0.0.1 --port ${PORT} --strictPort`,
    cwd: fileURLToPath(new URL('.', import.meta.url)),
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
