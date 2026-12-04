import { AnimatePresence, motion } from 'motion/react';
import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';
import { RELATION_LABEL } from '../core/copy';
import { PairError, formatCode } from '../core/pairing';
import type { Bond, Relation } from '../core/types';
import { burst } from './fx';
import { I } from './icons';
import { Avatar, KnotMark, Seg, copyText, spring, useApp } from './kit';
import { SafetyCode, SasVerse, useCorpus, usesVerse } from './Verse';

const ERR: Record<string, string> = {
  mismatch: '结绳码没有对上。请让对方重新生成一个，再试一次。',
  expired: '结绳码已过期（10 分钟），请重新生成。',
  not_found: '找不到这个结绳码，可能已被使用或过期。',
  peer: '对方取消了或输入了错误的码。',
  protocol: '对方的版本不兼容，或结绳码类型不对。',
  cancelled: '已取消',
};

export function pairErrorText(e: unknown) {
  if (e instanceof PairError) return ERR[e.reason] ?? '配对失败';
  const s = (e as any)?.status;
  if (s === 0) return '连不上服务器，请检查网络';
  if (s === 429) return '尝试太频繁了，稍等一分钟';
  return '没能完成连接。请确认两台设备使用同一个服务器，再重新生成结绳码。';
}

export const qrPayload = (code: string, server: string) => `nian://pair/${code}?s=${encodeURIComponent(server)}`;

export function parseQr(s: string): { code: string; server?: string } | null {
  const m = s.match(/^nian:\/\/pair\/(\d{8})(?:\?s=(.+))?$/);
  if (m) {
    try {
      return { code: m[1], server: m[2] ? decodeURIComponent(m[2]) : undefined };
    } catch {
      return null;
    }
  }
  const d = s.replace(/\D/g, '');
  return d.length === 8 ? { code: d } : null;
}

function CodeCells({ code }: { code: string }) {
  return (
    <div className="row" style={{ justifyContent: 'center', gap: 6 }}>
      {code.split('').map((c, i) => (
        <motion.div
          key={i}
          initial={{ opacity: 0, y: 12, rotateX: -60 }}
          animate={{ opacity: 1, y: 0, rotateX: 0 }}
          transition={{ ...spring, delay: i * 0.05 }}
          className="num"
          style={{
            width: 38,
            height: 52,
            borderRadius: 13,
            display: 'grid',
            placeItems: 'center',
            fontSize: 28,
            fontWeight: 500,
            background: 'var(--glass-2)',
            border: '1px solid var(--line-2)',
            marginRight: i === 3 ? 12 : 0,
          }}
        >
          {c}
        </motion.div>
      ))}
    </div>
  );
}

function Countdown({ until }: { until: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.round((until - now) / 1000));
  return (
    <span className="num">
      {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}
    </span>
  );
}

export function SasRow({ sas }: { sas: string[] }) {
  return (
    <div className="row" style={{ justifyContent: 'center', gap: 10 }}>
      {sas.map((e, i) => (
        <motion.div key={i} initial={{ scale: 0, rotate: -30 }} animate={{ scale: 1, rotate: 0 }} transition={{ ...spring, delay: 0.1 + i * 0.08 }} style={{ fontSize: 30, width: 54, height: 54, display: 'grid', placeItems: 'center', borderRadius: 18, background: 'var(--glass-2)', border: '1px solid var(--line)' }}>
          {e}
        </motion.div>
      ))}
    </div>
  );
}

export function SafetyGrid({ chars, size = 30 }: { chars: string[]; size?: number }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, maxWidth: size * 4 + 60, margin: '0 auto' }}>
      {chars.map((c, i) => (
        <motion.div
          key={i}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05 * i }}
          className="serif"
          style={{ fontSize: size, textAlign: 'center', padding: '6px 0', borderRadius: 12, background: 'var(--glass)', border: '1px solid var(--line)' }}
        >
          {c}
        </motion.div>
      ))}
    </div>
  );
}

