// 커리어센터 데스크톱 앱
// - 앱이 켜지면 API 서버(apps/server)를 이 컴퓨터에서 함께 띄우고, 빌드된 웹 화면을 연다.
// - 이 컴퓨터에 로그인된 Claude Code / Codex를 쓰는 "내 구독" 경로가 여기서 동작한다.
// - 앱 밖 알림은 웹 푸시 대신 기기 알림으로 바꿀 수 있다 (다음 단계).
const { app, BrowserWindow, shell, session } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const http = require('node:http');

const ROOT = path.resolve(__dirname, '../..');
const PORT = Number(process.env.CC_API_PORT || 4412);
const DEV = process.argv.includes('--dev');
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
  server = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['tsx', 'apps/server/src/index.ts'], {
    cwd: ROOT,
    env: { ...process.env, CC_API_PORT: String(PORT), CC_DATA_HOME: path.join(app.getPath('userData'), 'data') },
    stdio: 'inherit',
  });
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
    backgroundColor: '#fff8ef',
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  await win.loadURL(DEV ? 'http://127.0.0.1:4410' : `http://127.0.0.1:${PORT}`);
}

app.whenReady().then(async () => {
  if (!DEV) await startServer();
  await createWindow();
});
app.on('window-all-closed', () => app.quit());
app.on('quit', () => server?.kill());
