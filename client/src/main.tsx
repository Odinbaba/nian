import { createRoot } from 'react-dom/client';
import './ui/styles.css';

const root = createRoot(document.getElementById('root')!);

async function boot() {
  if (location.hash === '#dock') {
    const { DockApp } = await import('./ui/Dock');
    document.body.classList.add('dock-body');
    if ((import.meta.env.DEV || import.meta.env.VITE_DEMO === '1') && new URLSearchParams(location.search).has('demo')) (await import('./demo')).installDockDemo();
    document.getElementById('boot')?.remove();
    root.render(<DockApp />);
    return;
  }
  const [{ Engine }, { SealedKV, idbKV, memoryKV }, { createPlatform, DEFAULT_SERVER }, { App }] = await Promise.all([
    import('./core/engine'),
    import('./core/kv'),
    import('./platform'),
    import('./ui/App'),
  ]);
  const platform = await createPlatform();
  const demo = (import.meta.env.DEV || import.meta.env.VITE_DEMO === '1') && new URLSearchParams(location.search).has('demo');
  const key = demo ? crypto.getRandomValues(new Uint8Array(32)) : await platform.dataKey();
  const engine = await Engine.open(new SealedKV(demo ? memoryKV() : idbKV(), key), platform);
  key.fill(0);
  if (!engine.session.server && DEFAULT_SERVER) await engine.setServer(DEFAULT_SERVER);
  if (demo) {
    await (await import('./demo')).seedDemo(engine);
    const theme = new URLSearchParams(location.search).get('theme');
    if (theme) engine.settings.theme = theme as 'day';
  }
  root.render(<App engine={engine} platform={platform} />);
  document.getElementById('boot')?.remove();
}

boot().catch((e) => {
  console.error(e);
  document.body.innerHTML = `<div style="padding:40px;color:#f6f0e9;font-family:sans-serif">念念启动失败：${String(e?.message ?? e).replace(/[<>&]/g, '')}</div>`;
});
