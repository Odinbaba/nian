import { motion } from 'motion/react';
import { useEffect, useState, type ReactNode } from 'react';
import { AVATARS, COLORS, RELATION_LABEL } from '../core/copy';
import { relTime } from '../core/schedule';
import type { Bond, Relation } from '../core/types';
import { APP_VERSION } from '../platform';
import { I } from './icons';
import { Avatar, KnotMark, Seg, SheetHead, Toggle, copyText, useApp } from './kit';
import { InviteFlow, JoinFlow } from './Pairing';
import { SafetyCode, useCorpus, usesVerse } from './Verse';
import { Seal, YueLaoSheet, useConsent } from './YueLao';
import { SCOPE_LABEL, effectiveScopes } from '../core/yuelao';
import { UpdatesSheet } from './Updates';

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="section">
      <div className="section-h">
        <h3>{title}</h3>
      </div>
      <div className="card" style={{ padding: '4px 16px' }}>
        {children}
      </div>
    </div>
  );
}

function Row({ icon, title, hint, right, onClick, danger }: { icon: ReactNode; title: string; hint?: ReactNode; right?: ReactNode; onClick?: () => void; danger?: boolean }) {
  return (
    <div className={`setting ${onClick ? 'click' : ''}`} onClick={onClick} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined} onKeyDown={onClick ? (e) => {
      if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        onClick();
      }
    } : undefined}>
      <div className="ico" style={danger ? { color: '#ff8a9a' } : undefined}>
        {icon}
      </div>
      <div className="t">
        <b style={danger ? { color: '#ff8a9a' } : undefined}>{title}</b>
        {hint && <small>{hint}</small>}
      </div>
      {right ?? (onClick && <I.chevron width={16} style={{ color: 'var(--ink-3)' }} />)}
    </div>
  );
}

function VerifySheet({ bond }: { bond: Bond }) {
  const { engine, sheet, toast } = useApp();
  const verse = usesVerse(bond, useCorpus());
  return (
    <div>
      <SheetHead title={verse ? '核对同心诗' : '核对同心码'} />
      <div className="h-sub" style={{ marginBottom: 20 }}>
        {verse ? '请 TA 打开「我们」，把这四句念给你听。一字不差，就说明这根线上没有第三个人。' : '请 TA 打开「我们」，对一对这 8 个字。完全一致，就说明这根线上没有第三个人。'}
      </div>
      <SafetyCode myKey={engine.me!.ik.pub} bond={bond} size={24} />
      <div className="row" style={{ marginTop: 26 }}>
        <button
          className="btn grow"
          onClick={async () => {
            await engine.markVerified(bond.id, false);
            sheet(null);
            toast('已标记为不一致——请重新配对，并联系对方确认');
          }}
        >
          不一致
        </button>
        <button
          className="btn primary grow"
          onClick={async () => {
            await engine.markVerified(bond.id, true);
            sheet(null);
            toast('已核对 · 这根线只属于你们');
          }}
        >
          完全一致
        </button>
      </div>
    </div>
  );
}

