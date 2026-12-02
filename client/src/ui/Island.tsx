import { AnimatePresence, motion, useIsPresent } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Alert } from '../core/types';
import type { IslandAction } from '../platform';
import { burst } from './fx';
import { spring } from './kit';

const KIND_LABEL: Record<Alert['kind'], string> = { thought: '念了你一下', reminder: '嘱托', echo: '回响', system: '念念', capsule: '时光信' };

function EffectGlyph({ a }: { a: Alert }) {
  const anim =
    a.effect === 'hearts' || a.effect === 'knot'
      ? { scale: [1, 1.18, 0.96, 1.12, 1] }
      : a.effect === 'ripple'
        ? { y: [0, -3, 0, -2, 0] }
        : a.effect === 'moon'
          ? { rotate: [0, -12, 8, 0] }
          : a.effect === 'bell'
            ? { rotate: [0, 16, -14, 10, -6, 0] }
            : { scale: [1, 1.08, 1] };
  return (
    <div className="who">
      <motion.div
        style={{ position: 'absolute', inset: -6, borderRadius: '50%', background: 'radial-gradient(circle, rgba(255,93,122,.55), transparent 70%)' }}
        animate={{ opacity: [0.4, 0.9, 0.4], scale: [0.9, 1.1, 0.9] }}
        transition={{ duration: 2.2, repeat: Infinity }}
      />
      <motion.div
        style={{ position: 'relative', width: 48, height: 48, borderRadius: 16, display: 'grid', placeItems: 'center', fontSize: 26, background: 'linear-gradient(150deg, rgba(255,255,255,.14), rgba(255,255,255,.04))' }}
        animate={anim}
        transition={{ duration: 1.4, repeat: Infinity, repeatDelay: 0.6 }}
      >
        {a.emoji}
      </motion.div>
    </div>
  );
}

export function IslandView({ alert, onAction, onClose, external = false }: { alert: Alert; onAction(a: IslandAction): Promise<boolean>; onClose(): void; external?: boolean }) {
  const persistent = alert.kind === 'reminder';
  const present = useIsPresent();
  const dur = alert.kind === 'thought' ? 9 : 6.5;
  const [hover, setHover] = useState(false);
  const busy = useRef(false);
  const [working, setWorking] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const width = Math.min(420, innerWidth - 24);

  useEffect(() => {
    const t = setTimeout(() => {
      const r = ref.current?.getBoundingClientRect();
      if (r) burst(alert.effect ?? 'hearts', r.left + 38, r.top + 40, external ? 0.55 : 0.8);
    }, 380);
    return () => clearTimeout(t);
  }, [alert.key, alert.effect, external]);

  useEffect(() => {
    if (!present || persistent || hover || working) return;
    const t = setTimeout(onClose, dur * 1000);
    return () => clearTimeout(t);
  }, [present, persistent, hover, working, dur, onClose]);

  const act = async (action: IslandAction['action'], text?: string) => {
    if (!present || (busy.current && action !== 'dismiss')) return;
    busy.current = true;
    setWorking(true);
    try {
      if (await onAction({ key: alert.key, action, text, rid: alert.rid, occ: alert.occ, tid: alert.tid })) onClose();
    } finally {
      busy.current = false;
      setWorking(false);
    }
  };

  return (
    <motion.div
      ref={ref}
      className="island"
      initial={{ width: 150, height: 38, opacity: 0, y: -14, borderRadius: 19 }}
      animate={{ width, height: 'auto', opacity: 1, y: 0, borderRadius: 28 }}
      exit={{ width: 150, height: 38, opacity: 0, y: -18, borderRadius: 19, transition: { duration: 0.32, ease: [0.4, 0, 0.2, 1] } }}
      transition={{ ...spring, stiffness: 300, damping: 26 }}
      onHoverStart={() => setHover(true)}
      onHoverEnd={() => setHover(false)}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        act('open');
      }}
      style={{ cursor: 'pointer' }}
    >
      <div className="glow" />
      <motion.div initial={{ opacity: 0, filter: 'blur(6px)' }} animate={{ opacity: 1, filter: 'blur(0px)' }} transition={{ delay: 0.16, duration: 0.35 }}>
        <div className="island-in">
          <EffectGlyph a={alert} />
          <div className="t">
            <small>
              {alert.kind === 'thought' ? `${alert.title} · ${KIND_LABEL.thought}` : alert.title}
              {alert.urgent ? ' · 紧急' : ''}
            </small>
            <b>{alert.body}</b>
          </div>
          <button
            aria-label="关闭"
            onClick={() => act('dismiss')}
            style={{ width: 26, height: 26, borderRadius: 9, color: 'rgba(246,240,233,.45)', fontSize: 15, flex: 'none' }}
          >
            ✕
          </button>
        </div>
        {alert.kind === 'reminder' && (
          <div className="acts">
            <button disabled={working} onClick={() => act('snooze')}>稍后 10 分</button>
            <button disabled={working} onClick={() => act('done')}>完成了</button>
            <button disabled={working} className="go" onClick={() => act('ack')}>
              知道啦
            </button>
          </div>
        )}
        {alert.kind === 'thought' && (
          <div className="acts">
            {['❤️', '抱住', '我也想你'].map((t, i) => (
              <button key={t} disabled={working} className={i === 2 ? 'go' : ''} onClick={() => act('echo', t)}>
                {t}
              </button>
            ))}
          </div>
        )}
      </motion.div>
      {!persistent && <motion.i className="bar" initial={{ scaleX: 1 }} animate={{ scaleX: hover ? undefined : 0 }} transition={{ duration: dur, ease: 'linear' }} style={{ width: '100%' }} />}
    </motion.div>
  );
}

export function IslandStage({ queue, onAction, onPop, external }: { queue: Alert[]; onAction(a: IslandAction): Promise<boolean>; onPop(key: string): void; external?: boolean }) {
  const cur = queue[0];
  const popRef = useRef(onPop);
  popRef.current = onPop;
  const key = cur?.key;
  const close = useCallback(() => { if (key) popRef.current(key); }, [key]);
  return (
    <div className="island-stage">
      <AnimatePresence mode="wait">{cur && <IslandView key={cur.key} alert={cur} onAction={onAction} onClose={close} external={external} />}</AnimatePresence>
    </div>
  );
}
