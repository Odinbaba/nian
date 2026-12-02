/**
 * An on-device Chinese natural-language parser for reminders.
 * Runs entirely locally so reminder text never leaves the end-to-end encrypted boundary.
 *
 *   "明天下午3点提醒老婆带伞"          -> once, tomorrow 15:00, partner, "带伞"
 *   "每天11点、15点、17点提醒我喝水"   -> daily [11:00, 15:00, 17:00], me
 *   "工作日每隔2小时提醒TA起来走走"    -> interval 120min 09:00–21:00 Mon–Fri
 */
import { fmtHM } from './schedule';
import type { Schedule, Target } from './types';

export interface Parsed {
  title: string;
  emoji: string;
  target: Target;
  schedule: Schedule | null;
  pre: number[];
  ritual: boolean;
  confident: boolean;
}

const DIGIT: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const WEEK: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7, '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7 };

export function cnNumber(s: string): number | null {
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  if (!/^[零〇一二两三四五六七八九十百]+$/.test(s)) return null;
  let total = 0;
  let cur = 0;
  for (const ch of s) {
    if (ch === '百') {
      total += (cur || 1) * 100;
      cur = 0;
    } else if (ch === '十') {
      total += (cur || 1) * 10;
      cur = 0;
    } else cur = DIGIT[ch];
  }
  return total + cur;
}

function normalize(input: string): string {
  let s = input
    .replace(/[\uff10-\uff19]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[：﹕]/g, ':')
    .replace(/\s+/g, ' ')
    .trim();
  s = s.replace(/(\d+|[零〇一二两三四五六七八九十]+)个半小时/g, (_, n) => `${(cnNumber(n) ?? 0) + 0.5}小时`);
  s = s.replace(/半个?小时/g, '30分钟');
  s = s.replace(/([零〇一二两三四五六七八九十百]+)(?=个?(点|时|分|号|日|月|小时|钟头|分钟|天|年|周|个月|刻))/g, (m) => String(cnNumber(m) ?? m));
  s = s.replace(/钟头/g, '小时');
  return s;
}

const PERIODS: [RegExp, number, string][] = [
  [/凌晨|半夜|深夜/, 0, '凌晨'],
  [/早上|早晨|清晨|一大早|早起|今早|明早|每早/, 8, '早上'],
  [/上午/, 10, '上午'],
  [/中午|午饭|午休/, 12, '中午'],
  [/下午|午后/, 15, '下午'],
  [/傍晚|黄昏/, 18, '傍晚'],
  [/晚上|今晚|明晚|每晚|夜里|晚饭|睡前|晚/, 20, '晚上'],
];

const EMOJI: [RegExp, string][] = [
  [/喝水|饮水|喝点水/, '💧'],
  [/吃药|药|维生素|鱼油/, '💊'],
  [/睡|晚安|休息/, '🌙'],
  [/起床|闹钟|醒/, '⏰'],
  [/吃饭|午饭|晚饭|早饭|早餐|午餐|晚餐|饭/, '🍚'],
  [/运动|健身|跑步|锻炼|瑜伽|走走|站起来|拉伸/, '🏃'],
  [/伞|下雨/, '☔'],
  [/生日/, '🎂'],
  [/纪念日|周年/, '💞'],
  [/开会|会议|面试|汇报/, '📅'],
  [/学习|看书|读书|背单词|作业/, '📖'],
  [/电话|视频/, '📞'],
  [/快递|取件|驿站/, '📦'],
  [/房租|缴费|交费|水电|还款|信用卡|账单/, '💰'],
  [/礼物|买|购物|超市/, '🎁'],
  [/关火|煤气|燃气/, '🔥'],
  [/护肤|面膜|防晒/, '🧴'],
  [/狗|遛/, '🐕'],
  [/猫/, '🐈'],
  [/航班|值机|机场|高铁|火车|出差/, '✈️'],
  [/妈|爸|父母|家里/, '🏡'],
  [/想你|爱你|抱抱/, '💗'],
];

export function guessEmoji(title: string): string {
  return EMOJI.find(([re]) => re.test(title))?.[1] ?? '🔔';
}

const PARTNER = /(老婆|老公|媳妇|宝宝|宝贝|亲爱的|TA|Ta|ta|她|他|对方|夫人|先生|女朋友|男朋友|对象)/;

