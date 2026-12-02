'use strict';

// Run with the development Electron executable, against an isolated static site.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { app, BrowserWindow } = require('electron');

const root = new URL(process.argv[2]);
assert(root.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(root.hostname));
const profile = fs.mkdtempSync(join(tmpdir(), 'nian-site-'));
app.setPath('userData', profile);
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const json = await (await fetch(new URL('download/release.json', root))).json();
  const previewRes = json.windowsPreview && await fetch(new URL('download/preview/windows/latest.json', root));
  const preview = previewRes?.ok ? await previewRes.json() : null;
  const previews = preview?.files ?? {};
  const previewPath = `download/preview/windows/${preview?.version}/`;
  const files = { ...json.files, ...previews };
  for (const [platform, ua, width, height] of [
    ['apk', 'Linux; Android 15; Mobile', 390, 844],
    ['exe', 'Windows NT 10.0; Win64; x64', 1366, 900],
    ['linux-x64', 'X11; Linux x86_64', 1100, 720],
    ['linux-arm64', 'X11; Linux aarch64', 1100, 720],
    ['mac', 'Macintosh; Intel Mac OS X', 1200, 780],
    ['', 'iPhone; CPU iPhone OS 18_0 like Mac OS X', 390, 844],
  ]) {
    const w = new BrowserWindow({ show: false, width, height, useContentSize: true, webPreferences: { sandbox: true, contextIsolation: true } });
    try {
      await w.loadURL(root.href, { userAgent: `Mozilla/5.0 (${ua}) AppleWebKit/537.36 Chrome/130 Safari/537.36` });
      const view = await w.webContents.executeJavaScript(`(async () => {
        for (let i=0; i<60 && !document.querySelector('#download-status').hidden; i++) await new Promise(r => setTimeout(r, 100));
        const cards = [...document.querySelectorAll('.dl-card:not([hidden])')];
        const links = [...document.querySelectorAll('.dl-options a[href]:not([hidden])')];
        return {
          version: document.querySelector('#download-version').textContent,
          href: document.querySelector('#cta').getAttribute('href'),
          preview: !document.querySelector('#windows-warning').hidden,
          platforms: cards.map(c => c.id),
          icons: cards.every(c => { const r = c.querySelector('.ico svg')?.getBoundingClientRect(); return r?.width === 24 && r.height === 24; }),
          hashes: [...document.querySelectorAll('#sha-list code')].map(c => c.textContent),
          files: await Promise.all(links.map(async c => [c.id.slice(3), new URL(c.href).pathname, Number((await fetch(c.href, { method: 'HEAD' })).headers.get('content-length'))])),
          overflow: document.documentElement.scrollWidth-innerWidth
        };
      })()`);
      const recommended = json.files[platform]?.name;
      assert(view.version.endsWith(json.version));
      const expected = recommended ? '/download/' + recommended : platform === 'exe' && json.windowsPreview ? '#platform-windows' : '#download';
      assert(view.href.endsWith(expected), `Wrong CTA for ${ua}`);
      assert.equal(view.preview, !!json.windowsPreview);
      assert(view.icons, 'Visible platforms must use the same icon size');
      const platforms = new Set(Object.keys(files).map(id => id === 'apk' ? 'android' : id === 'mac' ? 'mac' : ['exe','portable'].includes(id) ? 'windows' : 'linux'));
      if (json.windowsPreview) platforms.add('windows');
      assert.deepEqual(view.platforms.sort(), [...platforms].map(p => 'platform-' + p).sort());
      assert.deepEqual(view.hashes.sort(), Object.values(files).map(f => f.sha256).sort());
      assert.equal(view.files.length, Object.keys(files).length);
      for (const [id, path, size] of view.files) {
        assert.equal(path, new URL((previews[id] ? previewPath : 'download/') + files[id].name, root).pathname);
        assert.equal(size, files[id].size);
      }
      assert(view.overflow <= 1, `Horizontal overflow for ${ua}`);
      console.log(`${platform || 'iOS'}: ${view.platforms.length} platform cards, ${view.files.length} downloads, CTA ${expected}, layout OK`);
    } finally { w.destroy(); }
  }
  app.quit();
}).catch(e => { console.error(e); app.exit(1); });
