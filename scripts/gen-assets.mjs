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

// 모바일 앱 마스코트 느낌: 화면의 남색 테두리(#1f2a44)와 같은 굵은 외곽선, 단색 면, 털결 없음
const STYLE =
  'Style: modern mobile app mascot like a polished language-learning app character. Flat vector illustration with bold smooth geometric shapes, a single uniform thick dark navy outline (#1f2a44) around every shape, solid flat color fills with at most one soft cel-shade tone, no fur texture, no hair strands, no whiskers, no gradients. Simple shiny oval black eyes with one white highlight, tiny mouth, small pink blush ovals. Clean, iconic, readable at small sizes like an app icon sticker. ' +
  'Transparent background (PNG with alpha). If transparency is not possible use a plain pure white background. No text, no letters, no logos, no watermark, no extra objects.';

// 내 캐릭터는 햄스터. 털 색만 다른 6종 (말해보카처럼 동글동글한 느낌)
const LOOKS = {
  a: 'golden-orange fur with a cream white face and belly',
  b: 'pure white fur with pink inner ears',
  c: 'soft light gray fur with a darker gray patch on top of the head and a cream white face and belly',
  d: 'white fur with black patches around the ears and on top of the head',
  e: 'pale cream yellow fur with a white face and belly',
  f: 'chocolate-brown fur with a cream white face and belly',
};

const STAGES = [
  'wearing a cozy pastel blue hoodie and light trousers, standing with a shy friendly smile (just starting out)',
  'wearing a neat white collared shirt with rolled sleeves and light trousers, holding a small notebook, curious happy face (exploring experiences)',
  'wearing a light blue shirt with a small backpack strap on one shoulder, holding a portfolio folder, determined cheerful face (taking on interviews)',
  'wearing a smart navy blazer over a white shirt, confident smile, one hand giving a thumbs up (ready applicant)',
  'wearing a sharp navy suit with a tiny golden star pin, arms raised in a joyful cheer, sparkles around (fully ready to pass)',
];

// 코치도 햄스터. 내 햄스터와 헷갈리지 않게 보라 가디건과 목걸이 이름표로 구분한다
const COACH = {
  wave: 'waving hello with one paw raised, warm friendly smile',
  think: 'tilting head thoughtfully with one paw on its chin, gentle curious face',
  cheer: 'jumping with both paws raised in celebration, big happy smile',
  note: 'holding a small clipboard and pencil, attentive listening face',
};


/** @type {{ out: string; prompt: string; ref?: string; group: string }[]} */
const jobs = [];
for (const [look, hair] of Object.entries(LOOKS)) {
  STAGES.forEach((outfit, stage) => {
    jobs.push({
      group: 'avatar',
      out: `avatar/${look}-${stage}.png`,
      // 첫 햄스터(a-0)를 기준으로 다른 털 색을, 각 털 색의 첫 단계를 기준으로 옷차림을 바꾼다
      ref: stage > 0 ? `avatar/${look}-0.png` : look === 'a' ? undefined : 'avatar/a-0.png',
      prompt:
        `One hamster mascot character with ${hair}, standing upright like a young job seeker, ${outfit}. Full body, front view, centered. The head is very big and round (about 55% of the total height), the body is small and round, tiny stubby paws and feet. ` +
        (stage > 0
          ? 'Keep exactly the same hamster, face, fur colors, body shape, outline and art style as the attached reference image; change only the outfit, pose and expression. '
          : look === 'a'
            ? ''
            : 'Keep exactly the same character design, body shape, proportions, outline and art style as the attached reference image; change only the fur colors as described. ') +
        STYLE,
    });
  });
}
for (const [pose, desc] of Object.entries(COACH)) {
  jobs.push({
    group: 'coach',
    out: `coach/${pose}.png`,
    // 첫 코치(wave)는 내 햄스터 그림체를 따라 그리고, 나머지는 첫 코치를 기준으로 자세만 바꾼다
    ref: pose === 'wave' ? 'avatar/a-0.webp' : 'coach/wave.png',
    prompt:
      `One hamster mascot character who is a kind interview coach, with soft light-brown caramel fur and a cream white face and belly, wearing a purple (#6c4ef6) cardigan over a white collared shirt and a small name badge on a lanyard, ${desc}. Full body, front view, centered. The head is very big and round (about 55% of the total height), the body is small and round, tiny stubby paws and feet. ` +
      (pose === 'wave'
        ? 'Use exactly the same art style, outline, proportions and face style as the attached reference image, but this is a different hamster: change the fur color and outfit as described. '
        : 'Keep exactly the same hamster coach, face, fur colors, outfit and art style as the attached reference image; change only the pose and expression. ') +
      STYLE,
  });
}
// 아이콘은 이모지 느낌을 피하려고 그림으로 만들지 않는다 (화면에서는 선 아이콘을 쓴다)

