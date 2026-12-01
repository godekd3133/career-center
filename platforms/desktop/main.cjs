// 커리어센터 데스크톱 앱
// - 앱이 켜지면 API 서버(apps/server)를 이 컴퓨터에서 함께 띄우고, 빌드된 웹 화면을 연다.
// - 이 컴퓨터에 로그인된 Claude Code / Codex를 쓰는 "내 구독" 경로가 여기서 동작한다.
// - 앱 밖 알림은 웹 푸시 대신 기기 알림으로 바꿀 수 있다 (다음 단계).
const { app, BrowserWindow, shell, session } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const ROOT = path.resolve(__dirname, '../..');
const PORT = Number(process.env.CC_API_PORT || 4412);
const DEV = process.argv.includes('--dev');
// npm run build:server로 만든 서버 묶음. 없으면 저장소 소스를 tsx로 띄운다 (개발용, Node가 있어야 한다)
const SERVER_BUNDLE = path.join(__dirname, 'server-dist', 'index.mjs');
let server;

function waitForServer(url, tries = 60) {
  return new Promise((resolve, reject) => {
    const tick = (n) =>
      http
        .get(url, (res) => {
          res.resume();
          resolve();
        })
        .on('error', () => (n <= 0 ? reject(new Error('서버를 시작하지 못했어요')) : setTimeout(() => tick(n - 1), 500)));
    tick(tries);
  });
}

async function startServer() {
  const env = {
    ...process.env,
    CC_API_PORT: String(PORT),
    CC_DATA_HOME: path.join(app.getPath('userData'), 'data'),
    CC_WEB_DIST: process.env.CC_WEB_DIST || path.join(ROOT, 'apps/web/dist'),
  };
  if (fs.existsSync(SERVER_BUNDLE)) {
    // Electron 안의 Node로 돈다. 이 컴퓨터에 Node가 없어도 된다
    server = spawn(process.execPath, [SERVER_BUNDLE], { cwd: ROOT, env: { ...env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'inherit' });
  } else {
    server = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['tsx', 'apps/server/src/index.ts'], { cwd: ROOT, env, stdio: 'inherit' });
  }
  await waitForServer(`http://127.0.0.1:${PORT}/api/health`);
}

async function createWindow() {
  // 마이크는 이 앱 화면에서만 허용한다
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(['media', 'notifications'].includes(permission)));
  const win = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 380,
    title: '커리어센터',
    backgroundColor: '#f4f3fa',
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  const appUrl = DEV ? 'http://127.0.0.1:4410' : `http://127.0.0.1:${PORT}`;
  // 바깥 링크는 http(s)만 기본 브라우저로 연다. file:, smb: 같은 주소는 열지 않는다
  const openOutside = (url) => {
    try {
      if (['http:', 'https:'].includes(new URL(url).protocol)) shell.openExternal(url);
    } catch {
      // 주소가 아니면 무시한다
    }
  };
  win.webContents.setWindowOpenHandler(({ url }) => {
    openOutside(url);
    return { action: 'deny' };
  });
  // 앱 화면은 앱 주소 안에서만 움직인다. 다른 곳으로 가려 하면 막고 브라우저로 넘긴다
  win.webContents.on('will-navigate', (e, url) => {
    if (URL.canParse(url) && new URL(url).origin === new URL(appUrl).origin) return;
    e.preventDefault();
    openOutside(url);
  });
  await win.loadURL(appUrl);
}

app.whenReady().then(async () => {
  if (!DEV) await startServer();
  await createWindow();
});
app.on('window-all-closed', () => app.quit());
app.on('quit', () => server?.kill());
