'use strict';

// Two installed clients and a disposable loopback relay. No demo data or IPC action stubs.
const assert = require('node:assert/strict');
const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { debuggerFor, wait } = require('./desktop-pointer-smoke.cjs');

const exec = promisify(execFile);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const [exe, relayBin, ...flags] = process.argv.slice(2);

async function run() {
  assert(exe && relayBin, 'Usage: node paired-notification-smoke.cjs <application> <relay> [app flags]');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nian-pair-qa-'));
  const processes = [], sockets = [];
  const start = (command, args) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    child.stderr.resume();
    processes.push(child);
    return child;
  };
  try {
    const port = 20000 + Math.floor(Math.random() * 20000);
    const address = `http://127.0.0.1:${port}`;
    const relay = start(relayBin, ['-addr', `127.0.0.1:${port}`, '-db', path.join(dir, 'relay.db')]);
    await wait(async () => {
      if (relay.exitCode !== null) return false;
      await fs.access(path.join(dir, 'relay.db'));
      return (await (await fetch(`${address}/v1/health`)).json()).service === 'nian';
    }, 'isolated relay');
    const connect = async url => { const ws = await debuggerFor(url); sockets.push(ws); return ws; };
    const launch = async name => {
      const profile = path.join(dir, name);
      start(exe, [...flags, `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1']);
      const targets = await wait(async () => {
        const [p] = (await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).trim().split(/\s+/);
        const pages = await (await fetch(`http://127.0.0.1:${p}/json/list`)).json();
        return pages.some(t => t.url.endsWith('#dock')) && pages.some(t => t.url.endsWith('/index.html')) && pages;
      }, `launch ${name}`, 25000);
      const main = await connect(targets.find(t => t.url.endsWith('/index.html')).webSocketDebuggerUrl);
      await main.command('Page.bringToFront');
      const dock = await connect(targets.find(t => t.url.endsWith('#dock')).webSocketDebuggerUrl);
      const [p, endpoint] = (await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).trim().split(/\s+/);
      const browser = await connect(`ws://127.0.0.1:${p}${endpoint}`);
      const pid = (await browser.command('SystemInfo.getProcessInfo')).processInfo.find(p => p.type === 'browser').id;
      const button = label => wait(() => main.js(`(() => {
        const el=[...document.querySelectorAll('button')].find(b=>!b.disabled && b.innerText.trim()===${JSON.stringify(label)});
        if(el){el.click();return true}
      })()`), `button ${label}`, 15000);
      const fill = (sel, val) => wait(() => main.js(`(() => {
        const input=document.querySelector(${JSON.stringify(sel)}); if (!input || input.disabled) return false;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(val)});
        input.dispatchEvent(new Event('input',{bubbles:true}));return true;
      })()`), `${name} field ${sel}`, 15000);
      await button('第一次用念念');
      await fill('#setup-nickname', name);
      await fill('#setup-relay-url', address);
      await button('保存并继续');
      await button('先自己用');
      return { main, dock, browser, button, fill, pid };
    };
    const alice = await launch('Sender'), bob = await launch('Receiver');
    await alice.button('生成结绳码');
    const code = await wait(() => alice.main.js(`Array.from(document.querySelectorAll('div.num')).map(n=>n.innerText).filter(t=>/^\\d$/.test(t)).join('').match(/^\\d{8}$/)?.[0]`), 'eight-digit pairing code');
    await bob.button('我有码');
    await bob.fill('input[aria-label="结绳码"]', code);
    await Promise.all([alice.button('开始念念'), bob.button('开始念念')]);
    const windows = process.platform === 'win32';
    const pointer = (args) => exec('powershell.exe', ['-NoProfile', '-File', path.join(__dirname, 'windows-pointer.ps1'), '-ProcessId', String(bob.pid), ...args], { timeout: 12000 });
    if (windows) await pointer(['-Action', 'close']);
    else {
      await bob.main.js("document.title='nian-pair-receiver'");
      const id = await wait(async () => (await exec('wmctrl', ['-lp'])).stdout.split('\n').map(s => s.trim().split(/\s+/)).find(row => Number(row[2]) === bob.pid && row.slice(4).join(' ') === 'nian-pair-receiver')?.[0], 'receiver window');
      await exec('wmctrl', ['-ic', id]);
    }
    await wait(() => bob.dock.js("!!document.querySelector('[data-surface=orb]')"), 'tucked receiver');
    await wait(() => alice.main.js("(() => {const chip=document.querySelector('.home-hero .chip'); if (chip && chip.innerText.includes('想你')) {chip.click(); return true} return false})()"), 'send thought');
    const reply = await wait(() => bob.dock.js(`(() => {
      const card=document.querySelector('.dock-card'); if (!card?.innerText.includes('想你')) return;
      const b=card.querySelector('.acts button:last-child')?.getBoundingClientRect(); return b?.width && true;
    })()`), 'real encrypted thought on dock', 20000);
    assert(reply);
    await sleep(500);
    const [x,y] = await bob.dock.js(`(() => {const r=document.querySelector('.dock-card .acts button:last-child').getBoundingClientRect(); return [(screenX+r.left+r.width/2)*devicePixelRatio,(screenY+r.top+r.height/2)*devicePixelRatio].map(Math.round)})()`);
    if (windows) await pointer(['-Action','tap','-X',String(x),'-Y',String(y)]);
    else {
      await exec('xdotool',['mousemove',String(x),String(y)]);
      await sleep(180);
      await exec('xdotool',['click','1']);
    }
    await wait(() => alice.main.js(`[...document.querySelectorAll('.card.tight')].some(el => el.innerText.includes('已回响') && el.innerText.includes('我也想你'))`), 'sender sees saved peer reply', 20000);
    await wait(() => bob.dock.js('!document.querySelector(".dock-card")'), 'delivered card retracts');
    console.log('PASS: two fresh profiles paired; real relay delivered thought; native dock click persisted reply and sender received it.');
    await Promise.all([alice.browser, bob.browser].map(c => c.command('Browser.close').catch(() => undefined)));
  } finally {
    sockets.forEach(s => s.close());
    processes.forEach(p => { if (p.exitCode == null) p.kill(); });
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 4 }).catch(() => undefined);
  }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
