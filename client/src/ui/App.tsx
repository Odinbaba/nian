import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import type { Engine } from '../core/engine';
import { KNOT_THOUGHT, PRESETS } from '../core/copy';
import { cleanHold, holdBuzz, holdText } from '../core/hold';
import type { Alert } from '../core/types';
import type { AiVault } from '../core/yuelao';
import { YueLao, sealedVault } from '../core/yuelao-run';
import type { IslandAction, Platform } from '../platform';
import { buildDockState } from './dockState';
import { burst, chime, mountFx } from './fx';
import { ComposeThought, Home } from './Home';
import { I } from './icons';
import { IslandStage } from './Island';
import { AppCtx, KnotMark, SheetHead, SheetHost, spring, useToasts, type Ctx } from './kit';
import { Moments } from './Moments';
import { Onboarding } from './Onboarding';
import { Tied } from './Pairing';
import { Reminders } from './Reminders';
import { UpdateNotice, UpdatesSheet, useReleaseUpdates } from './Updates';
import { Us } from './Us';

/** Screenshot/preview builds keep every alert inside the window. */
const DEMO = import.meta.env.VITE_DEMO === '1' && new URLSearchParams(location.search).has('demo');

const TABS = [
  { id: 'home', label: '念', icon: I.knot },
  { id: 'remind', label: '嘱托', icon: I.bell },
  { id: 'moments', label: '时光', icon: I.moments },
  { id: 'us', label: '我们', icon: I.us },
] as const;

export function Backdrop() {
  const fx = useRef<HTMLCanvasElement>(null);
  useEffect(() => mountFx(fx.current!), []);
  return (
    <>
      <div className="aurora">
        <i />
        <i />
        <i />
      </div>
      <div className="grain" />
      <canvas ref={fx} className="fx-layer" />
    </>
  );
}

function useTheme(theme: string) {
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: light)');
    const apply = () => (document.documentElement.dataset.theme = theme === 'auto' ? (mq.matches ? 'day' : 'night') : theme);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
}

function Revoked({ engine }: { engine: Engine }) {
  return (
    <div style={{ position: 'relative', zIndex: 2, height: '100%', display: 'grid', placeItems: 'center', padding: 30, textAlign: 'center' }}>
      <div>
        <KnotMark size={90} tied={false} />
        <div className="h-title">这台设备已被移出</div>
        <div className="h-sub" style={{ maxWidth: 360, margin: '0 auto' }}>
          你在另一台设备上移除了它，或者用恢复码在新设备上找回了身份。本机的密钥已不再有效。
        </div>
        <button
          className="btn primary"
          style={{ marginTop: 26 }}
          onClick={async () => {
            await engine.wipe();
            location.reload();
          }}
        >
          清除本机数据
        </button>
      </div>
    </div>
  );
}

