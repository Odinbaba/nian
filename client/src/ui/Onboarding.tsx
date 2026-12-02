import { AnimatePresence, motion } from 'motion/react';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError } from '../core/api';
import { AVATARS, COLORS } from '../core/copy';
import { DEFAULT_SERVER } from '../platform';
import { I } from './icons';
import { Avatar, KnotMark, softSpring, spring, useApp } from './kit';
import { InviteFlow, JoinFlow } from './Pairing';

type Step = 'welcome' | 'profile' | 'choose' | 'invite' | 'join' | 'returning' | 'link' | 'restore';
type Field = 'nickname' | 'relay';

class SetupError extends Error {
  constructor(public field: Field, message: string) {
    super(message);
  }
}

function relayAddress(value: string, allowLoopback: boolean) {
  if (!value.trim()) throw new SetupError('relay', '请输入你们共用的服务器地址。');
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new SetupError('relay', '请输入完整的服务器地址，例如 https://nian.example.com。');
  }
  if (url.protocol !== 'https:' && !(allowLoopback && url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname))) {
    throw new SetupError('relay', '服务器地址须以 https:// 开头。');
  }
  if (url.username || url.password || url.search || url.hash) throw new SetupError('relay', '请填写不含账号、参数或片段的服务器地址。');
  return url.href.replace(/\/+$/, '');
}

const page = {
  initial: { opacity: 0, x: 40, filter: 'blur(6px)' },
  animate: { opacity: 1, x: 0, filter: 'blur(0px)' },
  exit: { opacity: 0, x: -40, filter: 'blur(6px)' },
  transition: softSpring,
};