/** Tying animation shown when a bond is formed. */
export function Tied({ bond, onDone, label = '开始念念' }: { bond: Bond; onDone(): void; label?: string }) {
  const { engine } = useApp();
  const me = engine.me!;
  const verse = usesVerse(bond, useCorpus());
  useEffect(() => {
    const t = setTimeout(() => burst('knot', innerWidth / 2, innerHeight * 0.36, 1.6), 1500);
    return () => clearTimeout(t);
  }, []);
  return (
    <div style={{ textAlign: 'center', padding: '8px 0 6px' }}>
      <div className="row" style={{ justifyContent: 'center', gap: 0, position: 'relative', height: 150 }}>
        <motion.div initial={{ x: -60, opacity: 0 }} animate={{ x: 8, opacity: 1 }} transition={{ ...spring, delay: 0.2 }}>
          <Avatar emoji={me.profile.avatar} color={me.profile.color} size={64} />
        </motion.div>
        <div style={{ margin: '0 -6px', zIndex: 1 }}>
          <KnotMark size={120} draw delay={0.5} />
        </div>
        <motion.div initial={{ x: 60, opacity: 0 }} animate={{ x: -8, opacity: 1 }} transition={{ ...spring, delay: 0.2 }}>
          <Avatar emoji={bond.profile.avatar} color={bond.profile.color} size={64} />
        </motion.div>
      </div>
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.4 }}>
        <div className="h-title">结成了</div>
        <div className="h-sub">
          可以给 <b>{bond.profile.name}</b> 捎句话了。
        </div>
        <div className="section" style={{ marginTop: 22 }}>
          <div className="h-eyebrow" style={{ marginBottom: 12 }}>
            {verse ? '同心诗 · 两边应一字不差' : '同心码 · 两边应完全一致'}
          </div>
          <SafetyCode myKey={me.ik.pub} bond={bond} size={21} delay={1.6} />
          <div className="small muted" style={{ marginTop: 12 }}>
            {verse ? '见面或通话时，把这四句念给对方听。一字不差，就确认了彼此的身份密钥。' : '见面或通话时，把这八个字逐个对一遍。一样，就确认了彼此的身份密钥。'}
          </div>
        </div>
        <button className="btn primary block" style={{ marginTop: 24 }} onClick={onDone}>
          {label}
        </button>
      </motion.div>
    </div>
  );
}

type Phase = { k: 'loading' } | { k: 'code'; code: string; exp: number; qr: string } | { k: 'verified'; sas: string[]; verse?: number[] } | { k: 'done'; bond?: Bond } | { k: 'error'; msg: string };