export function parseReminder(input: string, now = Date.now(), partnerName?: string): Parsed {
  let s = normalize(input);
  const used: string[] = [];
  const take = (re: RegExp) => {
    const m = s.match(re);
    if (m) {
      used.push(m[0]);
      s = s.replace(m[0], ' ');
    }
    return m;
  };

  // ---- target
  let target: Target = 'me';
  const partnerRe = partnerName ? new RegExp(`${PARTNER.source.slice(0, -1)}|${escapeRe(partnerName)})`) : PARTNER;
  if (take(/(提醒|叫|让|和|跟|陪)?(我们|咱们|我俩|咱俩)(一起)?|一起/)) target = 'both';
  else if (take(new RegExp(`(提醒|叫|让|告诉|给|帮)${partnerRe.source}`)) || take(new RegExp(`^${partnerRe.source}`))) target = 'partner';
  else take(/提醒我|叫我|让我|我要|我得|帮我/);

  // ---- lead time
  const pre: number[] = [];
  const preM = take(/提前(\d+(?:\.\d+)?)\s*(分钟|分|小时|天)/);
  if (preM) pre.push(Math.round(Number(preM[1]) * (preM[2] === '天' ? 1440 : preM[2] === '小时' ? 60 : 1)));

  // ---- period of day (looked up but not removed yet; removal happens with times)
  const period = PERIODS.find(([re]) => re.test(s));

  // ---- recurrence
  let rec: Partial<{ kind: Schedule['type']; days: number[]; day: number; month: number; every: number }> = {};
  let m: RegExpMatchArray | null;
  if ((m = take(/每隔?\s*(\d+(?:\.\d+)?)\s*个?(小时|分钟|分)/))) {
    rec = { kind: 'interval', every: Math.round(Number(m[1]) * (m[2] === '小时' ? 60 : 1)) };
  } else if ((m = take(/每隔?\s*30分钟/))) rec = { kind: 'interval', every: 30 };
  if ((m = take(/每个?工作日|工作日/))) rec = { ...rec, kind: rec.kind ?? 'weekly', days: [1, 2, 3, 4, 5] };
  else if ((m = take(/每个?周末|周末/))) rec = { ...rec, kind: rec.kind ?? 'weekly', days: [6, 7] };
  else if ((m = take(/每个?(周|星期|礼拜)([一二三四五六日天1-7](?:[、,，和及与]?[一二三四五六日天1-7])*)/))) {
    rec = { ...rec, kind: rec.kind ?? 'weekly', days: [...new Set([...m[2]].map((c) => WEEK[c]).filter(Boolean))] };
  } else if ((m = take(/每个?月\s*(\d{1,2})\s*(号|日)/))) rec = { kind: 'monthly', day: Number(m[1]) };
  else if ((m = take(/每年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*(号|日)?/))) rec = { kind: 'yearly', month: Number(m[1]), day: Number(m[2]) };
  else if (take(/每天|每日|天天|每晚|每早|每个?晚上|每个?早上/)) rec = { ...rec, kind: rec.kind ?? 'daily' };
  if (rec.kind === 'interval' && !rec.days && /每天|每日|天天/.test(s)) take(/每天|每日|天天/);

  // ---- explicit times (may be several: 11点、15点和17点)
  const times: [number, number][] = [];
  const timeRe = /(\d{1,2}):(\d{2})|(\d{1,2})\s*(?:点|时)(?:\s*(半|1刻|3刻|(\d{1,2})\s*分?))?/g;
  let tm: RegExpExecArray | null;
  const timeFrags: string[] = [];
  while ((tm = timeRe.exec(s))) {
    let h: number, min: number;
    if (tm[1] !== undefined) {
      h = Number(tm[1]);
      min = Number(tm[2]);
    } else {
      h = Number(tm[3]);
      min = tm[4] === '半' ? 30 : tm[4] === '1刻' ? 15 : tm[4] === '3刻' ? 45 : tm[5] ? Number(tm[5]) : 0;
    }
    if (h > 24 || min > 59) continue;
    times.push([h, min]);
    timeFrags.push(tm[0]);
  }
  for (const f of timeFrags) s = s.replace(f, ' ');
  if (period) s = s.replace(period[0], ' ');
  const adjust = ([h, min]: [number, number]): [number, number] => {
    if (period && h < 12) {
      const p = period[2];
      if (p === '下午' || p === '傍晚' || p === '晚上') h += 12;
      else if (p === '中午' && h < 6) h += 12;
    }
    return [h % 24, min];
  };
  const fixed = times.map(adjust);
  const defaultHM: [number, number] = period ? [period[1], 0] : [9, 0];
  const timeList = (fixed.length ? fixed : [defaultHM]).map(([h, mi]) => fmtHM(h, mi));
  const uniqTimes = [...new Set(timeList)].sort();

  // ---- once: relative offset or date
  let schedule: Schedule | null = null;
  const base = new Date(now);
  const rel = take(/(\d+(?:\.\d+)?)\s*个?(分钟|分|小时|天)(之|以)?后/);
  if (rel) {
    const n = Number(rel[1]);
    const mins = rel[2] === '天' ? n * 1440 : rel[2] === '小时' ? n * 60 : n;
    let ts = now + Math.round(mins * 60000);
    if (rel[2] === '天' && (fixed.length || period)) {
      const d = new Date(ts);
      const [h, mi] = (fixed[0] ?? defaultHM) as [number, number];
      ts = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, mi).getTime();
    }
    schedule = { type: 'once', at: ts };
  } else if (rec.kind) {
    switch (rec.kind) {
      case 'interval': {
        const [sh, sm] = fixed[0] ?? [9, 0];
        const [eh, em] = fixed[1] ?? [21, 0];
        schedule = { type: 'interval', every: rec.every!, start: fmtHM(sh, sm), end: fmtHM(eh, em), days: rec.days };
        break;
      }
      case 'daily':
        schedule = { type: 'daily', times: uniqTimes };
        break;
      case 'weekly':
        schedule = { type: 'weekly', days: rec.days!, times: uniqTimes };
        break;
      case 'monthly':
        schedule = { type: 'monthly', day: rec.day!, times: uniqTimes };
        break;
      case 'yearly':
        schedule = { type: 'yearly', month: rec.month!, day: rec.day!, times: uniqTimes };
        break;
    }
  } else {
    let day: Date | null = null;
    let md: RegExpMatchArray | null;
    if ((md = take(/大后天/))) day = addDays(base, 3);
    else if ((md = take(/后天/))) day = addDays(base, 2);
    else if ((md = take(/明天|明日|明早|明晚|明儿/))) day = addDays(base, 1);
    else if ((md = take(/今天|今日|今晚|今早|今儿/))) day = addDays(base, 0);
    else if ((md = take(/(下下|下|这|本)?个?(周|星期|礼拜)([一二三四五六日天1-7])/))) {
      const wd = WEEK[md[3]];
      const cur = ((base.getDay() + 6) % 7) + 1;
      const weekStart = addDays(base, 1 - cur);
      const shift = md[1] === '下' ? 7 : md[1] === '下下' ? 14 : 0;
      day = addDays(weekStart, wd - 1 + shift);
      if (!md[1] && day.getTime() < addDays(base, 0).getTime()) day = addDays(day, 7);
    } else if ((md = take(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*(日|号)?/))) {
      day = new Date(Number(md[1]), Number(md[2]) - 1, Number(md[3]));
    } else if ((md = take(/(\d{1,2})\s*月\s*(\d{1,2})\s*(日|号)?/))) {
      day = new Date(base.getFullYear(), Number(md[1]) - 1, Number(md[2]));
      if (day.getTime() < addDays(base, 0).getTime()) day.setFullYear(day.getFullYear() + 1);
    } else if ((md = take(/(\d{1,2})\s*(号|日)/))) {
      day = new Date(base.getFullYear(), base.getMonth(), Number(md[1]));
      if (day.getTime() < addDays(base, 0).getTime()) day.setMonth(day.getMonth() + 1);
    }
    if (day || fixed.length || period) {
      const d = day ?? addDays(base, 0);
      let [h, mi] = fixed[0] ?? defaultHM;
      let ts = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, mi).getTime();
      if (!period && fixed.length && h < 12 && ts <= now && !day) {
        // "3点" said at 10:00 most likely means 15:00
        const pm = ts + 12 * 3600000;
        ts = pm > now ? pm : ts + 86400000;
      } else if (ts <= now && !day) ts += 86400000;
      schedule = { type: 'once', at: ts };
    }
  }

  // ---- title
  let title = s
    .replace(/提醒|记得|别忘了|别忘记|不要忘了|不要忘记|千万|务必|一下|叫|让|请/g, ' ')
    .replace(/^[\s,，。.、的给要去在把]+|[\s,，。.、!！~～]+$/g, '')
    .replace(/\s+/g, '')
    .replace(/^(要|去|得)/, '');
  if (!title) title = used.length ? '念念提醒' : input.trim();
  const ritual = target === 'both' && !!schedule && schedule.type !== 'once';
  return { title, emoji: guessEmoji(title), target, schedule, pre, ritual, confident: !!schedule };
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
