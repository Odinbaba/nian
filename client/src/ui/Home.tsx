import { AnimatePresence, motion, useAnimationControls } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { ECHOES, KNOT_THOUGHT, PRESETS, STATUSES } from '../core/copy';
import { HOLD_MAX, HOLD_NAMES, HOLD_STEPS, holdLevel, holdText } from '../core/hold';
import { daysBetween, describeMoment, inQuiet, occurrences, relTime } from '../core/schedule';
import type { Bond, Rec } from '../core/types';
import { burst, chime } from './fx';
import { I } from './icons';
import { Avatar, Empty, SheetHead, Stagger, Thread, Toggle, spring, useApp, useNow, type ThreadHandle } from './kit';
import { InviteFlow, JoinFlow } from './Pairing';
import { DailyQuestion } from './Question';
import { Seal, YueLaoInvite, YueLaoNudge, YueLaoSheet, useConsent } from './YueLao';

function greeting(h: number) {
  if (h < 5) return '夜深了';
  if (h < 11) return '早上好';
  if (h < 14) return '中午好';
  if (h < 18) return '下午好';
  return '晚上好';
}

/** Press and hold to "念" — the signature gesture. The longer the press, the deeper the 念 (一念 · 念念 · 念念不忘). */
function HoldButton({ onFire, disabled }: { onFire(ms: number): void; disabled?: boolean }) {
  const { engine, platform } = useApp();
  const [ms, setMs] = useState(0);
  const [hint, setHint] = useState(false);
  const start = useRef(0);
  const raf = useRef(0);
  const ticks = useRef(0);
  const level = useRef(0);
  const ctl = useAnimationControls();
  const plat = { haptic: (k: 'light' | 'medium' | 'heavy') => engine.settings.haptics && platform.haptic(k) };

  const release = (held: number) => {
    start.current = 0;
    setMs(0);
    cancelAnimationFrame(raf.current);
    const lv = holdLevel(held);
    if (!lv) {
      if (held < 220) setHint(true);
      return;
    }
    ctl.start({ scale: [0.86, 1.1 + lv * 0.03, 1], transition: { duration: 0.6 + lv * 0.08, ease: [0.2, 0.9, 0.25, 1.2] } });
    plat.haptic('heavy');
    onFire(held);
  };

  const tick = () => {
    const held = performance.now() - start.current;
    setMs(held);
    const t = Math.min(4, Math.floor((held / HOLD_STEPS[0]) * 4));
    if (t > ticks.current) {
      ticks.current = t;
      if (t < 4) plat.haptic('light');
    }
    const lv = holdLevel(held);
    if (lv > level.current) {
      level.current = lv;
      plat.haptic(lv === 3 ? 'heavy' : 'medium');
    }
    if (held >= HOLD_MAX) return release(held);
    raf.current = requestAnimationFrame(tick);
  };
  const down = () => {
    if (disabled) return;
    start.current = performance.now();
    ticks.current = 0;
    level.current = 0;
    setHint(false);
    raf.current = requestAnimationFrame(tick);
  };
  const up = () => {
    if (start.current) release(performance.now() - start.current);
  };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(() => setHint(false), 1800);
    return () => clearTimeout(t);
  }, [hint]);

  const lv = holdLevel(ms);
  const lap = (a: number, b: number) => Math.max(0, Math.min(1, (ms - a) / (b - a)));
  const laps = [lap(0, HOLD_STEPS[0]), lap(HOLD_STEPS[0], HOLD_STEPS[1]), lap(HOLD_STEPS[1], HOLD_STEPS[2])];
  const p = laps[0];
  const deep = laps[1] * 0.5 + laps[2] * 0.5;
  const rings = [
    { r: 64, w: 3.5, k: laps[0], o: 1 },
    { r: 73, w: 2.2, k: laps[1], o: 0.85 },
    { r: 81, w: 1.6, k: laps[2], o: 0.7 },
  ];
  return (
    <div style={{ position: 'relative', display: 'grid', placeItems: 'center' }}>
      <motion.button
        animate={ctl}
        onPointerDown={down}
        onPointerUp={up}
        onPointerLeave={up}
        onPointerCancel={up}
        onContextMenu={(e) => e.preventDefault()}
        disabled={disabled}
        aria-label="长按念 TA 一下，按得越久，念得越深"
        style={{ position: 'relative', width: 148, height: 148, borderRadius: '50%', touchAction: 'none', opacity: disabled ? 0.5 : 1 }}
      >
        <motion.div
          style={{ position: 'absolute', inset: -18, borderRadius: '50%', background: 'radial-gradient(circle, rgba(255,77,115,.38), transparent 68%)' }}
          animate={{ scale: 1 + p * 0.35 + deep * 0.3, opacity: 0.55 + p * 0.45 }}
        />
        <div className="breath" style={{ position: 'absolute', inset: -10, borderRadius: '50%', border: '1px solid rgba(255,140,150,.18)' }} />
        <svg width="180" height="180" style={{ position: 'absolute', inset: -16, transform: 'rotate(-90deg)', overflow: 'visible' }}>
          <defs>
            <linearGradient id="hold-g" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#ff4d73" />
              <stop offset="1" stopColor="#ffb36b" />
            </linearGradient>
            <linearGradient id="hold-g2" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#ff8a6b" />
              <stop offset="1" stopColor="#ffe0a8" />
            </linearGradient>
          </defs>
          <circle cx="90" cy="90" r={64} stroke="rgba(255,255,255,.08)" strokeWidth="3" fill="none" />
          {rings.map(({ r, w, k, o }, i) => {
            const C = 2 * Math.PI * r;
            return k > 0 ? (
              <circle
                key={r}
                cx="90"
                cy="90"
                r={r}
                stroke={i ? 'url(#hold-g2)' : 'url(#hold-g)'}
                strokeWidth={w}
                opacity={o}
                fill="none"
                strokeLinecap="round"
                strokeDasharray={C}
                strokeDashoffset={C * (1 - k)}
                style={i ? { filter: `drop-shadow(0 0 ${4 + i * 3}px rgba(255,190,130,.8))` } : undefined}
              />
            ) : null;
          })}
        </svg>
        <motion.div
          animate={{ scale: 1 - p * 0.08 - deep * 0.04 }}
          style={{
            position: 'absolute',
            inset: 14,
            borderRadius: '50%',
            display: 'grid',
            placeItems: 'center',
            background: 'radial-gradient(circle at 35% 25%, rgba(255,255,255,.22), rgba(255,255,255,.03) 55%), linear-gradient(150deg, #ff5d7a, #ff8a5b 60%, #ffb36b)',
            boxShadow: `0 22px ${60 + deep * 40}px -14px rgba(255,77,115,${0.9}), inset 0 1px 1px rgba(255,255,255,.5), inset 0 -10px 30px rgba(120,0,40,.35)`,
          }}
        >
          <span className="serif" style={{ fontSize: 50, color: '#fff', fontWeight: 600, textShadow: '0 2px 12px rgba(120,0,40,.4)', marginTop: -4 }}>
            念
          </span>
        </motion.div>
      </motion.button>
      <AnimatePresence mode="wait">
        {lv > 0 ? (
          <motion.div
            key={lv}
            initial={{ opacity: 0, y: 6, filter: 'blur(4px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: -4, filter: 'blur(4px)' }}
            transition={{ duration: 0.25 }}
            className="serif hold-level"
            style={{ position: 'absolute', bottom: -34, whiteSpace: 'nowrap' }}
          >
            {HOLD_NAMES[lv]}
          </motion.div>
        ) : (
          hint && (
            <motion.div key="hint" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="small" style={{ position: 'absolute', bottom: -30, color: 'var(--ink-2)', whiteSpace: 'nowrap' }}>
              长按，念 TA 一下
            </motion.div>
          )
        )}
      </AnimatePresence>
    </div>
  );
}

function PresenceSheet() {
  const { engine, sheet, toast } = useApp();
  const cur = engine.presenceOf(engine.me!.pid);
  const [quiet, setQuiet] = useState(cur?.quiet ?? { on: false, start: '23:00', end: '08:00' });
  const [text, setText] = useState('');
  const save = async (emoji: string, status: string) => {
    await engine.setPresence({ emoji, status, quiet });
    toast('状态已同步给 TA');
    sheet(null);
  };
  return (
    <div>
      <SheetHead title="此刻的我" />
      <div className="grid-2" style={{ gridTemplateColumns: 'repeat(5, 1fr)' }}>
        {STATUSES.map((s) => (
          <motion.button whileTap={{ scale: 0.92 }} key={s.status} className="card tight hover" onClick={() => save(s.emoji, s.status)} style={{ textAlign: 'center', padding: '12px 4px', background: cur?.status === s.status ? 'var(--thread-soft)' : undefined }}>
            <div style={{ fontSize: 24 }}>{s.emoji}</div>
            <div className="small" style={{ marginTop: 4 }}>
              {s.status}
            </div>
          </motion.button>
        ))}
      </div>
      <div className="row" style={{ marginTop: 14 }}>
        <input className="input grow" placeholder="自定义，例如：在开组会，五点后回你" maxLength={30} value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn" disabled={!text.trim()} onClick={() => save('💬', text.trim())}>
          设定
        </button>
      </div>
      <div className="card tight" style={{ marginTop: 16 }}>
        <div className="setting">
          <div className="ico">
            <I.moon />
          </div>
          <div className="t">
            <b>勿扰时段</b>
            <small>TA 的念会静静收着，紧急的除外</small>
          </div>
          <Toggle on={quiet.on} onChange={(on) => setQuiet({ ...quiet, on })} />
        </div>
        {quiet.on && (
          <div className="row" style={{ padding: '4px 4px 10px' }}>
            <input type="time" className="input" value={quiet.start} onChange={(e) => setQuiet({ ...quiet, start: e.target.value })} />
            <span className="muted">至</span>
            <input type="time" className="input" value={quiet.end} onChange={(e) => setQuiet({ ...quiet, end: e.target.value })} />
          </div>
        )}
      </div>
      <button className="btn block" style={{ marginTop: 14 }} onClick={() => save(cur?.emoji ?? '', cur?.status ?? '')}>
        仅保存勿扰设置
      </button>
    </div>
  );
}

const EFFECTS = [
  { v: 'hearts', e: '💗', l: '心动' },
  { v: 'sparkle', e: '✨', l: '星光' },
  { v: 'moon', e: '🌙', l: '月色' },
  { v: 'ripple', e: '💧', l: '涟漪' },
  { v: 'glow', e: '🌸', l: '花瓣' },
  { v: 'rain', e: '🌧️', l: '小雨' },
];

export function ComposeThought({ bond, onSent, initial = '', aiDraft = false }: { bond: Bond; onSent(effect: string): void; initial?: string; aiDraft?: boolean }) {
  const { engine, sheet, yl, toast } = useApp();
  const [text, setText] = useState(initial);
  const [canPolish, setCanPolish] = useState(false);
  const [orig, setOrig] = useState<string | null>(aiDraft ? '' : null);
  const [polishing, setPolishing] = useState(false);
  useEffect(() => void yl.can(bond, 'polish').then(setCanPolish), [yl, bond]);
  const polish = async () => {
    setPolishing(true);
    try {
      const out = await yl.polish(text.trim());
      if (out) {
        setOrig(text);
        setText(out);
      }
    } catch {
      toast('月老这会儿没有回音。');
    } finally {
      setPolishing(false);
    }
  };
  const [effect, setEffect] = useState('hearts');
  const [urgent, setUrgent] = useState(false);
  return (
    <div>
      <SheetHead title={`写给 ${bond.profile.name}`} />
      <textarea className="textarea" autoFocus maxLength={500} placeholder="想说的话，会落在 TA 的屏幕上" value={text} onChange={(e) => setText(e.target.value)} />
      {canPolish && (text.trim() || orig !== null) && (
        <div className="yl-polish">
          {orig !== null ? (
            <>
              <span className="small muted">寄出时会注明：经月老润色</span>
              <button className="linkish" onClick={() => { setText(orig); setOrig(null); }}>还原</button>
            </>
          ) : (
            <button className="yl-polish-btn" disabled={polishing} onClick={() => void polish()}>
              <Seal small />
              {polishing ? '斟酌中' : '文言一下'}
            </button>
          )}
        </div>
      )}
      <div className="h-eyebrow" style={{ margin: '18px 4px 10px' }}>
        送达特效
      </div>
      <div className="row wrap gap-s">
        {EFFECTS.map((f) => (
          <button key={f.v} className={`chip ${effect === f.v ? 'on' : ''}`} onClick={() => setEffect(f.v)}>
            <span className="e">{f.e}</span>
            {f.l}
          </button>
        ))}
      </div>
      <div className="setting" style={{ marginTop: 10 }}>
        <div className="ico">
          <I.bolt />
        </div>
        <div className="t">
          <b>紧急</b>
          <small>穿过 TA 的勿扰（每天最多 {engine.settings.urgentPerDay} 次）</small>
        </div>
        <Toggle on={urgent} onChange={setUrgent} />
      </div>
      <button
        className="btn primary block"
        style={{ marginTop: 14, height: 52 }}
        disabled={!text.trim()}
        onClick={async () => {
          await engine.sendThought(bond.id, text.trim(), effect, undefined, urgent, undefined, orig !== null);
          sheet(null);
          onSent(effect);
        }}
      >
        <I.send width={18} /> 寄出这一念
      </button>
    </div>
  );
}

function ThoughtRow({ r, bond, i }: { r: Rec<'thought'>; bond: Bond; i: number }) {
  const { engine } = useApp();
  const mine = r.by === engine.me!.pid;
  const reactions = engine.list('reaction').filter((x) => x.data.tid === r.id);
  const echo = reactions.find((x) => x.by !== r.by && x.data.kind === 'echo');
  const delivered = engine.receipts[r.id];
  const [open, setOpen] = useState(false);
  return (
    <Stagger i={i}>
      <div className="card tight hover" style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        <Avatar emoji={mine ? engine.me!.profile.avatar : bond.profile.avatar} color={mine ? engine.me!.profile.color : bond.profile.color} size={36} />
        <div className="grow">
          <div className="row between">
            <span className="small muted">
              {mine ? '我' : bond.profile.name} · {relTime(r.ts)}
              {r.data.urgent ? ' · ⚡' : ''}
              {r.data.ai ? ' · 经月老润色' : ''}
            </span>
            {mine && (
              <span className="small" style={{ color: echo ? 'var(--rose-2)' : delivered ? 'var(--mint)' : 'var(--ink-3)', display: 'flex', alignItems: 'center', gap: 4 }}>
                {echo ? '已回响' : delivered ? (
                  <>
                    <I.checks width={14} /> 已送达
                  </>
                ) : (
                  <>
                    <I.check width={14} /> 已寄出
                  </>
                )}
              </span>
            )}
          </div>
          <div style={{ marginTop: 2, fontSize: 15.5 }}>{r.data.text}</div>
          {echo && (
            <div className="small" style={{ marginTop: 6, color: 'var(--rose-2)' }}>
              ↳ {mine ? bond.profile.name : '我'}：{echo.data.text}
            </div>
          )}
          {!mine && !echo && (
            <div className="row wrap gap-s" style={{ marginTop: 8 }}>
              {(open ? ECHOES : ECHOES.slice(0, 3)).map((t) => (
                <button key={t} className="chip sm" onClick={() => engine.echo(r.id, t)}>
                  {t}
                </button>
              ))}
              {!open && (
                <button className="chip sm" onClick={() => setOpen(true)}>
                  …
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </Stagger>
  );
}

function NoBond() {
  const { sheet } = useApp();
  return (
    <div className="card" style={{ textAlign: 'center', padding: '34px 22px', marginTop: 30 }}>
      <div className="float" style={{ fontSize: 46 }}>
        🪢
      </div>
      <div className="h-title" style={{ fontSize: 24 }}>
        想把这根线系给谁？
      </div>
      <div className="h-sub">可以发出一个结绳码，也可以输入对方给你的码。</div>
      <div className="row" style={{ marginTop: 22, justifyContent: 'center' }}>
        <button
          className="btn primary"
          onClick={() =>
            sheet(
              <>
                <SheetHead title="邀请 TA" />
                <InviteFlow mode="bond" onDone={() => sheet(null)} />
              </>,
            )
          }
        >
          生成结绳码
        </button>
        <button
          className="btn"
          onClick={() =>
            sheet(
              <>
                <SheetHead title="输入结绳码" />
                <JoinFlow mode="bond" onDone={() => sheet(null)} />
              </>,
            )
          }
        >
          我有码
        </button>
      </div>
    </div>
  );
}

export function Home() {
  const { engine, sheet, toast, setTab } = useApp();
  const now = useNow(20000);
  const thread = useRef<ThreadHandle>(null);
  const partnerRef = useRef<HTMLDivElement>(null);
  const meRef = useRef<HTMLDivElement>(null);
  const me = engine.me!;
  const bond = engine.primary;

  useEffect(() => {
    const h = (e: Event) => {
      const a = (e as CustomEvent).detail;
      if (a.kind === 'thought' || a.kind === 'echo') {
        if (a.effect === 'resonance') {
          thread.current?.pulse(1);
          thread.current?.pulse(-1);
          const m = meRef.current?.getBoundingClientRect();
          const p = partnerRef.current?.getBoundingClientRect();
          if (m && p) setTimeout(() => burst('resonance', (m.left + p.right) / 2, m.top + m.height / 2, 1), 300);
          return;
        }
        const lv = Math.max(1, holdLevel(a.hold));
        for (let i = 0; i < lv; i++) setTimeout(() => thread.current?.pulse(-1), i * 260);
        const r = meRef.current?.getBoundingClientRect();
        if (r) setTimeout(() => burst(a.effect ?? 'hearts', r.left + r.width / 2, r.top + r.height / 2, 0.55 + lv * 0.15), 900);
      }
    };
    engine.addEventListener('alert', h);
    return () => engine.removeEventListener('alert', h);
  }, [engine]);

  const fire = async (text: string, effect: string, preset?: string, hold?: number) => {
    if (!bond) return;
    const lv = Math.max(1, holdLevel(hold));
    for (let i = 0; i < lv; i++) setTimeout(() => thread.current?.pulse(1), i * 260);
    if (engine.settings.sound) chime('send');
    const r = partnerRef.current?.getBoundingClientRect();
    setTimeout(() => r && burst(effect, r.left + r.width / 2, r.top + r.height / 2, 0.8 + lv * 0.2), 950);
    try {
      await engine.sendThought(bond.id, text, effect, preset, false, hold);
      if (engine.status !== 'online') toast('已留在本机，重新连上后寄出。');
    } catch {
      toast('这一念没能寄出，请稍后再试。');
    }
  };

  const presence = bond ? engine.presenceOf(bond.pid) : undefined;
  const pAt = bond ? engine.presenceAt(bond.pid) : undefined;
  const quiet = inQuiet(presence?.quiet, now);
  const days = bond?.since ? daysBetween(bond.since, now) + 1 : undefined;
  const thoughts = bond ? engine.list('thought', bond.id).slice(0, 12) : [];
  const streak = bond ? engine.streak(bond.id, now) : 0;
  const resonance = bond ? engine.resonances(bond.id) : 0;
  const ylOn = useConsent(bond) === 'on';
  const upcoming = engine
    .list('reminder')
    .filter((r) => !r.data.paused && (!bond || r.bond === bond.id || r.bond === null))
    .flatMap((r) => occurrences(r.data.schedule, now, 1, 36 * 3600e3).map((at) => ({ r, at })))
    .sort((a, b) => a.at - b.at)
    .slice(0, 4);

  return (
    <div className="page-inner">
      <div className="row between">
        <div>
          <div className="h-eyebrow">{greeting(new Date(now).getHours())}</div>
          <div className="h-title" style={{ fontSize: 26 }}>
            {me.profile.name}
          </div>
        </div>
        <button className="chip" onClick={() => sheet(<PresenceSheet />)}>
          {engine.presenceOf(me.pid)?.status ? (
            <>
              <span className="e">{engine.presenceOf(me.pid)!.emoji}</span>
              {engine.presenceOf(me.pid)!.status}
            </>
          ) : (
            <>
              <span className="e">💭</span>此刻的我
            </>
          )}
        </button>
      </div>

      {!bond ? (
        <NoBond />
      ) : (
        <div className="home-grid">
          <div className="home-hero">
          <div style={{ position: 'relative', marginTop: 22 }}>
            <div className="row" style={{ alignItems: 'center', gap: 0 }}>
              <div ref={meRef} style={{ textAlign: 'center', width: 86, flex: 'none' }}>
                <Avatar emoji={me.profile.avatar} color={me.profile.color} size={64} ring />
                <div className="small" style={{ marginTop: 8, color: 'var(--ink-2)' }}>
                  我
                </div>
              </div>
              <div className="grow" style={{ position: 'relative' }}>
                <Thread ref={thread} height={110} calm={quiet} />
                <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none' }}>
                  <button onClick={() => setTab('us')} style={{ pointerEvents: 'auto', textAlign: 'center', padding: '6px 14px', borderRadius: 16, background: 'rgba(8,7,12,.35)', backdropFilter: 'blur(8px)' }}>
                    {days !== undefined ? (
                      <>
                        <div className="small muted" style={{ letterSpacing: '.2em' }}>
                          {bond.relation === 'lover' ? '在一起' : '相识'}
                        </div>
                        <div className="num thread-text" style={{ fontSize: 34, lineHeight: 1.05, fontWeight: 500 }}>
                          {days}
                          <span style={{ fontSize: 14, marginLeft: 3 }}>天</span>
                        </div>
                      </>
                    ) : (
                      <div className="small muted">设置纪念日 ›</div>
                    )}
                  </button>
                </div>
              </div>
              <div ref={partnerRef} style={{ textAlign: 'center', width: 86, flex: 'none' }}>
                <Avatar emoji={bond.profile.avatar} color={bond.profile.color} size={64} ring />
                <div className="small ellipsis" style={{ marginTop: 8, color: 'var(--ink-2)' }}>
                  {bond.profile.name}
                </div>
              </div>
            </div>
            <div style={{ textAlign: 'center', marginTop: 4, minHeight: 22 }}>
              {(presence?.status || quiet) && (
                <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="small" style={{ color: 'var(--ink-3)' }}>
                  {quiet ? '🌙 TA 在勿扰时段 · 非紧急的念会静静等 TA' : `${presence!.emoji} TA ${presence!.status}${pAt ? ' · ' + relTime(pAt, now) : ''}`}
                </motion.span>
              )}
            </div>
            {(streak > 0 || resonance > 0 || ylOn) && (
              <div className="row" style={{ justifyContent: 'center', gap: 8, marginTop: 10 }}>
                {streak > 0 && (
                  <span className="streak" title="两个人每天都念过对方，红线就连着">
                    🔥 红线连着 <b className="thread-text">{streak}</b> 天
                  </span>
                )}
                {resonance > 0 && (
                  <span className="streak" title="三十秒内，你们同时念了彼此">
                    🪢 灵犀 <b className="thread-text">{resonance}</b> 次
                  </span>
                )}
                {ylOn && (
                  <button className="streak yl-mark" title="月老在场" onClick={() => sheet(<YueLaoSheet />)}>
                    <Seal small /> 月老
                  </button>
                )}
              </div>
            )}
          </div>

          <div style={{ display: 'grid', placeItems: 'center', margin: '26px 0 34px' }}>
            <HoldButton onFire={(ms) => fire(holdText(ms), KNOT_THOUGHT.effect, KNOT_THOUGHT.id, ms)} />
          </div>

          <div style={{ display: 'flex', gap: 8, overflowX: 'auto', padding: '2px 2px 6px', margin: '0 -22px', paddingLeft: 22, paddingRight: 22, scrollbarWidth: 'none' }}>
            {PRESETS.map((p, i) => (
              <motion.button key={p.id} className="chip" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: 0.03 * i }} whileTap={{ scale: 0.9 }} onClick={() => fire(p.text, p.effect, p.id)}>
                <span className="e">{p.emoji}</span>
                {p.text}
              </motion.button>
            ))}
            <button className="chip" onClick={() => sheet(<ComposeThought bond={bond} onSent={(eff) => {
              thread.current?.pulse(1);
              const r = partnerRef.current?.getBoundingClientRect();
              setTimeout(() => r && burst(eff, r.left + r.width / 2, r.top + r.height / 2), 950);
            }} />)}>
              <I.edit width={15} /> 写一句
            </button>
          </div>

          </div>
          <div className="home-side">
          <YueLaoInvite bond={bond} />
          <YueLaoNudge bond={bond} onWrite={(line) => sheet(<ComposeThought bond={bond} initial={line} aiDraft onSent={() => thread.current?.pulse(1)} />)} />
          <div className="section q-section">
            <DailyQuestion bond={bond} now={now} />
          </div>

          {upcoming.length > 0 && (
            <div className="section">
              <div className="section-h">
                <h3>接下来</h3>
                <button className="more" onClick={() => setTab('remind')}>
                  全部嘱托 ›
                </button>
              </div>
              <div className="list">
                {upcoming.map(({ r, at }, i) => (
                  <Stagger key={r.id + at} i={i}>
                    <div className="card tight row">
                      <div className="emoji-tile">{r.data.emoji}</div>
                      <div className="grow">
                        <div style={{ fontWeight: 500 }}>{r.data.title}</div>
                        <div className="small muted">
                          {describeMoment(at, now)} · {r.data.targets.length > 1 ? '我们一起' : r.data.targets[0] === me.pid ? '给自己' : `给 ${bond.profile.name}`}
                        </div>
                      </div>
                    </div>
                  </Stagger>
                ))}
              </div>
            </div>
          )}

          <div className="section">
            <div className="section-h">
              <h3>最近的念</h3>
              <button className="more" onClick={() => setTab('moments')}>
                时光 ›
              </button>
            </div>
            {thoughts.length ? (
              <div className="list">
                {thoughts.map((r, i) => (
                  <ThoughtRow key={r.id} r={r} bond={bond} i={i} />
                ))}
              </div>
            ) : (
              <Empty emoji="💌" title="从第一句开始" hint="按住「念」，或挑一句发给对方。" />
            )}
          </div>
          </div>
        </div>
      )}
    </div>
  );
}
