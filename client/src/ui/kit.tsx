import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { createContext, forwardRef, useContext, useEffect, useId, useImperativeHandle, useRef, useState, type ReactNode } from 'react';
import type { YueLao } from '../core/yuelao-run';
import type { Engine } from '../core/engine';
import type { Platform } from '../platform';
import type { ReleaseUpdates } from './Updates';
import { I } from './icons';

export const spring = { type: 'spring' as const, stiffness: 420, damping: 34, mass: 0.9 };
export const softSpring = { type: 'spring' as const, stiffness: 220, damping: 26 };

// ---------------------------------------------------------------- app context

export interface Ctx {
  engine: Engine;
  toast(msg: string): void;
  sheet(node: ReactNode | null): void;
  tab: string;
  setTab(t: string): void;
  platform: Platform;
  updates: ReleaseUpdates;
  yl: YueLao;
}
export const AppCtx = createContext<Ctx>(null!);
export const useApp = () => useContext(AppCtx);

// ---------------------------------------------------------------- avatar

export function Avatar({ emoji, color, size = 44, ring = false }: { emoji: string; color?: string; size?: number; ring?: boolean }) {
  return (
    <div className="avatar" style={{ width: size, height: size, ['--c' as string]: color ?? '#ff5d7a', outline: ring ? '2px solid rgba(255,255,255,.14)' : undefined, outlineOffset: 3 }}>
      <span style={{ fontSize: size * 0.5 }}>{emoji}</span>
    </div>
  );
}

// ---------------------------------------------------------------- segmented