/** Show a code for the other side to enter (partner invite or new device link). */
export function InviteFlow({ mode, onDone }: { mode: 'bond' | 'link'; onDone(bond?: Bond): void }) {
  const { engine, toast } = useApp();
  const [phase, setPhase] = useState<Phase>({ k: 'loading' });
  const [relation, setRelation] = useState<Relation>(engine.activeBonds.length ? 'family' : 'lover');
  const [run, setRun] = useState(0);
  const ac = useRef<AbortController | null>(null);

  useEffect(() => {
    const ctl = new AbortController();
    ac.current = ctl;
    setPhase({ k: 'loading' });
    engine
      .invite(
        mode,
        async (code) => setPhase({ k: 'code', code, exp: Date.now() + 10 * 60e3, qr: await QRCode.toDataURL(qrPayload(code, engine.session.server), { margin: 1, width: 360, color: { dark: '#1a1020', light: '#fff5ee' }, errorCorrectionLevel: 'M' }) }),
        (sas, verse) => setPhase({ k: 'verified', sas, verse }),
        { relation, signal: ctl.signal },
      )
      .then((r) => setPhase({ k: 'done', bond: typeof r === 'object' ? r : undefined }))
      .catch((e) => !ctl.signal.aborted && setPhase({ k: 'error', msg: pairErrorText(e) }));
    return () => ctl.abort();
  }, [run, mode, relation]); // eslint-disable-line react-hooks/exhaustive-deps

  if (phase.k === 'done') {
    if (phase.bond) return <Tied bond={phase.bond} onDone={() => onDone(phase.bond)} />;
    return (
      <div style={{ textAlign: 'center', padding: 20 }}>
        <KnotMark size={90} draw />
        <div className="h-title">新设备已关联</div>
        <div className="h-sub">新设备已接入同一身份，可以开始同步记录。</div>
        <button className="btn primary block" style={{ marginTop: 24 }} onClick={() => onDone()}>
          好
        </button>
      </div>
    );
  }

  return (
    <div style={{ textAlign: 'center' }}>
      {mode === 'bond' && (phase.k === 'code' || phase.k === 'loading') && (
        <div style={{ marginBottom: 18 }}>
          <Seg id="rel" value={relation} onChange={setRelation} options={(['lover', 'family', 'friend'] as Relation[]).map((v) => ({ v, label: RELATION_LABEL[v] }))} />
        </div>
      )}
      <AnimatePresence mode="wait">
        {phase.k === 'loading' && (
          <motion.div key="l" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} style={{ padding: 50 }}>
            <div className="breath">
              <KnotMark size={64} tied={false} />
            </div>
            <div className="muted small">正在生成结绳码…</div>
          </motion.div>
        )}
        {phase.k === 'code' && (
          <motion.div key="c" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
            <div className="h-eyebrow">{mode === 'bond' ? '把结绳码告诉 TA' : '在新设备上输入'}</div>
            <div style={{ margin: '16px 0 10px' }}>
              <CodeCells code={phase.code} />
            </div>
            <div className="row" style={{ justifyContent: 'center', gap: 8 }}>
              <button
                className="btn small ghost"
                onClick={async () => {
                  (await copyText(formatCode(phase.code))) && toast('已复制，可以发给 TA 了');
                }}
              >
                <I.copy width={16} /> 复制
              </button>
              <span className="small muted">
                <Countdown until={phase.exp} /> 后失效 · 只能用一次
              </span>
            </div>
            <motion.img initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.2 }} src={phase.qr} alt="二维码" style={{ width: 188, height: 188, borderRadius: 22, margin: '18px auto 8px', display: 'block', boxShadow: '0 20px 50px -20px rgba(255,93,122,.6)' }} />
            <div className="small muted">也可以用手机上的念念扫一扫</div>
            <div className="card tight" style={{ marginTop: 18, textAlign: 'left' }}>
              <div className="row" style={{ alignItems: 'flex-start' }}>
                <I.shield width={18} style={{ color: 'var(--mint)', flex: 'none', marginTop: 2 }} />
                <div className="small" style={{ color: 'var(--ink-2)' }}>
                  后 6 位只在你们的设备上，服务器看不到。输错一次，这个码即刻作废。
                </div>
              </div>
            </div>
          </motion.div>
        )}
        {phase.k === 'verified' && (
          <motion.div key="v" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} style={{ padding: '24px 0' }}>
            <div className="h-eyebrow">握手成功 · 正在交换身份</div>
            <div style={{ margin: '18px 0' }}>
              <SasVerse sas={phase.sas} verse={phase.verse} />
            </div>
            <div className="small muted">{phase.verse ? '两边看到的诗句应该一样' : '两边看到的图案应该一样'}</div>
          </motion.div>
        )}
        {phase.k === 'error' && (
          <motion.div key="e" initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ padding: '28px 0' }}>
            <div style={{ fontSize: 40 }}>🪢</div>
            <div style={{ margin: '10px 0 18px', color: 'var(--ink-2)' }}>{phase.msg}</div>
            <button className="btn primary" onClick={() => setRun((r) => r + 1)}>
              重新生成
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** OTP-style 8-digit entry. */
export function CodeInput({ value, onChange, onComplete, autoFocus = true }: { value: string; onChange(v: string): void; onComplete?(v: string): void; autoFocus?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [focus, setFocus] = useState(false);
  return (
    <div style={{ position: 'relative' }} onClick={() => ref.current?.focus()}>
      <input
        ref={ref}
        autoFocus={autoFocus}
        inputMode="numeric"
        autoComplete="one-time-code"
        value={value}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        onChange={(e) => {
          const v = e.target.value.replace(/\D/g, '').slice(0, 8);
          onChange(v);
          if (v.length === 8) onComplete?.(v);
        }}
        style={{ position: 'absolute', inset: 0, opacity: 0, fontSize: 16 }}
        aria-label="结绳码"
      />
      <div className="row" style={{ justifyContent: 'center', gap: 6 }}>
        {Array.from({ length: 8 }, (_, i) => {
          const active = focus && (i === value.length || (i === 7 && value.length === 8));
          return (
            <motion.div
              key={i}
              animate={{ scale: active ? 1.06 : 1, borderColor: active ? 'rgba(255,120,130,.7)' : 'var(--line-2)' }}
              transition={spring}
              className="num"
              style={{ width: 38, height: 52, borderRadius: 13, display: 'grid', placeItems: 'center', fontSize: 26, background: 'var(--glass-2)', border: '1px solid var(--line-2)', marginRight: i === 3 ? 12 : 0 }}
            >
              <AnimatePresence mode="popLayout">
                {value[i] ? (
                  <motion.span key={value[i] + i} initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0 }}>
                    {value[i]}
                  </motion.span>
                ) : active ? (
                  <motion.span key="caret" className="breath" style={{ width: 2, height: 22, background: 'var(--rose)', display: 'block' }} />
                ) : null}
              </AnimatePresence>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}

export function Scanner({ onResult, onClose }: { onResult(s: string): void; onClose(): void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let stream: MediaStream | undefined;
    let raf = 0;
    let stopped = false;
    const cv = document.createElement('canvas');
    (async () => {
      try {
        const jsQR = (await import('jsqr')).default;
        if (stopped) return;
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        const v = video.current;
        if (stopped || !v) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        v.srcObject = stream;
        await v.play();
        const tick = () => {
          if (stopped) return;
          if (v.videoWidth) {
            cv.width = v.videoWidth;
            cv.height = v.videoHeight;
            const c = cv.getContext('2d', { willReadFrequently: true })!;
            c.drawImage(v, 0, 0);
            const img = c.getImageData(0, 0, cv.width, cv.height);
            const r = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
            if (r?.data && parseQr(r.data)) {
              onResult(r.data);
              return;
            }
          }
          raf = requestAnimationFrame(tick);
        };
        tick();
      } catch {
        stream?.getTracks().forEach((t) => t.stop());
        if (!stopped) setErr('无法打开摄像头，请在系统设置中允许念念使用相机，或直接输入结绳码。');
      }
    })();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onResult]);
  return (
    <div style={{ position: 'relative', borderRadius: 26, overflow: 'hidden', background: '#000', aspectRatio: '1', maxWidth: 360, margin: '0 auto' }}>
      <video ref={video} playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      <div style={{ position: 'absolute', inset: '18%', border: '2px solid rgba(255,255,255,.75)', borderRadius: 24, boxShadow: '0 0 0 999px rgba(0,0,0,.35)' }} />
      <motion.div style={{ position: 'absolute', left: '18%', right: '18%', height: 2, background: 'var(--thread)', boxShadow: '0 0 16px #ff5d7a' }} animate={{ top: ['20%', '80%', '20%'] }} transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }} />
      {err && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', padding: 24, textAlign: 'center', color: '#fff' }}>{err}</div>}
      <button className="icon-btn" onClick={onClose} style={{ position: 'absolute', top: 12, right: 12, background: 'rgba(0,0,0,.4)', color: '#fff' }}>
        <I.close />
      </button>
    </div>
  );
}

/** Enter a code: join a partner (bond) or become another device of an identity (link). */
export function JoinFlow({ mode, onDone, initial = '' }: { mode: 'bond' | 'link'; onDone(bond?: Bond): void; initial?: string }) {
  const { engine } = useApp();
  const [code, setCode] = useState(initial);
  const [scan, setScan] = useState(false);
  const [phase, setPhase] = useState<{ k: 'idle' } | { k: 'busy' } | { k: 'verified'; sas: string[]; verse?: number[] } | { k: 'done'; bond?: Bond } | { k: 'error'; msg: string }>({ k: 'idle' });

  const go = async (c: string, server?: string) => {
    if (c.length !== 8 || phase.k === 'busy' || phase.k === 'verified') return;
    setPhase({ k: 'busy' });
    try {
      if (server && server !== engine.session.server && !engine.me) await engine.setServer(server);
      if (mode === 'bond') {
        const bond = await engine.joinBond(c, (sas, verse) => setPhase({ k: 'verified', sas, verse }));
        setPhase({ k: 'done', bond });
      } else {
        await engine.linkAsNew(c, (sas, verse) => setPhase({ k: 'verified', sas, verse }));
        setPhase({ k: 'done' });
      }
    } catch (e) {
      setPhase({ k: 'error', msg: pairErrorText(e) });
    }
  };

  useEffect(() => {
    if (initial.length === 8) void go(initial);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (phase.k === 'done') {
    if (phase.bond) return <Tied bond={phase.bond} onDone={() => onDone(phase.bond)} />;
    return (
      <div style={{ textAlign: 'center', padding: 20 }}>
        <KnotMark size={90} draw />
        <div className="h-title">欢迎回来，{engine.me?.profile.name}</div>
        <div className="h-sub">记录都已同步过来。</div>
        <button className="btn primary block" style={{ marginTop: 24 }} onClick={() => onDone()}>
          进入念念
        </button>
      </div>
    );
  }

  return (
    <div style={{ textAlign: 'center' }}>
      {scan ? (
        <Scanner
          onClose={() => setScan(false)}
          onResult={(s) => {
            setScan(false);
            const p = parseQr(s);
            if (p) {
              setCode(p.code);
              void go(p.code, p.server);
            }
          }}
        />
      ) : phase.k === 'verified' ? (
        <div style={{ padding: '24px 0' }}>
          <div className="h-eyebrow">握手成功 · 正在交换身份</div>
          <div style={{ margin: '18px 0' }}>
            <SasVerse sas={phase.sas} verse={phase.verse} />
          </div>
          <div className="small muted">{phase.verse ? '两边看到的诗句应该一样' : '两边看到的图案应该一样'}</div>
        </div>
      ) : (
        <>
          <div className="h-eyebrow" style={{ marginBottom: 16 }}>
            {mode === 'bond' ? '输入 TA 给你的 8 位结绳码' : '在已登录的设备上打开「我们 → 设备 → 关联新设备」'}
          </div>
          <CodeInput value={code} onChange={setCode} onComplete={(v) => void go(v)} />
          {phase.k === 'error' && (
            <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} style={{ color: '#ff9aa8', marginTop: 14, fontSize: 13.5 }}>
              {phase.msg}
            </motion.div>
          )}
          <div className="row" style={{ marginTop: 22, gap: 10 }}>
            {navigator.mediaDevices && (
              <button className="btn grow" onClick={() => setScan(true)}>
                <I.scan width={18} /> 扫码
              </button>
            )}
            <button className="btn primary grow" disabled={code.length !== 8 || phase.k === 'busy'} onClick={() => void go(code)}>
              {phase.k === 'busy' ? <span className="spin" style={{ width: 16, height: 16, border: '2px solid #fff', borderTopColor: 'transparent', borderRadius: '50%', display: 'inline-block' }} /> : null}
              {mode === 'bond' ? '系上' : '关联'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
