import { AnimatePresence, motion } from 'motion/react';
import { useState, type ReactNode } from 'react';
import { AVATARS, COLORS } from '../core/copy';
import { DEFAULT_SERVER } from '../platform';
import { I } from './icons';
import { Avatar, KnotMark, softSpring, spring, useApp } from './kit';
import { InviteFlow, JoinFlow } from './Pairing';

type Step = 'welcome' | 'profile' | 'choose' | 'invite' | 'join' | 'returning' | 'link' | 'restore';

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
  const { engine, toast } = useApp();
  const [step, setStep] = useState<Step>(engine.me ? 'choose' : 'welcome');
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState(AVATARS[Math.floor(Math.random() * 8)]);
  const [color, setColor] = useState(COLORS[0]);
  const [server, setServer] = useState(engine.session.server || DEFAULT_SERVER);
  const [advanced, setAdvanced] = useState(!DEFAULT_SERVER && !engine.session.server);
  const [busy, setBusy] = useState(false);
  const [rc, setRc] = useState('');

  const ensureServer = async () => {
    const url = server.trim().replace(/\/+$/, '');
    if (!/^https:\/\//.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost)/.test(url)) throw new Error('服务器地址必须是 https://');
    await engine.checkServer(url);
    await engine.setServer(url);
  };

  const createMe = async () => {
    setBusy(true);
    try {
      await ensureServer();
      await engine.createIdentity({ name: name.trim(), avatar, color });
      setStep('choose');
    } catch (e: any) {
      toast(e?.status === 0 ? '连不上服务器，请检查网络' : e?.message ?? '创建失败');
    } finally {
      setBusy(false);
    }
  };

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
                念念不忘，必有回响
              </motion.div>
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 2.3 }} className="small muted" style={{ marginTop: 22, lineHeight: 1.9 }}>
                替你记得，也替你惦记。
                <br />
                一根线，只系两个人
              </motion.div>
              <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 2.6, ...softSpring }} style={{ marginTop: 40 }} className="col gap-s">
                <button className="btn primary block" style={{ height: 54, fontSize: 16 }} onClick={() => setStep('profile')}>
                  开始
                </button>
                <button className="btn ghost block" onClick={() => setStep('returning')}>
                  我已经在别的设备上用过念念
                </button>
              </motion.div>
            </div>
          </Frame>
        )}

        {step === 'profile' && (
          <Frame key="profile" back={() => setStep('welcome')}>
            <div className="h-eyebrow">第一步</div>
            <div className="h-title">TA 该怎么称呼你？</div>
            <div className="h-sub">只有和你系上线的人看得见。</div>
            <div className="row" style={{ margin: '28px 0 18px', gap: 18 }}>
              <motion.div key={avatar + color} initial={{ scale: 0.7, rotate: -12 }} animate={{ scale: 1, rotate: 0 }} transition={spring}>
                <Avatar emoji={avatar} color={color} size={76} />
              </motion.div>
              <input className="input grow" autoFocus placeholder="名字或昵称" maxLength={16} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && void createMe()} style={{ fontSize: 18, height: 56 }} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(10, 1fr)', gap: 6 }}>
              {AVATARS.map((a) => (
                <button key={a} onClick={() => setAvatar(a)} style={{ aspectRatio: '1', borderRadius: 12, fontSize: 20, background: a === avatar ? 'var(--glass-3)' : 'transparent', border: `1px solid ${a === avatar ? 'var(--line-2)' : 'transparent'}`, transition: 'all .2s' }}>
                  {a}
                </button>
              ))}
            </div>
            <div className="row" style={{ gap: 10, margin: '16px 0 28px', justifyContent: 'center' }}>
              {COLORS.map((c) => (
                <motion.button key={c} whileTap={{ scale: 0.85 }} onClick={() => setColor(c)} aria-label={c} style={{ width: 28, height: 28, borderRadius: '50%', background: c, outline: c === color ? '2px solid var(--ink)' : 'none', outlineOffset: 3 }} />
              ))}
            </div>
            <button className="btn ghost small" onClick={() => setAdvanced(!advanced)} style={{ alignSelf: 'center', marginBottom: 8 }}>
              <I.globe width={15} /> 服务器 {advanced ? '▴' : '▾'}
            </button>
            <AnimatePresence>
              {advanced && (
                <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} style={{ overflow: 'hidden' }}>
                  <input className="input mono" value={server} placeholder="https://nian.example.com" onChange={(e) => setServer(e.target.value)} style={{ fontSize: 13, marginBottom: 6 }} />
                  <div className="small muted" style={{ marginBottom: 14 }}>
                    {DEFAULT_SERVER ? '如果你们自建了服务器，把地址填在这里。' : '你们共用的念念服务器地址。'}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
            <button className="btn primary block" style={{ height: 54 }} disabled={!name.trim() || !server.trim() || busy} onClick={() => void createMe()}>
              {busy ? '正在生成你的密钥…' : '下一步'}
            </button>
          </Frame>
        )}

        {step === 'choose' && (
          <Frame key="choose">
            <div className="h-eyebrow">第二步</div>
            <div className="h-title">把线系上</div>
            <div className="h-sub">一人生成结绳码，另一人输入。十秒就好。</div>
            <div className="col" style={{ gap: 12, marginTop: 26 }}>
              <Choice primary icon="🪢" title="我来邀请 TA" hint="生成一个 8 位结绳码，发给 TA" onClick={() => setStep('invite')} />
              <Choice icon="⌨️" title="TA 给了我结绳码" hint="输入或扫码，马上系上" onClick={() => setStep('join')} />
              <button className="btn ghost" onClick={onFinish} style={{ marginTop: 8 }}>
                稍后再说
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
            <div className="h-sub">你的钥匙只在你自己的设备里。从这里找回：</div>
            <div className="col" style={{ gap: 12, marginTop: 26 }}>
              <Choice primary icon="📱" title="从我的另一台设备关联" hint="在旧设备「我们 → 设备 → 关联新设备」获取结绳码" onClick={() => setStep('link')} />
              <Choice icon="🗝️" title="使用恢复码" hint="旧设备都不在身边时，用 20 位恢复码找回" onClick={() => setStep('restore')} />
            </div>
            <button className="btn ghost small" onClick={() => setAdvanced(!advanced)} style={{ alignSelf: 'center', marginTop: 18 }}>
              <I.globe width={15} /> 服务器 {advanced ? '▴' : '▾'}
            </button>
            {advanced && <input className="input mono" value={server} placeholder="https://nian.example.com" onChange={(e) => setServer(e.target.value)} style={{ fontSize: 13, marginTop: 8 }} />}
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
                } catch (e: any) {
                  toast(e?.status === 404 ? '没有找到这个恢复码' : e?.status === 429 ? '尝试太频繁，请稍后' : '恢复码不正确');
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
  if (!ready)
    return (
      <div style={{ textAlign: 'center' }}>
        <div className="h-title">关联我的设备</div>
        <div className="h-sub" style={{ marginBottom: 24 }}>
          钥匙会从旧设备经加密通道，直接交到这里。
        </div>
        <button
          className="btn primary block"
          onClick={() =>
            ensure()
              .then(() => setReady(true))
              .catch((e) => toast(e?.message ?? '连不上服务器'))
          }
        >
          我准备好了
        </button>
      </div>
    );
  return <JoinFlow mode="link" onDone={onDone} />;
}
