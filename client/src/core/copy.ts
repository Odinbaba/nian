export interface Preset {
  id: string;
  text: string;
  emoji: string;
  effect: string;
}

export const PRESETS: Preset[] = [
  { id: 'miss', text: '想你了', emoji: '💗', effect: 'hearts' },
  { id: 'hug', text: '抱抱', emoji: '🫂', effect: 'hug' },
  { id: 'night', text: '晚安，好梦', emoji: '🌙', effect: 'moon' },
  { id: 'morning', text: '早安', emoji: '☀️', effect: 'sun' },
  { id: 'eat', text: '今晚吃什么', emoji: '🍜', effect: 'bubbles' },
  { id: 'water', text: '喝水啦', emoji: '💧', effect: 'ripple' },
  { id: 'cheer', text: '慢慢来，我在', emoji: '✨', effect: 'sparkle' },
  { id: 'home', text: '到家了', emoji: '🏠', effect: 'glow' },
  { id: 'kiss', text: '亲亲', emoji: '💋', effect: 'hearts' },
  { id: 'sorry', text: '刚才那句，我说重了', emoji: '🥺', effect: 'rain' },
  { id: 'busy', text: '手头有点事，忙完找你', emoji: '⏳', effect: 'glow' },
  { id: 'call', text: '想听你说说话，方便吗？', emoji: '📞', effect: 'ripple' },
];

export const KNOT_THOUGHT: Preset = { id: 'knot', text: '念了你一下', emoji: '🪢', effect: 'knot' };

export const ECHOES = ['知道啦', '这就去', '我也想你', '我在呢', '抱住', '路上慢点', '晚点回你', '❤️'];

export const STATUSES = [
  { emoji: '💼', status: '在忙' },
  { emoji: '🚇', status: '在路上' },
  { emoji: '🍚', status: '在吃饭' },
  { emoji: '📚', status: '在学习' },
  { emoji: '🎮', status: '在玩' },
  { emoji: '😴', status: '睡觉了' },
  { emoji: '💭', status: '想你中' },
  { emoji: '🏃', status: '在运动' },
  { emoji: '☕', status: '摸鱼' },
  { emoji: '🛁', status: '洗澡' },
];

export const AVATARS = ['🐱', '🐰', '🐻', '🦊', '🐼', '🐧', '🐨', '🐯', '🦁', '🐶', '🐹', '🦄', '🐳', '🦋', '🌸', '🌙', '⭐', '🍑', '🍓', '🌻'];
export const COLORS = ['#ff5d7a', '#ff8a5b', '#ffb547', '#7ad7a8', '#5bc8ff', '#8b7bff', '#d77bff', '#ff7bc4'];

const INSPIRE: [RegExp, string[]][] = [
  [/水/, ['手里的事先放一放，喝口水。', '杯子空了的话，再去倒一点。', '站起来接杯水，顺便歇会儿。']],
  [/睡|晚安|休息/, ['剩下的事，明天再算。', '今天就忙到这儿吧。', '我先睡了。你也早点。']],
  [/药|维生素/, ['到吃药的时间了。', '记得拿今天那一格。', '吃过的话，点个「知道啦」。']],
  [/饭|吃/, ['忙完这段，去吃点热的。', '吃饭了吗？还没吃就先去。', '先吃饭，事儿等一下。']],
  [/运动|健身|跑|走/, ['坐久了，起来走两步。', '有空下楼走一圈。', '鞋穿好了就出门，不赶时间。']],
  [/伞|雨/, ['出门看一眼，伞在门边。', '包里塞把伞，拿着总没坏处。', '走慢点，路滑。']],
  [/生日/, ['生日快乐！今天你最大 🎂', '又长大一岁，也更可爱了']],
  [/纪念|周年/, ['又一年，还是你 💞', '谢谢你，一直在']],
  [/会|面试|考试|汇报/, ['先喝口水，慢慢说。', '结束了给我发个消息，不急。', '东西带齐了就好。']],
];
const GENERIC = ['怕你忙忘了，给你留个提醒。', '手上有空的时候，记得看看。', '做完告诉我一声。'];

