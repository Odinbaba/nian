import { AnimatePresence, motion, useAnimationControls, useIsPresent } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { HOLD_MAX, HOLD_STEPS, holdLevel } from '../core/hold';
import { relTime, describeMoment } from '../core/schedule';
import type { Alert } from '../core/types';
import type { Command, DockState, IslandAction } from '../platform';
import { burst, mountFx } from './fx';
import { KnotMark, spring } from './kit';

/**
 * The desktop corner companion: a small knot that lives at the edge of the screen while the main window is tucked away.
 * - Hover: who is on the other end, and what they are doing.
 * - Click: a compact panel (quick thoughts, today's question, the next reminder).
 * - Press and hold: 念 TA 一下.  Drag: move it; it settles against the nearest edge.
 * - Incoming moments bloom out of it as stacked cards.
 */

interface Layout {
  h: 'left' | 'right';
  v: 'top' | 'bottom';
  ox: number;
  oy: number;
  width: number;
  height: number;
  orb: boolean;
}

type Surface = 'orb' | 'card' | 'panel';
type HitRegion = { surface: Surface; x: number; y: number; w: number; h: number };

interface DockBridge {
  ready(): void;
  onLayout(cb: (l: Layout) => void): void;
  onState(cb: (s: DockState) => void): void;
  onCards(cb: (queue: Alert[]) => void): void;
  onAbsorb(cb: () => void): void;
  onRetract(cb: () => void): void;
  onHover(cb: (surface: Surface | null) => void): void;
  action(key: string, action: IslandAction['action'], text?: string): Promise<boolean>;
  cmd(c: Command): void;
  regions(regions: HitRegion[]): void;
  gesture(phase: 'press' | 'move' | 'end'): void;
  menu(): void;
}

declare global {
  interface Window {
    nianDock?: DockBridge;
  }
}

const ORB = 60;
const GAP = 14;
const KIND_LABEL: Record<Alert['kind'], string> = { thought: '念了你一下', reminder: '嘱托', echo: '回响', system: '念念', capsule: '时光信' };

const bridge = (): DockBridge | undefined => window.nianDock;
const EMPTY: DockState = { together: '在一起', streak: 0, resonance: 0, online: false, unread: 0, mutedUntil: 0, presets: [] };

function anchor(l: Layout, extra = 0): React.CSSProperties {
  const s: React.CSSProperties = { position: 'absolute' };
  const edge = l.h === 'right' ? l.width - l.ox : l.ox;
  s[l.h === 'right' ? 'right' : 'left'] = Math.max(0, Math.min(edge - ORB / 2, l.width - Math.min(340, l.width - 36)));
  if (l.v === 'bottom') s.bottom = l.height - l.oy + ORB / 2 + GAP + extra;
  else s.top = l.oy + ORB / 2 + GAP + extra;
  return s;
}

const origin = (l: Layout) => `${l.v === 'bottom' ? 'bottom' : 'top'} ${l.h === 'right' ? 'right' : 'left'}`;

// ---------------------------------------------------------------- card

