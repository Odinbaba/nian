import type { Engine } from '../core/engine';
import { PRESETS, QUESTIONS, questionIndex } from '../core/copy';
import { dayKey, daysBetween, inQuiet, occurrences } from '../core/schedule';
import type { DockState } from '../platform';

const DOCK_PRESETS = ['miss', 'hug', 'night', 'water'];

/** A small, display-only snapshot for the desktop corner companion. */
export function buildDockState(engine: Engine, unread: number, now = Date.now()): DockState {
  const me = engine.me;
  const bond = engine.primary;
  const presence = bond ? engine.presenceOf(bond.pid) : undefined;
  const day = dayKey(now);
  const next = me
    ? engine
        .list('reminder')
        .filter((r) => !r.data.paused && (!bond || r.bond === bond.id || r.bond === null))
        .flatMap((r) => occurrences(r.data.schedule, now, 1, 36 * 3600e3).map((at) => ({ r, at })))
        .sort((a, b) => a.at - b.at)[0]
    : undefined;
  return {
    me: me && { name: me.profile.name, avatar: me.profile.avatar, color: me.profile.color },
    partner: bond && {
      name: bond.profile.name,
      avatar: bond.profile.avatar,
      color: bond.profile.color,
      status: presence?.status || undefined,
      emoji: presence?.emoji || undefined,
      statusAt: engine.presenceAt(bond.pid),
      quiet: inQuiet(presence?.quiet, now),
    },
    days: bond?.since ? daysBetween(bond.since, now) + 1 : undefined,
    together: bond?.relation === 'lover' ? '在一起' : '相识',
    streak: bond && me ? engine.streak(bond.id, now) : 0,
    resonance: bond && me ? engine.resonances(bond.id) : 0,
    online: engine.status === 'online',
    unread,
    mutedUntil: engine.settings.mutedUntil ?? 0,
    question:
      bond && me
        ? { text: QUESTIONS[questionIndex(day)], mine: !!engine.answerOf(bond.id, day, me.pid), theirs: !!engine.answerOf(bond.id, day, bond.pid) }
        : undefined,
    next: next && {
      emoji: next.r.data.emoji,
      title: next.r.data.title,
      at: next.at,
      who: next.r.data.targets.length > 1 ? '我们' : next.r.data.targets[0] === me?.pid ? '自己' : (bond?.profile.name ?? 'TA'),
    },
    presets: PRESETS.filter((p) => DOCK_PRESETS.includes(p.id)),
  };
}
