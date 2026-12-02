import { motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { dayKey, daysBetween, daysUntil, relTime } from '../core/schedule';
import type { AnnivData, Bond, Rec } from '../core/types';
import { burst } from './fx';
import { I } from './icons';
import { Avatar, Empty, Seg, SheetHead, Stagger, spring, useApp, useNow } from './kit';
import { QuestionArchive } from './Question';

const DAY = 86400e3;

function useStats(bond?: Bond) {
  const { engine } = useApp();
  return useMemo(() => {
    if (!bond) return null;
    const me = engine.me!.pid;
    const ts = engine.list('thought', bond.id);
    const reactions = engine.list('reaction', bond.id);
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
    const mine = ts.filter((t) => t.by === me);
    const theirs = ts.filter((t) => t.by !== me);
    const echoed = mine.filter((t) => reactions.some((r) => r.data.tid === t.id && r.by !== me));
    const lat = echoed
      .map((t) => Math.min(...reactions.filter((r) => r.data.tid === t.id && r.by !== me).map((r) => r.ts)) - t.ts)
      .filter((x) => x > 0)
      .sort((a, b) => a - b);
    const median = lat.length ? lat[Math.floor(lat.length / 2)] : 0;
    const heat = new Map<string, number>();
    for (const t of ts) heat.set(dayKey(t.ts), (heat.get(dayKey(t.ts)) ?? 0) + 1);
    const reminders = engine.list('event', bond.id).filter((e) => e.data.action === 'done' || e.data.action === 'ack').length;
    return {
      total: ts.length,
      month: ts.filter((t) => t.ts >= monthStart).length,
      mine: mine.length,
      theirs: theirs.length,
      echoRate: mine.length ? Math.round((echoed.length / mine.length) * 100) : 0,
      median,
      heat,
      reminders,
      streak: engine.streak(bond.id),
      resonance: engine.resonances(bond.id),
    };
  }, [engine, bond, engine.recs.size]); // eslint-disable-line react-hooks/exhaustive-deps
}

const fmtDur = (ms: number) => (!ms ? '—' : ms < 60e3 ? `${Math.round(ms / 1000)}秒` : ms < 3600e3 ? `${Math.round(ms / 60e3)}分` : `${(ms / 3600e3).toFixed(1)}时`);

function Heatmap({ heat }: { heat: Map<string, number> }) {
  const weeks = innerWidth > 760 ? 26 : 16;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const end = today.getTime();
  const startDay = end - ((today.getDay() + 6) % 7) * DAY - (weeks - 1) * 7 * DAY;
  const max = Math.max(1, ...heat.values());
  const cells = [];
  for (let w = 0; w < weeks; w++)
    for (let d = 0; d < 7; d++) {
      const t = startDay + (w * 7 + d) * DAY;
      const n = t > end ? -1 : (heat.get(dayKey(t)) ?? 0);
      cells.push({ t, n, w, d });
    }
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${weeks}, 1fr)`, gridTemplateRows: 'repeat(7, 1fr)', gridAutoFlow: 'column', gap: 4 }}>
      {cells.map((c) => (
        <motion.div
          key={c.t}
          title={`${new Date(c.t).toLocaleDateString('zh-CN')} · ${Math.max(0, c.n)} 念`}
          initial={{ opacity: 0, scale: 0.4 }}
          animate={{ opacity: c.n < 0 ? 0 : 1, scale: 1 }}
          transition={{ delay: c.w * 0.025 + c.d * 0.01, ...spring }}
          style={{
            aspectRatio: '1',
            borderRadius: 4,
            background: c.n <= 0 ? 'var(--glass-2)' : `rgba(255, ${Math.round(110 - (c.n / max) * 40)}, ${Math.round(130 - (c.n / max) * 30)}, ${0.25 + (c.n / max) * 0.75})`,
            boxShadow: c.n > 0 && c.n / max > 0.6 ? '0 0 10px rgba(255,93,122,.55)' : undefined,
          }}
        />
      ))}
    </div>
  );
}

function AnnivSheet({ bond, existing }: { bond: Bond; existing?: Rec<'anniv'> }) {
  const { engine, sheet } = useApp();
  const [d, setD] = useState<AnnivData>(existing?.data ?? { title: '', date: dayKey(Date.now()), kind: 'custom', yearly: true, emoji: '💞' });
  return (
    <div>
      <SheetHead title={existing ? '纪念日' : '添加纪念日'} />
      <div className="row wrap gap-s" style={{ marginBottom: 14 }}>
        {[
          ['💞', '在一起', 'together'],
          ['🎂', `${bond.profile.name}的生日`, 'birthday'],
          ['🎂', '我的生日', 'birthday'],
          ['💍', '结婚纪念日', 'custom'],
          ['✈️', '第一次旅行', 'custom'],
        ].map(([e, t, k]) => (
          <button key={t} className="chip sm" onClick={() => setD({ ...d, emoji: e, title: t, kind: k as AnnivData['kind'] })}>
            {e} {t}
          </button>
        ))}
      </div>
      <div className="col" style={{ gap: 12 }}>
        <input className="input" placeholder="名字" value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} maxLength={30} />
        <input type="date" className="input" value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} />
        <Seg id="yr" value={d.yearly ? 'y' : 'n'} onChange={(v) => setD({ ...d, yearly: v === 'y' })} options={[{ v: 'y', label: '每年重复' }, { v: 'n', label: '只此一天（倒数/正数）' }]} />
      </div>
      <div className="row" style={{ marginTop: 20 }}>
        {existing && (
          <button
            className="btn danger"
            onClick={async () => {
              await engine.remove(existing.id);
              sheet(null);
            }}
          >
            <I.trash width={16} />
          </button>
        )}
        <button
          className="btn primary grow"
          disabled={!d.title.trim() || !d.date}
          onClick={async () => {
            await engine.put('anniv', bond.id, d, existing?.id);
            if (d.kind === 'together' && !bond.since) await engine.setBondMeta(bond.id, { relation: bond.relation, since: d.date });
            sheet(null);
          }}
        >
          保存
        </button>
      </div>
    </div>
  );
}

function CapsuleSheet({ bond }: { bond: Bond }) {
  const { engine, sheet, toast } = useApp();
  const [text, setText] = useState('');
  const [date, setDate] = useState(dayKey(Date.now() + 30 * DAY));
  return (
    <div>
      <SheetHead title="写一封时光信" />
      <div className="h-sub" style={{ marginBottom: 14 }}>
        写给未来某一天的 {bond.profile.name}。到那天之前，信是封着的。
      </div>
      <textarea className="textarea" style={{ minHeight: 160 }} autoFocus maxLength={2000} placeholder="亲爱的，当你读到这封信的时候…" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="field" style={{ marginTop: 14 }}>
        <label>开启日期</label>
        <input type="date" className="input" min={dayKey(Date.now() + DAY)} value={date} onChange={(e) => setDate(e.target.value)} />
        <div className="row wrap gap-s">
          {[
            ['一个月后', 30],
            ['半年后', 182],
            ['一年后', 365],
            ['五年后', 1826],
          ].map(([l, n]) => (
            <button key={l} className="chip sm" onClick={() => setDate(dayKey(Date.now() + (n as number) * DAY))}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <button
        className="btn primary block"
        style={{ marginTop: 20, height: 52 }}
        disabled={!text.trim()}
        onClick={async () => {
          const [y, m, d] = date.split('-').map(Number);
          await engine.put('capsule', bond.id, { text: text.trim(), openAt: new Date(y, m - 1, d, 9).getTime() });
          sheet(null);
          toast('封好了，寄往未来 💌');
          burst('glow', innerWidth / 2, innerHeight / 2);
        }}
      >
        封存并寄出
      </button>
    </div>
  );
}

function Letter({ c }: { c: Rec<'capsule'> }) {
  const { engine } = useApp();
  return (
    <div>
      <SheetHead title="时光信" />
      <motion.div initial={{ rotateX: -80, opacity: 0 }} animate={{ rotateX: 0, opacity: 1 }} transition={{ ...spring, stiffness: 120 }} className="card" style={{ background: 'linear-gradient(160deg, rgba(255,235,220,.09), rgba(255,255,255,.03))', padding: 26 }}>
        <div className="serif" style={{ fontSize: 17, lineHeight: 2, whiteSpace: 'pre-wrap', userSelect: 'text' }}>
          {c.data.text}
        </div>
        <div className="small muted" style={{ marginTop: 18, textAlign: 'right' }}>
          —— {engine.nameOf(c.by)}，写于 {new Date(c.ts).toLocaleDateString('zh-CN')}
        </div>
      </motion.div>
    </div>
  );
}

async function shareCard(engine: ReturnType<typeof useApp>['engine'], platform: ReturnType<typeof useApp>['platform'], bond: Bond, stats: NonNullable<ReturnType<typeof useStats>>) {
  const W = 1080;
  const H = 1440;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d')!;
  const bg = x.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#22122a');
  bg.addColorStop(1, '#07060a');
  x.fillStyle = bg;
  x.fillRect(0, 0, W, H);
  for (const [cx, cy, r, col] of [
    [260, 300, 520, 'rgba(255,77,115,.35)'],
    [860, 700, 480, 'rgba(143,125,255,.25)'],
    [500, 1200, 460, 'rgba(255,166,91,.22)'],
  ] as const) {
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, col);
    g.addColorStop(1, 'transparent');
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);
  }
  x.textAlign = 'center';
  x.fillStyle = 'rgba(246,240,233,.55)';
  x.font = '500 34px "PingFang SC","Microsoft YaHei",sans-serif';
  x.fillText('念念 · 我们的时光', W / 2, 170);
  x.font = '120px serif';
  x.fillText(`${engine.me!.profile.avatar}  ${bond.profile.avatar}`, W / 2, 370);
  x.fillStyle = '#f6f0e9';
  x.font = '600 64px "Songti SC","Noto Serif SC",serif';
  x.fillText(`${engine.me!.profile.name} & ${bond.profile.name}`, W / 2, 500);
  const days = bond.since ? daysBetween(bond.since) + 1 : undefined;
  const grad = x.createLinearGradient(300, 0, 780, 0);
  grad.addColorStop(0, '#ff4d73');
  grad.addColorStop(1, '#ffb36b');
  x.fillStyle = grad;
  x.font = '500 260px "Fraunces Variable",Georgia,serif';
  x.fillText(String(days ?? stats.total), W / 2, 820);
  x.fillStyle = 'rgba(246,240,233,.7)';
  x.font = '40px "PingFang SC","Microsoft YaHei",sans-serif';
  x.fillText(days ? '天 · 在一起' : '次 · 念着彼此', W / 2, 900);
  const items = [
    [String(stats.total), '一共念了'],
    [String(stats.streak), '红线连着'],
    [String(stats.resonance), '心有灵犀'],
  ];
  items.forEach(([v, l], i) => {
    const cx = 240 + i * 300;
    x.fillStyle = '#f6f0e9';
    x.font = '500 72px "Fraunces Variable",Georgia,serif';
    x.fillText(v, cx, 1090);
    x.fillStyle = 'rgba(246,240,233,.5)';
    x.font = '32px "PingFang SC","Microsoft YaHei",sans-serif';
    x.fillText(l, cx, 1145);
  });
  x.fillStyle = 'rgba(246,240,233,.35)';
  x.font = '30px "Songti SC","Noto Serif SC",serif';
  x.fillText('想起你，就捎一句', W / 2, 1330);
  await platform.saveImage(`nian-${dayKey(Date.now())}.png`, c.toDataURL('image/png'));
}

export function Moments() {
  const { engine, sheet, platform, toast } = useApp();
  const now = useNow(60000);
  const bond = engine.primary;
  const stats = useStats(bond);
  const [wish, setWish] = useState('');
  if (!bond || !stats) return <div className="page-inner"><Empty emoji="⏳" title="这里还没有两个人的记录" hint="系上以后，纪念日和来信都在这里。" /></div>;
  const me = engine.me!.pid;
  const days = bond.since ? daysBetween(bond.since, now) + 1 : undefined;
  const annivs = engine.list('anniv', bond.id).map((a) => ({ a, left: daysUntil(a.data.date, a.data.yearly, now) })).sort((x, y) => (x.left < 0 ? 1e9 : x.left) - (y.left < 0 ? 1e9 : y.left));
  const capsules = engine.list('capsule', bond.id);
  const wishes = engine.list('wish', bond.id).sort((a, b) => Number(a.data.done) - Number(b.data.done) || b.ts - a.ts);
  const feed = [...engine.list('thought', bond.id)].slice(0, 80);
  const groups = new Map<string, Rec<'thought'>[]>();
  for (const t of feed) (groups.get(dayKey(t.ts)) ?? groups.set(dayKey(t.ts), []).get(dayKey(t.ts))!).push(t);

  return (
    <div className="page-inner">
      <div className="row between">
        <div>
          <div className="h-eyebrow">时光</div>
          <div className="h-title">回头翻翻</div>
        </div>
        <button className="icon-btn" onClick={() => void shareCard(engine, platform, bond, stats).catch(() => toast('没能生成卡片，请稍后重试。'))} aria-label="生成分享卡片">
          <I.share />
        </button>
      </div>

      <div className="grid-4" style={{ marginTop: 20 }}>
        {[
          [days ?? '—', days ? '天 · 在一起' : '天（未设置）'],
          [stats.streak, '天 · 红线连着'],
          [stats.resonance, '次 · 心有灵犀'],
          [`${stats.echoRate}%`, '回响率'],
        ].map(([v, l], i) => (
          <Stagger key={l as string} i={i}>
            <div className="card tight" style={{ textAlign: 'center', padding: '16px 8px' }}>
              <div className="num thread-text" style={{ fontSize: 30, fontWeight: 500, lineHeight: 1.1 }}>
                {v}
              </div>
              <div className="small muted" style={{ marginTop: 4 }}>
                {l}
              </div>
            </div>
          </Stagger>
        ))}
      </div>

      <div className="card section" style={{ marginTop: 14 }}>
        <div className="row between" style={{ marginBottom: 12 }}>
          <b style={{ fontWeight: 600 }}>念的轨迹</b>
          <span className="small muted">
            本月 {stats.month} 念 · 回应中位 {fmtDur(stats.median)}
          </span>
        </div>
        <Heatmap heat={stats.heat} />
      </div>

      <div className="section">
        <div className="section-h">
          <h3>纪念日</h3>
          <button className="more" onClick={() => sheet(<AnnivSheet bond={bond} />)}>
            + 添加
          </button>
        </div>
        <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 4, scrollbarWidth: 'none' }}>
          {annivs.map(({ a, left }, i) => (
            <Stagger key={a.id} i={i}>
              <button className="card tight hover" style={{ width: 150, textAlign: 'left', flex: 'none' }} onClick={() => sheet(<AnnivSheet bond={bond} existing={a} />)}>
                <div style={{ fontSize: 24 }}>{a.data.emoji}</div>
                <div className="ellipsis" style={{ fontWeight: 600, marginTop: 6 }}>
                  {a.data.title}
                </div>
                <div className="num" style={{ fontSize: 26, marginTop: 4 }}>
                  {left === 0 ? <span className="thread-text">今天</span> : left > 0 ? <>
                    {left}
                    <span className="small muted"> 天后</span>
                  </> : <>
                    {-left}
                    <span className="small muted"> 天了</span>
                  </>}
                </div>
              </button>
            </Stagger>
          ))}
          {!annivs.length && (
            <button className="card tight hover" style={{ width: '100%', textAlign: 'center', color: 'var(--ink-3)' }} onClick={() => sheet(<AnnivSheet bond={bond} />)}>
              💞 记下在一起的日子、彼此的生日
            </button>
          )}
        </div>
      </div>

      <div className="section">
        <div className="section-h">
          <h3>时光信</h3>
          <button className="more" onClick={() => sheet(<CapsuleSheet bond={bond} />)}>
            + 写一封
          </button>
        </div>
        <div className="list">
          {capsules.map((c, i) => {
            const open = c.data.openAt <= now || c.by === me;
            const left = Math.ceil((c.data.openAt - now) / DAY);
            return (
              <Stagger key={c.id} i={i}>
                <motion.button whileTap={{ scale: 0.98 }} className="card tight hover row" style={{ width: '100%', textAlign: 'left' }} onClick={() => open && sheet(<Letter c={c} />)}>
                  <div className="emoji-tile">{c.data.openAt <= now ? '💌' : '🔒'}</div>
                  <div className="grow">
                    <div style={{ fontWeight: 500 }}>
                      {c.by === me ? `写给 ${bond.profile.name}` : `来自 ${bond.profile.name}`}
                    </div>
                    <div className="small muted">{c.data.openAt <= now ? `已于 ${new Date(c.data.openAt).toLocaleDateString('zh-CN')} 开启` : `${left} 天后开启 · ${new Date(c.data.openAt).toLocaleDateString('zh-CN')}`}</div>
                  </div>
                  {open && <I.chevron width={16} style={{ color: 'var(--ink-3)' }} />}
                </motion.button>
              </Stagger>
            );
          })}
          {!capsules.length && <div className="small muted" style={{ padding: '0 4px' }}>给未来的 TA 写一封信，到那天才能拆开。</div>}
        </div>
      </div>

      <div className="section">
        <div className="section-h">
          <h3>心问集</h3>
          <span className="more">每天一问 · 都写下才揭晓</span>
        </div>
        <QuestionArchive bond={bond} />
      </div>

      <div className="section">
        <div className="section-h">
          <h3>一起要做的事</h3>
          <span className="more">
            {wishes.filter((w) => w.data.done).length}/{wishes.length}
          </span>
        </div>
        <div className="card tight">
          <div className="row">
            <input className="input grow" placeholder="看一次极光、学会做她爱吃的菜…" value={wish} maxLength={60} onChange={(e) => setWish(e.target.value)} onKeyDown={async (e) => {
              if (e.key === 'Enter' && wish.trim()) {
                await engine.put('wish', bond.id, { text: wish.trim(), done: false, emoji: '✨' });
                setWish('');
              }
            }} />
            <button className="icon-btn" disabled={!wish.trim()} onClick={async () => {
              await engine.put('wish', bond.id, { text: wish.trim(), done: false, emoji: '✨' });
              setWish('');
            }}>
              <I.plus />
            </button>
          </div>
          {wishes.map((w) => (
            <motion.div layout key={w.id} className="setting">
              <motion.button
                whileTap={{ scale: 0.8 }}
                disabled={w.by !== me}
                onClick={async (e) => {
                  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  if (!w.data.done) burst('sparkle', r.left + 12, r.top + 12, 0.6);
                  await engine.put('wish', bond.id, { ...w.data, done: !w.data.done }, w.id);
                }}
                style={{ width: 24, height: 24, borderRadius: 8, border: '1.5px solid var(--line-2)', display: 'grid', placeItems: 'center', background: w.data.done ? 'var(--thread)' : 'transparent', color: '#fff', flex: 'none' }}
              >
                {w.data.done && <I.check width={14} />}
              </motion.button>
              <div className="t" style={{ textDecoration: w.data.done ? 'line-through' : undefined, color: w.data.done ? 'var(--ink-3)' : undefined }}>
                {w.data.text}
                <small style={{ display: 'block' }}>{engine.nameOf(w.by)} 许下 · {relTime(w.ts, now)}</small>
              </div>
              {w.by === me && (
                <button className="icon-btn" style={{ width: 30, height: 30 }} onClick={() => engine.remove(w.id)}>
                  <I.close width={14} />
                </button>
              )}
            </motion.div>
          ))}
        </div>
      </div>

      <div className="section">
        <div className="section-h">
          <h3>足迹</h3>
          <span className="more">{stats.reminders} 次嘱托被回应</span>
        </div>
        {[...groups.entries()].map(([day, items]) => (
          <div key={day} style={{ marginBottom: 18 }}>
            <div className="h-eyebrow" style={{ margin: '0 4px 8px' }}>
              {day === dayKey(now) ? '今天' : day === dayKey(now - DAY) ? '昨天' : day}
            </div>
            <div className="col" style={{ gap: 6 }}>
              {items.map((t) => {
                const mine = t.by === me;
                return (
                  <div key={t.id} className="row" style={{ justifyContent: mine ? 'flex-end' : 'flex-start', gap: 8 }}>
                    {!mine && <Avatar emoji={bond.profile.avatar} color={bond.profile.color} size={26} />}
                    <div style={{ maxWidth: '72%', padding: '9px 14px', borderRadius: 18, borderBottomRightRadius: mine ? 6 : 18, borderBottomLeftRadius: mine ? 18 : 6, background: mine ? 'var(--thread-soft)' : 'var(--glass-2)', border: '1px solid var(--line)' }}>
                      <div>{t.data.text}</div>
                      <div className="small muted" style={{ fontSize: 11 }}>
                        {new Date(t.ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
        {!feed.length && <Empty emoji="🌱" title="还没有足迹" />}
      </div>
    </div>
  );
}
