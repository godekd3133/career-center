import { useState } from 'react';
import { Download } from 'lucide-react';
import { avatarSrc } from './Character.tsx';
import { saveFile } from '../lib/download.ts';
import { toast } from '../lib/celebrate.ts';

/**
 * 내 강점 카드 (공유 이미지).
 * 햄스터, 칭호, 강점 두 개와 누구와 견줬는지, 앱 이름만 그린다. 이름이나 내가 쓴 글은 넣지 않는다.
 * 저장은 lib/download.ts의 saveFile을 거친다: 앱에서는 Filesystem + Share 플러그인, 휴대폰 웹은 공유 창, 그 밖에는 내려받기.
 */

export interface ShareCardItem {
  label: string;
  /** "다른 지원자 31명 중 상위 10%" */
  rankLine: string;
}
export interface ShareCardInput {
  look: string;
  stage: number;
  title: string | null;
  items: ShareCardItem[];
  /** 누구와 견줬는지 한 줄 */
  scopeNote: string;
}

const W = 1080;
const H = 1350;
const FONT = `'Pretendard Variable', Pretendard, -apple-system, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif`;

/** 앱 색을 CSS 변수에서 읽는다. 카드는 늘 밝은 바탕으로 그려서 어두운 화면에서도 같은 모양이 되게 한다 */
function palette() {
  const css = getComputedStyle(document.documentElement);
  const dark = document.documentElement.classList.contains('dark');
  const v = (name: string, fallback: string) => (!dark && css.getPropertyValue(name).trim()) || fallback;
  return {
    bg: v('--bg', '#f4f3fa'),
    surface: v('--surface', '#ffffff'),
    ink: v('--ink', '#1d1b2c'),
    muted: v('--muted', '#6d6987'),
    line: v('--line', '#e7e4f2'),
    primary: v('--primary', '#6c4ef6'),
    primaryInk: v('--primary-ink', '#4f32d6'),
    primarySoft: v('--primary-soft', '#ece7ff'),
    mintSoft: v('--mint-soft', '#dcf7ec'),
    mintInk: v('--mint-dark', '#0b7552'),
  };
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** 너비에 맞춰 줄을 나눈다. 띄어쓰기에서 먼저 끊고, 한 낱말이 너무 길면 글자 단위로 끊는다 */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, maxLines: number): string[] {
  const lines: string[] = [];
  let cur = '';
  const push = (s: string) => lines.push(s);
  for (const word of text.split(' ')) {
    const next = cur ? `${cur} ${word}` : word;
    if (ctx.measureText(next).width <= max) {
      cur = next;
      continue;
    }
    if (cur) push(cur);
    cur = '';
    for (const ch of word) {
      if (ctx.measureText(cur + ch).width > max && cur) {
        push(cur);
        cur = '';
      }
      cur += ch;
    }
  }
  if (cur) push(cur);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = `${kept[maxLines - 1].slice(0, -1)}…`;
  return kept;
}

/** 강점 카드를 PNG로 그린다 */
export async function drawStrengthCard(x: ShareCardInput): Promise<Blob> {
  await document.fonts?.ready?.catch(() => undefined);
  const c = palette();
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');

  // 바탕
  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = c.surface;
  roundRect(ctx, 60, 60, W - 120, H - 120, 56);
  ctx.fill();

  // 머리글
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = c.muted;
  ctx.font = `700 36px ${FONT}`;
  ctx.fillText('다른 지원자와 견준 내 강점', W / 2, 160);

  // 햄스터 (크게, 동그란 바탕 위에)
  const cy = 360;
  const r = 170;
  ctx.fillStyle = c.primarySoft;
  ctx.beginPath();
  ctx.arc(W / 2, cy, r, 0, Math.PI * 2);
  ctx.fill();
  const img = (await loadImage(avatarSrc(x.look, x.stage))) ?? (x.stage > 0 ? await loadImage(avatarSrc(x.look, 0)) : null);
  if (img) {
    const size = r * 2 - 20;
    const ratio = img.naturalWidth / Math.max(1, img.naturalHeight);
    const w = ratio >= 1 ? size : size * ratio;
    const h = ratio >= 1 ? size / ratio : size;
    ctx.save();
    ctx.beginPath();
    ctx.arc(W / 2, cy, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(img, W / 2 - w / 2, cy + r - h - 6, w, h);
    ctx.restore();
  }

  // 칭호 배지
  let y = cy + r + 40;
  if (x.title) {
    ctx.font = `800 46px ${FONT}`;
    const tw = Math.min(W - 240, ctx.measureText(x.title).width + 80);
    ctx.fillStyle = c.primary;
    roundRect(ctx, W / 2 - tw / 2, y, tw, 84, 42);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(x.title, W / 2, y + 44, tw - 60);
    ctx.textBaseline = 'alphabetic';
    y += 84 + 40;
  } else {
    y += 24;
  }

  // 강점 두 개
  ctx.textAlign = 'left';
  const boxX = 120;
  const boxW = W - 240;
  for (const it of x.items.slice(0, 2)) {
    ctx.font = `800 44px ${FONT}`;
    const labelLines = wrap(ctx, it.label, boxW - 80, 2);
    const boxH = 40 + labelLines.length * 54 + 70;
    ctx.fillStyle = c.bg;
    roundRect(ctx, boxX, y, boxW, boxH, 32);
    ctx.fill();
    ctx.fillStyle = c.ink;
    labelLines.forEach((l, i) => ctx.fillText(l, boxX + 40, y + 78 + i * 54));
    ctx.font = `700 34px ${FONT}`;
    ctx.fillStyle = c.primaryInk;
    ctx.fillText(it.rankLine, boxX + 40, y + 78 + labelLines.length * 54 + 4, boxW - 80);
    y += boxH + 20;
  }

  // 누구와 견줬는지, 앱 이름
  ctx.textAlign = 'center';
  ctx.font = `500 28px ${FONT}`;
  ctx.fillStyle = c.muted;
  wrap(ctx, x.scopeNote, W - 280, 2).forEach((l, i) => ctx.fillText(l, W / 2, H - 200 + i * 40));
  ctx.strokeStyle = c.line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 60, H - 140);
  ctx.lineTo(W / 2 + 60, H - 140);
  ctx.stroke();
  ctx.font = `800 38px ${FONT}`;
  ctx.fillStyle = c.primaryInk;
  ctx.fillText('커리어센터', W / 2, H - 92);

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/png'));
}

/** "내 강점 카드 저장하기" 버튼 */
export function StrengthShareButton({ input }: { input: ShareCardInput }) {
  const [busy, setBusy] = useState(false);
  if (!input.items.length) return null;
  const save = async () => {
    setBusy(true);
    try {
      const blob = await drawStrengthCard(input);
      const r = await saveFile(blob, '내-강점-카드.png', { title: '내 강점 카드', share: 'always' });
      if (r === 'downloaded') toast('내 강점 카드를 저장했어요', '친구에게 보여 주거나 다짐할 때 꺼내 봐요');
      else if (r === 'failed') toast('카드를 저장하지 못했어요', '잠시 뒤에 다시 눌러 주세요');
    } catch {
      toast('카드를 만들지 못했어요', '잠시 뒤에 다시 눌러 주세요');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="row strength-share">
      <button className="btn btn--sm" disabled={busy} onClick={() => void save()}>
        <Download size={16} aria-hidden />
        {busy ? '카드를 만드는 중이에요' : '내 강점 카드 저장하기'}
      </button>
      <span className="small muted">이름이나 답변 글은 들어가지 않아요</span>
    </div>
  );
}