function DockCard({ a, l, more, paused }: { a: Alert; l: Layout; more: number; paused: boolean }) {
  const persistent = a.kind === 'reminder';
  const dur = a.kind === 'thought' ? 9 : 6.5;
  const dir = l.v === 'bottom' ? -1 : 1;
  const present = useIsPresent();
  const busy = useRef(false);
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!present || persistent || paused || working || failed) return;
    const t = setTimeout(() => void bridge()?.action(a.key, 'dismiss').catch(() => undefined), dur * 1000);
    return () => clearTimeout(t);
  }, [a.key, present, persistent, paused, working, failed, dur]);

  const act = async (action: IslandAction['action'], text?: string) => {
    if (!present || (busy.current && action !== 'dismiss')) return;
    const b = bridge();
    if (!b) return;
    busy.current = true;
    setWorking(true);
    setFailed(false);
    try {
      if (!await b.action(a.key, action, text)) setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      busy.current = false;
      setWorking(false);
    }
  };

  return (
    <motion.div
      data-surface={present ? 'card' : undefined}
      className="dock-card"
      style={{ transformOrigin: origin(l), zIndex: 10 }}
      initial={{ opacity: 0, scale: 0.2, y: -dir * 30, borderRadius: 30, filter: 'blur(8px)' }}
      animate={{ opacity: 1, scale: 1, y: 0, borderRadius: 24, filter: 'blur(0px)' }}
      exit={{ opacity: 0, scale: 0.6, y: -dir * 24, filter: 'blur(6px)', transition: { duration: 0.28, ease: [0.4, 0, 0.2, 1] } }}
      transition={{ ...spring, stiffness: 320, damping: 26 }}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        void act('open');
      }}
    >
      <div className="glow" />
      <div className="dock-card-in">
        <motion.div className="glyph" animate={a.effect === 'bell' ? { rotate: [0, 14, -12, 8, -4, 0] } : { scale: [1, 1.14, 0.96, 1.08, 1] }} transition={{ duration: 1.4, repeat: Infinity, repeatDelay: 0.8 }}>
          {a.emoji}
        </motion.div>
        <div className="t">
          <small>
            {a.kind === 'thought' ? `${a.title} · ${KIND_LABEL.thought}` : a.title}
            {a.kind === 'thought' && holdLevel(a.hold) > 1 ? ` · 按住了 ${((a.hold ?? 0) / 1000).toFixed(1)} 秒` : ''}
            {a.urgent ? ' · 紧急' : ''}
            {more > 0 ? ` · 还有 ${more} 条` : ''}
          </small>
          <b>{a.body}</b>
        </div>
        <button className="x" aria-label="关闭" onClick={() => void act('dismiss')}>
          ✕
        </button>
      </div>
      {a.kind === 'reminder' && (
        <div className="acts">
          <button disabled={working} onClick={() => void act('snooze')}>稍后</button>
          <button disabled={working} onClick={() => void act('done')}>完成了</button>
          <button disabled={working} className="go" onClick={() => void act('ack')}>
            知道啦
          </button>
        </div>
      )}
      {a.kind === 'thought' && (
        <div className="acts">
          {['❤️', '抱住', '我也想你'].map((t, k) => (
            <button key={t} disabled={working} className={k === 2 ? 'go' : ''} onClick={() => void act('echo', t)}>
              {t}
            </button>
          ))}
        </div>
      )}
      {failed && <p className="dock-action-error" role="status">没能保存这次操作。可重试，或打开念念继续。</p>}
      {!persistent && !failed && <motion.i key={String(paused || working)} className="bar" initial={{ scaleX: 1 }} animate={{ scaleX: paused || working ? 1 : 0 }} transition={{ duration: paused || working ? 0.2 : dur, ease: 'linear' }} />}
    </motion.div>
  );
}

// ---------------------------------------------------------------- panel