export function inspire(title: string, seed = Date.now()): string {
  const list = INSPIRE.find(([re]) => re.test(title))?.[1] ?? GENERIC;
  return list[Math.abs(seed) % list.length];
}

export const RELATION_LABEL = { lover: '恋人', family: '家人', friend: '挚友' } as const;

/**
 * 心问 · one shared question a day. Both people see the same one; an answer stays sealed until the other answers.
 * Ordered so that light and deep questions alternate.
 */
export const QUESTIONS: string[] = [
  '第一次见我，你记住的是什么？',
  '最近一次，因为我而偷偷开心，是什么时候？',
  '如果明天放一天假，你想怎么和我过？',
  '有什么话，你一直想说却没说出口？',
  '你小时候最想成为什么样的人？',
  '我做过的哪件小事，你到现在还记得？',
  '你觉得我们最像的地方是什么？',
  '最不像的呢？',
  '吵架的时候，你最希望我怎么做？',
  '十年后的某个周日早上，你希望我们在做什么？',
  '最近有什么事，让你觉得累？',
  '哪首歌会让你想起我？',
  '你最喜欢我身上的哪一个习惯？',
  '有没有一个地方，你很想带我去？',
  '你觉得“被爱”是一种什么感觉？',
  '今天有什么事，想第一个告诉我？',
  '如果可以回到过去的某一天，你会选哪天？',
  '你害怕失去什么？',
  '你最近一次哭，是因为什么？',
  '我们之间，有哪个只有我们懂的梗？',
  '你理想中的家，是什么样子的？',
  '有什么事，你希望我们每年都一起做？',
  '你觉得自己最温柔的时刻是什么时候？',
  '有什么是你希望我更懂你一点的？',
  '我们第一次牵手，你在想什么？',
  '如果我们只剩一天，你想做什么？',
  '你最想感谢我的一件事是什么？',
  '下雨天，你最想和我待在哪里？',
  '你心里，“好好过日子”是什么样的？',
  '哪一刻，你确定了就是我？',
  '你最近在为什么事努力？我能帮你什么？',
  '如果给我们的故事起个名字，你会叫它什么？',
  '你最怀念的一顿饭，是和谁、在哪里？',
  '在你心里，我是什么颜色的？',
  '有什么小愿望，你一直没告诉我？',
  '你觉得我们这一年，最大的变化是什么？',
  '你生气的时候，其实最想要的是什么？',
  '你觉得我身上，有什么是别人看不到的？',
  '如果可以拥有一种超能力，你会用它为我做什么？',
  '你最想和我一起学会的一件事？',
  '什么样的瞬间，会让你觉得“有你真好”？',
  '最近一次因为我而紧张，是什么时候？',
  '你会怎么跟我们的孩子（或小猫小狗）讲我们的故事？',
  '你觉得爱需要说出来，还是做出来？',
  '如果今晚可以去任何地方吃饭，你选哪儿？',
  '你最近一次觉得孤单，是什么时候？',
  '你最喜欢我们之间的哪个小仪式？',
  '你希望老了以后，我们是什么样子？',
  '有哪句我说过的话，你一直记着？',
  '今天的你，想被怎样对待？',
  '你觉得我们相处中，最舒服的状态是什么？',
  '你曾经为我改变过什么？',
  '如果把我比作一个季节，你会选哪个？',
  '有什么事，你很想和我一起完成，又有点不敢开始？',
  '你最近读到、看到或听到的一句好话是什么？',
  '我们最难忘的一次出门，你记得哪些细节？',
  '你觉得“安全感”从哪里来？',
  '你希望我在你难过的时候说什么？',
  '如果写一封信给一年前的我们，你会写什么？',
  '此刻，你最想对我说的一句话是？',
];

export function questionIndex(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  const n = Math.round(Date.UTC(y, m - 1, d) / 86400e3);
  return ((n % QUESTIONS.length) + QUESTIONS.length) % QUESTIONS.length;
}
