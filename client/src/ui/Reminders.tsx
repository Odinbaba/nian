import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { inspire } from '../core/copy';
import { guessEmoji, parseReminder } from '../core/nlp';
import { Seal } from './YueLao';
import { dayKey, describeMoment, describeSchedule, fmtHM, nextOccurrence, relTime } from '../core/schedule';
import type { Rec, ReminderData, Schedule, Target } from '../core/types';
import { I } from './icons';
import { Avatar, EMOJIS, Empty, Seg, SheetHead, Stagger, Toggle, spring, useApp, useNow } from './kit';

const WD = ['一', '二', '三', '四', '五', '六', '日'];
const LEADS = [5, 15, 30, 60, 1440];
const leadText = (m: number) => (m >= 1440 ? `${m / 1440} 天` : m >= 60 ? `${m / 60} 小时` : `${m} 分`);

function toLocalInput(ts: number) {
  const d = new Date(ts);
  return `${dayKey(ts)}T${fmtHM(d.getHours(), d.getMinutes())}`;
}

function targetsFor(t: Target, me: string, partner?: string) {
  if (t === 'me' || !partner) return [me];
  if (t === 'partner') return [partner];
  return [me, partner];
}
function targetOf(d: ReminderData, me: string): Target {
  if (d.targets.length > 1) return 'both';
  return d.targets[0] === me ? 'me' : 'partner';
}

function TimesEditor({ times, onChange }: { times: string[]; onChange(t: string[]): void }) {
  return (
    <div className="row wrap gap-s">
      {times.map((t, i) => (
        <div key={i} className="row" style={{ gap: 4 }}>
          <input type="time" className="input" style={{ width: 120, padding: '9px 12px' }} value={t} onChange={(e) => onChange(times.map((x, j) => (j === i ? e.target.value : x)).sort())} />
          {times.length > 1 && (
            <button className="icon-btn" style={{ width: 32, height: 32 }} onClick={() => onChange(times.filter((_, j) => j !== i))}>
              <I.close width={14} />
            </button>
          )}
        </div>
      ))}
      {times.length < 8 && (
        <button className="chip sm" onClick={() => onChange([...times, '12:00'].sort())}>
          <I.plus width={14} /> 时间
        </button>
      )}
    </div>
  );
}

function DaysPicker({ days, onChange }: { days: number[]; onChange(d: number[]): void }) {
  return (
    <div className="row" style={{ gap: 6 }}>
      {WD.map((w, i) => {
        const d = i + 1;
        const on = days.includes(d);
        return (
          <motion.button key={d} whileTap={{ scale: 0.88 }} onClick={() => onChange(on ? days.filter((x) => x !== d) : [...days, d].sort())} style={{ flex: 1, height: 40, borderRadius: 12, background: on ? 'var(--thread)' : 'var(--glass)', color: on ? '#fff' : 'var(--ink-2)', border: '1px solid var(--line)', fontWeight: 600 }}>
            {w}
          </motion.button>
        );
      })}
    </div>
  );
}

