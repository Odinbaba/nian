'use strict';

// Applications must run in an isolated, unlocked desktop session. CDP reads coordinates
// and injects fixtures; every button under test receives operating-system pointer events.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');

const exec = promisify(execFile);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const [exe, ...args] = process.argv.slice(2);
const linux = process.platform === 'linux';

async function wait(fn, label, limit = 6000) {
  const until = Date.now() + limit;
  do {
    const value = await fn().catch(() => false);
    if (value) return value;
    await sleep(90);
  } while (Date.now() < until);
  throw new Error(`Timed out: ${label}`);
}

async function debuggerFor(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let id = 0;
  const command = (method, params = {}) => new Promise((resolve, reject) => {
    const n = ++id;
    const timeout = setTimeout(() => {
      socket.removeEventListener('message', onMessage);
      reject(new Error(`Debugger timeout: ${method}`));
    }, 4500);
    function onMessage(e) {
      const r = JSON.parse(e.data);
      if (r.id !== n) return;
      clearTimeout(timeout);
      socket.removeEventListener('message', onMessage);
      if (r.error || r.result?.exceptionDetails) reject(new Error(JSON.stringify(r.error ?? r.result.exceptionDetails)));
      else resolve(r.result);
    }
    socket.addEventListener('message', onMessage);
    socket.send(JSON.stringify({ id: n, method, params }));
  });
  return {
    command,
    js: (expression) => command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }).then(r => r.result.value),
    close: () => socket.close(),
  };
}

