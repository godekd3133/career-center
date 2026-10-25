// Codex CLI(이미지 생성 도구)로 캐릭터·마스코트·아이콘을 만든다.
// 사용: node scripts/gen-assets.mjs [--only avatar|coach|icon] [--force]
// 결과: apps/web/public/assets/**.png (긴 변 512px로 줄여 저장)
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, copyFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'apps/web/public/assets');
const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const force = args.includes('--force');
const CONCURRENCY = 4;

const STYLE =
  'Style: cute chibi 2D illustration for a friendly Korean learning app, soft pastel colors, thick rounded shapes, clean outlines, simple flat shading, big sparkly eyes, small rosy blush. ' +
  'Transparent background (PNG with alpha). If transparency is not possible use a plain pure white background. No text, no letters, no logos, no watermark, no extra objects.';

// 내 캐릭터는 햄스터. 털 색만 다른 6종 (말해보카처럼 동글동글한 느낌)
const LOOKS = {
  a: 'a chubby golden-orange and white hamster with round cheeks',
  b: 'a chubby pure white hamster with pink ears and round cheeks',
  c: 'a chubby soft gray hamster with a darker back stripe and round cheeks',
  d: 'a chubby black-and-white patched hamster with round cheeks',
  e: 'a chubby pale cream hamster with round cheeks',
  f: 'a chubby chocolate-brown hamster with a white belly and round cheeks',
};

const STAGES = [
  'wearing a cozy pastel blue hoodie and light trousers, standing with a shy friendly smile (just starting out)',
  'wearing a neat white collared shirt with rolled sleeves and light trousers, holding a small notebook, curious happy face (exploring experiences)',
  'wearing a light blue shirt with a small backpack strap on one shoulder, holding a portfolio folder, determined cheerful face (taking on interviews)',
  'wearing a smart navy blazer over a white shirt, confident smile, one hand giving a thumbs up (ready applicant)',
  'wearing a sharp navy suit with a tiny golden star pin, arms raised in a joyful cheer, sparkles around (fully ready to pass)',
];

const COACH = {
  wave: 'waving hello with one wing',
  think: 'tilting head thoughtfully with a wing on its chin, a small question mark bubble',
  cheer: 'jumping with both wings up in celebration, tiny confetti',
  note: 'holding a small clipboard and pencil, attentive listening face',
};


/** @type {{ out: string; prompt: string; ref?: string; group: string }[]} */
const jobs = [];
for (const [look, hair] of Object.entries(LOOKS)) {
  STAGES.forEach((outfit, stage) => {
    jobs.push({
      group: 'avatar',
      out: `avatar/${look}-${stage}.png`,
      ref: stage === 0 ? undefined : `avatar/${look}-0.png`,
      prompt:
        `One cute chibi hamster character: ${hair}, tiny paws, standing upright like a young job seeker, ${outfit}. Full body, front view, centered, same proportions every time (big round head about half of the height). ` +
        (stage === 0 ? '' : 'Keep exactly the same hamster, face, fur colors, body shape and art style as the attached reference image; change only the outfit, pose and expression. ') +
        STYLE,
    });
  });
}
for (const [pose, desc] of Object.entries(COACH)) {
  jobs.push({
    group: 'coach',
    out: `coach/${pose}.png`,
    ref: pose === 'wave' ? undefined : 'coach/wave.png',
    prompt:
      `A cute round lavender-purple baby owl mascot who is an interview coach, wearing a tiny headset microphone, ${desc}. Full body, centered. ` +
      (pose === 'wave' ? '' : 'Keep exactly the same owl character and art style as the attached reference image. ') +
      STYLE,
  });
}
// 아이콘은 이모지 느낌을 피하려고 그림으로 만들지 않는다 (화면에서는 선 아이콘을 쓴다)

function run(cmd, argv, opts) {
  return new Promise((resolveP) => {
    const child = spawn(cmd, argv, { ...opts, stdio: ['pipe', 'pipe', 'pipe'] });
    let log = '';
    child.stdout.on('data', (d) => (log += d));
    child.stderr.on('data', (d) => (log += d));
    child.on('close', (code) => resolveP({ code, log }));
    child.stdin.end(opts.input ?? '');
  });
}

async function generate(job) {
  const target = join(OUT, job.out);
  if (existsSync(target) && !force) return 'skip';
  const dir = mkdtempSync(join(tmpdir(), 'cc-asset-'));
  try {
    const argv = ['exec', '--skip-git-repo-check', '--ephemeral', '-s', 'workspace-write'];
    if (job.ref) argv.push('-i', join(OUT, job.ref));
    argv.push('-');
    const prompt = `Use your image generation tool to create exactly one image. ${job.prompt}\nSave the final PNG as ./out.png in the current directory. Do not create any other files.`;
    const { code, log } = await run('codex', argv, { cwd: dir, input: prompt });
    const png = existsSync(join(dir, 'out.png')) ? join(dir, 'out.png') : readdirSync(dir).filter((f) => f.endsWith('.png')).map((f) => join(dir, f))[0];
    if (!png) throw new Error(`이미지 없음 (code ${code}): ${log.slice(-300)}`);
    mkdirSync(dirname(target), { recursive: true });
    await run('sips', ['-Z', '512', png, '--out', target], { cwd: dir });
    if (!existsSync(target)) copyFileSync(png, target);
    return 'ok';
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const selected = jobs.filter((j) => !only || j.group === only);
// 참고 이미지가 필요한 작업은 참고 이미지가 만들어진 뒤에 시작
const pending = [...selected];
const done = new Set(selected.filter((j) => existsSync(join(OUT, j.out)) && !force).map((j) => j.out));
let active = 0;
let failed = 0;

await new Promise((finish) => {
  const tick = () => {
    if (!pending.length && active === 0) return finish();
    while (active < CONCURRENCY) {
      const idx = pending.findIndex((j) => !j.ref || done.has(j.ref) || existsSync(join(OUT, j.ref)));
      if (idx === -1) break;
      const job = pending.splice(idx, 1)[0];
      active++;
      const started = Date.now();
      generate(job)
        .then((r) => {
          done.add(job.out);
          console.log(`${r === 'skip' ? '·' : '✓'} ${job.out} ${r === 'skip' ? '' : `${Math.round((Date.now() - started) / 1000)}s`}`);
        })
        .catch((e) => {
          failed++;
          done.add(job.out);
          console.log(`✗ ${job.out} ${e.message}`);
        })
        .finally(() => {
          active--;
          tick();
        });
    }
    if (active === 0 && pending.length) {
      console.log('참고 이미지를 만들지 못해 남은 작업:', pending.map((j) => j.out).join(', '));
      pending.length = 0;
      finish();
    }
  };
  tick();
});
console.log(`완료. 실패 ${failed}개`);
