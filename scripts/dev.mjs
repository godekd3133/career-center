// 로컬 개발: API 서버(4411)와 웹(4410)을 함께 실행
import { spawn } from 'node:child_process';

const windows = process.platform === 'win32';
// Windows에서는 npm이 npm.cmd라 셸을 거쳐야 실행된다 (그냥 spawn('npm')은 ENOENT로 끝난다). 명령은 고정된 글자뿐이다
const run = (workspace) => (windows ? spawn(`npm run dev -w ${workspace}`, { stdio: 'inherit', shell: true }) : spawn('npm', ['run', 'dev', '-w', workspace], { stdio: 'inherit' }));
const procs = [run('@cc/server'), run('@cc/web')];
// Windows에서는 셸만 끄면 그 아래 서버가 남아 포트를 계속 잡는다. 딸린 프로세스까지 함께 끈다
const stop = () =>
  procs.forEach((p) => {
    if (windows && p.pid) spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { stdio: 'ignore' });
    else p.kill('SIGTERM');
  });
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
procs.forEach((p) => p.on('exit', (code) => { if (code) { stop(); process.exit(code); } }));