function ScheduleEditor({ s, onChange }: { s: Schedule; onChange(s: Schedule): void }) {
  const times = 'times' in s ? s.times : ['09:00'];
  const now = new Date();
  const set = (type: Schedule['type']) => {
    switch (type) {
      case 'once':
        return onChange({ type, at: s.type === 'once' ? s.at : Date.now() + 3600e3 });
      case 'daily':
        return onChange({ type, times });
      case 'weekly':
        return onChange({ type, days: s.type === 'weekly' ? s.days : [1, 2, 3, 4, 5], times });
      case 'monthly':
        return onChange({ type, day: now.getDate(), times });
      case 'yearly':
        return onChange({ type, month: now.getMonth() + 1, day: now.getDate(), times });
      case 'interval':
        return onChange({ type, every: 120, start: '09:00', end: '21:00' });
    }
  };
  return (
    <div className="col" style={{ gap: 12 }}>
      <Seg
        id="sched"
        value={s.type}
        onChange={set}
        options={[
          { v: 'once', label: '一次' },
          { v: 'daily', label: '每天' },
          { v: 'weekly', label: '每周' },
          { v: 'monthly', label: '每月' },
          { v: 'yearly', label: '每年' },
          { v: 'interval', label: '间隔' },
        ]}
      />
      <AnimatePresence mode="wait">
        <motion.div key={s.type} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }} className="col" style={{ gap: 12 }}>
          {s.type === 'once' && (
            <>
              <input type="datetime-local" className="input" value={toLocalInput(s.at)} onChange={(e) => e.target.value && onChange({ type: 'once', at: new Date(e.target.value).getTime() })} />
              <div className="row wrap gap-s">
                {[
                  ['10 分钟后', 10],
                  ['1 小时后', 60],
                  ['今晚 8 点', -1],
                  ['明早 9 点', -2],
                ].map(([l, m]) => (
                  <button
                    key={l}
                    className="chip sm"
                    onClick={() => {
                      const d = new Date();
                      let at = Date.now() + (m as number) * 60e3;
                      if (m === -1) at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 20).getTime();
                      if (m === -2) at = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 9).getTime();
                      onChange({ type: 'once', at });
                    }}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </>
          )}
          {s.type === 'weekly' && <DaysPicker days={s.days} onChange={(days) => onChange({ ...s, days })} />}
          {s.type === 'monthly' && (
            <div className="row">
              <span className="muted">每月</span>
              <input type="number" min={1} max={31} className="input" style={{ width: 90 }} value={s.day} onChange={(e) => onChange({ ...s, day: Math.max(1, Math.min(31, Number(e.target.value) || 1)) })} />
              <span className="muted">日</span>
            </div>
          )}
          {s.type === 'yearly' && (
            <input
              type="date"
              className="input"
              value={`${now.getFullYear()}-${String(s.month).padStart(2, '0')}-${String(s.day).padStart(2, '0')}`}
              onChange={(e) => {
                const [, m, d] = e.target.value.split('-').map(Number);
                if (m && d) onChange({ ...s, month: m, day: d });
              }}
            />
          )}
          {s.type === 'interval' ? (
            <>
              <div className="row wrap gap-s">
                {[30, 60, 90, 120, 180].map((m) => (
                  <button key={m} className={`chip sm ${s.every === m ? 'on' : ''}`} onClick={() => onChange({ ...s, every: m })}>
                    每 {m % 60 ? `${m} 分钟` : `${m / 60} 小时`}
                  </button>
                ))}
              </div>
              <div className="row">
                <input type="time" className="input" value={s.start} onChange={(e) => onChange({ ...s, start: e.target.value })} />
                <span className="muted">至</span>
                <input type="time" className="input" value={s.end} onChange={(e) => onChange({ ...s, end: e.target.value })} />
              </div>
              <DaysPicker days={s.days ?? [1, 2, 3, 4, 5, 6, 7]} onChange={(days) => onChange({ ...s, days })} />
            </>
          ) : (
            s.type !== 'once' && <TimesEditor times={s.times} onChange={(t) => onChange({ ...s, times: t } as Schedule)} />
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

export function Composer({ initial, existing }: { initial?: Partial<ReminderData> & { target?: Target }; existing?: Rec<'reminder'> }) {
  const { engine, sheet, toast } = useApp();
  const me = engine.me!.pid;
  const bond = engine.primary;
  const d0 = existing?.data;
  const [title, setTitle] = useState(d0?.title ?? initial?.title ?? '');
  const [emoji, setEmoji] = useState(d0?.emoji ?? initial?.emoji ?? '🔔');
  const [note, setNote] = useState(d0?.note ?? '');
  const [target, setTarget] = useState<Target>(d0 ? targetOf(d0, me) : (initial?.target ?? (bond ? 'partner' : 'me')));
  const [schedule, setSchedule] = useState<Schedule>(d0?.schedule ?? initial?.schedule ?? { type: 'once', at: Date.now() + 3600e3 });
  const [pre, setPre] = useState<number[]>(d0?.pre ?? initial?.pre ?? []);
  const [ritual, setRitual] = useState(d0?.ritual ?? initial?.ritual ?? false);
  const [picking, setPicking] = useState(false);
  const pname = bond?.profile.name ?? 'TA';
  const next = nextOccurrence(schedule);

  const save = async () => {
    const data: ReminderData = { title: title.trim(), emoji, note: note.trim() || undefined, targets: targetsFor(target, me, bond?.pid), schedule, pre, ritual: target === 'both' && schedule.type !== 'once' && ritual, paused: d0?.paused };
    const bid = target === 'me' && !existing?.bond ? null : (existing?.bond ?? bond?.id ?? null);
    await engine.put('reminder', bid, data, existing?.id);
    toast(target === 'me' ? '已记下' : `已嘱托给${target === 'both' ? '你们' : pname}`);
    sheet(null);
  };

  return (
    <div>
      <SheetHead title={existing ? '修改嘱托' : '新的嘱托'} />
      <div className="row" style={{ gap: 10 }}>
        <motion.button whileTap={{ scale: 0.9 }} className="emoji-tile" style={{ width: 54, height: 54, fontSize: 26 }} onClick={() => setPicking(!picking)}>
          {emoji}
        </motion.button>
        <input
          className="input grow"
          autoFocus={!existing}
          placeholder="要记得的事"
          maxLength={60}
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            if (!picking) setEmoji(guessEmoji(e.target.value));
          }}
          style={{ height: 54, fontSize: 17 }}
        />
      </div>
      <AnimatePresence>
        {picking && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} style={{ overflow: 'hidden' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(10, 1fr)', gap: 4, paddingTop: 10 }}>
              {EMOJIS.map((e) => (
                <button
                  key={e}
                  onClick={() => {
                    setEmoji(e);
                    setPicking(false);
                  }}
                  style={{ aspectRatio: '1', fontSize: 20, borderRadius: 10, background: e === emoji ? 'var(--glass-3)' : 'transparent' }}
                >
                  {e}
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {bond && (
        <div className="field" style={{ marginTop: 18 }}>
          <label>提醒谁</label>
          <Seg
            id="target"
            value={target}
            onChange={setTarget}
            options={[
              { v: 'me', label: '自己' },
              { v: 'partner', label: pname },
              { v: 'both', label: '我们一起' },
            ]}
          />
        </div>
      )}

      <div className="field" style={{ marginTop: 18 }}>
        <label>什么时候</label>
        <ScheduleEditor s={schedule} onChange={setSchedule} />
        <div className="small muted" style={{ paddingLeft: 4 }}>
          {next ? `下一次：${describeMoment(next)}（${target === 'me' ? '' : '对方'}本地时间）` : '这个时间已经过去了'}
        </div>
      </div>

      <div className="field" style={{ marginTop: 18 }}>
        <label>提前提醒</label>
        <div className="row wrap gap-s">
          {LEADS.map((m) => (
            <button key={m} className={`chip sm ${pre.includes(m) ? 'on' : ''}`} onClick={() => setPre(pre.includes(m) ? pre.filter((x) => x !== m) : [...pre, m].sort((a, b) => b - a))}>
              提前 {leadText(m)}
            </button>
          ))}
        </div>
      </div>

      <div className="field" style={{ marginTop: 18 }}>
        <label className="row between" style={{ display: 'flex' }}>
          <span>附一句话</span>
          <button className="small" style={{ color: 'var(--rose-2)', display: 'flex', alignItems: 'center', gap: 4 }} onClick={() => setNote(inspire(title, Math.floor(Math.random() * 1e6)))}>
            <I.sparkle width={14} /> 灵感
          </button>
        </label>
        <input className="input" placeholder="例如：伞在门边的柜子上" maxLength={80} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>

      {target === 'both' && schedule.type !== 'once' && (
        <div className="setting" style={{ marginTop: 8 }}>
          <div className="ico">
            <I.fire />
          </div>
          <div className="t">
            <b>设为仪式</b>
            <small>两个人都完成才算一天，连续天数会点亮</small>
          </div>
          <Toggle on={ritual} onChange={setRitual} />
        </div>
      )}

      <button className="btn primary block" style={{ marginTop: 22, height: 54 }} disabled={!title.trim() || !next} onClick={() => void save()}>
        {existing ? '保存' : target === 'me' ? '记下' : '嘱托'}
      </button>
    </div>
  );
}

function streak(engine: ReturnType<typeof useApp>['engine'], r: Rec<'reminder'>) {
  const byDay = new Map<string, Set<string>>();
  for (const e of engine.eventsFor(r.id)) if (e.data.action === 'done' || e.data.action === 'ack') (byDay.get(dayKey(e.data.occ)) ?? byDay.set(dayKey(e.data.occ), new Set()).get(dayKey(e.data.occ))!).add(e.by);
  let n = 0;
  const d = new Date();
  if (!(byDay.get(dayKey(d.getTime()))?.size === r.data.targets.length)) d.setDate(d.getDate() - 1);
  while (byDay.get(dayKey(d.getTime()))?.size === r.data.targets.length) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

function Detail({ r }: { r: Rec<'reminder'> }) {
  const { engine, sheet, toast } = useApp();
  const evs = engine.eventsFor(r.id).sort((a, b) => b.ts - a.ts);
  const label = { ack: '知道啦', done: '完成了', snooze: '稍后再说', skip: '跳过' };
  const mine = r.by === engine.me!.pid;
  return (
    <div>
      <SheetHead title={`${r.data.emoji} ${r.data.title}`} />
      <div className="card tight">
        <div className="small muted">{describeSchedule(r.data.schedule)}</div>
        {r.data.note && <div style={{ marginTop: 6 }}>“{r.data.note}”</div>}
        <div className="small muted" style={{ marginTop: 6 }}>
          由 {engine.nameOf(r.by)} 创建 · {relTime(r.ts)}
        </div>
      </div>
      <div className="section" style={{ marginTop: 20 }}>
        <div className="section-h">
          <h3>回响</h3>
        </div>
        {evs.length ? (
          <div className="list">
            {evs.slice(0, 30).map((e) => (
              <div key={e.id} className="row small" style={{ gap: 10 }}>
                <Avatar emoji={engine.avatarOf(e.by)} size={26} color={e.by === engine.me!.pid ? engine.me!.profile.color : engine.primary?.profile.color} />
                <span className="grow">
                  {engine.nameOf(e.by)} {label[e.data.action]}
                </span>
                <span className="muted">{relTime(e.ts)}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="small muted" style={{ paddingLeft: 4 }}>
            还没有人确认这条嘱托。
          </div>
        )}
      </div>
      {mine && (
        <div className="row" style={{ marginTop: 22 }}>
          <button className="btn grow" onClick={() => sheet(<Composer existing={r} />)}>
            <I.edit width={16} /> 修改
          </button>
          <button
            className="btn grow"
            onClick={async () => {
              await engine.put('reminder', r.bond, { ...r.data, paused: !r.data.paused }, r.id);
              sheet(null);
              toast(r.data.paused ? '已恢复' : '已暂停');
            }}
          >
            {r.data.paused ? <I.play width={16} /> : <I.pause width={16} />} {r.data.paused ? '恢复' : '暂停'}
          </button>
          <button
            className="btn danger"
            onClick={async () => {
              await engine.remove(r.id);
              sheet(null);
              toast('已删除');
            }}
          >
            <I.trash width={16} />
          </button>
        </div>
      )}
    </div>
  );
}

export function Reminders() {
  const { engine, sheet, toast, yl } = useApp();
  const [ylCan, setYlCan] = useState(false);
  const [asking, setAsking] = useState(false);
  const now = useNow();
  const me = engine.me!.pid;
  const bond = engine.primary;
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'partner' | 'me' | 'both'>('all');
  const parsed = useMemo(() => (q.trim().length > 1 ? parseReminder(q, Date.now(), bond?.profile.name) : null), [q, bond]);

  const all = engine.list('reminder').filter((r) => !bond || r.bond === bond.id || r.bond === null || r.data.targets.includes(me));
  const list = all
    .filter((r) => filter === 'all' || targetOf(r.data, me) === filter)
    .map((r) => ({ r, next: r.data.paused ? undefined : nextOccurrence(r.data.schedule, now) }))
    .sort((a, b) => (a.next ?? Infinity) - (b.next ?? Infinity));

  const quickAdd = async () => {
    if (!parsed) return;
    if (!parsed.confident || (!bond && parsed.target !== 'me')) {
      sheet(<Composer initial={{ ...parsed, schedule: parsed.schedule ?? undefined }} />);
      return;
    }
    await engine.put('reminder', parsed.target === 'me' ? null : bond!.id, { title: parsed.title, emoji: parsed.emoji, targets: targetsFor(parsed.target, me, bond?.pid), schedule: parsed.schedule!, pre: parsed.pre, ritual: parsed.ritual });
    toast(parsed.target === 'me' ? '已记下' : '已嘱托');
    setQ('');
  };

  useEffect(() => void yl.can(bond, 'remind').then(setYlCan), [yl, bond]);
  const askYueLao = async () => {
    setAsking(true);
    try {
      const draft = await yl.remind(q.trim());
      if (!draft) throw new Error('unparsed');
      sheet(<Composer initial={{ ...parsed!, ...draft, schedule: draft.schedule ?? parsed?.schedule ?? undefined }} />);
    } catch {
      toast('月老也没看明白，请手动补全。');
    } finally {
      setAsking(false);
    }
  };

  const pname = bond?.profile.name ?? 'TA';
  return (
    <div className="page-inner">
      <div className="row between">
        <div>
          <div className="h-eyebrow">嘱托</div>
          <div className="h-title">有件事，别忘了</div>
        </div>
        <button className="icon-btn" style={{ width: 46, height: 46, borderRadius: 16, background: 'var(--thread)', color: '#fff', border: 0 }} onClick={() => sheet(<Composer />)} aria-label="新建">
          <I.plus />
        </button>
      </div>

      <div className="card" style={{ marginTop: 20, padding: 8 }}>
        <div className="row" style={{ gap: 6 }}>
          <I.sparkle width={20} style={{ color: 'var(--rose-2)', marginLeft: 10, flex: 'none' }} />
          <input className="input grow" style={{ border: 0, background: 'transparent', boxShadow: 'none' }} aria-label="用一句话添加嘱托" placeholder="例如：明天下午三点提醒我带伞" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && void quickAdd()} />
          <AnimatePresence>
            {parsed && (
              <motion.button initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }} className="btn primary small" onClick={() => void quickAdd()}>
                {parsed.confident ? '记下' : '补全'}
              </motion.button>
            )}
          </AnimatePresence>
        </div>
        <AnimatePresence>
          {parsed && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} style={{ overflow: 'hidden' }}>
              <div className="row wrap gap-s" style={{ padding: '8px 8px 4px' }}>
                <span className="chip sm on">
                  {parsed.emoji} {parsed.title}
                </span>
                <span className="chip sm">⏰ {parsed.schedule ? describeSchedule(parsed.schedule) : '需要填写时间'}</span>
                <span className="chip sm">👤 {parsed.target === 'me' ? '自己' : parsed.target === 'both' ? '我们一起' : pname}</span>
                {parsed.pre.map((p) => (
                  <span key={p} className="chip sm">
                    提前 {leadText(p)}
                  </span>
                ))}
                {parsed.ritual && <span className="chip sm">🔥 仪式</span>}
              </div>
              <div className="row between" style={{ padding: '2px 10px 6px', gap: 8 }}>
                <span className="small muted">时间和对象在本机解析；发给对方时，提醒会加密。</span>
                {ylCan && !parsed.confident && (
                  <button className="yl-polish-btn" disabled={asking} onClick={() => void askYueLao()}>
                    <Seal small />
                    {asking ? '斟酌中' : '请月老看看'}
                  </button>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {bond && (
        <div style={{ marginTop: 18 }}>
          <Seg
            id="rf"
            value={filter}
            onChange={setFilter}
            options={[
              { v: 'all', label: '全部' },
              { v: 'partner', label: `给${pname}` },
              { v: 'me', label: '给我' },
              { v: 'both', label: '一起' },
            ]}
          />
        </div>
      )}

      <div className="list" style={{ marginTop: 16 }}>
        <AnimatePresence initial={false}>
          {list.map(({ r, next }, i) => {
            const t = targetOf(r.data, me);
            const last = engine.eventsFor(r.id).sort((a, b) => b.ts - a.ts)[0];
            const st = r.data.ritual ? streak(engine, r) : 0;
            return (
              <motion.div key={r.id} layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96 }} transition={{ ...spring, delay: Math.min(i, 10) * 0.03 }}>
                <motion.button whileTap={{ scale: 0.985 }} className="card tight hover row" style={{ width: '100%', textAlign: 'left', opacity: r.data.paused ? 0.55 : 1 }} onClick={() => sheet(<Detail r={r} />)}>
                  <div className="emoji-tile" style={{ background: t === 'partner' ? 'rgba(255,93,122,.12)' : t === 'both' ? 'rgba(255,179,107,.12)' : undefined }}>
                    {r.data.emoji}
                  </div>
                  <div className="grow">
                    <div className="row" style={{ gap: 8 }}>
                      <b className="ellipsis" style={{ fontWeight: 600 }}>
                        {r.data.title}
                      </b>
                      {st > 0 && <span className="chip sm" style={{ height: 22, padding: '0 8px' }}>🔥 {st}</span>}
                    </div>
                    <div className="small muted ellipsis">
                      {r.data.paused ? '已暂停 · ' : ''}
                      {describeSchedule(r.data.schedule)}
                    </div>
                    {last && (
                      <div className="small" style={{ color: last.data.action === 'snooze' ? 'var(--amber)' : 'var(--mint)', marginTop: 2 }}>
                        {engine.nameOf(last.by)} {last.data.action === 'snooze' ? '稍后再说' : last.data.action === 'done' ? '完成了' : '知道啦'} · {relTime(last.ts, now)}
                      </div>
                    )}
                  </div>
                  <div style={{ textAlign: 'right', flex: 'none' }}>
                    <div className="row" style={{ justifyContent: 'flex-end', gap: -6 }}>
                      {r.data.targets.map((p) => (
                        <div key={p} style={{ marginLeft: -8 }}>
                          <Avatar emoji={engine.avatarOf(p)} color={p === me ? engine.me!.profile.color : bond?.profile.color} size={26} />
                        </div>
                      ))}
                    </div>
                    {next && (
                      <div className="small muted" style={{ marginTop: 4 }}>
                        {describeMoment(next, now)}
                      </div>
                    )}
                  </div>
                </motion.button>
              </motion.div>
            );
          })}
        </AnimatePresence>
        {!list.length && (
          <Stagger>
            <Empty emoji="🔔" title="暂时没有要提醒的事" hint="下次怕忘了什么，就在这里记一笔。" />
          </Stagger>
        )}
      </div>
    </div>
  );
}
