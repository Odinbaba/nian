import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { QUESTIONS } from '../core/copy';
import { knotDays, knotWeight, localDay, type KnotDay } from '../core/knots';
import type { Bond, Rec } from '../core/types';
import { A_PATH, Avatar, R_PATH, useApp } from './kit';

const STEP = 38;
const PAD = 26;
const H = 132;
const BASE = 78;
const WEEK = '日一二三四五六';

/** Catmull-Rom through the points, as cubic Béziers — the rope never kinks. */
function rope(pts: [number, number][]) {
  if (pts.length < 2) return '';
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [p0, p1, p2, p3] = [pts[i - 1] ?? pts[i], pts[i], pts[i + 1], pts[i + 2] ?? pts[i + 1]];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${p2[0]} ${p2[1]}`;
  }
  return d;
}

/** Where the rope hangs: taut through knotted days, sagging a little more for every quiet day in a row. */
function hang(days: KnotDay[]) {
  let quiet = 0;
  return days.map((d, i) => {
    const tied = d.mine + d.theirs > 0;
    quiet = tied ? 0 : quiet + 1;
    return [PAD + i * STEP, tied ? BASE : BASE + Math.min(16, 5 + quiet * 3)] as [number, number];
  });
}

function Knot({ d, x, y, uid, animate, delay }: { d: KnotDay; x: number; y: number; uid: string; animate: boolean; delay: number }) {
  const n = d.mine + d.theirs;
  if (!n) return null;
  const s = 0.11 + 0.06 * knotWeight(n);
  const both = d.mine > 0 && d.theirs > 0;
  const draw = animate ? { initial: { pathLength: 0, opacity: 0 }, animate: { pathLength: 1, opacity: 1 }, transition: { duration: 0.7, delay, ease: [0.65, 0, 0.35, 1] as const } } : {};
  return (
    <g transform={`translate(${(x - 128 * s).toFixed(2)} ${(y - 204 * s).toFixed(2)}) scale(${s.toFixed(3)})`} strokeWidth={both ? 13 : 12} fill="none" strokeLinecap="round">
      {d.mine > 0 && <motion.path d={R_PATH} stroke={`url(#${uid}m)`} {...draw} />}
      {d.theirs > 0 && <motion.path d={A_PATH} stroke={`url(#${uid}t)`} {...draw} />}
    </g>
  );
}

