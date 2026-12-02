/**
 * A tiny particle engine for the full-screen effects layer (hearts, sparkles, ripples, moon dust…).
 * Draws vector shapes on a single canvas; idles at zero cost when nothing is animating.
 */
type Kind = 'heart' | 'spark' | 'dot' | 'ring' | 'petal' | 'star' | 'drop';

interface P {
  kind: Kind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  g: number;
  life: number;
  max: number;
  size: number;
  rot: number;
  vr: number;
  color: string;
  grow?: number;
}

const PALETTES: Record<string, string[]> = {
  rose: ['#ff4d73', '#ff7a8f', '#ffb3c1', '#ff9db0', '#ffd0d9'],
  amber: ['#ffb36b', '#ffd59a', '#ff8a5b', '#fff0d6'],
  violet: ['#8f7dff', '#b8adff', '#e0dbff', '#ffffff'],
  sky: ['#7cc7ff', '#b8e2ff', '#e6f5ff', '#ffffff'],
  gold: ['#ffe7a8', '#ffd36b', '#fff5d6', '#ffffff'],
};

let canvas: HTMLCanvasElement | null = null;
let ctx: CanvasRenderingContext2D | null = null;
let parts: P[] = [];
let raf = 0;
let dpr = 1;

export function mountFx(el: HTMLCanvasElement) {
  canvas = el;
  ctx = el.getContext('2d');
  const resize = () => {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    el.width = innerWidth * dpr;
    el.height = innerHeight * dpr;
  };
  resize();
  addEventListener('resize', resize);
  return () => {
    removeEventListener('resize', resize);
    if (canvas !== el) return;
    cancelAnimationFrame(raf);
    raf = 0;
    last = 0;
    parts = [];
    canvas = ctx = null;
  };
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(a: T[]) => a[(Math.random() * a.length) | 0];

function add(p: Partial<P> & Pick<P, 'kind' | 'x' | 'y'>) {
  parts.push({ vx: 0, vy: 0, g: 0, life: 0, max: 1.4, size: 10, rot: 0, vr: 0, color: '#fff', ...p });
  if (!raf) raf = requestAnimationFrame(step);
}

/** Fire an effect at viewport coordinates. */
export function burst(effect: string, x = innerWidth / 2, y = innerHeight / 2, power = 1) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const n = Math.round(26 * power);
  switch (effect) {
    case 'resonance': {
      // Two streams of light meet in the middle, then bloom.
      const span = Math.min(240, innerWidth * 0.32);
      for (const side of [-1, 1]) {
        for (let i = 0; i < Math.round(16 * power); i++) {
          add({ kind: i % 3 ? 'heart' : 'spark', x: x + side * span, y: y + rnd(-26, 26), vx: -side * rnd(5.5, 7.5) * (span / 240), vy: rnd(-0.6, 0.6), max: rnd(0.5, 0.62), life: -i * 0.012, size: rnd(6, 11), color: pick(side < 0 ? PALETTES.rose : PALETTES.amber) });
        }
      }
      setTimeout(() => {
        for (let i = 0; i < 3; i++) add({ kind: 'ring', x, y, life: -i * 0.14, max: 1.2, size: 10, grow: 4.2, color: i === 1 ? '#ffd59a' : '#ff8aa0' });
        for (let i = 0; i < Math.round(34 * power); i++) {
          const a = rnd(0, Math.PI * 2);
          const s = rnd(2, 9) * power;
          add({ kind: i % 2 ? 'star' : 'heart', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 1, g: 0.04, max: rnd(1, 2), size: rnd(5, 12), vr: rnd(-0.08, 0.08), color: pick(i % 3 ? PALETTES.gold : PALETTES.rose) });
        }
      }, 560);
      break;
    }
    case 'hearts':
    case 'knot':
      for (let i = 0; i < n; i++) {
        const a = rnd(-Math.PI, 0);
        const s = rnd(2, 7) * power;
        add({ kind: i % 3 ? 'heart' : 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 2, g: 0.06, max: rnd(1.1, 2), size: rnd(7, 16), rot: rnd(-0.4, 0.4), vr: rnd(-0.03, 0.03), color: pick(PALETTES[effect === 'knot' ? (i % 2 ? 'rose' : 'amber') : 'rose']) });
      }
      add({ kind: 'ring', x, y, max: 0.8, size: 10, grow: 2.4, color: '#ff8aa0' });
      break;
    case 'moon':
      for (let i = 0; i < n; i++) add({ kind: i % 4 ? 'dot' : 'star', x: x + rnd(-90, 90), y: y + rnd(-40, 40), vx: rnd(-0.4, 0.4), vy: rnd(-1.4, -0.3), max: rnd(1.6, 2.8), size: rnd(1.5, 4), color: pick(PALETTES.violet) });
      break;
    case 'sun':
    case 'sparkle':
      for (let i = 0; i < n; i++) {
        const a = rnd(0, Math.PI * 2);
        const s = rnd(2, 8) * power;
        add({ kind: i % 2 ? 'star' : 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, g: 0.03, max: rnd(0.8, 1.6), size: rnd(4, 10), vr: rnd(-0.1, 0.1), color: pick(PALETTES.gold) });
      }
      break;
    case 'ripple':
    case 'bell':
      for (let i = 0; i < 4; i++) add({ kind: 'ring', x, y, life: -i * 0.18, max: 1.3, size: 8, grow: 3.2, color: effect === 'ripple' ? '#7cc7ff' : '#ffb36b' });
      for (let i = 0; i < 12; i++) {
        const a = rnd(-Math.PI, 0);
        add({ kind: 'drop', x, y, vx: Math.cos(a) * rnd(1, 4), vy: Math.sin(a) * rnd(2, 5), g: 0.15, max: 1.2, size: rnd(3, 6), color: pick(PALETTES.sky) });
      }
      break;
    case 'rain':
      for (let i = 0; i < n; i++) add({ kind: 'drop', x: x + rnd(-120, 120), y: y - rnd(40, 160), vy: rnd(3, 6), g: 0.05, max: 1.2, size: rnd(2, 4), color: pick(PALETTES.sky) });
      break;
    case 'hug':
    case 'glow':
    case 'bubbles':
    default:
      for (let i = 0; i < n; i++) add({ kind: effect === 'bubbles' ? 'ring' : 'petal', x: x + rnd(-60, 60), y: y + rnd(-20, 20), vx: rnd(-1.2, 1.2), vy: rnd(-3, -0.8), g: -0.01, max: rnd(1.4, 2.4), size: rnd(5, 11), grow: effect === 'bubbles' ? 0.2 : 0, rot: rnd(0, 6), vr: rnd(-0.05, 0.05), color: pick(effect === 'bubbles' ? PALETTES.amber : PALETTES.rose) });
  }
}

