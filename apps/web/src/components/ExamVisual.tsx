import { useId } from 'react';
import type { CellShape, ChoiceVisual, FaceParams, Glyph, GlyphShape, Visual } from '@cc/core';
import '../exam.css';

/** 도형 하나를 (0,0) 중심, 반지름 1 크기로 그린다 */
function ShapePath({ shape, ...rest }: { shape: GlyphShape } & React.SVGProps<SVGPathElement>) {
  const d: Record<GlyphShape, string> = {
    circle: 'M1,0 A1,1 0 1,1 -1,0 A1,1 0 1,1 1,0 Z',
    square: 'M-0.85,-0.85 H0.85 V0.85 H-0.85 Z',
    triangle: 'M0,-1 L0.95,0.78 L-0.95,0.78 Z',
    diamond: 'M0,-1 L1,0 L0,1 L-1,0 Z',
    arrow: 'M0,-1 L0.85,-0.05 L0.32,-0.05 L0.32,1 L-0.32,1 L-0.32,-0.05 L-0.85,-0.05 Z',
  };
  return <path d={d[shape]} {...rest} />;
}

function OneGlyph({ glyph, x, y, r }: { glyph: Glyph; x: number; y: number; r: number }) {
  const clip = useId();
  return (
    <g transform={`translate(${x} ${y}) rotate(${glyph.rotate}) scale(${r})`}>
      {glyph.fill === 'half' && (
        <>
          <clipPath id={clip}>
            <ShapePath shape={glyph.shape} />
          </clipPath>
          <rect x={-1.2} y={-1.2} width={1.2} height={2.4} clipPath={`url(#${clip})`} className="gl-fill" />
        </>
      )}
      <ShapePath shape={glyph.shape} className={glyph.fill === 'solid' ? 'gl-fill gl-line' : 'gl-line'} fill={glyph.fill === 'solid' ? undefined : 'none'} vectorEffect="non-scaling-stroke" />
    </g>
  );
}

/** 칸 하나(100×100)에 도형을 개수만큼 늘어놓는다 */
function GlyphCell({ glyph, x = 0, y = 0 }: { glyph: Glyph; x?: number; y?: number }) {
  const r = glyph.count === 1 ? 28 : glyph.count === 2 ? 20 : 15;
  const gap = r * 2.5;
  const start = 50 - ((glyph.count - 1) * gap) / 2;
  return (
    <g transform={`translate(${x} ${y})`}>
      {Array.from({ length: glyph.count }, (_, i) => (
        <OneGlyph key={i} glyph={glyph} x={start + i * gap} y={50} r={r} />
      ))}
    </g>
  );
}

export function GlyphSvg({ glyph, label }: { glyph: Glyph; label: string }) {
  return (
    <svg viewBox="0 0 100 100" className="ev-glyph" role="img" aria-label={label}>
      <GlyphCell glyph={glyph} />
    </svg>
  );
}

