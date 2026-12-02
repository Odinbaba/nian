import { sha256 } from '@noble/hashes/sha2.js';
import { concat, labeled, unb64 } from './bytes';

const RAW =
  '春夏秋冬风花雪月山川河海星辰云雨晨暮霞虹霜露雷松竹梅兰菊荷桃李杏柳枫桂樱棠莲芷茶萤蝶燕鹤鹿鲸鸥雁鹊莺狐兔猫龙凤麟琴棋书画诗词歌赋笛箫鼓钟灯烛舟桥亭台楼阁窗庭院巷陌田园林泉溪湖岛岸沙石玉珠金银丝绸锦绣纱罗衣帆旗剑弓伞扇镜梳簪钗环佩铃笺墨砚纸笔印光影声香色甜暖晴朗明清澈静安宁和乐欢喜笑舞梦醒眠思念忆盼望守候归来远近深高长久恒初见逢知遇惜缘心意情爱温柔晓夜昼朝夕年岁今古天地南北东西央橙蓝紫青白素丹朱翠碧黛苍烟岚雾霁潮汐浪涛渡津港湾谷峰岭崖洲渚汀苔草芽叶枝根果实籽穗麦稻禾粟';
export const SAFETY_CHARS = [...new Set(RAW)].slice(0, 256);

/**
 * 同心码: a symmetric fingerprint of both identity keys. Both partners see the same 8 characters
 * (64 bits) iff no one has substituted a key. Compare them face to face or over a call.
 */
export function safetyCode(ikA: string, ikB: string): string[] {
  const [x, y] = [ikA, ikB].sort();
  const h = sha256(labeled('nian/safety/v1', concat(unb64(x), unb64(y))));
  return Array.from(h.subarray(0, 8), (b) => SAFETY_CHARS[b]);
}

const SAS = ['🌸', '🌙', '⭐', '🍀', '🍓', '🐋', '🦊', '🐱', '🌈', '🔥', '🍑', '🎈', '🪐', '🍉', '🐝', '🌻', '🦋', '🐧', '🍒', '🌊', '🎐', '🍋', '🐳', '🦄', '🌵', '🍄', '🐢', '🧸', '🎀', '🍩', '🌷', '🪁'];
/** Short authentication string derived from the PAKE session key (shown during pairing). */
export function sas(isk: Uint8Array): string[] {
  const h = sha256(concat(new TextEncoder().encode('nian/sas/v1'), isk));
  return Array.from(h.subarray(0, 4), (b) => SAS[b % SAS.length]);
}