function BondSheet({ bond }: { bond: Bond }) {
  const { engine, sheet, toast } = useApp();
  const [since, setSince] = useState(bond.since ?? '');
  const [relation, setRelation] = useState<Relation>(bond.relation);
  const [confirm, setConfirm] = useState(false);
  return (
    <div>
      <SheetHead title={bond.profile.name} />
      <div className="col" style={{ gap: 14 }}>
        <div className="field">
          <label>关系</label>
          <Seg id="brel" value={relation} onChange={setRelation} options={(['lover', 'family', 'friend'] as Relation[]).map((v) => ({ v, label: RELATION_LABEL[v] }))} />
        </div>
        <div className="field">
          <label>{relation === 'lover' ? '在一起的日子' : '相识的日子'}</label>
          <input type="date" className="input" value={since} onChange={(e) => setSince(e.target.value)} />
        </div>
        <button
          className="btn primary"
          onClick={async () => {
            await engine.setBondMeta(bond.id, { since: since || undefined, relation });
            sheet(null);
            toast('已同步给 TA');
          }}
        >
          保存
        </button>
        <div className="card tight">
          <Row icon={<I.shield />} title="同心码" hint={bond.verified ? '已当面核对' : '尚未核对'} onClick={() => sheet(<VerifySheet bond={bond} />)} />
          {engine.activeBonds.length > 1 && (
            <Row
              icon={<I.star />}
              title="设为首页主角"
              right={<Toggle on={engine.primary?.id === bond.id} onChange={() => engine.updateSettings({ primaryBond: bond.id })} />}
            />
          )}
          <Row icon={<I.device />} title={`${bond.profile.name} 的设备`} hint={`${bond.devices.length} 台 · 每条消息分别加密给每台设备`} />
          <Row
            icon={<I.link />}
            title={confirm ? '再点一次，确认解开' : '解开这个结'}
            hint="双方都将无法再互相发送，历史仍保留在本机"
            danger
            onClick={async () => {
              if (!confirm) return setConfirm(true);
              await engine.unbond(bond.id);
              sheet(null);
              toast('已解开');
            }}
          />
        </div>
      </div>
    </div>
  );
}

function ProfileSheet() {
  const { engine, sheet } = useApp();
  const p = engine.me!.profile;
  const [name, setName] = useState(p.name);
  const [avatar, setAvatar] = useState(p.avatar);
  const [color, setColor] = useState(p.color);
  return (
    <div>
      <SheetHead title="我的样子" />
      <div className="row" style={{ gap: 16, marginBottom: 16 }}>
        <Avatar emoji={avatar} color={color} size={70} />
        <input className="input grow" value={name} maxLength={16} onChange={(e) => setName(e.target.value)} style={{ height: 54, fontSize: 17 }} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(10, 1fr)', gap: 6 }}>
        {AVATARS.map((a) => (
          <button key={a} onClick={() => setAvatar(a)} style={{ aspectRatio: '1', borderRadius: 12, fontSize: 20, background: a === avatar ? 'var(--glass-3)' : 'transparent' }}>
            {a}
          </button>
        ))}
      </div>
      <div className="row" style={{ gap: 10, margin: '16px 0 22px', justifyContent: 'center' }}>
        {COLORS.map((c) => (
          <button key={c} onClick={() => setColor(c)} style={{ width: 28, height: 28, borderRadius: '50%', background: c, outline: c === color ? '2px solid var(--ink)' : 'none', outlineOffset: 3 }} />
        ))}
      </div>
      <button
        className="btn primary block"
        disabled={!name.trim()}
        onClick={async () => {
          await engine.saveProfile({ name: name.trim(), avatar, color });
          sheet(null);
        }}
      >
        保存
      </button>
    </div>
  );
}