function MatrixSvg({ cells }: { cells: (Glyph | null)[] }) {
  return (
    <svg viewBox="0 0 312 312" className="ev-matrix" role="img" aria-label="3줄 3칸 도형 표, 오른쪽 아래 칸이 비어 있어요">
      {cells.map((g, i) => {
        const x = (i % 3) * 104 + 2;
        const y = Math.floor(i / 3) * 104 + 2;
        return (
          <g key={i}>
            <rect x={x} y={y} width={100} height={100} rx={14} className={g ? 'ev-cell' : 'ev-cell ev-cell--q'} />
            {g ? <GlyphCell glyph={g} x={x} y={y} /> : (
              <text x={x + 50} y={y + 64} textAnchor="middle" className="ev-q">
                ?
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function ShapeSvg({ shape, label }: { shape: CellShape; label: string }) {
  const unit = 24;
  const w = Math.max(...shape.cells.map((c) => c[0])) + 1;
  const h = Math.max(...shape.cells.map((c) => c[1])) + 1;
  const ox = ((shape.size - w) / 2) * unit;
  const oy = ((shape.size - h) / 2) * unit;
  const full = shape.size * unit;
  return (
    <svg viewBox={`-4 -4 ${full + 8} ${full + 8}`} className="ev-shape" role="img" aria-label={label}>
      {Array.from({ length: shape.size + 1 }, (_, i) => (
        <g key={i} className="ev-gridline">
          <line x1={i * unit} y1={0} x2={i * unit} y2={full} />
          <line x1={0} y1={i * unit} x2={full} y2={i * unit} />
        </g>
      ))}
      {shape.cells.map(([x, y], i) => (
        <rect key={i} x={ox + x * unit + 1.5} y={oy + y * unit + 1.5} width={unit - 3} height={unit - 3} rx={4} className="ev-block" />
      ))}
    </svg>
  );
}

function Word({ text, q }: { text: string; q?: boolean }) {
  return <span className={`ev-word ${q ? 'ev-word--q' : ''}`}>{text}</span>;
}

function DiagramView({ v }: { v: Extract<Visual, { type: 'diagram' }> }) {
  return (
    <div className="ev-diagram">
      <div className="ev-examples">
        {v.examples.map((ex, i) => (
          <div key={i} className="ev-flow">
            <Word text={ex.input} />
            <span className="ev-arrow" aria-hidden>
              →
            </span>
            <span className="ev-symbol">{ex.symbol}</span>
            <span className="ev-arrow" aria-hidden>
              →
            </span>
            <Word text={ex.output} />
          </div>
        ))}
      </div>
      <div className="ev-flow ev-flow--q">
        <Word text={v.input} />
        {v.symbols.map((s, i) => (
          <span key={i} className="ev-step">
            <span className="ev-arrow" aria-hidden>
              →
            </span>
            <span className="ev-symbol">{s}</span>
          </span>
        ))}
        <span className="ev-arrow" aria-hidden>
          →
        </span>
        <Word text="?" q />
      </div>
    </div>
  );
}

export function QuestionVisual({ visual }: { visual: Visual }) {
  if (visual.type === 'matrix') return <MatrixSvg cells={visual.cells} />;
  if (visual.type === 'shape') return <ShapeSvg shape={visual.shape} label="돌리기 전 모양" />;
  return <DiagramView v={visual} />;
}

export function ChoicePicture({ v, label }: { v: ChoiceVisual; label: string }) {
  return v.type === 'glyph' ? <GlyphSvg glyph={v.glyph} label={label} /> : <ShapeSvg shape={v.shape} label={label} />;
}

/** 감정 맞히기 얼굴. 햄스터처럼 둥근 귀를 단 얼굴에 눈썹, 눈, 입만 바꾼다 */
export function FaceSvg({ face, label }: { face: FaceParams; label: string }) {
  const browY = 78 - face.browLift * 9;
  const tilt = face.browTilt * 7;
  const eyeRy = 9 * face.eyeOpen;
  const mouthY = 132;
  const curve = face.mouthCurve * 16;
  const open = face.mouthOpen * 18;
  const mw = 24 - face.mouthOpen * 6;
  return (
    <svg viewBox="0 0 200 200" className="ev-face" role="img" aria-label={label}>
      <circle cx={52} cy={48} r={22} className="face-ear" />
      <circle cx={148} cy={48} r={22} className="face-ear" />
      <circle cx={52} cy={48} r={11} className="face-ear-in" />
      <circle cx={148} cy={48} r={11} className="face-ear-in" />
      <ellipse cx={100} cy={110} rx={78} ry={74} className="face-skin" />
      <ellipse cx={100} cy={134} rx={44} ry={32} className="face-muzzle" />
      <ellipse cx={58} cy={124} rx={12} ry={7} className="face-cheek" />
      <ellipse cx={142} cy={124} rx={12} ry={7} className="face-cheek" />
      {/* 눈썹: 안쪽 끝이 tilt만큼 내려가거나 올라간다 */}
      <line x1={58} y1={browY - tilt * 0.2} x2={84} y2={browY + tilt} className="face-brow" />
      <line x1={142} y1={browY - tilt * 0.2} x2={116} y2={browY + tilt} className="face-brow" />
      <ellipse cx={72} cy={98} rx={8} ry={eyeRy} className="face-eye" />
      <ellipse cx={128} cy={98} rx={8} ry={eyeRy} className="face-eye" />
      {face.eyeOpen > 0.6 && (
        <>
          <circle cx={74} cy={95 - eyeRy * 0.3} r={2.4} className="face-shine" />
          <circle cx={130} cy={95 - eyeRy * 0.3} r={2.4} className="face-shine" />
        </>
      )}
      <ellipse cx={100} cy={118} rx={6} ry={4} className="face-nose" />
      {open > 2 ? (
        <path d={`M${100 - mw},${mouthY} Q100,${mouthY + curve - open * 0.2} ${100 + mw},${mouthY} Q100,${mouthY + curve + open * 1.6} ${100 - mw},${mouthY} Z`} className="face-mouth-open" />
      ) : (
        <path d={`M${100 - mw},${mouthY} Q100,${mouthY + curve * 1.4} ${100 + mw},${mouthY}`} className="face-mouth" />
      )}
    </svg>
  );
}