export function Seg<T extends string>({ value, options, onChange, id }: { value: T; options: { v: NoInfer<T>; label: ReactNode }[]; onChange(v: NoInfer<T>): void; id: string }) {
  return (
    <div className="seg">
      {options.map((o) => (
        <button key={o.v} className={o.v === value ? 'on' : ''} onClick={() => onChange(o.v)}>
          {o.v === value && <motion.i layoutId={`seg-${id}`} className="pill" transition={spring} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange(v: boolean): void; label?: string }) {
  return (
    <button className={`toggle ${on ? 'on' : ''}`} onClick={() => onChange(!on)} role="switch" aria-checked={on} aria-label={label}>
      <motion.i animate={{ x: on ? 20 : 0 }} transition={spring} />
    </button>
  );
}

// ---------------------------------------------------------------- sheet

export function SheetHost({ node, onClose }: { node: ReactNode | null; onClose(): void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <AnimatePresence>
      {node && (
        <>
          <motion.div key="scrim" className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <div className="sheet-wrap" key="wrap">
            <motion.div
              className="sheet"
              initial={{ y: 60, opacity: 0, scale: 0.98 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 50, opacity: 0, scale: 0.98 }}
              transition={spring}
              drag="y"
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0, bottom: 0.6 }}
              dragListener={false}
            >
              <div className="grabber" />
              {node}
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  );
}

export function SheetHead({ title, onClose, right }: { title: ReactNode; onClose?: () => void; right?: ReactNode }) {
  const { sheet } = useApp();
  return (
    <div className="sheet-h">
      <h2>{title}</h2>
      <div className="row gap-s">
        {right}
        <button className="icon-btn" onClick={onClose ?? (() => sheet(null))} aria-label="关闭">
          <I.close />
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- toasts

export function useToasts() {
  const [list, setList] = useState<{ id: number; msg: string }[]>([]);
  const toast = (msg: string) => {
    const id = Date.now() + Math.random();
    setList((l) => [...l.slice(-2), { id, msg }]);
    setTimeout(() => setList((l) => l.filter((x) => x.id !== id)), 2600);
  };
  const view = (
    <div className="toasts">
      <AnimatePresence>
        {list.map((t) => (
          <motion.div key={t.id} className="toast" initial={{ opacity: 0, y: 16, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8, scale: 0.95 }} transition={spring}>
            {t.msg}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
  return { toast, view };
}

// ---------------------------------------------------------------- knot logo

export const R_PATH = 'M80 204 C104 172 126 152 128 124 C130 86 100 60 76 74 C50 90 58 126 96 140 C122 150 152 150 178 132';
export const A_PATH = 'M176 204 C152 172 130 152 128 124 C126 86 156 60 180 74 C206 90 198 126 160 140 C134 150 104 150 78 132';

export function KnotMark({ size = 40, draw = false, glow = true, tied = true, delay = 0 }: { size?: number; draw?: boolean; glow?: boolean; tied?: boolean; delay?: number }) {
  const reduce = useReducedMotion();
  const anim = draw && !reduce;
  const len = tied ? 1 : 0.42;
  // Several marks can share a page (one may sit in a hidden sidebar), so ids must be unique.
  const uid = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="40 40 176 186" fill="none" strokeLinecap="round" aria-hidden>
      <defs>
        <linearGradient id={`${uid}r`} x1="0" y1="1" x2=".6" y2="0">
          <stop offset="0" stopColor="#ff3d6a" />
          <stop offset="1" stopColor="#ff9db0" />
        </linearGradient>
        <linearGradient id={`${uid}a`} x1="1" y1="1" x2=".4" y2="0">
          <stop offset="0" stopColor="#ff8a4c" />
          <stop offset="1" stopColor="#ffe0a8" />
        </linearGradient>
        <filter id={`${uid}g`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
      </defs>
      {glow && (
        <g filter={`url(#${uid}g)`} opacity=".55" strokeWidth="12">
          <motion.path d={R_PATH} stroke="#ff4d73" initial={anim ? { pathLength: 0 } : false} animate={{ pathLength: len }} transition={{ duration: 1.8, delay, ease: [0.65, 0, 0.35, 1] }} />
          <motion.path d={A_PATH} stroke="#ffa65b" initial={anim ? { pathLength: 0 } : false} animate={{ pathLength: len }} transition={{ duration: 1.8, delay: delay + 0.15, ease: [0.65, 0, 0.35, 1] }} />
        </g>
      )}
      <motion.path d={R_PATH} stroke={`url(#${uid}r)`} strokeWidth="12" initial={anim ? { pathLength: 0 } : false} animate={{ pathLength: len }} transition={{ duration: 1.8, delay, ease: [0.65, 0, 0.35, 1] }} />
      <motion.path d={A_PATH} stroke={`url(#${uid}a)`} strokeWidth="12" initial={anim ? { pathLength: 0 } : false} animate={{ pathLength: len }} transition={{ duration: 1.8, delay: delay + 0.15, ease: [0.65, 0, 0.35, 1] }} />
    </svg>
  );
}

// ---------------------------------------------------------------- red thread

export interface ThreadHandle {
  pulse(dir: 1 | -1): void;
}

/** Two luminous strands that breathe between the two of you; pulses travel along them. */
export const Thread = forwardRef<ThreadHandle, { height?: number; calm?: boolean }>(function Thread({ height = 120, calm = false }, ref) {
  const cv = useRef<HTMLCanvasElement>(null);
  const pulses = useRef<{ dir: 1 | -1; t0: number }[]>([]);
  useImperativeHandle(ref, () => ({ pulse: (dir) => pulses.current.push({ dir, t0: performance.now() }) }), []);
  useEffect(() => {
    const c = cv.current!;
    const ctx = c.getContext('2d')!;
    let raf = 0;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const draw = (t: number) => {
      const dpr = Math.min(2, devicePixelRatio || 1);
      const w = c.clientWidth;
      const h = c.clientHeight;
      if (c.width !== w * dpr) {
        c.width = w * dpr;
        c.height = h * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const time = reduce ? 0 : t / 1000;
      const amp = calm ? 6 : 12;
      const y0 = h / 2;
      const strand = (phase: number, colorA: string, colorB: string, width: number, alpha: number) => {
        const g = ctx.createLinearGradient(0, 0, w, 0);
        g.addColorStop(0, colorA);
        g.addColorStop(1, colorB);
        ctx.strokeStyle = g;
        ctx.lineWidth = width;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        for (let x = 0; x <= w; x += 4) {
          const u = x / w;
          const env = Math.sin(u * Math.PI);
          const y = y0 + Math.sin(u * Math.PI * 2.2 + time * 1.3 + phase) * amp * env + Math.sin(u * 9 + time * 2.1 + phase) * 2.2 * env;
          x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.stroke();
      };
      ctx.lineCap = 'round';
      ctx.shadowBlur = 18;
      ctx.shadowColor = 'rgba(255,90,120,.8)';
      strand(0, '#ff4d73', '#ff9a7a', 2.4, 0.95);
      ctx.shadowColor = 'rgba(255,170,100,.7)';
      strand(Math.PI * 0.85, '#ffb36b', '#ff6f8a', 1.6, 0.8);
      ctx.shadowBlur = 0;
      // travelling pulses
      const now = performance.now();
      pulses.current = pulses.current.filter((p) => now - p.t0 < 1300);
      for (const p of pulses.current) {
        const k = (now - p.t0) / 1100;
        if (k > 1) continue;
        const e = 1 - Math.pow(1 - k, 3);
        const u = p.dir === 1 ? e : 1 - e;
        const x = u * w;
        const env = Math.sin(u * Math.PI);
        const y = y0 + Math.sin(u * Math.PI * 2.2 + time * 1.3) * amp * env;
        const rg = ctx.createRadialGradient(x, y, 0, x, y, 34);
        rg.addColorStop(0, 'rgba(255,240,230,1)');
        rg.addColorStop(0.25, 'rgba(255,120,140,.8)');
        rg.addColorStop(1, 'rgba(255,90,120,0)');
        ctx.globalAlpha = 1;
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.arc(x, y, 34, 0, Math.PI * 2);
        ctx.fill();
      }
      // drifting motes
      ctx.globalAlpha = 1;
      for (let i = 0; i < 7; i++) {
        const u = (i / 7 + time * 0.035 * (i % 2 ? 1 : -1) + 1) % 1;
        const env = Math.sin(u * Math.PI);
        const x = u * w;
        const y = y0 + Math.sin(u * Math.PI * 2.2 + time * 1.3 + i) * amp * env;
        ctx.fillStyle = `rgba(255,220,200,${0.25 + 0.5 * env})`;
        ctx.beginPath();
        ctx.arc(x, y, 1.3 + env, 0, Math.PI * 2);
        ctx.fill();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [calm]);
  return <canvas ref={cv} style={{ width: '100%', height, display: 'block' }} />;
});

// ---------------------------------------------------------------- misc

export function Empty({ emoji, title, hint, action }: { emoji: string; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="big float">{emoji}</div>
      <div style={{ color: 'var(--ink-2)', fontWeight: 500 }}>{title}</div>
      {hint && <div className="small" style={{ marginTop: 4 }}>{hint}</div>}
      {action && <div style={{ marginTop: 16 }}>{action}</div>}
    </div>
  );
}

export function Stagger({ children, i = 0 }: { children: ReactNode; i?: number }) {
  return (
    <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ ...softSpring, delay: Math.min(i, 12) * 0.045 }}>
      {children}
    </motion.div>
  );
}

export function useNow(ms = 30000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export async function copyText(s: string) {
  try {
    await navigator.clipboard.writeText(s);
    return true;
  } catch {
    return false;
  }
}

export const EMOJIS = ['🔔', '💧', '💊', '🌙', '⏰', '🍚', '🏃', '☔', '🎂', '💞', '📅', '📖', '📞', '📦', '💰', '🎁', '🔥', '🧴', '🐕', '🐈', '✈️', '🏡', '💗', '✨', '🧘', '🛒', '🎵', '🌷'];
