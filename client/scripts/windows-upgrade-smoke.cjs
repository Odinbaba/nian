'use strict';

// Run only in a disposable Windows account. NSIS writes to HKCU even with a custom install path.
const assert = require('node:assert/strict');
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { debuggerFor, wait } = require('./desktop-pointer-smoke.cjs');

const exec = promisify(execFile);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const [old, middle, fixed, relayBin] = process.argv.slice(2);
const title = 'Upgrade QA reminder';
const later = 'After upgrade';

async function run() {
  assert(process.platform === 'win32' && process.env.NIAN_DISPOSABLE_DESKTOP === '1');
  assert(old && middle && fixed && relayBin, 'Usage: <old setup> <1.3.1 setup or -> <new setup or -> <relay binary>');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nian-upgrade-'));
  const installDir = path.join(root, 'app');
  const candidates = ['念念', 'nian'].map(n => path.join(process.env.APPDATA, n));
  for (const dir of candidates) await assert.rejects(fs.access(dir), { code: 'ENOENT' }, 'Refusing to use an existing profile');
  let profile;
  const install = async file => {
    try {
      await exec(path.resolve(file), ['/S', '/currentuser', `/D=${installDir}`], { timeout: 120000 });
    } catch (e) {
      throw new Error(`Installer failed: ${path.basename(file)} code=${e.code} signal=${e.signal} killed=${e.killed} stderr=${JSON.stringify(e.stderr)} stdout=${JSON.stringify(e.stdout)}`);
    }
    await fs.access(path.join(installDir, 'Nian.exe'));
    console.log('Installed ' + path.basename(file));
  };
  const relayPort = 22000 + Math.floor(Math.random() * 20000);
  const relay = spawn(relayBin, ['-addr', `127.0.0.1:${relayPort}`, '-db', path.join(root, 'relay.db')], { stdio: 'ignore' });
  const children = [];
  try {
    const address = `http://127.0.0.1:${relayPort}`;
    await wait(async () => (await (await fetch(address + '/v1/health')).json()).ok, 'loopback relay');
    async function launch() {
      const fsSync = require('node:fs');
      const outFd = fsSync.openSync(path.join(root, `app-${Date.now()}.log`), 'w');
      const child = spawn(path.join(installDir, 'Nian.exe'), ['--disable-gpu',
        '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0'], { stdio: ['ignore', outFd, outFd] });
      child.once('spawn', () => fsSync.closeSync(outFd));
      children.push(child);
      const [socket, endpoint] = await wait(async () => {
        if (!profile) {
          for (const dir of candidates) {
            if (await fs.access(path.join(dir, 'DevToolsActivePort')).then(() => true, () => false)) { profile = dir; break; }
          }
          if (!profile) return;
        }
        const [port, ep] = (await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).trim().split(/\s+/);
        const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        const t = targets.find(t => t.url === 'app://nian/index.html');
        return t && [t.webSocketDebuggerUrl, `ws://127.0.0.1:${port}${ep}`];
      }, 'main window', 30000);
      const main = await debuggerFor(socket);
      const browser = await debuggerFor(endpoint);
      const js = main.js;
      const button = text => wait(() => js(`(() => {
        const b = [...document.querySelectorAll('button')].find(el => !el.disabled && el.innerText.trim() === ${JSON.stringify(text)});
        if (b) { b.click(); return true; }
      })()`), 'button ' + text, 18000);
      const click = selector => wait(() => js(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)}); if (el) { el.click(); return true; }
      })()`), 'control ' + selector);
      const input = (selector, value) => wait(() => js(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)});
        el.dispatchEvent(new Event('input', { bubbles: true })); return true;
      })()`), 'field ' + selector);
      const has = text => js(`document.body.innerText.includes(${JSON.stringify(text)})`);
      const reminder = async name => {
        await click('button[aria-label="新建"]');
        await input('input[placeholder="要记得的事"]', name);
        await button('记下');
        await wait(() => has(name), 'saved reminder');
      };
      const close = async () => {
        main.close();
        await browser.command('Browser.close').catch(() => {});
        browser.close();
        if (child.exitCode === null && child.signalCode !== null) child.kill();
        await wait(async () => child.exitCode !== null || child.signalCode !== null, 'app exit');
        // A running app's renderer/utility processes outlive the main process briefly and lock
        // installation files. A real upgrade either waits for them or the installer prompts;
        // the silent installer cannot prompt, so the test must close everything first.
        await exec('taskkill', ['/F', '/IM', 'Nian.exe'], { timeout: 15000 }).catch(() => {});
        await wait(async () => {
          const { stdout } = await exec('tasklist', ['/FI', 'IMAGENAME eq Nian.exe', '/NH'], { timeout: 15000 }).catch(() => ({ stdout: '' }));
          return !stdout.includes('Nian.exe');
        }, 'no lingering app process');
        await sleep(600);
      };
      return { js, button, click, input, has, reminder, close };
    }
    // Only record identifiers and a ciphertext digest are compared. No key or plaintext leaves the app.
    const snapshot = w => w.js(`(async () => {
      const req = indexedDB.open('nian');
      const db = await new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = no; });
      try {
        const store = db.transaction('kv').objectStore('kv');
        const read = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = no; });
        const [keys, me] = await Promise.all([read(store.getAllKeys()), read(store.get('me'))]);
        return { version: db.version, recs: keys.filter(k => k.startsWith('r:')).sort(), me: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', me))) };
      } finally { db.close(); }
    })()`);
    await install(old);
    console.log('Launching ' + path.basename(old));
    let w = await launch();
    console.log('Launched; onboarding');
    const modern = /Setup-1\.3\.1\.exe$/i.test(old);
    await w.button(modern ? '第一次用念念' : '开始');
    await w.input('input[placeholder="名字或昵称"]', 'Upgrade QA');
    const field = modern ? '#setup-relay-url' : 'input.mono';
    if (!await w.js(`!!document.querySelector(${JSON.stringify(field)})`)) {
      await w.click(modern ? 'button[aria-controls="setup-relay"]' : 'button.btn.ghost.small');
    }
    await w.input(field, address);
    await w.button(modern ? '保存并继续' : '下一步');
    await w.button(modern ? '先自己用' : '稍后再说');
    await w.button('嘱托');
    await w.reminder(title);
    console.log('Onboarding and first reminder done');
    const original = await snapshot(w);
    assert(original.version === 1 && original.recs.length >= 2);
    await w.close();
    if (middle !== '-') {
      await install(middle);
      w = await launch();
      await wait(() => w.has('这台设备的数据暂时读不了'), '1.3.1 unreadable-profile screen');
      assert.deepEqual(await snapshot(w), original);
      await w.close();
      console.log('Reproduced 1.3.1 error with original identity and records still present.');
    }
    if (fixed === '-') return;
    await install(fixed);
    console.log('Launching ' + path.basename(fixed));
    w = await launch();
    console.log('Launched fixed build');
    await w.button('嘱托');
    await wait(() => w.has(title), 'original reminder after upgrade');
    const migrated = await snapshot(w);
    assert.equal(migrated.version, 2);
    assert.deepEqual(migrated.recs, original.recs);
    if (!modern) assert.notDeepEqual(migrated.me, original.me);
    await w.reminder(later);
    const saved = await snapshot(w);
    await w.close();
    w = await launch();
    await w.button('嘱托');
    await wait(async () => await w.has(title) && await w.has(later), 'both reminders after cold restart');
    assert.deepEqual((await snapshot(w)).recs, saved.recs);
    await w.close();
    console.log('PASS: same profile, original identity record and reminder, new write, cold restart.');
  } finally {
    for (const child of children) if (child.exitCode === null && child.signalCode === null) child.kill();
    relay.kill();
  }
}
const watchdog = setTimeout(() => {
  console.error('WATCHDOG: case exceeded 12 minutes');
  try { require('node:child_process').execSync('taskkill /F /IM Nian.exe 2>nul'); } catch {}
  process.exit(2);
}, 12 * 60 * 1000);
watchdog.unref();
run().catch(e => { console.error(e.message); process.exitCode = 1; });
