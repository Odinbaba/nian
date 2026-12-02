'use strict';

// Negative test: the installed Linux app must refuse a plaintext key store.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { debuggerFor, wait } = require('./desktop-pointer-smoke.cjs');

async function run() {
  assert(process.platform === 'linux' && process.argv[2], 'Pass an installed Linux binary');
  const profile = await fs.mkdtemp(join(tmpdir(), 'nian-keyring-'));
  const child = spawn(process.argv[2], ['--password-store=basic', '--disable-gpu', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1'], { stdio: 'ignore' });
  let main;
  try {
    const target = await wait(async () => {
      const [port] = (await fs.readFile(join(profile,'DevToolsActivePort'),'utf8')).trim().split(/\s+/);
      return (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(p => p.url.endsWith('/index.html'));
    }, 'installed application', 20000);
    main = await debuggerFor(target.webSocketDebuggerUrl);
    await wait(() => main.js(`document.querySelector('#boot-title')?.textContent === '请先启用系统密码库'`), 'keyring refusal');
    await assert.rejects(fs.access(join(profile,'vault.key')), { code: 'ENOENT' });
    console.log('PASS: basic key store refused, recovery guidance shown, no vault.key written.');
  } finally {
    main?.close();
    child.kill();
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
