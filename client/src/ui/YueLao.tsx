import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import type { AiScope, Bond } from '../core/types';
import { ALL_SCOPES, DEFAULT_SCOPES, PROVIDERS, SCOPE_LABEL, consentId, consentOf, consentState, effectiveScopes, noteFor, type AiProvider, type AiStatus } from '../core/yuelao';
import { AiError, logLabel, type AiLogEntry } from '../core/yuelao-run';
import { SheetHead, Toggle, spring, useApp } from './kit';

/** 朱印 — every word 月老 writes carries it, so its voice is never mistaken for either person's. */
export function Seal({ small = false }: { small?: boolean }) {
  return (
    <span className={`seal ${small ? 'sm' : ''}`} aria-label="月老" role="img">
      <i>月</i>
      <i>老</i>
    </span>
  );
}

/** A red marginal note. */
export function ZhuPi({ text, delay = 0 }: { text: string; delay?: number }) {
  return (
    <motion.p className="zhupi" initial={{ opacity: 0, x: -6, filter: 'blur(4px)' }} animate={{ opacity: 1, x: 0, filter: 'blur(0px)' }} transition={{ delay, duration: 0.7 }}>
      <span>{text}</span>
      <Seal small />
    </motion.p>
  );
}

export function useConsent(bond: Bond | undefined) {
  const { engine } = useApp();
  return bond ? consentState(engine, bond) : 'off';
}

export async function setConsent(engine: ReturnType<typeof useApp>['engine'], bond: Bond, on: boolean, scopes?: AiScope[]) {
  const prev = consentOf(engine, bond.id, engine.me!.pid);
  await engine.put('aiconsent', bond.id, { on, scopes: scopes ?? prev?.scopes ?? DEFAULT_SCOPES }, consentId(bond.id, engine.me!.pid));
}

/** Shown to the person who has been invited: a quiet yes / not now. */
export function YueLaoInvite({ bond }: { bond: Bond }) {
  const { engine, toast, sheet } = useApp();
  const state = useConsent(bond);
  const [hidden, setHidden] = useState(false);
  if (state !== 'invited' || hidden) return null;
  const theirs = consentOf(engine, bond.id, bond.pid)!;
  return (
    <motion.div className="card yl-invite" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={spring}>
      <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
        <Seal />
        <div className="grow">
          <b>{bond.profile.name}想请月老来</b>
          <p className="small muted" style={{ margin: '4px 0 0' }}>
            它会在{theirs.scopes.map((s) => SCOPE_LABEL[s]).join('、')}旁写几行朱批，不替任何人说话。两个人都同意才会开始。
          </p>
        </div>
      </div>
      <div className="row" style={{ marginTop: 12, gap: 8 }}>
        <button className="btn small ghost grow" onClick={() => setHidden(true)}>
          再想想
        </button>
        <button className="btn small ghost grow" onClick={() => sheet(<YueLaoSheet />)}>
          先看看
        </button>
        <button
          className="btn small primary grow"
          onClick={async () => {
            await setConsent(engine, bond, true, theirs.scopes);
            toast('月老来了。');
          }}
        >
          同意
        </button>
      </div>
    </motion.div>
  );
}

const PROVIDER_ORDER: AiProvider[] = ['openai', 'gemini', 'anthropic', 'compatible', 'ollama'];

