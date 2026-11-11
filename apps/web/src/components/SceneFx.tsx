import { useEffect, useRef, type FC } from 'react';
import '../scene.css';

/**
 * 로비 배경 그림 위에 얹는 움직임. 배경마다 그림 속 요소(창밖 구름, 햇살, 스탠드, 김, 조명, 연못 같은 것)에
 * 각자 다른 애니메이션을 붙인다. 좌표는 배경 그림 원본(1024x576) 기준이고,
 * 배경이 cover로 깔리는 것과 똑같이 맞춰서 그림 속 위치에 딱 붙는다.
 */
const W = 1024;
const H = 576;

export function SceneFx({ bg }: { bg: string }) {
  const box = useRef<HTMLDivElement>(null);

  // 배경과 같은 cover 배치(가운데, 아래 맞춤)로 크기 맞추기
  useEffect(() => {
    const layer = box.current;
    const host = layer?.parentElement;
    if (!layer || !host) return;
    const fit = () => {
      const s = Math.max(host.clientWidth / W, host.clientHeight / H);
      layer.style.width = `${W * s}px`;
      layer.style.height = `${H * s}px`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(host);
    return () => ro.disconnect();
  }, []);

  const Scene = SCENES[bg];
  return (
    <div ref={box} className={`scene-fx fx-${bg}`} aria-hidden>
      {Scene && (
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
          <Scene />
        </svg>
      )}
    </div>
  );
}

function Cloud({ x, y, s = 1, cls }: { x: number; y: number; s?: number; cls: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <g className={cls}>
        <ellipse cx="0" cy="8" rx="34" ry="12" />
        <circle cx="-12" cy="2" r="13" />
        <circle cx="8" cy="-4" r="17" />
        <circle cx="24" cy="5" r="10" />
      </g>
    </g>
  );
}

function Bird({ cls, x, y, s = 1 }: { cls: string; x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <g className={cls}>
        <path className="bird-wing" d="M-9 0 Q-4 -6 0 0 Q4 -6 9 0" />
      </g>
    </g>
  );
}

function Leaf({ cls, x, y, color = '#6f9e6a' }: { cls: string; x: number; y: number; color?: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className={cls}>
        <path d="M0 -7 C6 -4 6 4 0 7 C-6 4 -6 -4 0 -7Z" fill={color} stroke="#2f3a3a" strokeWidth="1.4" />
      </g>
    </g>
  );
}

function Motes({ pts, cls = 'mote' }: { pts: [number, number, number][]; cls?: string }) {
  return (
    <>
      {pts.map(([x, y, r], i) => (
        <circle key={i} className={`${cls} ${cls}-${i % 4}`} cx={x} cy={y} r={r} style={{ animationDelay: `${-i * 1.7}s` }} />
      ))}
    </>
  );
}

function Steam({ x, y, n }: { x: number; y: number; n: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <path className={`steam steam-${n}`} d="M0 0 C-6 -8 6 -14 0 -22 C-6 -30 6 -36 0 -44" />
    </g>
  );
}

function Room() {
  return (
    <>
      <defs>
        <clipPath id="room-glass">
          <rect x="324" y="0" width="122" height="93" />
          <rect x="464" y="0" width="120" height="93" />
        </clipPath>
        <linearGradient id="room-beam" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff8dc" stopOpacity="0.9" />
          <stop offset="1" stopColor="#fff8dc" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="warm-glow">
          <stop offset="0" stopColor="#ffe9a8" stopOpacity="0.9" />
          <stop offset="1" stopColor="#ffe9a8" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* 창밖: 창틀 뒤로 흘러가는 구름과 가끔 지나가는 새 */}
      <g clipPath="url(#room-glass)">
        <Cloud cls="cloud drift-a" x={300} y={40} s={0.8} />
        <Cloud cls="cloud drift-b" x={300} y={70} s={0.55} />
        <Bird cls="bird fly-a" x={300} y={30} s={0.9} />
      </g>
      {/* 창으로 들어오는 햇살과 그 안에 떠다니는 먼지 */}
      <polygon className="beam" points="330,215 588,215 760,576 420,576" fill="url(#room-beam)" />
      <Motes pts={[[420, 300, 2.4], [480, 360, 1.8], [540, 280, 2], [600, 420, 2.6], [500, 470, 1.6], [650, 340, 2], [450, 520, 2.2], [560, 400, 1.6]]} />
      {/* 책상 스탠드 불빛 */}
      <ellipse className="glow glow-a" cx="125" cy="232" rx="70" ry="34" fill="url(#warm-glow)" />
      {/* 왼쪽 액자 속 해 반짝임 */}
      <circle className="twinkle" cx="78" cy="68" r="14" fill="url(#warm-glow)" />
      {/* 덩굴 화분에서 가끔 떨어지는 잎 */}
      <Leaf cls="leaf fall-a" x={712} y={150} />
      <Leaf cls="leaf fall-b" x={962} y={230} color="#5f9a62" />
    </>
  );
}