function Panel({ st, l, onCmd }: { st: DockState; l: Layout; onCmd(c: Command, at?: DOMRect): void }) {
  const now = Date.now();
  const p = st.partner;
  const muted = st.mutedUntil > now;
  const [sent, setSent] = useState<string | null>(null);
  const present = useIsPresent();
  useEffect(() => {
    if (!sent) return;
    const t = setTimeout(() => setSent(null), 1600);
    return () => clearTimeout(t);
  }, [sent]);

  return (
    <motion.div
      data-surface={present ? 'panel' : undefined}
      className="dock-panel"
      style={{ ...anchor(l), transformOrigin: origin(l) }}
      initial={{ opacity: 0, scale: 0.4, filter: 'blur(10px)' }}
      animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
      exit={{ opacity: 0, scale: 0.5, filter: 'blur(8px)', transition: { duration: 0.22 } }}
      transition={{ ...spring, stiffness: 340, damping: 28 }}
    >
      <div className="glow" />
      {p ? (
        <>
          <div className="dp-head">
            <div className="dp-av" style={{ ['--c' as string]: p.color }}>
              {p.avatar}
            </div>
            <div className="grow">
              <b>{p.name}</b>
              <small>{p.quiet ? '🌙 在勿扰时段' : p.status ? `${p.emoji ?? ''} ${p.status}${p.statusAt ? ' · ' + relTime(p.statusAt, now) : ''}` : '此刻安静'}</small>
            </div>
            <i className={`dp-conn ${st.online ? 'on' : ''}`} title={st.online ? '已连接' : '离线'} />
          </div>
          <div className="dp-thread">
            <span>
              {st.days ? (
                <>
                  {st.together} <em>{st.days}</em> 天
                </>
              ) : (
                '线已系上'
              )}
            </span>
            <i />
            <span>
              红线 <em>{st.streak}</em> 天
            </span>
            <i />
            <span>
              灵犀 <em>{st.resonance}</em>
            </span>
          </div>
          <div className="dp-presets">
            {st.presets.map((x) => (
              <motion.button
                key={x.id}
                whileTap={{ scale: 0.9 }}
                onClick={(e) => {
                  onCmd({ type: 'quick', arg: x.id, from: 'dock' }, (e.currentTarget as HTMLElement).getBoundingClientRect());
                  setSent(x.text);
                }}
              >
                <span>{x.emoji}</span>
                {x.text}
              </motion.button>
            ))}
          </div>
          <AnimatePresence>
            {sent && (
              <motion.div className="dp-sent" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
                「{sent}」已寄给 {p.name}
              </motion.div>
            )}
          </AnimatePresence>
          {st.question && (
            <button className="dp-row q" onClick={() => onCmd({ type: 'tab', arg: 'home' })}>
              <small>今日心问{st.question.mine && st.question.theirs ? ' · 已互相看见' : st.question.theirs ? ' · TA 已作答' : st.question.mine ? ' · 等 TA 作答' : ''}</small>
              <span>{st.question.text}</span>
            </button>
          )}
          {st.next && (
            <button className="dp-row" onClick={() => onCmd({ type: 'tab', arg: 'remind' })}>
              <small>下一个嘱托</small>
              <span>
                {st.next.emoji} {st.next.title} <em>· {describeMoment(st.next.at, now)} · 给{st.next.who}</em>
              </span>
            </button>
          )}
        </>
      ) : (
        <div className="dp-empty">
          <KnotMark size={46} />
          <b>线的另一端，还空着</b>
          <small>打开念念，邀请 TA 系上</small>
        </div>
      )}
      <div className="dp-foot">
        <button onClick={() => onCmd({ type: 'open' })}>打开念念</button>
        <button className={muted ? 'on' : ''} onClick={() => onCmd({ type: 'mute', arg: muted ? '0' : '60' })}>
          {muted ? `勿扰至 ${new Date(st.mutedUntil).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}` : '勿扰一小时'}
        </button>
      </div>
    </motion.div>
  );
}

// ---------------------------------------------------------------- orb

function Orb({ st, l, visible, pulse, onClick, onFire }: { st: DockState | null; l: Layout; visible: boolean; pulse: number; onClick(): void; onFire(hold: number): void }) {
  const [held, setHeld] = useState(0);
  const press = useRef<{ x: number; y: number; t: number; drag: boolean; fired: boolean } | null>(null);
  const raf = useRef(0);
  const R = 33;
  const C = 2 * Math.PI * R;
  // The first 120 ms belong to the click; after that the press starts to count.
  const since = (s: { t: number }) => Math.max(0, performance.now() - s.t - 120);

  const fire = (s: NonNullable<typeof press.current>, ms: number) => {
    s.fired = true;
    setHeld(0);
    cancelAnimationFrame(raf.current);
    onFire(ms);
  };

  const tick = () => {
    const s = press.current;
    if (!s || s.drag || s.fired || !st?.partner) return;
    const ms = since(s);
    setHeld(ms);
    if (ms >= HOLD_MAX) return fire(s, ms);
    raf.current = requestAnimationFrame(tick);
  };

  const end = (click: boolean) => {
    const s = press.current;
    press.current = null;
    cancelAnimationFrame(raf.current);
    setHeld(0);
    if (!s) return;
    bridge()?.gesture('end');
    if (!s.fired && !s.drag && st?.partner && holdLevel(since(s)) > 0) return fire(s, since(s));
    if (click && !s.drag && !s.fired) onClick();
  };
  const p = Math.min(1, held / HOLD_STEPS[0]);
  const lv = holdLevel(held);

  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  const ctl = useAnimationControls();
  useEffect(() => {
    if (pulse) void ctl.start({ scale: [1, 1.24, 0.92, 1.06, 1], transition: { duration: 0.75, ease: 'easeOut' } });
  }, [pulse, ctl]);

  const unread = st?.unread ?? 0;
  return (
    <motion.div
      data-surface={visible ? 'orb' : undefined}
      className="orb"
      style={{ left: l.ox - ORB / 2, top: l.oy - ORB / 2 }}
      initial={{ scale: 0, opacity: 0 }}
      animate={visible ? { scale: 1, opacity: 1 } : { scale: 0, opacity: 0 }}
      transition={visible ? { ...spring, stiffness: 380, damping: 18 } : { duration: 0.24 }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        bridge()?.gesture('press');
        press.current = { x: e.screenX, y: e.screenY, t: performance.now(), drag: false, fired: false };
        raf.current = requestAnimationFrame(tick);
      }}
      onPointerMove={(e) => {
        const s = press.current;
        if (!s) return;
        if (!s.drag && Math.hypot(e.screenX - s.x, e.screenY - s.y) > 5) {
          s.drag = true;
          cancelAnimationFrame(raf.current);
          setHeld(0);
          bridge()?.gesture('move');
        }
      }}
      onPointerUp={() => end(true)}
      onPointerCancel={() => end(false)}
      onLostPointerCapture={() => end(false)}
      onContextMenu={(e) => {
        e.preventDefault();
        bridge()?.menu();
      }}
    >
      <motion.div className="orb-body" animate={ctl}>
        <i className="orb-halo" />
        <i className="orb-ring" />
        <div className="orb-core" style={{ ['--c' as string]: st?.partner?.color ?? '#ff5d7a' }}>
          {st?.partner ? <span>{st.partner.avatar}</span> : <KnotMark size={34} glow={false} />}
        </div>
      </motion.div>
      <svg className="orb-hold" width={ORB + 12} height={ORB + 12} viewBox={`0 0 ${ORB + 12} ${ORB + 12}`}>
        <circle cx={(ORB + 12) / 2} cy={(ORB + 12) / 2} r={R} strokeDasharray={C} strokeDashoffset={C * (1 - p)} data-level={lv} style={{ opacity: p > 0 ? 1 : 0 }} />
      </svg>
      <AnimatePresence>
        {unread > 0 && (
          <motion.i className="orb-badge" initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={spring}>
            {unread > 9 ? '9+' : unread}
          </motion.i>
        )}
      </AnimatePresence>
      {st && !st.online && <i className="orb-off" />}
    </motion.div>
  );
}

