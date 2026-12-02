import { ed25519 } from '@noble/curves/ed25519.js';
import { artifactNames, manifestProof } from '../../electron/release-manifest.mjs';
import { unhex } from '../core/bytes';

const PROJECT = 'https://github.com/Odinbaba/nian';
export const LATEST_RELEASE = 'https://api.github.com/repos/Odinbaba/nian/releases/latest';
export const MAX_METADATA = 192 * 1024;

type Artifact = keyof ReturnType<typeof artifactNames>;
export type ReleaseTarget = 'windows' | 'portable' | 'mac' | 'linux-x64' | 'linux-arm64' | 'android' | 'ios' | 'web' | 'linux-other';
export type ReleaseFile = { id: Artifact; name: string; size: number; sha256: string; url: string };
export type Release = { version: string; notes: string; files: ReleaseFile[]; manualOnly?: boolean };
export interface ReleaseSource {
  target: ReleaseTarget;
  website: boolean;
  check(): Promise<Release>;
}

const stable = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
const hash = /^[a-f0-9]{64}$/i;
const object = (v: unknown): Record<string, unknown> =>
  v != null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};

export function isNewer(next: string, current: string): boolean {
  if (!stable.test(next) || !stable.test(current)) return false;
  const before = current.split('.').map(Number);
  const after = next.split('.').map(Number);
  const i = after.findIndex((n, at) => n !== before[at]);
  return i >= 0 && after[i] > before[i];
}

function forTarget(target: ReleaseTarget): Artifact[] {
  switch (target) {
    case 'windows': return ['exe', 'portable'];
    case 'portable': return ['portable', 'exe'];
    case 'android': return ['apk'];
    case 'mac': return ['mac'];
    case 'linux-x64': return ['linux-x64', 'deb-x64'];
    case 'linux-arm64': return ['linux-arm64', 'deb-arm64'];
    default: return [];
  }
}

export function parseRelease(data: unknown, target: ReleaseTarget, site: string, key = import.meta.env.VITE_NIAN_RELEASE_PUBLIC_KEY || ''): Release {
  const doc = object(data);
  const tag = typeof doc.tag_name === 'string' && doc.tag_name.startsWith('v') ? doc.tag_name.slice(1) : null;
  const version = site ? doc.version : tag;
  if (typeof version !== 'string' || !stable.test(version) || (!site && (doc.prerelease !== false || doc.draft !== false))) {
    throw new Error('Not a stable Nian release');
  }
  const byPlatform = object(doc.files);
  const notes = site ? `${site}/#download` : `${PROJECT}/releases/tag/v${version}`;
  const base = site ? `${site}/download` : `${PROJECT}/releases/download/v${version}`;
  if (!key) return { version, notes, files: [], manualOnly: true };
  const proof = manifestProof(doc, site);
  if (!hash.test(key) || !proof.signature || !ed25519.verify(unhex(proof.signature), proof.bytes, unhex(key), { zip215: false })) throw new Error('Unverified release');
  const names = artifactNames(version);
  const files = forTarget(target).flatMap(id => {
    const name = names[id];
    const published = site ? [byPlatform[id]] : Array.isArray(doc.assets) ? doc.assets : [];
    const matches = published.map(object).filter(f => f.name === name && (site || f.state === 'uploaded'));
    if (matches.length !== 1) return [];
    const [f] = matches;
    const digest = site ? f.sha256 : typeof f.digest === 'string' && f.digest.startsWith('sha256:') ? f.digest.slice(7) : null;
    if (typeof digest !== 'string' || !hash.test(digest) || typeof f.size !== 'number' || !Number.isSafeInteger(f.size) || f.size < 1 || f.size > 2 ** 31) return [];
    return [{ id, name, size: f.size, sha256: digest.toLowerCase(), url: `${base}/${name}` }];
  });
  return { version, notes, files };
}

async function publicJSON(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(url, { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!res.ok || !res.body) throw new Error('Release information unavailable');
    const reader = res.body.getReader();
    let size = 0;
    let text = '';
    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      size += value.byteLength;
      if (size > MAX_METADATA) throw new Error('Release information too large');
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    controller.abort();
    clearTimeout(timer);
  }
}

export function releaseSource(target: ReleaseTarget, loadSite?: (url: string) => Promise<unknown>, site = import.meta.env.VITE_NIAN_UPDATE_SITE || ''): ReleaseSource {
  return {
    target,
    website: !!site,
    async check() {
      const json = site ? await (loadSite ?? publicJSON)(`${site}/download/release.json`) : await publicJSON(LATEST_RELEASE);
      return parseRelease(json, target, site);
    },
  };
}