export function App({ engine, platform }: { engine: Engine; platform: Platform }) {
  const [, force] = useReducer((x: number) => x + 1, 0);
  const [tab, setTab] = useState(() => new URLSearchParams(location.search).get('tab') ?? 'home');
  const [sheetNode, setSheet] = useState<ReactNode | null>(null);
  const [queue, setQueue] = useState<Alert[]>([]);
  const [onboarding, setOnboarding] = useState(!engine.me);
  const [unseen, setUnseen] = useState(0);
  const [unread, setUnread] = useState(0);
  const { toast, view: toasts } = useToasts();
  const updates = useReleaseUpdates(platform);
  const yl = useMemo(() => {
    const demo = DEMO ? (engine as unknown as { demoVault?: AiVault }).demoVault : undefined;
    const refuse = () => Promise.reject(new Error('unavailable'));
    return new YueLao(engine, demo ?? platform.ai?.vault ?? sealedVault(engine, platform.ai?.http ?? refuse, platform.ai?.page ?? refuse));
  }, [engine, platform]);
  // 诗囊: at most once a day, and only where both people allowed 月老 to go online.
  useEffect(() => {
    if (DEMO) return;
    const run = () => {
      const b = engine.primary;
      if (b && engine.status === 'online') void yl.collect(b).catch(() => undefined);
    };
    const first = setTimeout(run, 30e3);
    const again = setInterval(run, 3 * 3600e3);
    return () => {
      clearTimeout(first);
      clearInterval(again);
    };
  }, [engine, yl]);
  const checkUpdates = updates.check;
  const sheetRef = useRef<ReactNode | null>(null);
  const tabRef = useRef(tab);
  sheetRef.current = sheetNode;
  tabRef.current = tab;
  useTheme(engine.settings.theme);

  useEffect(() => {
    const h = () => force();
    engine.addEventListener('change', h);
    return () => engine.removeEventListener('change', h);
  }, [engine]);

  const onAction = useCallback(
    async (x: IslandAction) => {
      try {
        if (x.action === 'ack' || x.action === 'snooze' || x.action === 'done') {
          if (!x.rid || !x.occ || !await engine.reminderAction(x.rid, x.occ, x.action)) throw new Error('Reminder unavailable');
          if (x.action === 'snooze') toast('10 分钟后再提醒你');
        } else if (x.action === 'echo') {
          if (!x.tid || !await engine.echo(x.tid, x.text ?? '❤️')) throw new Error('Thought unavailable');
        } else if (x.action === 'open') {
          setTab(x.rid ? 'remind' : 'home');
        }
      } catch {
        toast('没能保存这次操作，请重试。');
        return false;
      }
      setQueue((q) => q.filter((a) => a.key !== x.key));
      return true;
    },
    [engine], // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    const h = async (e: Event) => {
      const a = (e as CustomEvent<Alert>).detail;
      if ((a.kind === 'thought' || a.kind === 'echo') && !document.hasFocus()) setUnread((n) => n + 1);
      if (a.silent) {
        setUnseen((n) => n + 1);
        return;
      }
      if (engine.settings.sound) chime(a.kind === 'reminder' ? 'reminder' : 'thought');
      if (engine.settings.haptics) {
        if (a.hold && platform.vibrate) platform.vibrate(holdBuzz(a.hold));
        else platform.haptic(a.kind === 'reminder' ? 'heavy' : 'medium');
      }
      if (!DEMO && (await platform.external(a).catch(() => false))) return;
      setQueue((q) => q.some(x => x.key === a.key) ? q : [...q.slice(0, 1), ...q.slice(1).slice(-6), a]);
    };
    engine.addEventListener('alert', h);
    const offAction = platform.onAction(onAction);
    const offCommand = platform.onCommand((cmd) => {
      if (cmd.type === 'tab' && cmd.arg) setTab(cmd.arg);
      if (cmd.type === 'updates') {
        setSheet(<UpdatesSheet />);
        void checkUpdates();
      }
      if (cmd.type === 'mute') {
        const min = Number(cmd.arg ?? 60);
        void engine.updateSettings({ mutedUntil: min > 0 ? Date.now() + min * 60e3 : 0 });
        toast(min > 0 ? `勿扰 ${min} 分钟。消息照常收取。` : '已结束勿扰');
      }
      if (cmd.type === 'quick' && engine.primary) {
        const p = cmd.arg === 'knot' ? KNOT_THOUGHT : PRESETS.find((x) => x.id === cmd.arg);
        const bond = engine.primary;
        const hold = p === KNOT_THOUGHT ? cleanHold(cmd.hold) : undefined;
        const text = hold ? holdText(hold) : p?.text;
        void engine.sendThought(bond.id, text, p?.effect, p?.id, false, hold).then(() => {
          if (engine.settings.sound) chime('send');
          if (cmd.from !== 'dock') {
            toast(engine.status === 'online' ? `已念给 ${bond.profile.name}` : '已存好，重新连上后寄出');
            void platform.external({ key: `sent:${Date.now()}`, kind: 'system', title: engine.status === 'online' ? '已寄出' : '等待寄出', body: `${text ?? '念了你一下'} → ${bond.profile.name}`, emoji: p?.emoji ?? '🪢', effect: p?.effect ?? 'knot', at: Date.now() }).catch(() => undefined);
          }
        }).catch(() => {
          toast('没能保存这一念。请重试。');
          if (cmd.from === 'dock') void platform.external({ key: `fail:${Date.now()}`, kind: 'system', title: '没能保存这一念', body: '请打开念念重试。', emoji: '🪢', effect: 'glow', at: Date.now() }).catch(() => undefined);
        });
      }
      if (cmd.type === 'compose') {
        setTab('home');
        if (engine.primary) setSheet(<ComposeThought bond={engine.primary} onSent={(eff) => burst(eff, innerWidth / 2, innerHeight / 3)} />);
      }
      if (cmd.type === 'back') {
        if (sheetRef.current) setSheet(null);
        else if (tabRef.current !== 'home') setTab('home');
        else platform.minimize?.();
      }
    });
    return () => {
      engine.removeEventListener('alert', h);
      offAction?.();
      offCommand?.();
    };
  }, [engine, platform, onAction, checkUpdates]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (onboarding || !engine.me) return;
    engine.start();
    engine.syncNative();
    const poke = () => engine.poke();
    const vis = () => {
      if (document.visibilityState === 'visible') {
        engine.poke();
        void engine.tick();
        engine.syncNative();
      }
    };
    addEventListener('online', poke);
    document.addEventListener('visibilitychange', vis);
    return () => {
      removeEventListener('online', poke);
      document.removeEventListener('visibilitychange', vis);
    };
  }, [engine, onboarding]);

  const finishSetup = () => {
    setOnboarding(false);
    if (platform.kind === 'android') void platform.enableNotifications?.();
  };

  useEffect(() => {
    if (tab === 'moments') setUnseen(0);
  }, [tab]);

  // Unread moments (shown on the taskbar and the corner companion) clear when the window comes to the front.
  useEffect(() => {
    const clear = () => setUnread(0);
    addEventListener('focus', clear);
    return () => removeEventListener('focus', clear);
  }, []);
  useEffect(() => platform.setBadge(unread), [platform, unread]);
  useEffect(() => platform.setIsland?.(engine.settings.islandEnabled !== false), [platform, engine.settings.islandEnabled]);

  // Keep the corner companion's snapshot fresh (cheap: only sent when it changes).
  const lastDock = useRef('');
  const [minute, setMinute] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setMinute((m) => m + 1), 30e3);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!platform.dock || engine.revoked) return;
    const s = buildDockState(engine, unread);
    const key = JSON.stringify(s);
    if (key !== lastDock.current) {
      lastDock.current = key;
      platform.dock.push(s);
    }
  });
  void minute;

  useEffect(() => {
    if (import.meta.env.VITE_DEMO === '1' && new URLSearchParams(location.search).get('sheet') === 'tied' && engine.primary)
      setSheet(<Tied bond={engine.primary} onDone={() => setSheet(null)} />);
  }, [engine]);

  const ctx: Ctx = { engine, toast, sheet: setSheet, tab, setTab, platform, updates, yl };

  let body: ReactNode;
  if (engine.revoked) body = <Revoked engine={engine} />;
  else if (onboarding || !engine.me) body = <Onboarding onFinish={finishSetup} />;
  else {
    const Page = { home: Home, remind: Reminders, moments: Moments, us: Us }[tab] ?? Home;
    body = (
      <div className="shell">
        <aside className="side">
          <div className="brand">
            <KnotMark size={38} />
            <div>
              <b>念念</b>
              <small>Nian</small>
            </div>
          </div>
          {TABS.map((t) => (
            <button key={t.id} className={`nav-item ${tab === t.id ? 'on' : ''}`} onClick={() => setTab(t.id)}>
              {tab === t.id && <motion.i layoutId="nav-pill" className="pill" transition={spring} />}
              <t.icon />
              {t.label}
              {t.id === 'moments' && unseen > 0 && <i className="badge" />}
            </button>
          ))}
          <div className="grow" />
          <div className="conn">
            <i className={`dot ${engine.status}`} />
            {engine.status === 'online' ? '端到端加密 · 已连接' : engine.status === 'connecting' ? '正在连接…' : `离线${engine.pendingCount ? ` · ${engine.pendingCount} 条待寄出` : ''}`}
          </div>
        </aside>
        <main className="main">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={tab} className="page" initial={{ opacity: 0, y: 14, filter: 'blur(4px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} exit={{ opacity: 0, y: -10, filter: 'blur(4px)' }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>
              <Page />
            </motion.div>
          </AnimatePresence>
        </main>
        <nav className="tabbar" aria-label="主导航">
          {TABS.map((t) => (
            <button key={t.id} className={`tab ${tab === t.id ? 'on' : ''}`} onClick={() => {
              setTab(t.id);
              platform.haptic('light');
            }}>
              {tab === t.id && <motion.i layoutId="tab-pill" className="pill" transition={spring} />}
              <t.icon />
              <span>{t.label}</span>
              {t.id === 'moments' && unseen > 0 && <i className="badge" />}
            </button>
          ))}
        </nav>
      </div>
    );
  }

  return (
    <AppCtx.Provider value={ctx}>
      <Backdrop />
      {platform.kind === 'electron' && <div className="titlebar" />}
      {body}
      <IslandStage queue={queue} onAction={onAction} onPop={(k) => setQueue((q) => q.filter((a) => a.key !== k))} />
      {!sheetNode && <UpdateNotice onOpen={() => setSheet(<UpdatesSheet />)} />}
      <SheetHost node={sheetNode} onClose={() => setSheet(null)} />
      {toasts}
    </AppCtx.Provider>
  );
}

export { SheetHead };
