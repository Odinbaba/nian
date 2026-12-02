import { describe, expect, it } from 'vitest';
import { cnNumber, parseReminder } from './nlp';
import { occurrences } from './schedule';

// Tuesday 2026-12-01 10:00 local
const NOW = new Date(2026, 11, 1, 10, 0).getTime();
const at = (d: number, h: number, m = 0, mo = 11, y = 2026) => new Date(y, mo, d, h, m).getTime();

describe('灵犀 parser', () => {
  it('numbers', () => {
    expect(cnNumber('十二')).toBe(12);
    expect(cnNumber('二十五')).toBe(25);
    expect(cnNumber('两')).toBe(2);
  });
  it.each([
    ['明天下午3点提醒老婆带伞', { title: '带伞', target: 'partner', schedule: { type: 'once', at: at(2, 15) } }],
    ['每天11点、15点、17点提醒我喝水', { title: '喝水', target: 'me', schedule: { type: 'daily', times: ['11:00', '15:00', '17:00'] } }],
    ['30分钟后提醒我关火', { title: '关火', schedule: { type: 'once', at: NOW + 30 * 60000 } }],
    ['下周一早上9点开会', { title: '开会', schedule: { type: 'once', at: at(7, 9) } }],
    ['每月15号交房租', { title: '交房租', schedule: { type: 'monthly', day: 15, times: ['09:00'] } }],
    ['每周一三五晚上八点半提醒TA健身', { title: '健身', target: 'partner', schedule: { type: 'weekly', days: [1, 3, 5], times: ['20:30'] } }],
    ['工作日每隔两小时提醒TA起来走走', { title: '起来走走', target: 'partner', schedule: { type: 'interval', every: 120, start: '09:00', end: '21:00', days: [1, 2, 3, 4, 5] } }],
    ['3点提醒我取快递', { title: '取快递', schedule: { type: 'once', at: at(1, 15) } }],
    ['每年5月20日纪念日', { title: '纪念日', schedule: { type: 'yearly', month: 5, day: 20, times: ['09:00'] } }],
    ['我们每天晚上11点一起早点睡', { target: 'both', ritual: true, schedule: { type: 'daily', times: ['23:00'] } }],
    ['12月24日晚上7点订餐厅 提前1天', { title: '订餐厅', pre: [1440], schedule: { type: 'once', at: at(24, 19) } }],
    ['一个半小时后提醒我收衣服', { title: '收衣服', schedule: { type: 'once', at: NOW + 90 * 60000 } }],
  ])('%s', (text, want) => {
    expect(parseReminder(text, NOW)).toMatchObject(want);
  });
  it('occurrences', () => {
    expect(occurrences({ type: 'daily', times: ['09:00', '21:00'] }, NOW, 3)).toEqual([at(1, 21), at(2, 9), at(2, 21)]);
    expect(occurrences({ type: 'monthly', day: 31, times: ['09:00'] }, NOW, 3)).toEqual([at(31, 9), at(31, 9, 0, 12), at(28, 9, 0, 13)]);
    expect(occurrences({ type: 'interval', every: 120, start: '09:00', end: '13:00' }, NOW, 2)).toEqual([at(1, 11), at(1, 13)]);
  });
});