/** Settings: the key (this device only), who to open it with, and what it has read. */
export function YueLaoSheet() {
  const { engine, platform, toast, yl } = useApp();
  const [st, setSt] = useState<AiStatus | null | undefined>(undefined);
  const [provider, setProvider] = useState<AiProvider>('openai');
  const [model, setModel] = useState(PROVIDERS.openai.model);
  const [baseUrl, setBaseUrl] = useState('');
  const [web, setWeb] = useState(false);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState<'' | 'save' | 'test'>('');
  const [reply, setReply] = useState('');
  const [log, setLog] = useState<AiLogEntry[]>([]);
  const [, bump] = useState(0);

  useEffect(() => {
    void yl.status().then((s) => {
      setSt(s);
      if (s) {
        setProvider(s.provider);
        setModel(s.model);
        setBaseUrl(s.baseUrl ?? '');
        setWeb(s.web);
      }
    }, () => setSt(null));
    void yl.log().then(setLog);
    const h = () => bump((n) => n + 1);
    engine.addEventListener('change', h);
    return () => engine.removeEventListener('change', h);
  }, [engine, yl]);

  const p = PROVIDERS[provider];
  const pick = (v: AiProvider) => {
    setProvider(v);
    setModel(PROVIDERS[v].model);
    setBaseUrl(PROVIDERS[v].base ?? '');
    setWeb(PROVIDERS[v].web && web);
  };
  const save = async () => {
    setBusy('save');
    try {
      await yl.vault.set({ provider, model: model.trim() || p.model, baseUrl: p.base ? baseUrl.trim() || p.base : undefined, web: p.web && web }, key.trim() ? key.trim() : undefined);
      setKey('');
      setSt(await yl.status());
      toast('已存在本机。');
    } catch (e) {
      toast((e as Error).message === 'nian-keyring-required' ? '系统钥匙串不可用，没有保存密钥。' : '没能保存：接口地址需要 https（本机地址除外）。');
    } finally {
      setBusy('');
    }
  };
  const test = async () => {
    setBusy('test');
    setReply('');
    try {
      await save();
      setReply(await yl.ask('test', '用四个字回应一声：月老在吗？', { max: 40 }));
      setLog(await yl.log());
    } catch (e) {
      const s = e instanceof AiError ? e.status : 0;
      setReply(s === 401 || s === 403 ? '密钥不对，或没有这个模型的权限。' : s === 404 ? '找不到这个模型，换个名字试试。' : s === 429 ? '请求太频繁或额度用完了。' : '没有连上。检查网络、接口地址和模型名。');
    } finally {
      setBusy('');
    }
  };

  const bonds = engine.activeBonds;
  return (
    <div className="yl-sheet">
      <SheetHead title={<span className="row" style={{ gap: 10 }}><Seal />月老</span>} />
      <p className="h-sub" style={{ margin: '0 0 18px' }}>
        月老不替你说话。它只在页边写几行朱批：心问的批语、月底的小记、一时词穷时的提点。
      </p>

      <div className="section-h">
        <h3>接入</h3>
        {st?.hasKey || st?.provider === 'ollama' ? <span className="small" style={{ color: 'var(--mint)' }}>已就绪</span> : null}
      </div>
      <div className="yl-providers">
        {PROVIDER_ORDER.map((v) => (
          <button key={v} className={`chip ${provider === v ? 'on' : ''}`} onClick={() => pick(v)}>
            {PROVIDERS[v].label}
          </button>
        ))}
      </div>
      <div className="field">
        <label htmlFor="yl-model">模型</label>
        <input id="yl-model" className="input mono" value={model} onChange={(e) => setModel(e.target.value)} placeholder={p.model} autoCapitalize="none" spellCheck={false} />
      </div>
      {p.base && (
        <div className="field">
          <label htmlFor="yl-base">接口地址</label>
          <input id="yl-base" className="input mono" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder={p.base} inputMode="url" autoCapitalize="none" spellCheck={false} />
        </div>
      )}
      {p.key && (
        <div className="field">
          <label htmlFor="yl-key">API Key</label>
          <input id="yl-key" className="input mono" type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={st?.hasKey && st.provider === provider ? '已保存。留空则不改' : '只存在这台设备上'} autoComplete="off" spellCheck={false} />
        </div>
      )}
      <div className="setting">
        <div className="grow">
          <div>允许联网</div>
          <div className="small muted">{p.web ? '借服务商自带的搜索，为诗囊找诗；每句都要能在原网页上找到。' : '这个服务商没有自带搜索。'}</div>
        </div>
        <Toggle on={p.web && web} onChange={(v) => p.web && setWeb(v)} label="允许联网" />
      </div>
      <div className="row" style={{ gap: 8, marginTop: 12 }}>
        <button className="btn grow" disabled={!!busy} onClick={() => void test()}>
          {busy === 'test' ? '……' : '试一句'}
        </button>
        <button className="btn primary grow" disabled={!!busy} onClick={() => void save()}>
          保存
        </button>
      </div>
      <AnimatePresence>{reply && <ZhuPi key={reply} text={reply} />}</AnimatePresence>
      <p className="small muted" style={{ margin: '10px 2px 0' }}>
        密钥由{platform.keyProtection}保护，只在这台设备上，不同步，也不经过中继。
        {st && (
          <button
            className="linkish"
            onClick={async () => {
              await yl.vault.set(null);
              setSt(null);
              toast('已忘掉。');
            }}
          >
            忘掉密钥
          </button>
        )}
      </p>

      <div className="section-h" style={{ marginTop: 26 }}>
        <h3>和谁开启</h3>
      </div>
      {bonds.length === 0 && <p className="small muted">系上一根线之后，才能请月老。</p>}
      {bonds.map((b) => {
        const state = consentState(engine, b);
        const mine = consentOf(engine, b.id, engine.me!.pid);
        const theirs = consentOf(engine, b.id, b.pid);
        const scopes = mine?.scopes ?? DEFAULT_SCOPES;
        const label = state === 'on' ? '两个人都同意了' : state === 'asked' ? `等${b.profile.name}同意` : state === 'invited' ? `${b.profile.name}邀请了你` : '未开启';
        return (
          <div key={b.id} className="yl-bond">
            <div className="setting">
              <div className="grow">
                <div>{b.profile.name}</div>
                <div className="small" style={{ color: state === 'on' ? 'var(--mint)' : 'var(--ink-3)' }}>
                  {label}
                </div>
              </div>
              <Toggle on={!!mine?.on} onChange={(v) => void setConsent(engine, b, v, theirs?.on ? theirs.scopes : scopes)} label={`和${b.profile.name}开启月老`} />
            </div>
            {mine?.on && (
              <div className="yl-scopes">
                {ALL_SCOPES.map((s) => {
                  const on = scopes.includes(s);
                  const both = on && (!theirs?.on || theirs.scopes.includes(s));
                  return (
                    <button
                      key={s}
                      className={`chip sm ${on ? 'on' : ''}`}
                      title={on && !both ? `${b.profile.name}没有勾选这一项` : undefined}
                      onClick={() => void setConsent(engine, b, true, on ? scopes.filter((x) => x !== s) : [...scopes, s])}
                    >
                      {SCOPE_LABEL[s]}
                      {on && !both ? ' ·' : ''}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      <div className="section-h" style={{ marginTop: 26 }}>
        <h3>它读过什么</h3>
      </div>
      {log.length === 0 ? (
        <p className="small muted">还没有。每一次请求都会记在这里，只存本机。</p>
      ) : (
        <ul className="yl-log">
          {log.slice(0, 12).map((l, i) => (
            <li key={i}>
              <time>{new Date(l.at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</time>
              <span>{logLabel(l.what)}</span>
              <span className="muted">{l.sent} 字</span>
            </li>
          ))}
        </ul>
      )}

      <p className="yl-warn small">
        开启后，相关内容会经由你自己的 Key 发给你选的服务商，不再只在端到端加密之内。所以要两个人都同意，随时都能关。选本地 Ollama，数据不离开这台设备。
      </p>
    </div>
  );
}

/** When the rope has gone slack for a couple of days: a line you might send. Only you see it, and you still write it. */
export function YueLaoNudge({ bond, onWrite }: { bond: Bond; onWrite(line: string): void }) {
  const { engine, yl } = useApp();
  const [line, setLine] = useState('');
  const [gone, setGone] = useState(false);
  const me = engine.me!.pid;
  const last = engine.list('thought', bond.id).find((t) => t.by === me)?.ts ?? 0;
  const days = last ? Math.floor((Date.now() - last) / 86400e3) : 0;
  useEffect(() => {
    if (days < 2) return;
    let live = true;
    void yl.can(bond, 'polish').then((ok) => ok && yl.nudge(bond, days).then((l) => live && setLine(l)));
    return () => {
      live = false;
    };
  }, [days, bond, yl]);
  if (!line || gone || days < 2) return null;
  return (
    <motion.div className="card yl-nudge" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={spring}>
      <div className="small muted">线松了 {days} 天。月老拟了一句，你看着改：</div>
      <ZhuPi text={line} />
      <div className="row" style={{ gap: 8, marginTop: 6 }}>
        <button className="btn small ghost grow" onClick={() => setGone(true)}>
          不用了
        </button>
        <button className="btn small primary grow" onClick={() => onWrite(line)}>
          改一改，寄出
        </button>
      </div>
    </motion.div>
  );
}

const monthKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/** 结绳小记 — at the month's end (or when asked), a short letter in the margin of the rope. */
export function YueLaoMonth({ bond }: { bond: Bond }) {
  const { engine, yl, toast } = useApp();
  const [can, setCan] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => void yl.can(bond, 'notes').then(setCan), [yl, bond]);
  const now = new Date();
  const cur = monthKey(now);
  const prev = monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  const note = noteFor(engine, bond.id, 'month', cur) ?? noteFor(engine, bond.id, 'month', prev);
  const scopes = effectiveScopes(engine, bond);
  if (!note && !(can && scopes.has('notes'))) return null;
  const label = (k: string) => `${Number(k.slice(5))}月`;
  return (
    <div className="yl-month">
      {note ? (
        <motion.div className="yl-letter" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={spring}>
          <div className="yl-letter-body serif">{note.data.text}</div>
          <div className="yl-letter-foot">
            <span>{label(note.data.key)} · 结绳小记</span>
            <Seal small />
          </div>
        </motion.div>
      ) : (
        <button
          className="yl-ask"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await yl.monthNote(bond, cur);
            } catch {
              toast('月老这会儿没有回音。');
            } finally {
              setBusy(false);
            }
          }}
        >
          <Seal small />
          {busy ? '研墨中……' : `请月老写${label(cur)}的小记`}
        </button>
      )}
    </div>
  );
}

/** 诗囊 — lines 月老 found and checked against their source pages. */
export function ShiNang({ bond }: { bond: Bond }) {
  const { engine, platform } = useApp();
  const verses = engine.list('verse', bond.id).slice(0, 24);
  if (!verses.length) return null;
  return (
    <div className="section">
      <div className="section-h">
        <h3>诗囊</h3>
        <span className="small muted">月老随节气采来，每句都在原网页上核对过</span>
      </div>
      <div className="shinang">
        {verses.map((v, i) => (
          <motion.button
            key={v.id}
            className="shinang-card"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...spring, delay: i * 0.04 }}
            onClick={() => platform.openExternal(v.data.url)}
            title={v.data.url}
          >
            <span className="serif">{v.data.text}</span>
            <small>
              {v.data.author}
              {v.data.title ? `《${v.data.title}》` : ''}
            </small>
            {v.data.topic && <em>{v.data.topic}</em>}
          </motion.button>
        ))}
      </div>
    </div>
  );
}