function Cafe() {
  return (
    <>
      <defs>
        <clipPath id="cafe-glass">
          <rect x="40" y="0" width="114" height="112" />
          <rect x="172" y="0" width="118" height="112" />
        </clipPath>
        <clipPath id="cafe-case">
          <path d="M916 186 Q960 178 1024 180 L1024 286 L912 286Z" />
        </clipPath>
        <radialGradient id="lamp-glow">
          <stop offset="0" stopColor="#ffe3a0" stopOpacity="0.85" />
          <stop offset="1" stopColor="#ffe3a0" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="glint" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.75" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <g clipPath="url(#cafe-glass)">
        <Cloud cls="cloud drift-a" x={10} y={58} s={0.7} />
        <Cloud cls="cloud drift-c" x={10} y={30} s={0.5} />
        <Bird cls="bird fly-b" x={10} y={45} s={0.8} />
      </g>
      {/* 펜던트 조명 셋, 서로 다른 박자로 일렁이기 */}
      <ellipse className="glow glow-a" cx="97" cy="130" rx="60" ry="40" fill="url(#lamp-glow)" />
      <ellipse className="glow glow-b" cx="760" cy="135" rx="60" ry="40" fill="url(#lamp-glow)" />
      <ellipse className="glow glow-c" cx="935" cy="102" rx="60" ry="40" fill="url(#lamp-glow)" />
      {/* 커피 잔 위로 피어오르는 김 */}
      <Steam x={806} y={132} n={0} />
      <Steam x={832} y={130} n={1} />
      <Steam x={864} y={140} n={2} />
      <Steam x={800} y={222} n={1} />
      {/* 진열장 유리에 스치는 빛 */}
      <g clipPath="url(#cafe-case)">
        <rect className="glint" x="880" y="170" width="36" height="130" fill="url(#glint)" transform="skewX(-18)" />
      </g>
      {/* 가게 안에 떠다니는 따뜻한 빛 알갱이 */}
      <Motes cls="bokeh" pts={[[380, 260, 5], [460, 200, 3.5], [560, 300, 4.5], [640, 230, 3], [700, 330, 4], [420, 380, 3]]} />
      <Leaf cls="leaf fall-a" x={520} y={175} />
      <Leaf cls="leaf fall-b" x={995} y={150} color="#5f9a62" />
    </>
  );
}

function Office() {
  const panes: [number, number][] = [
    [252, 178],
    [447, 164],
    [629, 195],
  ];
  return (
    <>
      <defs>
        <clipPath id="office-sky">
          {panes.map(([x, w]) => (
            <rect key={x} x={x} y="0" width={w} height="84" />
          ))}
        </clipPath>
        <clipPath id="office-glass">
          {panes.map(([x, w]) => (
            <rect key={x} x={x} y="0" width={w} height="205" />
          ))}
        </clipPath>
        <linearGradient id="glint" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.5" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="floor-light" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fffbe8" stopOpacity="0.7" />
          <stop offset="1" stopColor="#fffbe8" stopOpacity="0" />
        </linearGradient>
      </defs>
      <g clipPath="url(#office-sky)">
        <Cloud cls="cloud drift-a" x={230} y={50} s={0.9} />
        <Cloud cls="cloud drift-c" x={230} y={28} s={0.6} />
        <g className="plane">
          <path d="M0 0 L16 0 L20 -3 L22 0 L16 2 L0 2Z M7 0 L4 -5 L9 -5 L12 0Z M7 2 L4 6 L9 6 L12 2Z" fill="#fff" stroke="#5a6a85" strokeWidth="0.8" />
        </g>
      </g>
      {/* 바깥 건물 창에 켜졌다 꺼지는 불빛 */}
      {[
        [296, 112], [300, 128], [356, 130], [532, 122], [540, 140], [668, 100], [674, 118], [752, 104], [760, 124], [806, 130],
      ].map(([x, y], i) => (
        <rect key={i} className={`win-light wl-${i % 5}`} x={x} y={y} width="5" height="6" rx="1" />
      ))}
      {/* 큰 유리창을 훑고 지나가는 반사광 */}
      <g clipPath="url(#office-glass)">
        <rect className="glint glint-wide" x="200" y="-20" width="60" height="260" fill="url(#glint)" transform="skewX(-22)" />
      </g>
      {/* 창으로 바닥에 드는 빛 */}
      <polygon className="beam" points="252,300 824,300 940,576 140,576" fill="url(#floor-light)" />
      <Motes pts={[[330, 360, 2], [420, 420, 1.6], [520, 340, 2.2], [610, 450, 1.8], [700, 380, 2], [480, 500, 1.6], [760, 480, 2.2]]} />
      <Leaf cls="leaf fall-b" x={205} y={160} color="#4f8a5a" />
    </>
  );
}

function Park() {
  return (
    <>
      <defs>
        {/* 하늘 가장자리에서 구름과 새가 스르르 나타났다 사라지게 */}
        <linearGradient id="park-fade" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.14" stopColor="#fff" />
          <stop offset="0.86" stopColor="#fff" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <mask id="park-sky" maskUnits="userSpaceOnUse" x="180" y="0" width="720" height="190">
          <rect x="180" y="0" width="720" height="190" fill="url(#park-fade)" />
        </mask>
        <clipPath id="park-pond">
          <ellipse cx="804" cy="313" rx="132" ry="21" />
        </clipPath>
        <linearGradient id="park-skyfill" gradientUnits="userSpaceOnUse" x1="0" y1="6" x2="0" y2="134">
          <stop offset="0" stopColor="rgb(114,202,254)" />
          <stop offset="1" stopColor="rgb(135,210,252)" />
        </linearGradient>
        <radialGradient id="sun-glow">
          <stop offset="0.45" stopColor="#fff3b8" stopOpacity="0.9" />
          <stop offset="1" stopColor="#fff3b8" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* 해: 원래 그림의 해를 하늘색으로 덮고, 빛살이 천천히 도는 해로 바꿔 그리기 */}
      <circle cx="738" cy="70" r="62" fill="url(#park-skyfill)" />
      <circle className="sun-glow" cx="738" cy="70" r="58" fill="url(#sun-glow)" />
      <g transform="translate(738 70)">
        <g className="sun-rays">
          {Array.from({ length: 8 }, (_, i) => (
            <line key={i} x1="0" y1="-40" x2="0" y2="-52" transform={`rotate(${i * 45 + 22})`} />
          ))}
        </g>
      </g>
      <circle className="sun-disk" cx="738" cy="70" r="30" />
      <g mask="url(#park-sky)">
        <Cloud cls="cloud drift-a" x={200} y={110} s={1} />
        <Cloud cls="cloud drift-c" x={200} y={60} s={0.7} />
        <Bird cls="bird fly-a" x={200} y={90} />
        <Bird cls="bird fly-a late" x={200} y={102} s={0.75} />
        <Bird cls="bird fly-b" x={200} y={70} s={0.85} />
      </g>
      {/* 연못: 퍼지는 물결과 반짝이는 물빛 */}
      <g clipPath="url(#park-pond)">
        <ellipse className="ripple r-0" cx="760" cy="314" rx="22" ry="5" />
        <ellipse className="ripple r-1" cx="850" cy="318" rx="22" ry="5" />
        <ellipse className="ripple r-2" cx="805" cy="306" rx="22" ry="5" />
        {[[720, 304], [780, 320], [838, 302], [890, 314], [745, 322]].map(([x, y], i) => (
          <path key={i} className={`sparkle sp-${i % 3}`} d={`M${x - 7} ${y} H${x + 7}`} />
        ))}
      </g>
      {/* 나무에서 날리는 잎 */}
      <Leaf cls="leaf fall-a" x={120} y={170} color="#7fbf5a" />
      <Leaf cls="leaf fall-c" x={60} y={120} color="#5fa848" />
      <Leaf cls="leaf fall-b" x={950} y={160} color="#7fbf5a" />
      <Leaf cls="leaf fall-c late" x={1000} y={120} color="#5fa848" />
      {/* 꽃 사이를 나는 나비 */}
      <g className="butterfly bf-a">
        <g className="bf-wings">
          <ellipse cx="-9" cy="-2" rx="10" ry="7.5" stroke="#2f3a3a" strokeWidth="1.4" fill="#ffd36e" />
          <ellipse cx="9" cy="-2" rx="10" ry="7.5" stroke="#2f3a3a" strokeWidth="1.4" fill="#ffd36e" />
        </g>
        <ellipse cx="0" cy="0" rx="2" ry="7" fill="#2f3a3a" />
      </g>
      <g className="butterfly bf-b">
        <g className="bf-wings">
          <ellipse cx="-9" cy="-2" rx="10" ry="7.5" stroke="#2f3a3a" strokeWidth="1.4" fill="#f7a6c8" />
          <ellipse cx="9" cy="-2" rx="10" ry="7.5" stroke="#2f3a3a" strokeWidth="1.4" fill="#f7a6c8" />
        </g>
        <ellipse cx="0" cy="0" rx="2" ry="7" fill="#2f3a3a" />
      </g>
    </>
  );
}