function DayNote({ bond, d }: { bond: Bond; d: KnotDay }) {
  const { engine } = useApp();
  const me = engine.me!;
  const date = new Date(d.t);
  const today = d.day === localDay(Date.now());
  const thoughts = engine
    .list('thought', bond.id)
    .filter((t) => localDay(t.ts) === d.day)
    .sort((a, b) => a.ts - b.ts) as Rec<'thought'>[];
  const mine = engine.answerOf(bond.id, d.day, me.pid);
  const theirs = engine.answerOf(bond.id, d.day, bond.pid);
  const n = d.mine + d.theirs;
  const head = `${date.getMonth() + 1}月${date.getDate()}日 · 周${WEEK[date.getDay()]}`;
  const when = today ? '今天' : '这天';
  const line =
    d.mine && d.theirs ? (d.resonance ? `${when}有一刻，你们同时想起了彼此。` : `${when}两个人都念了，结系上了。`) :
      d.mine ? `${when}你念了 ${d.mine} 次，${bond.profile.name}那头还空着。` :
        d.theirs ? `${when}${bond.profile.name}念了你 ${d.theirs} 次。` :
          today ? '今天的结，还没打。' : '这天线松着。松着也是连着的。';
  return (
    <motion.div key={d.day} className="knot-note" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
      <div className="row between">
        <b>{today ? '今天' : head}</b>
        {d.anniv && <span className="knot-tag">{d.anniv.emoji} {d.anniv.title}</span>}
      </div>
      <p className="knot-line">{line}</p>
      {n > 0 && (
        <ul className="knot-words">
          {thoughts.slice(-3).map((t) => {
            const who = t.by === me.pid ? me.profile : bond.profile;
            return (
              <li key={t.id}>
                <Avatar emoji={who.avatar} color={who.color} size={20} />
                <span className="ellipsis">{t.data.text}</span>
                <time>{new Date(t.ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</time>
              </li>
            );
          })}
          {thoughts.length > 3 && <li className="more">还有 {thoughts.length - 3} 念</li>}
        </ul>
      )}
      {mine && theirs && (
        <div className="knot-q">
          <small>心问 · {QUESTIONS[mine.data.q] ?? ''}</small>
          <p>
            <em>{me.profile.name}</em>
            {mine.data.text}
          </p>
          <p>
            <em>{bond.profile.name}</em>
            {theirs.data.text}
          </p>
        </div>
      )}
    </motion.div>
  );
}

/** 结绳记事 — every day is a knot on one long red rope. */
export function KnotRope({ bond, now }: { bond: Bond; now: number }) {
  const { engine, platform } = useApp();
  const reduce = useReducedMotion();
  const me = engine.me!.pid;
  const thoughts = engine.list('thought', bond.id);
  const annivs = engine.list('anniv', bond.id).map((a) => a.data);
  const day = new Date(now).toDateString();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const days = useMemo(() => knotDays(thoughts, me, { now, since: bond.since, annivs }), [thoughts.length, annivs.length, bond.since, day, me]);
  const pts = useMemo(() => hang(days), [days]);
  const W = PAD * 2 + (days.length - 1) * STEP + 18;
  const [sel, setSel] = useState(days.length - 1);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null);
  const uid = useId().replace(/:/g, '');
  const [intro] = useState(() => !reduce);

  useEffect(() => setSel(days.length - 1), [days.length]);
  useLayoutEffect(() => {
    const el = box.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [days.length]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || el.scrollWidth <= el.clientWidth) return;
      const left = el.scrollLeft;
      el.scrollLeft += e.deltaY;
      if (el.scrollLeft !== left) e.preventDefault();
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  const pick = (i: number) => {
    const next = Math.max(0, Math.min(days.length - 1, i));
    if (next === sel) return;
    setSel(next);
    if (engine.settings.haptics && days[next].mine + days[next].theirs > 0) platform.haptic('light');
    const el = box.current;
    if (el) {
      const x = PAD + next * STEP;
      if (x < el.scrollLeft + 40 || x > el.scrollLeft + el.clientWidth - 40) el.scrollTo({ left: x - el.clientWidth / 2, behavior: reduce ? 'auto' : 'smooth' });
    }
  };

  const at = (clientX: number) => {
    const r = box.current!.getBoundingClientRect();
    return Math.round((clientX - r.left + box.current!.scrollLeft - PAD) / STEP);
  };

  const animated = (i: number) => intro && i >= days.length - 40;
  const rLen = 1.6;
  const months = days.flatMap((d, i) => {
    const dt = new Date(d.t);
    return dt.getDate() === 1 || i === 0 ? [{ i, label: dt.getMonth() === 0 || i === 0 ? `${dt.getFullYear()}.${dt.getMonth() + 1}` : `${dt.getMonth() + 1}月` }] : [];
  });
  const tied = days.filter((d) => d.mine && d.theirs).length;
  const s = days[sel];

  return (
    <div className="knots">
      <div
        ref={box}
        className="knots-scroll"
        tabIndex={0}
        role="slider"
        aria-label="结绳记事"
        aria-valuemin={0}
        aria-valuemax={days.length - 1}
        aria-valuenow={sel}
        aria-valuetext={s ? `${s.day}，你 ${s.mine} 念，TA ${s.theirs} 念` : ''}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') pick(sel - 1);
          else if (e.key === 'ArrowRight') pick(sel + 1);
          else if (e.key === 'End') pick(days.length - 1);
          else if (e.key === 'Home') pick(0);
          else return;
          e.preventDefault();
        }}
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse') drag.current = { x: e.clientX, left: box.current!.scrollLeft, moved: false };
        }}
        onPointerMove={(e) => {
          const g = drag.current;
          if (!g) return;
          if (Math.abs(e.clientX - g.x) > 4) g.moved = true;
          if (g.moved) box.current!.scrollLeft = g.left - (e.clientX - g.x);
        }}
        onPointerUp={(e) => {
          const g = drag.current;
          drag.current = null;
          if (!g?.moved) pick(at(e.clientX));
        }}
        onPointerCancel={() => (drag.current = null)}
      >
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden>
          <defs>
            <linearGradient id={`${uid}r`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={W} y2="0">
              <stop offset="0" stopColor="#ff4d73" stopOpacity=".35" />
              <stop offset=".7" stopColor="#ff7a68" stopOpacity=".7" />
              <stop offset="1" stopColor="#ffb36b" />
            </linearGradient>
            <linearGradient id={`${uid}m`} x1="0" y1="1" x2=".6" y2="0">
              <stop offset="0" stopColor="#ff3d6a" />
              <stop offset="1" stopColor="#ff9db0" />
            </linearGradient>
            <linearGradient id={`${uid}t`} x1="1" y1="1" x2=".4" y2="0">
              <stop offset="0" stopColor="#ff8a4c" />
              <stop offset="1" stopColor="#ffe0a8" />
            </linearGradient>
            <filter id={`${uid}g`} x="-10%" y="-60%" width="120%" height="220%">
              <feGaussianBlur stdDeviation="3" />
            </filter>
          </defs>

          {months.map((m) => (
            <g key={m.i} className="knot-month">
              <line x1={PAD + m.i * STEP} x2={PAD + m.i * STEP} y1={16} y2={H - 24} />
              <text x={PAD + m.i * STEP + 4} y={H - 10}>
                {m.label}
              </text>
            </g>
          ))}

          <rect className="knot-sel" x={PAD + sel * STEP - STEP / 2} y={8} width={STEP} height={H - 30} rx={STEP / 2} />

          <g fill="none" strokeLinecap="round">
            <motion.path d={rope(pts)} stroke={`url(#${uid}r)`} strokeWidth="6" opacity=".35" filter={`url(#${uid}g)`} initial={reduce ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: rLen, ease: [0.4, 0, 0.2, 1] }} />
            <motion.path d={rope(pts)} stroke={`url(#${uid}r)`} strokeWidth="1.8" initial={reduce ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: rLen, ease: [0.4, 0, 0.2, 1] }} />
            <path className="knot-future" d={`M${pts.at(-1)![0]} ${pts.at(-1)![1]} q 14 0 30 6`} />
          </g>

          {days.map((d, i) =>
            d.anniv ? (
              <g key={`a${d.day}`} className="knot-anniv">
                <circle cx={pts[i][0]} cy={pts[i][1]} r={d.mine + d.theirs ? 22 : 5} />
                <text x={pts[i][0]} y={H - 30} textAnchor="middle">
                  {d.anniv.emoji}
                </text>
              </g>
            ) : null,
          )}

          {days.map((d, i) => (
            <Knot key={d.day} d={d} x={pts[i][0]} y={pts[i][1]} uid={uid} animate={animated(i)} delay={rLen * (i / Math.max(1, days.length - 1)) * 0.9} />
          ))}

          {days.map((d, i) =>
            d.resonance ? (
              <g key={`r${d.day}`} className="knot-spark" style={{ animationDelay: `${(i % 7) * 0.4}s` }}>
                <circle cx={pts[i][0]} cy={pts[i][1] - 36} r="5" opacity=".35" />
                <circle cx={pts[i][0]} cy={pts[i][1] - 36} r="1.8" />
              </g>
            ) : null,
          )}

          <circle className="knot-now" cx={pts.at(-1)![0]} cy={pts.at(-1)![1]} r="3.2" />
        </svg>
      </div>
      <div className="knots-legend small muted">
        <span>
          <i className="dot me" />你
        </span>
        <span>
          <i className="dot you" />
          {bond.profile.name}
        </span>
        <span>两人都念，结就系上 · 已系 {tied} 个</span>
      </div>
      {s && <DayNote bond={bond} d={s} />}
    </div>
  );
}