async function run() {
  assert(exe && (linux || process.platform === 'win32'), 'Usage: node scripts/desktop-pointer-smoke.cjs /path/to/Nian [app flags]');
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'nian-pointer-'));
  const env = { ...process.env, NIAN_SMOKE_DIR: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(exe, [...args, `--user-data-dir=${profile}`, '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0'], {
    env, stdio: ['ignore', 'ignore', 'inherit'],
  });
  const clients = [];
  let dock, browser;
  let browserPid = child.pid;
  const pointer = async (action, point = {}, to = {}) => {
    if (!linux) {
      const { stdout } = await exec('powershell.exe', ['-NoProfile', '-File', path.join(__dirname, 'windows-pointer.ps1'), '-Action', action, '-ProcessId', String(browserPid),
        '-X', String(Math.round(point.x ?? 0)), '-Y', String(Math.round(point.y ?? 0)), '-ToX', String(Math.round(to.x ?? 0)), '-ToY', String(Math.round(to.y ?? 0))], { timeout: 12000 });
      if (stdout.trim()) console.log(stdout.trim());
      return;
    }
    const xdotool = (...params) => exec('xdotool', params.map(String), { timeout: 5000 });
    if (action === 'close') {
      const id = await wait(async () => {
        const { stdout } = await exec('wmctrl', ['-lp']);
        return stdout.split('\n').map(s => s.trim().split(/\s+/)).find(row => Number(row[2]) === browserPid && row.slice(4).join(' ') === 'nian-qa-main')?.[0];
      }, 'managed main window');
      await exec('wmctrl', ['-ic', id]);
      return;
    }
    await xdotool('mousemove', Math.round(point.x), Math.round(point.y));
    await sleep(180);
    if (action === 'tap') await xdotool('click', '1');
    if (action === 'drag') {
      await xdotool('mousedown', '1');
      try {
        for (let i = 1; i <= 12; i++) {
          await xdotool('mousemove', Math.round(point.x + (to.x - point.x) * i / 12), Math.round(point.y + (to.y - point.y) * i / 12));
          await sleep(40);
        }
      } finally {
        await xdotool('mouseup', '1');
      }
    }
  };
  try {
    const targets = await wait(async () => {
      const port = (await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).trim().split(/\s+/)[0];
      const entries = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      return entries.some(t => t.url.endsWith('#dock')) && entries.some(t => t.url.startsWith('app://') && !t.url.endsWith('#dock')) && entries;
    }, 'main and dock targets', 35000);
    const [port, endpoint] = (await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).trim().split(/\s+/);
    browser = await debuggerFor(`ws://127.0.0.1:${port}${endpoint}`);
    clients.push(browser);
    // NSIS portable and AppImage may start a child rather than own the native window.
    browserPid = (await browser.command('SystemInfo.getProcessInfo')).processInfo.find(p => p.type === 'browser')?.id;
    assert(Number.isInteger(browserPid) && browserPid > 0, 'No native owner for the QA profile');
    const main = await debuggerFor(targets.find(t => t.url.startsWith('app://') && !t.url.endsWith('#dock')).webSocketDebuggerUrl);
    clients.push(main);
    dock = await debuggerFor(targets.find(t => t.url.endsWith('#dock')).webSocketDebuggerUrl);
    clients.push(dock);
    const at = (selector) => dock.js(`(() => {
      const r=document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect();
      return r?.width && {x:(screenX+r.left+r.width/2)*devicePixelRatio,y:(screenY+r.top+r.height/2)*devicePixelRatio,scale:devicePixelRatio};
    })()`);
    const card = (key, kind = 'thought', more = {}) => main.js(`window.nianDesktop.islandShow(${JSON.stringify({
      key, kind, title: 'Pointer QA', body: `Fixture ${key}`, emoji: 'X', effect: 'glow', at: Date.now(), ...more,
    })})`);
    const contains = (text) => dock.js(`document.querySelector('.dock-card')?.innerText.includes(${JSON.stringify(text)})`);
    await wait(() => main.js("document.visibilityState === 'visible' && !!document.querySelector('button') && !document.querySelector('.boot-error')"), 'main ready');
    if (linux) await main.js("document.title = 'nian-qa-main'");
    await pointer('close');
    const orb = await wait(() => at('[data-surface=orb]'), 'knot on desktop');
    await dock.js(`window.pointerTrace=[]; for (const type of ['mousemove','pointerdown','pointerup','click']) addEventListener(type, e => {
      pointerTrace.push([type,e.target.className?.baseVal ?? String(e.target.className),e.clientX,e.clientY]);
      if(pointerTrace.length>16) pointerTrace.shift();
    }); true`);
    await sleep(500);
    await pointer('tap', await at('[data-surface=orb]'));
    await wait(() => at('[data-surface=panel]'), 'native knot click opens panel');
    await sleep(450);
    await pointer('tap', await at('.dp-foot button:first-child'));
    await wait(() => main.js("document.visibilityState === 'visible'"), 'panel opens main window');
    if (!linux && process.env.NIAN_TEST_TRAY === '1') {
      await pointer('close');
      await pointer('tray');
      await wait(() => main.js("document.visibilityState === 'visible'"), 'Explorer tray restores main window');
    }
    await pointer('close');
    await wait(() => at('[data-surface=orb]'), 'knot reopened');
    assert(await card('first'));
    assert(await card('second', 'thought', { tid: 'pointer-qa' }));
    await wait(() => contains('first'), 'first incoming card');
    await sleep(420);
    await pointer('tap', await at('.dock-card .x'));
    await wait(() => contains('second'), 'native close advances queue');
    await sleep(420);
    await pointer('tap', await at('.dock-card .acts button:last-child'));
    await wait(() => at('.dock-action-error'), 'failed action remains retryable');
    await main.js('window.nianDesktop.onIslandAction(a => { window.fixtureResult = a; return Promise.resolve(true); }); true');
    await pointer('tap', await at('.dock-card .acts button:last-child'));
    await wait(() => main.js("window.fixtureResult?.action === 'echo' && window.fixtureResult.tid === 'pointer-qa'"), 'native reply reaches main');
    await wait(() => dock.js('!document.querySelector(".dock-card")'), 'reply retracts the card');
    for (const [index, action] of ['snooze', 'done', 'ack'].entries()) {
      const occ = Date.now();
      assert(await card(action, 'reminder', { rid: 'qa-reminder', occ }));
      await wait(() => contains(action), `show ${action}`);
      await sleep(450);
      await pointer('tap', await at(`.dock-card .acts button:nth-child(${index + 1})`));
      assert.deepEqual(await wait(() => main.js(`window.fixtureResult?.key === '${action}' && window.fixtureResult`), `persist ${action}`),
        { key: action, action, rid: 'qa-reminder', occ });
      await wait(() => dock.js('!document.querySelector(".dock-card")'), `retract ${action}`);
    }
    assert(await card('open-detail', 'reminder', { rid: 'qa-reminder', occ: Date.now() }));
    await wait(() => contains('open-detail'), 'show reminder detail link');
    await sleep(450);
    await pointer('tap', await at('.dock-card .t'));
    await wait(() => main.js("document.visibilityState === 'visible'"), 'card body restores main window');
    await pointer('close');
    await wait(() => at('[data-surface=orb]'), 'knot after open');
    await pointer('point', { x: 1, y: 1 });
    assert(await card('expires'));
    await wait(() => contains('expires'), 'show unattended thought');
    await wait(() => dock.js('!document.querySelector(".dock-card")'), 'unattended thought retracts without a click', 14_000);
    const from = await at('[data-surface=orb]');
    await pointer('drag', from, { x: from.x - 260 * orb.scale, y: from.y - 190 * orb.scale });
    await wait(async () => Math.abs((await at('[data-surface=orb]')).y - from.y) > 100 * orb.scale, 'native drag changes persisted position');
    console.log(`Native pointer smoke passed (${process.platform}, scale=${orb.scale}): open, dismiss, reply, failure/retry, snooze, done, ack, reminder open, unattended expiry, drag${!linux && process.env.NIAN_TEST_TRAY === '1' ? ', Explorer tray' : ''}`);
  } catch (error) {
    if (dock) console.error('Dock failure state:', await dock.js(`({
      text: document.body.innerText.slice(0,260),
      trace: window.pointerTrace,
      screen: [screenX, screenY, innerWidth, innerHeight, devicePixelRatio]
    })`).catch(() => null));
    throw error;
  } finally {
    if (browser) await browser.command('Browser.close').catch(() => undefined);
    for (const c of clients) c.close();
    if (child.exitCode == null && child.signalCode == null) {
      try { await wait(async () => child.exitCode != null || child.signalCode != null, 'test process exit', 3500); } catch { child.kill(); }
    }
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }
}

module.exports = { debuggerFor, wait };
if (require.main === module) run().catch(e => { console.error(e); process.exitCode = 1; });
