import type { PrivatePrekey, RosterDevice, SignedRoster } from './protocol';

export type Relation = 'lover' | 'family' | 'friend';

export interface Profile {
  name: string;
  avatar: string; // emoji
  color: string; // accent hex
  at: number;
  /** What this person's app understands (e.g. 'verse1'), so the other side can match it. */
  caps?: string[];
}

export interface Me {
  pid: string;
  ik: { priv: string; pub: string };
  did: string;
  dsk: { priv: string; pub: string };
  deviceName: string;
  roster: SignedRoster;
  rosterVer: number;
  devices: RosterDevice[];
  profile: Profile;
  createdAt: number;
}

export interface Bond {
  id: string;
  pid: string; // partner person id
  ik: string; // pinned partner identity key (b64)
  rosterVer: number;
  devices: RosterDevice[];
  profile: Profile;
  relation: Relation;
  since?: string; // YYYY-MM-DD
  verified: boolean;
  createdAt: number;
  ended?: number;
}

export interface PrekeyState {
  nextId: number;
  spk: PrivatePrekey[]; // newest first
  otk: Record<string, PrivatePrekey>;
}

export interface Session {
  server: string;
  token?: string;
  exp?: number;
}

export type Schedule =
  | { type: 'once'; at: number }
  | { type: 'daily'; times: string[] }
  | { type: 'weekly'; days: number[]; times: string[] } // 1 = Monday … 7 = Sunday
  | { type: 'monthly'; day: number; times: string[] }
  | { type: 'yearly'; month: number; day: number; times: string[] }
  | { type: 'interval'; every: number; start: string; end: string; days?: number[] };

export type Target = 'me' | 'partner' | 'both';

export interface ThoughtData {
  text: string;
  preset?: string;
  effect: string;
  urgent?: boolean;
  /** How long the 念 was held, in ms (念有长短). */
  hold?: number;
  /** Worded with 月老's help — shown to the reader, out of honesty. */
  ai?: boolean;
}

export interface ReminderData {
  title: string;
  note?: string;
  emoji: string;
  targets: string[]; // pids
  schedule: Schedule;
  pre: number[]; // minutes before
  paused?: boolean;
  ritual?: boolean;
}

export type EventAction = 'ack' | 'snooze' | 'done' | 'skip';
export interface EventData {
  rid: string;
  occ: number;
  action: EventAction;
  until?: number;
}

export interface ReactionData {
  tid: string;
  kind: 'seen' | 'echo';
  text?: string;
}

export interface AnnivData {
  title: string;
  date: string; // YYYY-MM-DD
  kind: 'together' | 'birthday' | 'custom';
  yearly: boolean;
  emoji: string;
}

export interface CapsuleData {
  text: string;
  openAt: number;
}

export interface WishData {
  text: string;
  done: boolean;
  emoji: string;
}

/** An answer to the shared daily question (心问). Hidden from the partner's UI until they answer too. */
export interface AnswerData {
  day: string; // YYYY-MM-DD
  q: number; // question index
  text: string;
}

export interface PresenceData {
  emoji: string;
  status: string;
  quiet: { on: boolean; start: string; end: string };
  until?: number;
}

export type AiScope = 'question' | 'polish' | 'remind' | 'notes' | 'web';

/** One person's yes/no to 月老 in a bond. It is only active when both say yes. */
export interface AiConsentData {
  on: boolean;
  scopes: AiScope[];
}

/** A red marginal note from 月老 (心问 批语, 结绳小记). */
export interface AiNoteData {
  kind: 'q' | 'month';
  key: string; // day or month
  text: string;
}

/** 诗囊: a line of old verse found on the web, kept only if it was really on its source page. */
export interface VerseData {
  text: string;
  author: string;
  title: string;
  url: string;
  topic?: string;
}

export interface BondMetaData {
  since?: string;
  relation: Relation;
}

export interface RecMap {
  thought: ThoughtData;
  reminder: ReminderData;
  event: EventData;
  reaction: ReactionData;
  anniv: AnnivData;
  capsule: CapsuleData;
  wish: WishData;
  answer: AnswerData;
  profile: Profile;
  presence: PresenceData;
  bondmeta: BondMetaData;
  aiconsent: AiConsentData;
  ainote: AiNoteData;
  verse: VerseData;
}
export type RecType = keyof RecMap;

export interface Rec<T extends RecType = RecType> {
  id: string;
  type: T;
  bond: string | null;
  by: string; // author pid
  at: number; // last write
  ts: number; // created
  dev: string; // author device
  del?: boolean;
  data: RecMap[T];
}

export interface Settings {
  theme: 'night' | 'day' | 'auto';
  sound: boolean;
  haptics: boolean;
  popupPerHour: number;
  urgentPerDay: number;
  primaryBond?: string;
  islandEnabled: boolean;
  backgroundWatch: boolean;
  recoveryCode?: string;
  lastVaultAt?: number;
  secureScreen: boolean;
  /** Pop-ups are collected quietly until this time. */
  mutedUntil?: number;
}

export const defaultSettings: Settings = {
  theme: 'night',
  sound: true,
  haptics: true,
  popupPerHour: 12,
  urgentPerDay: 3,
  islandEnabled: true,
  backgroundWatch: true,
  secureScreen: false,
};

export interface Inner {
  k: 'rec' | 'snapshot' | 'receipt' | 'hello';
  id: string;
  ts: number;
  pid: string;
  b: string | null;
  d: any;
}

export interface Alert {
  key: string;
  kind: 'thought' | 'reminder' | 'echo' | 'system' | 'capsule';
  title: string;
  body: string;
  emoji: string;
  effect?: string;
  from?: string; // pid
  rid?: string;
  occ?: number;
  tid?: string;
  urgent?: boolean;
  hold?: number;
  silent?: boolean;
  at: number;
}