function RecoverySheet() {
  const { engine, sheet, toast } = useApp();
  const [code, setCode] = useState<string | null>(engine.settings.recoveryCode ?? null);
  const [show, setShow] = useState(!engine.settings.recoveryCode);
  const [busy, setBusy] = useState(false);
  const fmt = (c: string) => c.match(/.{1,4}/g)!.join('-');
  return (
    <div>
      <SheetHead title="恢复码" />
      <div className="h-sub" style={{ marginBottom: 18 }}>
        设备都不在了的时候，它是唯一的找回方式。钥匙用它加密后寄存在服务器——没有恢复码，谁也解不开。
      </div>
      {code && show ? (
        <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} className="card" style={{ textAlign: 'center' }}>
          <div className="mono" style={{ fontSize: 22, letterSpacing: '0.1em', userSelect: 'text', wordBreak: 'break-all' }}>
            {fmt(code)}
          </div>
          <div className="row" style={{ justifyContent: 'center', marginTop: 14 }}>
            <button className="btn small" onClick={async () => (await copyText(fmt(code))) && toast('已复制，请存到安全的地方')}>
              <I.copy width={15} /> 复制
            </button>
          </div>
          <div className="small muted" style={{ marginTop: 12 }}>
            抄在纸上或存进密码管理器。不要截图发给任何人。
          </div>
        </motion.div>
      ) : code ? (
        <div className="card tight">
          <Row icon={<I.eye />} title="查看恢复码" onClick={() => setShow(true)} />
          <Row icon={<I.download />} title="立即更新云端备份" hint={engine.settings.lastVaultAt ? `上次：${relTime(engine.settings.lastVaultAt)}` : undefined} onClick={async () => {
            await engine.backupVault();
            toast('已更新');
          }} />
          <Row icon={<I.trash />} title="关闭恢复码" hint="删除服务器上的加密备份" danger onClick={async () => {
            await engine.disableRecovery();
            setCode(null);
            toast('已关闭');
          }} />
        </div>
      ) : (
        <button
          className="btn primary block"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              setCode(await engine.enableRecovery());
              setShow(true);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? '正在加密…' : '生成恢复码'}
        </button>
      )}
      {code && show && (
        <button className="btn block" style={{ marginTop: 14 }} onClick={() => sheet(null)}>
          我已妥善保存
        </button>
      )}
    </div>
  );
}