function Frame({ children, back, wide }: { children: ReactNode; back?: () => void; wide?: boolean }) {
  return (
    <motion.div {...page} style={{ position: 'absolute', inset: 0, overflowY: 'auto', padding: 'calc(var(--titlebar) + var(--safe-top) + 24px) 24px calc(var(--safe-bottom) + 28px)' }}>
      <div style={{ maxWidth: wide ? 520 : 440, margin: '0 auto', minHeight: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
        {back && (
          <button className="icon-btn" onClick={back} style={{ marginBottom: 18 }} aria-label="返回">
            <I.back />
          </button>
        )}
        {children}
      </div>
    </motion.div>
  );
}

function Choice({ icon, title, hint, onClick, primary }: { icon: ReactNode; title: string; hint: string; onClick(): void; primary?: boolean }) {
  return (
    <motion.button whileHover={{ y: -2 }} whileTap={{ scale: 0.98 }} transition={spring} onClick={onClick} className="card hover" style={{ display: 'flex', alignItems: 'center', gap: 16, textAlign: 'left', width: '100%', background: primary ? 'var(--thread-soft)' : undefined, borderColor: primary ? 'rgba(255,120,120,.35)' : undefined }}>
      <div className="emoji-tile" style={{ fontSize: 24 }}>
        {icon}
      </div>
      <div className="grow">
        <div style={{ fontWeight: 600, fontSize: 16 }}>{title}</div>
        <div className="small muted">{hint}</div>
      </div>
      <I.chevron width={18} style={{ color: 'var(--ink-3)' }} />
    </motion.button>
  );
}

export function Onboarding({ onFinish }: { onFinish(): void }) {
  const { engine, platform, toast } = useApp();
  const [step, setStep] = useState<Step>(engine.me ? 'choose' : 'welcome');
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState(AVATARS[Math.floor(Math.random() * 8)]);
  const [color, setColor] = useState(COLORS[0]);
  const [server, setServer] = useState(engine.session.server || DEFAULT_SERVER);
  const [advanced, setAdvanced] = useState(!DEFAULT_SERVER && !engine.session.server);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [issue, setIssue] = useState<SetupError>();
  const [rc, setRc] = useState('');
  const required = !DEFAULT_SERVER && !engine.session.server;

  const ensureServer = async (address = server) => {
    const url = relayAddress(address, platform.kind === 'electron' || platform.kind === 'web');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      await engine.checkServer(url, controller.signal);
    } catch (e) {
      const incompatible = e instanceof ApiError && (e.code === 'incompatible_relay' || e.status === 404);
      throw new SetupError('relay', incompatible ? '这个地址没有提供兼容的念念服务。请核对后重试。' : '暂时连不上服务器，请检查网络或核对地址。');
    } finally {
      clearTimeout(timer);
    }
    await engine.setServer(url);
  };

  const createMe = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current) return;
    const form = new FormData(event.currentTarget);
    const nickname = String(form.get('nickname') ?? '').trim();
    const address = String(form.get('relay') ?? server);
    setName(nickname);
    setServer(address);
    setIssue(undefined);
    if (!nickname) {
      setIssue(new SetupError('nickname', '先填一个名字或昵称。'));
      return;
    }
    submitting.current = true;
    setBusy(true);
    try {
      await ensureServer(address);
      await engine.createIdentity({ name: nickname, avatar, color });
      setStep('choose');
    } catch (e) {
      if (e instanceof SetupError) {
        setIssue(e);
        if (e.field === 'relay') setAdvanced(true);
      } else if (engine.me) {
        // Registration can be retried with the same locally saved identity after a network failure.
        toast('昵称已保存。网络恢复后，可以继续配对。');
        onFinish();
      } else {
        toast('这台设备没能保存资料，请重试。');
      }
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const relayField = (
    <>
      {!required && (
        <button type="button" className="btn ghost small" aria-expanded={advanced} aria-controls="setup-relay" onClick={() => setAdvanced(!advanced)} style={{ alignSelf: 'center', marginBottom: 8 }}>
          <I.globe width={15} /> {advanced ? '服务器设置' : server === DEFAULT_SERVER ? '使用默认服务器' : '已选服务器'} {advanced ? '▴' : '▾'}
        </button>
      )}
      <AnimatePresence>
        {(required || advanced) && (
          <motion.div id="setup-relay" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} style={{ overflow: 'hidden' }}>
            <label className="small muted" htmlFor="setup-relay-url">服务器地址</label>
            <input id="setup-relay-url" name="relay" className="input mono" type="url" inputMode="url" autoCapitalize="none" spellCheck={false} value={server} placeholder="https://nian.example.com" onChange={(e) => { setServer(e.target.value); setIssue(undefined); }} disabled={busy} aria-invalid={issue?.field === 'relay'} aria-describedby={issue?.field === 'relay' ? 'setup-relay-hint setup-error' : 'setup-relay-hint'} style={{ fontSize: 13, margin: '6px 0' }} />
            <p id="setup-relay-hint" className="small muted" style={{ margin: '0 0 14px' }}>
              {DEFAULT_SERVER ? '使用自建服务时，可在这里换成自己的地址。' : '通用版不预填地址。请填你和对方使用的同一个服务器。'}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );

  return (
    <div style={{ position: 'relative', height: '100%', zIndex: 2 }}>
      <AnimatePresence mode="wait">
        {step === 'welcome' && (
          <Frame key="welcome">
            <div style={{ textAlign: 'center' }}>
              <motion.div initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ ...softSpring, delay: 0.1 }} style={{ display: 'inline-block' }}>
                <KnotMark size={148} draw />
              </motion.div>
              <motion.h1 initial={{ opacity: 0, y: 12, letterSpacing: '0.6em' }} animate={{ opacity: 1, y: 0, letterSpacing: '0.28em' }} transition={{ delay: 1.2, duration: 1.2, ease: [0.22, 1, 0.36, 1] }} className="serif" style={{ fontSize: 46, fontWeight: 560, margin: '10px 0 0', paddingLeft: '0.28em' }}>
                念念
              </motion.h1>
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.8, duration: 1 }} className="serif shimmer-text" style={{ fontSize: 17, letterSpacing: '0.32em', marginTop: 10 }}>
                想起你，就捎一句
              </motion.div>
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 2.3 }} className="small muted" style={{ marginTop: 22, lineHeight: 1.9 }}>
                出门带伞。到了说一声。
                <br />
                平常没说出口的话，也可以寄给一个人。
              </motion.div>
              <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 2.6, ...softSpring }} style={{ marginTop: 40 }} className="col gap-s">
                <button className="btn primary block" style={{ height: 54, fontSize: 16 }} onClick={() => setStep('profile')}>
                  第一次用念念
                </button>
                <button className="btn ghost block" onClick={() => setStep('returning')}>
                  关联设备或找回身份
                </button>
              </motion.div>
            </div>
          </Frame>
        )}

        {step === 'profile' && (
          <Frame key="profile" back={busy ? undefined : () => { setIssue(undefined); setStep('welcome'); }}>
            <div className="h-eyebrow">第一步</div>
            <label className="h-title" htmlFor="setup-nickname">对方怎么称呼你？</label>
            <div className="h-sub">名字和头像只给你配对的人看。</div>
            <form className="col" noValidate onSubmit={createMe} aria-busy={busy}>
            <div className="row" style={{ margin: '28px 0 18px', gap: 18 }}>
              <motion.div key={avatar + color} initial={{ scale: 0.7, rotate: -12 }} animate={{ scale: 1, rotate: 0 }} transition={spring}>
                <Avatar emoji={avatar} color={color} size={76} />
              </motion.div>
              <input id="setup-nickname" name="nickname" className="input grow" placeholder="名字或昵称" autoComplete="nickname" maxLength={16} defaultValue={name} readOnly={busy} aria-invalid={issue?.field === 'nickname'} aria-describedby={issue?.field === 'nickname' ? 'setup-error' : undefined} onBlur={(e) => setName(e.target.value)} onInput={() => issue?.field === 'nickname' && setIssue(undefined)} style={{ fontSize: 18, height: 56 }} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(10, 1fr)', gap: 6 }}>
              {AVATARS.map((a) => (
                <button type="button" key={a} aria-pressed={a === avatar} onClick={() => setAvatar(a)} style={{ aspectRatio: '1', borderRadius: 12, fontSize: 20, background: a === avatar ? 'var(--glass-3)' : 'transparent', border: `1px solid ${a === avatar ? 'var(--line-2)' : 'transparent'}`, transition: 'all .2s' }}>
                  {a}
                </button>
              ))}
            </div>
            <div className="row" style={{ gap: 10, margin: '16px 0 28px', justifyContent: 'center' }}>
              {COLORS.map((c) => (
                <motion.button type="button" key={c} whileTap={{ scale: 0.85 }} onClick={() => setColor(c)} aria-label={c} aria-pressed={c === color} style={{ width: 28, height: 28, borderRadius: '50%', background: c, outline: c === color ? '2px solid var(--ink)' : 'none', outlineOffset: 3 }} />
              ))}
            </div>
            {relayField}
            {issue && <p className="setup-error small" id="setup-error" role="alert">{issue.message}</p>}
            <button className="btn primary block" type="submit" style={{ height: 54 }} disabled={busy}>
              {busy ? '正在连接…' : '保存并继续'}
            </button>
            </form>
          </Frame>
        )}

        {step === 'choose' && (
          <Frame key="choose">
            <div className="h-eyebrow">第二步</div>
            <div className="h-title">把线系上</div>
            <div className="h-sub">一个人出码，另一个人输入或扫描。也可以先自己用。</div>
            <div className="col" style={{ gap: 12, marginTop: 26 }}>
              <Choice primary icon="🪢" title="我来邀请 TA" hint="生成一个 8 位结绳码，发给 TA" onClick={() => setStep('invite')} />
              <Choice icon="⌨️" title="TA 给了我结绳码" hint="输入或扫码，马上系上" onClick={() => setStep('join')} />
              <button className="btn ghost" onClick={onFinish} style={{ marginTop: 8 }}>
                先自己用
              </button>
            </div>
          </Frame>
        )}

        {step === 'invite' && (
          <Frame key="invite" back={() => setStep('choose')} wide>
            <InviteFlow mode="bond" onDone={onFinish} />
          </Frame>
        )}
        {step === 'join' && (
          <Frame key="join" back={() => setStep('choose')} wide>
            <JoinFlow mode="bond" onDone={onFinish} />
          </Frame>
        )}

        {step === 'returning' && (
          <Frame key="returning" back={() => setStep('welcome')}>
            <div className="h-title">欢迎回来</div>
            <div className="h-sub">有旧设备就用它关联；旧设备不在了，可以用恢复码。</div>
            <div className="col" style={{ marginTop: 16 }}>{relayField}</div>
            <div className="col" style={{ gap: 12, marginTop: 26 }}>
              <Choice primary icon="📱" title="从我的另一台设备关联" hint="在旧设备打开「我们 → 我的设备」，获取关联码" onClick={() => setStep('link')} />
              <Choice icon="🗝️" title="使用恢复码" hint="旧设备都不在身边时，用 20 位恢复码找回" onClick={() => setStep('restore')} />
            </div>
          </Frame>
        )}
        {step === 'link' && (
          <Frame key="link" back={() => setStep('returning')} wide>
            <LinkWrap ensure={ensureServer} onDone={onFinish} />
          </Frame>
        )}
        {step === 'restore' && (
          <Frame key="restore" back={() => setStep('returning')}>
            <div className="h-title">用恢复码找回</div>
            <div className="h-sub">找回后，此前的其他设备会被安全地移出。</div>
            <input className="input mono" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" value={rc} onChange={(e) => setRc(e.target.value.toUpperCase())} style={{ marginTop: 24, fontSize: 17, letterSpacing: '0.12em', textAlign: 'center', height: 56 }} />
            <button
              className="btn primary block"
              style={{ marginTop: 18, height: 54 }}
              disabled={rc.replace(/[^A-Z0-9]/g, '').length !== 20 || busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await ensureServer();
                  await engine.restore(rc);
                  toast('找回成功');
                  onFinish();
                } catch (e) {
                  toast(e instanceof SetupError ? e.message : e instanceof ApiError && e.status === 429 ? '尝试太频繁，请稍后再试。' : e instanceof ApiError && e.status === 0 ? '网络断开了，请重试。' : '没有用这个恢复码找回身份，请核对恢复码和服务器。');
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? '正在解密…' : '找回'}
            </button>
          </Frame>
        )}
      </AnimatePresence>
    </div>
  );
}

function LinkWrap({ ensure, onDone }: { ensure(): Promise<void>; onDone(): void }) {
  const { toast } = useApp();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!ready)
    return (
      <div style={{ textAlign: 'center' }}>
        <div className="h-title">关联我的设备</div>
        <div className="h-sub" style={{ marginBottom: 24 }}>
          在旧设备打开「我们 → 我的设备 → 关联新设备」，取得关联码。
        </div>
        <button
          className="btn primary block"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await ensure();
              setReady(true);
            } catch (e) {
              toast(e instanceof SetupError ? e.message : '没能连接，请返回检查服务器。');
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? '正在连接…' : '输入关联码'}
        </button>
      </div>
    );
  return <JoinFlow mode="link" onDone={onDone} />;
}
