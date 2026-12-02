'use strict';

// Drive the bundled UI through real Chromium IndexedDB and Electron safeStorage.
module.exports = async function smoke(wc, address, mode) {
  const relay = new URL(address);
  if (relay.protocol !== 'http:' || relay.hostname !== '127.0.0.1') throw new Error('Smoke test requires a disposable loopback relay');
  const js = (script) => wc.executeJavaScript(script, true);
  const until = async (expression) => {
    for (let i = 0; i < 100; i++) {
      try {
        if (await js(expression)) return;
      } catch { /* Navigation can briefly destroy the execution context. */ }
      await new Promise((r) => setTimeout(r, 150));
    }
    const content = await js('document.body.innerText.slice(0, 240)').catch(() => '');
    throw new Error(`Smoke timeout (${mode}): ${expression}\n${content}`);
  };
  const btn = (label) => `[...document.querySelectorAll('button')].find(b => b.innerText.trim() === ${JSON.stringify(label)})`;
  const tap = async (label) => {
    await until(`${btn(label)}?.offsetWidth`);
    await js(`${btn(label)}.click()`);
  };
  const name = '\u5c0f\u6ee1';
  if (mode === 'reject-keyring') {
    await until(`document.querySelector('#boot-title')?.textContent === '\u8bf7\u5148\u542f\u7528\u7cfb\u7edf\u5bc6\u7801\u5e93'`);
    console.log('Desktop smoke: basic_text refused');
    return;
  }
  if (mode === 'create') {
    await tap('\u7b2c\u4e00\u6b21\u7528\u5ff5\u5ff5');
    await tap('\u4fdd\u5b58\u5e76\u7ee7\u7eed');
    await until(`document.querySelector('#setup-nickname')?.getAttribute('aria-invalid') === 'true'`);
    await js(`document.querySelector('#setup-nickname').value = ${JSON.stringify(name)}`);
    await until(`!!document.querySelector('#setup-relay-url')`);
    await js(`(() => {
      const input = document.querySelector('#setup-relay-url');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(relay.origin)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await tap('\u4fdd\u5b58\u5e76\u7ee7\u7eed');
    await tap('\u5148\u81ea\u5df1\u7528');
  }
  await tap('\u6211\u4eec');
  await until(`!!document.querySelector('.page')?.innerText.includes(${JSON.stringify(name)})`);
  await until(`document.querySelector('.conn .dot.online') !== null`);
  console.log(`Desktop smoke (${mode}): profile saved and relay connected`);
};