// ---------------------------------------------------------------- app

export function DockApp() {
  const [l, setL] = useState<Layout | null>(null);
  const [st, setSt] = useState<DockState | null>(null);
  const [queue, setQueue] = useState<Alert[]>([]);
  const [open, setOpen] = useState(() => import.meta.env.VITE_DEMO === '1' && new URLSearchParams(location.search).get('dock') === 'panel');
  const [surface, setSurface] = useState<Surface | null>(null);
  const [visible, setVisible] = useState(false);
  const [pulse, setPulse] = useState(0);
  const [hint, setHint] = useState<string | null>(null);
  const lRef = useRef<Layout | null>(null);
  const lastAlert = useRef<string | undefined>(undefined);
  lRef.current = l;

  const orbPoint = () => {
    const x = lRef.current;
    return x ? { x: x.ox, y: x.oy } : { x: innerWidth - 50, y: innerHeight - 50 };
  };

  useEffect(() => {
    const off = mountFx(document.getElementById('dock-fx') as HTMLCanvasElement);
    const b = bridge();
    b?.onLayout((x) => {
      setL(x);
      setVisible(true);
    });
    b?.onState(setSt);
    b?.onHover(setSurface);
    b?.onCards((cards) => {
      setQueue(cards);
      const a = cards[0];
      if (a?.key === lastAlert.current) return;
      lastAlert.current = a?.key;
      if (!a) return;
      setOpen(false);
      const lv = Math.max(1, holdLevel(a.hold));
      for (let i = 0; i < lv; i++) setTimeout(() => setPulse((n) => n + 1), i * 820);
      setTimeout(() => {
        const o = orbPoint();
        burst(a.effect ?? 'hearts', o.x, o.y - 10, a.effect === 'resonance' ? 0.75 : 0.45 + lv * 0.1);
      }, 260);
    });
    b?.onRetract(() => {
      setOpen(false);
      setVisible(false);
      setSurface(null);
    });
    b?.onAbsorb(() => {
      setPulse((n) => n + 1);
      if (!localStorage.getItem('nian.dock.hint')) {
        localStorage.setItem('nian.dock.hint', '1');
        setHint('点我展开，按住念 TA，拖动换个位置');
      }
    });
    b?.ready();
    return off;
  }, []);

  // Report interactive bounds while surfaces animate, including when the pointer is stationary.
  useEffect(() => {
    const b = bridge();
    if (!b || !visible) return;
    let last = '';
    let frame = 0;
    const measure = () => {
      const regions = Array.from(document.querySelectorAll<HTMLElement>('[data-surface]'), el => {
        const r = el.getBoundingClientRect();
        return { surface: el.dataset.surface as Surface, x: r.left, y: r.top, w: r.width, h: r.height };
      });
      const key = JSON.stringify(regions);
      if (key !== last) {
        last = key;
        b.regions(regions);
      }
      frame = requestAnimationFrame(measure);
    };
    measure();
    return () => cancelAnimationFrame(frame);
  }, [visible]);

  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(() => setHint(null), 6000);
    return () => clearTimeout(t);
  }, [hint]);

  // Close the panel a moment after the pointer has been inside and then left both the knot and the panel.
  const touched = useRef(false);
  const inside = surface === 'orb' || surface === 'panel';
  useEffect(() => {
    if (!open) {
      touched.current = false;
      return;
    }
    if (inside) {
      touched.current = true;
      return;
    }
    if (!touched.current) return;
    const t = setTimeout(() => setOpen(false), 1400);
    return () => clearTimeout(t);
  }, [open, inside]);

  const cmd = (c: Command, at?: DOMRect) => {
    bridge()?.cmd(c);
    if (c.type === 'quick') {
      const p = st?.presets.find((x) => x.id === c.arg);
      const pt = at ? { x: at.left + at.width / 2, y: at.top + at.height / 2 } : orbPoint();
      burst(p?.effect ?? 'knot', pt.x, pt.y, 0.5);
      setPulse((n) => n + 1);
    }
    if (c.type === 'open' || c.type === 'tab') setOpen(false);
  };

  if (!l) return <canvas id="dock-fx" className="fx-layer" />;
  const top = queue[0];
  const p = st?.partner;

  return (
    <div className="dock">
      <canvas id="dock-fx" className="fx-layer" />
      <div className="dock-stack" style={{ ...anchor(l), width: Math.min(340, l.width - 36) }}>
        <AnimatePresence>
          {queue.length > 1 &&
            [1, 2].slice(0, Math.min(2, queue.length - 1)).map((i) => (
              <motion.i
                key={`ghost${i}`}
                className="dock-ghost"
                style={{ transformOrigin: l.v === 'bottom' ? 'top center' : 'bottom center', zIndex: 10 - i }}
                initial={{ opacity: 0, y: 0, scale: 1 }}
                animate={{ opacity: 1 - i * 0.3, y: (l.v === 'bottom' ? -1 : 1) * i * 9, scale: 1 - i * 0.05 }}
                exit={{ opacity: 0, y: 0 }}
                transition={spring}
              />
            ))}
        </AnimatePresence>
        <AnimatePresence mode="wait">{top && <DockCard key={top.key} a={top} l={l} more={queue.length - 1} paused={surface === 'card'} />}</AnimatePresence>
      </div>
      <AnimatePresence>{open && !queue.length && <Panel key="panel" st={st ?? EMPTY} l={l} onCmd={cmd} />}</AnimatePresence>
      <AnimatePresence>
        {(hint || (surface === 'orb' && !open && !queue.length && p)) && visible && (
          <motion.div
            className="dock-tip"
            style={{ position: 'absolute', top: l.oy - 17, [l.h === 'right' ? 'right' : 'left']: l.h === 'right' ? l.width - l.ox + ORB / 2 + 10 : l.ox + ORB / 2 + 10 }}
            initial={{ opacity: 0, x: l.h === 'right' ? 10 : -10, scale: 0.9 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.92 }}
            transition={spring}
          >
            {hint ?? (
              <>
                <b>{p!.name}</b>
                <span>{p!.quiet ? '🌙 勿扰中' : p!.status ? `${p!.emoji ?? ''} ${p!.status}` : st?.days ? `${st.together}第 ${st.days} 天` : '按住，念 TA'}</span>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      {(l.orb || queue.length > 0) && (
        <Orb
          st={st}
          l={l}
          visible={visible}
          pulse={pulse}
          onClick={() => {
            setHint(null);
            if (top) void bridge()?.action(top.key, 'dismiss').catch(() => undefined);
            else setOpen((o) => !o);
          }}
          onFire={(hold) => {
            setOpen(false);
            cmd({ type: 'quick', arg: 'knot', from: 'dock', hold });
          }}
        />
      )}
    </div>
  );
}