/** 시즌 배경(상점)은 그림 전체에 흩날리는 것을 얹는다: 꽃잎, 물빛과 갈매기, 낙엽, 눈 */
const spread = (n: number, seed: number) =>
  Array.from({ length: n }, (_, i) => {
    const r = (k: number) => ((Math.sin((i + 1) * 12.9898 + seed * 78.233 + k * 37.719) * 43758.5453) % 1 + 1) % 1;
    return { x: Math.round(r(1) * W), y: Math.round(r(2) * 120) - 60, d: 9 + r(3) * 9, delay: -r(4) * 18, s: 0.7 + r(5) * 0.6 };
  });

function Falling({ kind, n, seed }: { kind: 'petal' | 'leaf' | 'snow'; n: number; seed: number }) {
  const colors = kind === 'leaf' ? ['#e8743b', '#f2a33a', '#c94f2c'] : kind === 'petal' ? ['#ffc4d6', '#ffd9e4', '#f7a6c0'] : ['#fff'];
  return (
    <>
      {spread(n, seed).map((p, i) => (
        <g key={i} transform={`translate(${p.x} ${p.y}) scale(${p.s})`}>
          <g className={`drop drop-${kind}`} style={{ animationDuration: `${p.d}s`, animationDelay: `${p.delay}s` }}>
            {kind === 'snow' ? (
              <circle r="3.2" fill="#fff" />
            ) : (
              <path d={kind === 'petal' ? 'M0 -6 C5 -4 5 3 0 6 C-5 3 -5 -4 0 -6Z' : 'M0 -8 L3 -3 L8 -3 L4 1 L6 7 L0 4 L-6 7 L-4 1 L-8 -3 L-3 -3Z'} fill={colors[i % colors.length]} stroke={kind === 'leaf' ? '#7a3a1c' : 'none'} strokeWidth="1" />
            )}
          </g>
        </g>
      ))}
    </>
  );
}

function Cherry() {
  return (
    <>
      <Cloud cls="cloud drift-a" x={-60} y={60} s={0.9} />
      <Falling kind="petal" n={22} seed={1} />
    </>
  );
}

function Beach() {
  return (
    <>
      <Cloud cls="cloud drift-a" x={-60} y={70} s={1} />
      <Cloud cls="cloud drift-c" x={-60} y={40} s={0.7} />
      <Bird cls="bird fly-a" x={-20} y={110} />
      <Bird cls="bird fly-b" x={-20} y={90} s={0.8} />
      {[[180, 300], [330, 320], [520, 296], [700, 316], [860, 302], [430, 336], [620, 342]].map(([x, y], i) => (
        <path key={i} className={`sparkle sp-${i % 3}`} d={`M${x - 9} ${y} H${x + 9}`} />
      ))}
    </>
  );
}

function Autumn() {
  return <Falling kind="leaf" n={16} seed={2} />;
}

function Snow() {
  return <Falling kind="snow" n={46} seed={3} />;
}

const SCENES: Record<string, FC> = { room: Room, cafe: Cafe, office: Office, park: Park, cherry: Cherry, beach: Beach, autumn: Autumn, snow: Snow };
