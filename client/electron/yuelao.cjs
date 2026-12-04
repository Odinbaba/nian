'use strict';
// 月老 on the desktop: the API key lives here, in the main process, sealed by the OS key store.
// The page builds requests with a placeholder; this fills the key in, and only ever for the
// configured provider's own origin. The page can read the settings, never the key.

const fs = require('node:fs');
const { isIP } = require('node:net');

const SLOT = '__NIAN_AI_KEY__';
const PROVIDERS = new Set(['openai', 'compatible', 'gemini', 'anthropic', 'ollama']);
const FIXED = { openai: 'https://api.openai.com', gemini: 'https://generativelanguage.googleapis.com', anthropic: 'https://api.anthropic.com' };
const BASE = { compatible: 'https://api.deepseek.com/v1', ollama: 'http://127.0.0.1:11434' };
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
const MAX_REPLY = 2 * 1024 * 1024;
const MAX_PAGE = 1536 * 1024;

function origin(s) {
  if (FIXED[s.provider]) return FIXED[s.provider];
  try {
    const u = new URL(s.baseUrl || BASE[s.provider]);
    if (u.protocol === 'https:' || (u.protocol === 'http:' && LOOPBACK.has(u.hostname))) return u.origin;
  } catch { /* invalid */ }
  return null;
}

function clean(s) {
  if (!s || typeof s !== 'object' || !PROVIDERS.has(s.provider)) throw new Error('Invalid AI settings');
  const model = String(s.model ?? '').trim().slice(0, 80);
  const baseUrl = s.baseUrl == null || s.baseUrl === '' ? undefined : String(s.baseUrl).trim().slice(0, 200);
  const out = { provider: s.provider, model, baseUrl, web: s.web === true };
  if (!model || !origin(out)) throw new Error('Invalid AI settings');
  return out;
}

async function readCapped(res, max) {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      throw new Error('Reply too large');
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function createAiVault({ file, safeStorage, fetch, linux = false }) {
  const read = async () => {
    try {
      return JSON.parse(await fs.promises.readFile(file, 'utf8'));
    } catch {
      return null;
    }
  };
  const available = async () => {
    if (linux) return !['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend()) && safeStorage.isEncryptionAvailable();
    return safeStorage.isAsyncEncryptionAvailable ? await safeStorage.isAsyncEncryptionAvailable() : safeStorage.isEncryptionAvailable();
  };
  const seal = async (key) => Buffer.from(linux || !safeStorage.encryptStringAsync ? safeStorage.encryptString(key) : await safeStorage.encryptStringAsync(key)).toString('base64');
  const open = async (sealed) => {
    const buf = Buffer.from(sealed, 'base64');
    if (linux || !safeStorage.decryptStringAsync) return safeStorage.decryptString(buf);
    return (await safeStorage.decryptStringAsync(buf)).result;
  };

  return {
    async get() {
      const s = await read();
      if (!s) return null;
      try {
        return { ...clean(s), hasKey: typeof s.key === 'string' && s.key.length > 0 };
      } catch {
        return null;
      }
    },

    /** settings null → forget everything; key undefined → keep, null → remove, string → replace. */
    async set(settings, key) {
      if (settings == null) {
        await fs.promises.rm(file, { force: true });
        return;
      }
      const s = clean(settings);
      const prev = await read();
      let sealed = prev && typeof prev.key === 'string' ? prev.key : undefined;
      if (key === null) sealed = undefined;
      else if (typeof key === 'string' && key.trim()) {
        if (!(await available())) throw new Error('nian-keyring-required');
        sealed = await seal(key.trim().slice(0, 400));
      }
      const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
      await fs.promises.writeFile(temp, JSON.stringify({ ...s, key: sealed }), { mode: 0o600 });
      await fs.promises.rename(temp, file);
    },

    async send(req) {
      const s = await read();
      if (!s || !req || typeof req.url !== 'string' || typeof req.body !== 'string' || req.body.length > 200_000) throw new Error('AI is not set up');
      const settings = clean(s);
      if (new URL(req.url).origin !== origin(settings)) throw new Error('Refusing a request to another origin');
      const key = typeof s.key === 'string' && s.key ? await open(s.key) : '';
      const headers = {};
      for (const [k, v] of Object.entries(req.headers ?? {})) {
        if (typeof v !== 'string' || !/^[\w-]{1,40}$/.test(k)) continue;
        if (v.includes(SLOT) && !key) throw new Error('No API key');
        headers[k] = v.split(SLOT).join(key);
      }
      const res = await fetch(req.url, { method: 'POST', headers, body: req.body, redirect: 'error', signal: AbortSignal.timeout(90_000) });
      return { status: res.status, text: await readCapped(res, MAX_REPLY) };
    },

    /** Public https pages only: no IP literals, no local names, no credentials, capped. */
    async page(url) {
      const u = new URL(String(url));
      if (u.protocol !== 'https:' || u.username || u.password || isIP(u.hostname.replace(/^\[|\]$/g, '')) || u.hostname === 'localhost' || /\.(local|internal|lan|home)$/i.test(u.hostname)) {
        throw new Error('Refusing to fetch this address');
      }
      const res = await fetch(u.href, { redirect: 'follow', credentials: 'omit', headers: { accept: 'text/html,text/plain' }, signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return readCapped(res, MAX_PAGE);
    },
  };
}

module.exports = { createAiVault, aiOrigin: origin, AI_KEY_SLOT: SLOT };