function CryptoSheet() {
  const { engine, platform } = useApp();
  const s = engine.debugStats();
  const me = engine.me!;
  const items: [string, string][] = [
    ['协议', 'KNOT v1'],
    ['配对', 'CPace（CFRG 选定的 PAKE）· ristretto255 · SHA-512'],
    ['消息加密', 'X-Wing（ML-KEM-768 + X25519）混合后量子 KEM'],
    ['对称加密', 'XChaCha20-Poly1305 · HKDF-SHA256'],
    ['签名', 'Ed25519（身份密钥签设备名册，设备密钥签每条信封）'],
    ['前向保密', `一次性预密钥 ${s.otks} 把 · 签名预密钥每 24 小时轮换`],
    ['长度隐藏', '所有消息填充到固定档位（256B 起）'],
    ['本机存储', `XChaCha20 加密 · 密钥由${platform.keyProtection}保护`],
    ['我的身份指纹', me.pid],
    ['本设备', me.did],
  ];
  return (
    <div>
      <SheetHead title="加密详情" />
      <div className="row" style={{ justifyContent: 'center', margin: '0 0 16px' }}>
        <KnotMark size={64} />
      </div>
      <div className="h-sub" style={{ textAlign: 'center', marginBottom: 18 }}>
        提醒和消息在设备上加密。中继只保留转递所需的设备、公钥和投递信息，读不到正文。
      </div>
      <div className="card tight">
        {items.map(([k, v]) => (
          <div key={k} className="setting" style={{ alignItems: 'flex-start' }}>
            <div className="t">
              <small>{k}</small>
              <b className={k.includes('指纹') || k === '本设备' ? 'mono' : ''} style={{ fontSize: k.includes('指纹') || k === '本设备' ? 12.5 : undefined, wordBreak: 'break-all', userSelect: 'text' }}>
                {v}
              </b>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function DevicesSheet() {
  const { engine, sheet, toast } = useApp();
  const me = engine.me!;
  const [pending, setPending] = useState<string | null>(null);
  return (
    <div>
      <SheetHead title="我的设备" />
      <div className="card tight">
        {me.devices.map((d, i) => (
          <div key={d.id} className="setting">
            <div className="ico">
              <I.device />
            </div>
            <div className="t">
              <b>{d.id === me.did ? `${me.deviceName}（本机）` : `设备 ${i + 1}`}</b>
              <small className="mono">
                {d.id.slice(0, 11)} · 加入于 {new Date(d.at).toLocaleDateString('zh-CN')}
              </small>
            </div>
            {d.id !== me.did && (
              <button
                className="btn small danger"
                onClick={async () => {
                  if (pending !== d.id) return setPending(d.id);
                  await engine.revokeDevice(d.id);
                  toast('已移除，该设备立即失效');
                  setPending(null);
                }}
              >
                {pending === d.id ? '确认移除' : '移除'}
              </button>
            )}
          </div>
        ))}
      </div>
      <button
        className="btn primary block"
        style={{ marginTop: 18 }}
        disabled={me.devices.length >= 8}
        onClick={() =>
          sheet(
            <>
              <SheetHead title="关联新设备" />
              <InviteFlow mode="link" onDone={() => sheet(null)} />
            </>,
          )
        }
      >
        <I.plus width={18} /> 关联新设备
      </button>
      <div className="small muted" style={{ marginTop: 12, textAlign: 'center' }}>
        最多 8 台。在新设备上选择「关联设备或找回身份」，再输入旧设备上的关联码。
      </div>
    </div>
  );
}

export function Us() {
  const { engine, sheet, toast, platform, updates } = useApp();
  const me = engine.me!;
  const bond = engine.primary;
  const yl = useConsent(bond);
  const st = engine.settings;
  const [auto, setAuto] = useState<boolean | null>(null);
  const [exact, setExact] = useState<boolean | null>(null);
  const [battery, setBattery] = useState<boolean | null>(null);
  const [wipe, setWipe] = useState(false);
  const [dock, setDock] = useState<boolean | null>(null);
  useEffect(() => {
    platform.autostart?.get().then(setAuto);
    platform.exactAlarms?.check().then(setExact);
    platform.battery?.optimized().then(setBattery);
    platform.dock?.get().then(setDock);
  }, [platform]);

  return (
    <div className="page-inner">
      <div className="h-eyebrow">我们</div>
      <div className="h-title">线的两端</div>

      {bond ? (
        <motion.button whileTap={{ scale: 0.99 }} className="card hover" style={{ width: '100%', marginTop: 20, textAlign: 'center', padding: '26px 18px', overflow: 'hidden' }} onClick={() => sheet(<BondSheet bond={bond} />)}>
          <div className="row" style={{ justifyContent: 'center', gap: 0 }}>
            <Avatar emoji={me.profile.avatar} color={me.profile.color} size={62} />
            <div style={{ margin: '0 -4px' }}>
              <KnotMark size={74} />
            </div>
            <Avatar emoji={bond.profile.avatar} color={bond.profile.color} size={62} />
          </div>
          <div className="serif" style={{ fontSize: 22, marginTop: 12 }}>
            {me.profile.name} <span className="muted">&</span> {bond.profile.name}
          </div>
          <div className="small muted" style={{ marginTop: 4 }}>
            {RELATION_LABEL[bond.relation]} · {bond.since ? `始于 ${bond.since}` : '点此设置纪念日'}
          </div>
          <div style={{ marginTop: 16 }}>
            <SafetyCode myKey={me.ik.pub} bond={bond} compact />
          </div>
          <div className="small" style={{ marginTop: 10, color: bond.verified ? 'var(--mint)' : 'var(--amber)' }}>
            {bond.verified ? '✓ 同心码已核对' : '同心码未核对 · 点开去核对'}
          </div>
        </motion.button>
      ) : null}

      <Group title="我">
        <Row icon={<span style={{ fontSize: 18 }}>{me.profile.avatar}</span>} title={me.profile.name} hint="名字、头像与主题色" onClick={() => sheet(<ProfileSheet />)} />
        <Row icon={<I.device />} title="我的设备" hint={`${me.devices.length} 台 · 多设备同时在线`} onClick={() => sheet(<DevicesSheet />)} />
      </Group>

      <Group title="月老">
        <Row
          icon={<Seal small />}
          title="月老"
          hint={yl === 'on' ? `在场 · ${[...effectiveScopes(engine, bond!)].map((s) => SCOPE_LABEL[s]).join('、')}` : yl === 'asked' ? `等${bond!.profile.name}同意` : yl === 'invited' ? `${bond!.profile.name}邀请了你` : '自带密钥 · 两个人都同意才在场'}
          onClick={() => sheet(<YueLaoSheet />)}
        />
      </Group>

      <Group title="更多的线">
        {engine.activeBonds
          .filter((b) => b.id !== bond?.id)
          .map((b) => (
            <Row key={b.id} icon={<span style={{ fontSize: 18 }}>{b.profile.avatar}</span>} title={b.profile.name} hint={RELATION_LABEL[b.relation]} onClick={() => sheet(<BondSheet bond={b} />)} />
          ))}
        <Row
          icon={<I.plus />}
          title="邀请家人或挚友"
          hint="每根线都是独立的端到端加密通道"
          onClick={() =>
            sheet(
              <>
                <SheetHead title="系一根新的线" />
                <InviteFlow mode="bond" onDone={() => sheet(null)} />
              </>,
            )
          }
        />
        <Row
          icon={<I.keyboard />}
          title="输入别人给我的结绳码"
          onClick={() =>
            sheet(
              <>
                <SheetHead title="输入结绳码" />
                <JoinFlow mode="bond" onDone={() => sheet(null)} />
              </>,
            )
          }
        />
      </Group>

      <Group title="提醒与打扰">
        <Row icon={<I.wave />} title="提示音" right={<Toggle on={st.sound} onChange={(v) => engine.updateSettings({ sound: v })} />} />
        {(platform.kind === 'android' || platform.kind === 'ios') && <Row icon={<I.bolt />} title="触感反馈" right={<Toggle on={st.haptics} onChange={(v) => engine.updateSettings({ haptics: v })} />} />}
        {platform.enableNotifications && (
          <Row icon={<I.bell />} title="系统通知" hint={platform.kind === 'ios' ? '已同步的嘱托可用系统通知；新消息会在打开应用后同步。' : '允许念念在应用外提醒你。'} onClick={async () => {
            if (await platform.enableNotifications!()) {
              engine.syncNative();
              toast('系统通知已开启');
            } else toast('请到系统设置为念念允许通知。');
          }} />
        )}
        <Row
          icon={<I.bell />}
          title="每小时最多弹出"
          hint="超过上限的消息仍会收取，只不弹窗。"
          right={
            <select className="select" style={{ width: 92, padding: '8px 10px' }} value={st.popupPerHour} onChange={(e) => engine.updateSettings({ popupPerHour: Number(e.target.value) })}>
              {[3, 6, 12, 30, 99].map((n) => (
                <option key={n} value={n}>
                  {n === 99 ? '不限' : `${n} 条`}
                </option>
              ))}
            </select>
          }
        />
        <Row
          icon={<I.bolt />}
          title="每人每天紧急上限"
          right={
            <select className="select" style={{ width: 92, padding: '8px 10px' }} value={st.urgentPerDay} onChange={(e) => engine.updateSettings({ urgentPerDay: Number(e.target.value) })}>
              {[0, 1, 3, 5, 10].map((n) => (
                <option key={n} value={n}>
                  {n} 次
                </option>
              ))}
            </select>
          }
        />
        {platform.kind === 'electron' && (
          <>
            {dock !== null && (
              <Row
                icon={<I.knot />}
                title="桌面挂件"
                hint="关掉窗口，念念就收进屏幕一角"
                right={
                  <Toggle
                    on={dock}
                    onChange={async (v) => {
                      await platform.dock!.set(v);
                      setDock(v);
                    }}
                  />
                }
              />
            )}
            {platform.dock && <Row icon={<I.sparkle />} title="灵动弹窗" hint="窗口不在前台时，从挂件处浮现；关闭则用系统通知。" right={<Toggle on={st.islandEnabled} onChange={(v) => { engine.updateSettings({ islandEnabled: v }); platform.setIsland?.(v); }} />} />}
            {auto !== null && <Row icon={<I.play />} title="登录时启动" hint="登录后在后台运行。" right={<Toggle on={auto} onChange={async (v) => {
              try {
                await platform.autostart!.set(v);
                setAuto(v);
              } catch {
                toast('没能更改登录启动设置。');
              }
            }} />} />}
            {platform.shortcutKeys && <Row icon={<I.keyboard />} title="快速一念" hint={platform.shortcutKeys.map((key) => <span className="kbd" key={key}>{key}</span>)} />}
          </>
        )}
        {platform.kind === 'android' && (
          <>
            <Row icon={<I.eye />} title="后台守候" hint="在后台保持连接。通知栏只显示来信提示。" right={<Toggle on={st.backgroundWatch} onChange={(v) => engine.updateSettings({ backgroundWatch: v })} />} />
            {battery && <Row icon={<I.bolt />} title="允许后台运行" hint="若系统常中断守候，可在电池设置中放行念念。" onClick={() => platform.battery!.open()} />}
            {exact === false && <Row icon={<I.calendar />} title="精确提醒" hint="允许「闹钟和提醒」权限，嘱托准点响起" onClick={() => platform.exactAlarms!.open()} />}
          </>
        )}
      </Group>

      <Group title="安全">
        <Row icon={<I.key />} title="恢复码" hint={st.recoveryCode ? '已开启' : '未开启 · 建议开启'} onClick={() => sheet(<RecoverySheet />)} />
        <Row icon={<I.shield />} title="加密详情" hint="消息在设备上加密，中继无法读取正文" onClick={() => sheet(<CryptoSheet />)} />
        {platform.setSecure && <Row icon={<I.lock />} title={platform.kind === 'ios' ? '隐藏后台预览' : '防截屏'} hint={platform.kind === 'ios' ? '切换应用时遮住内容，不限制截屏。' : '禁止截屏与录屏，在最近任务中隐藏内容。'} right={<Toggle on={st.secureScreen} onChange={async (v) => {
          await platform.setSecure!(v);
          await engine.updateSettings({ secureScreen: v });
        }} />} />}
      </Group>

      <Group title="外观">
        <div style={{ padding: '12px 0' }}>
          <Seg id="theme" value={st.theme} onChange={(v) => engine.updateSettings({ theme: v })} options={[{ v: 'night', label: '夜' }, { v: 'day', label: '昼' }, { v: 'auto', label: '跟随系统' }]} />
        </div>
      </Group>

      <Group title="关于">
        <Row icon={<I.download />} title="版本更新" hint={updates.newer ? `有新版 ${updates.newer.version} · 当前 ${APP_VERSION}` : `当前 ${APP_VERSION} · 检查与下载`} onClick={() => sheet(<UpdatesSheet />)} />
        <Row icon={<I.globe />} title="服务器" hint={<span className="mono">{engine.session.server}</span>} />
        <Row
          icon={<I.download />}
          title="导出我的数据"
          hint="导出的是明文 JSON，请只保存在你信任的位置。"
          onClick={async () => {
            try {
              const json = await engine.exportBackup();
              await platform.saveImage(`nian-export-${Date.now()}.json`, 'data:application/json;charset=utf-8,' + encodeURIComponent(json));
            } catch {
              toast('没能打开导出，请稍后再试。');
            }
          }}
        />
        <Row
          icon={<I.trash />}
          title={wipe ? '再点一次：清除并退出' : '清除本机数据'}
          hint="其它设备与 TA 不受影响"
          danger
          onClick={async () => {
            if (!wipe) return setWipe(true);
            await engine.wipe();
            location.reload();
          }}
        />
      </Group>
      <div className="small muted" style={{ textAlign: 'center', margin: '26px 0 6px' }}>
        为两个人而做 · 开源 · MIT
      </div>
    </div>
  );
}