function heart(c: CanvasRenderingContext2D, s: number) {
  c.beginPath();
  c.moveTo(0, s * 0.35);
  c.bezierCurveTo(-s * 1.1, -s * 0.35, -s * 0.55, -s * 1.05, 0, -s * 0.45);
  c.bezierCurveTo(s * 0.55, -s * 1.05, s * 1.1, -s * 0.35, 0, s * 0.35);
  c.fill();
}

function star4(c: CanvasRenderingContext2D, s: number) {
  c.beginPath();
  c.moveTo(0, -s);
  c.quadraticCurveTo(s * 0.18, -s * 0.18, s, 0);
  c.quadraticCurveTo(s * 0.18, s * 0.18, 0, s);
  c.quadraticCurveTo(-s * 0.18, s * 0.18, -s, 0);
  c.quadraticCurveTo(-s * 0.18, -s * 0.18, 0, -s);
  c.fill();
}

let last = 0;
function step(t: number) {
  const dt = last ? Math.min(0.05, (t - last) / 1000) : 0.016;
  last = t;
  if (!ctx || !canvas) {
    raf = 0;
    return;
  }
  const c = ctx;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, canvas.width, canvas.height);
  parts = parts.filter((p) => p.life < p.max);
  for (const p of parts) {
    p.life += dt;
    if (p.life < 0) continue;
    const k = dt * 60;
    p.vy += p.g * k;
    p.vx *= Math.pow(0.985, k);
    p.x += p.vx * k;
    p.y += p.vy * k;
    p.rot += p.vr * k;
    if (p.grow) p.size += p.grow * k;
    const a = 1 - p.life / p.max;
    c.save();
    c.translate(p.x, p.y);
    c.rotate(p.rot);
    c.globalAlpha = Math.max(0, Math.min(1, a * 1.4));
    c.fillStyle = p.color;
    c.strokeStyle = p.color;
    c.shadowColor = p.color;
    c.shadowBlur = p.kind === 'dot' || p.kind === 'star' ? 12 : 6;
    switch (p.kind) {
      case 'heart':
        heart(c, p.size);
        break;
      case 'star':
      case 'spark':
        star4(c, p.kind === 'star' ? p.size : p.size * 0.6);
        break;
      case 'dot':
        c.beginPath();
        c.arc(0, 0, p.size, 0, Math.PI * 2);
        c.fill();
        break;
      case 'drop':
        c.beginPath();
        c.ellipse(0, 0, p.size * 0.55, p.size, Math.atan2(p.vy, p.vx) + Math.PI / 2, 0, Math.PI * 2);
        c.fill();
        break;
      case 'petal':
        c.beginPath();
        c.ellipse(0, 0, p.size, p.size * 0.48, 0, 0, Math.PI * 2);
        c.fill();
        break;
      case 'ring':
        c.lineWidth = 1.6;
        c.globalAlpha = a * 0.9;
        c.beginPath();
        c.arc(0, 0, p.size, 0, Math.PI * 2);
        c.stroke();
        break;
    }
    c.restore();
  }
  if (parts.length) raf = requestAnimationFrame(step);
  else {
    raf = 0;
    last = 0;
    c.clearRect(0, 0, canvas.width, canvas.height);
  }
}

// ---------------------------------------------------------------- sound

let actx: AudioContext | undefined;
/** A soft two-voice glass chime, synthesised (no audio assets). */
export function chime(kind: 'thought' | 'reminder' | 'send' = 'thought') {
  try {
    actx ??= new AudioContext();
    const t0 = actx.currentTime + 0.01;
    const notes = kind === 'send' ? [659.25, 987.77] : kind === 'reminder' ? [523.25, 783.99, 1046.5] : [783.99, 1174.66];
    const master = actx.createGain();
    master.gain.value = 0.16;
    master.connect(actx.destination);
    notes.forEach((f, i) => {
      for (const [mult, amp] of [
        [1, 1],
        [2.01, 0.25],
        [3.98, 0.08],
      ]) {
        const o = actx!.createOscillator();
        const g = actx!.createGain();
        o.type = 'sine';
        o.frequency.value = f * mult;
        const s = t0 + i * 0.12;
        g.gain.setValueAtTime(0, s);
        g.gain.linearRampToValueAtTime(amp, s + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, s + 1.6 / mult);
        o.connect(g).connect(master);
        o.start(s);
        o.stop(s + 1.8);
      }
    });
  } catch {
    /* audio unavailable */
  }
}
