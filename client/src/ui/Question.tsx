import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { QUESTIONS, questionIndex } from '../core/copy';
import { dayKey } from '../core/schedule';
import type { Bond, Rec } from '../core/types';
import { burst } from './fx';
import { Avatar, spring, useApp } from './kit';
import { effectiveScopes, noteFor } from '../core/yuelao';
import { ZhuPi } from './YueLao';

function Bubble({ who, text, color, avatar, sealed, hint }: { who: string; text?: string; color: string; avatar: string; sealed?: boolean; hint?: string }) {
  return (
    <div className="q-ans">
      <Avatar emoji={avatar} color={color} size={28} />
      <div className="grow">
        <small>{who}</small>
        <AnimatePresence mode="wait" initial={false}>
          {sealed ? (
            <motion.div key="sealed" className="q-sealed" exit={{ opacity: 0, filter: 'blur(10px)' }}>
              <span aria-hidden>{text ? '••••••••••••••' : '· · ·'}</span>
              <em>{hint}</em>
            </motion.div>
          ) : (
            <motion.p key="open" initial={{ opacity: 0, filter: 'blur(8px)', y: 4 }} animate={{ opacity: 1, filter: 'blur(0px)', y: 0 }} transition={{ duration: 0.6 }}>
              {text}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

/** 心问 · today's shared question. An answer stays sealed until the other person answers too. */
export function DailyQuestion({ bond, now }: { bond: Bond; now: number }) {
  const { engine, toast, yl } = useApp();
  const me = engine.me!;
  const day = dayKey(now);
  const q = questionIndex(day);
  const mine = engine.answerOf(bond.id, day, me.pid);
  const theirs = engine.answerOf(bond.id, day, bond.pid);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const d = new Date(now);
  const note = noteFor(engine, bond.id, 'q', day);
  const scopes = effectiveScopes(engine, bond);
  const epigraph = scopes.has('question') ? engine.list('verse', bond.id).find((v) => Date.now() - v.ts < 3 * 86400e3) : undefined;
  useEffect(() => {
    if (mine && theirs && !note) void yl.questionNote(bond, day).catch(() => undefined);
  }, [mine, theirs, note, yl, bond, day]);

  const submit = async (e: React.MouseEvent) => {
    if (!text.trim()) return;
    setBusy(true);
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    try {
      await engine.answer(bond.id, day, q, text.trim());
      setText('');
      if (theirs) {
        burst('resonance', r.left + r.width / 2, r.top - 40, 0.8);
        toast('两份答案都到了。');
      } else toast(`已保存。等 ${bond.profile.name} 也写好，你们就能交换答案。`);
    } catch {
      toast('没能保存答案，写下的内容还在。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.div className="card q-card" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={spring}>
      <div className="q-glow" />
      <div className="row between" style={{ position: 'relative' }}>
        <span className="h-eyebrow">今日心问</span>
        <span className="small muted">
          {d.getMonth() + 1}月{d.getDate()}日
        </span>
      </div>
      {epigraph && (
        <div className="q-epigraph serif">
          {epigraph.data.text}
          <small>{epigraph.data.author}</small>
        </div>
      )}
      <div className="q-text serif">{QUESTIONS[q]}</div>
      {!mine ? (
        <>
          <textarea className="textarea q-input" rows={2} maxLength={600} placeholder="想到什么，就写什么。" aria-label="今天的答案" value={text} onChange={(e) => setText(e.target.value)} />
          <div className="row between" style={{ marginTop: 10, position: 'relative' }}>
            <span className="small muted">{theirs ? `${bond.profile.name} 已作答 · 写下你的，就能看见` : '两个人都写下，答案才会揭晓'}</span>
            <button className="btn primary small" disabled={!text.trim() || busy} onClick={submit}>
              保存答案
            </button>
          </div>
        </>
      ) : (
        <div className="col" style={{ gap: 10, marginTop: 14, position: 'relative' }}>
          <Bubble who="我" text={mine.data.text} color={me.profile.color} avatar={me.profile.avatar} />
          <Bubble who={bond.profile.name} text={theirs?.data.text} color={bond.profile.color} avatar={bond.profile.avatar} sealed={!theirs} hint={`等 ${bond.profile.name} 落笔`} />
          {theirs && note && <ZhuPi text={note.data.text} delay={0.5} />}
        </div>
      )}
    </motion.div>
  );
}

/** Past questions, newest first. A partner's answer stays sealed on days you skipped. */
export function QuestionArchive({ bond }: { bond: Bond }) {
  const { engine } = useApp();
  const me = engine.me!.pid;
  const byDay = new Map<string, { mine?: Rec<'answer'>; theirs?: Rec<'answer'> }>();
  for (const a of engine.list('answer', bond.id)) {
    if (a.by !== me && a.by !== bond.pid) continue;
    const e = byDay.get(a.data.day) ?? {};
    if (a.by === me) e.mine = a;
    else e.theirs = a;
    byDay.set(a.data.day, e);
  }
  const days = [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 30);
  if (!days.length) return <div className="small muted" style={{ padding: '0 4px' }}>每天一个问题。两个人都写下，答案才会揭晓。</div>;
  return (
    <div className="list">
      {days.map(([day, e]) => {
        const q = (e.mine ?? e.theirs)!.data.q;
        return (
          <div key={day} className="card tight">
            <div className="small muted">{day}</div>
            <div className="serif" style={{ fontSize: 16, margin: '4px 0 10px' }}>
              {QUESTIONS[q] ?? QUESTIONS[questionIndex(day)]}
            </div>
            <div className="col" style={{ gap: 8 }}>
              <Bubble who="我" text={e.mine?.data.text ?? '没有作答'} color={engine.me!.profile.color} avatar={engine.me!.profile.avatar} />
              <Bubble who={bond.profile.name} text={e.theirs?.data.text} color={bond.profile.color} avatar={bond.profile.avatar} sealed={!e.theirs || !e.mine} hint={!e.theirs ? 'TA 没有作答' : '那天你没写，所以看不见'} />
              {e.mine && e.theirs && noteFor(engine, bond.id, 'q', day) && <ZhuPi text={noteFor(engine, bond.id, 'q', day)!.data.text} />}
            </div>
          </div>
        );
      })}
    </div>
  );
}
