// 로컬 개발: API 서버(4411)와 웹(4410)을 함께 실행
import { spawn } from 'node:child_process';
const procs = [
  spawn('npm', ['run', 'dev', '-w', '@cc/server'], { stdio: 'inherit' }),
  spawn('npm', ['run', 'dev', '-w', '@cc/web'], { stdio: 'inherit' }),
];
const stop = () => procs.forEach((p) => p.kill('SIGTERM'));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
procs.forEach((p) => p.on('exit', (code) => { if (code) { stop(); process.exit(code); } }));