// 햄스터 꾸미기 아이템: 캐릭터 위에 겹쳐 입히는 투명 배경 그림 (캐릭터 없이 아이템만)
const ITEMS = {
  gradcap: 'a small black graduation cap with a golden tassel, front view, sized to sit on top of a chibi head',
  beret: 'a soft pastel lavender beret, front view, sized to sit on top of a chibi head',
  flowercrown: 'a flower crown of small pink, yellow and white flowers with green leaves, front view',
  headset: 'a cute pastel purple over-ear headset with a small boom microphone, front view',
  roundglasses: 'a pair of round thin gold-framed glasses, front view, transparent lenses',
  redtie: 'a short chubby red necktie with a knot, front view',
  ribbon: 'a pink ribbon bow tie, front view',
  scarf: 'a short cozy mint green knitted scarf wrapped as a collar, front view',
  coffee: 'a small takeaway coffee cup with a sleeve, upright',
  laptop: 'a small open silver laptop seen from the front-left, simple',
  certframe: 'a small wooden picture frame holding a certificate with a gold seal, upright',
  mic: 'a small handheld microphone, upright',
  badge: 'a small round enamel pin badge with a star, front view',
  // 상점 아이템 (해바라기씨로 사는 것). 상시
  crown: 'a small cute golden crown with three rounded points and tiny pink gems, front view, sized to sit on top of a chibi head',
  bunnyband: 'a white bunny ears headband with pink inner ears, front view, sized to sit on top of a chibi head',
  sunglasses: 'a pair of cute rounded black sunglasses with a thin frame, front view',
  bowtie: 'a small navy blue bow tie with white polka dots, front view',
  heartpin: 'a small round enamel pin badge with a pink heart, front view',
  balloon: 'a single round pastel purple balloon on a short string, upright',
  book: 'a small closed hardcover book with a mint cover and a bookmark ribbon, upright, seen slightly from the front',
  // 봄
  cherrypin: 'a cluster of three pink cherry blossom flowers with two small green leaves as a hair clip, front view',
  tulip: 'a single yellow tulip flower with a green stem and leaf, upright',
  // 여름
  strawhat: 'a small straw sun hat with a red ribbon band, front view, sized to sit on top of a chibi head',
  watermelon: 'a single triangular slice of watermelon with black seeds, upright',
  icecream: 'a small ice cream cone with one pink strawberry scoop, upright',
  // 가을
  pumpkinhat: 'a small orange pumpkin shaped knit beanie with a tiny green stem on top, front view, sized to sit on top of a chibi head',
  maple: 'a single red-orange maple leaf held by its stem, upright',
  acornpin: 'a small round enamel pin badge shaped like a brown acorn, front view',
  checkscarf: 'a short cozy red and beige plaid scarf wrapped as a collar, front view',
  // 겨울
  santahat: 'a small red santa hat with white fluffy trim and a white pompom flopping to one side, front view, sized to sit on top of a chibi head',
  earmuffs: 'a pair of fluffy white earmuffs on a pink headband, front view, wide enough to cover two ears of a chibi head',
  snowglobe: 'a small snow globe with a tiny pine tree inside on a wooden base, upright',
  snowpin: 'a small round enamel pin badge with a white snowflake on light blue, front view',
};
for (const [id, desc] of Object.entries(ITEMS)) {
  jobs.push({
    group: 'item',
    out: `item/${id}.png`,
    prompt: `A single costume accessory item for a cute chibi hamster mascot: ${desc}. Only the item itself as a plain inanimate object: no face, no eyes, no mouth, no blush, no character, no hands. Centered, filling most of the canvas. ${STYLE}`,
  });
}

// 오늘 화면 무대 배경 (가로 그림, 가운데 아래쪽은 캐릭터가 설 자리로 비워 둔다)
const BACKGROUNDS = {
  room: 'a cozy small study room with a desk, a bookshelf, a window with soft daylight and a potted plant',
  cafe: 'a warm cafe corner with a window, pendant lights, plants and a wooden counter',
  office: 'a bright modern interview waiting area with a sofa, a plant and large windows',
  park: 'a sunny park with soft green trees, a bench and a few clouds',
  // 상점 시즌 배경
  cherry: 'a spring path lined with pink cherry blossom trees, a few petals on the ground, a soft blue sky',
  beach: 'a sunny summer beach with gentle blue sea, a striped parasol, a sand castle and a clear sky',
  autumn: 'an autumn forest path with orange and red maple trees, fallen leaves on the ground and a wooden fence',
  snow: 'a quiet snowy village evening with small houses with warm lit windows, snowy pine trees and snow on the ground',
};
for (const [id, desc] of Object.entries(BACKGROUNDS)) {
  jobs.push({
    group: 'bg',
    out: `bg/${id}.jpg`,
    prompt: `A background illustration for a cute learning app: ${desc}. Wide landscape composition, no characters, no people, no animals, no text. Leave the lower center area as open floor where a small character will stand. Flat vector illustration in the same style as a modern mobile app mascot: simple bold rounded shapes, a uniform thick dark navy outline (#1f2a44) on main objects, solid flat pastel fills with at most one soft shade tone, no gradients, no texture, no photographic perspective blur. Calm, slightly muted colors so a character in front stands out. Opaque background (no transparency).`,
  });
}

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
  if ((existsSync(target) || existsSync(target.replace(/\.(png|jpg)$/, '.webp'))) && !force) return 'skip';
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
    // 배경은 투명할 필요가 없어 JPEG로 줄여 저장한다
    const fmt = job.group === 'bg' ? ['-s', 'format', 'jpeg', '-s', 'formatOptions', '82'] : [];
    await run('sips', ['-Z', job.group === 'bg' ? '1024' : '512', ...fmt, png, '--out', target], { cwd: dir });
    if (!existsSync(target)) copyFileSync(png, target);
    return 'ok';
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const selected = jobs.filter((j) => !only || j.group === only);
// 참고 이미지가 필요한 작업은 참고 이미지가 만들어진 뒤에 시작
const pending = [...selected];
const done = new Set(selected.filter((j) => (existsSync(join(OUT, j.out)) || existsSync(join(OUT, j.out.replace(/\.(png|jpg)$/, '.webp')))) && !force).map((j) => j.out));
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
