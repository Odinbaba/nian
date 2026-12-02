import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import './ui/styles.css';

const root = createRoot(document.getElementById('root')!);

async function boot() {
  if (location.hash === '#dock') {
    const { DockApp } = await import('./ui/Dock');
    document.body.classList.add('dock-body');
    if ((import.meta.env.DEV || import.meta.env.VITE_DEMO === '1') && new URLSearchParams(location.search).has('demo')) (await import('./demo')).installDockDemo();
    document.getElementById('boot')?.remove();
    root.render(<MotionConfig reducedMotion="user"><DockApp /></MotionConfig>);
    return;
  }
  const [{ openLocalEngine }, { idbKV, memoryKV }, { createPlatform }, { App }] = await Promise.all([
    import('./core/startup'),
    import('./core/kv'),
    import('./platform'),
    import('./ui/App'),
  ]);
  const platform = await createPlatform();
  const demo = (import.meta.env.DEV || import.meta.env.VITE_DEMO === '1') && new URLSearchParams(location.search).has('demo');
  const key = demo ? crypto.getRandomValues(new Uint8Array(32)) : await platform.dataKey();
  const engine = await openLocalEngine(demo ? memoryKV() : idbKV(), key, platform);
  if (demo) {
    await (await import('./demo')).seedDemo(engine);
    const theme = new URLSearchParams(location.search).get('theme');
    if (theme) engine.settings.theme = theme as 'day';
  }
  root.render(<MotionConfig reducedMotion="user"><App engine={engine} platform={platform} /></MotionConfig>);
  document.getElementById('boot')?.remove();
}

boot().catch(async (e) => {
  const { VaultReadError } = await import('./core/kv');
  if (import.meta.env.DEV) console.error(e);
  const unreadable = e instanceof VaultReadError;
  const keyringRequired = e instanceof Error && e.message.includes('nian-keyring-required');
  document.getElementById('boot')?.remove();
  root.render(
    <main className="boot-error" aria-labelledby="boot-title">
      <div className="card">
        <div className="h-eyebrow">念念</div>
        <h1 id="boot-title" className="h-title">{keyringRequired ? '请先启用系统密码库' : unreadable ? '这台设备的数据暂时读不了' : '念念暂时打不开'}</h1>
        <p className="h-sub">{keyringRequired ? '念念不会用弱密钥保存本机数据。请启用并解锁 GNOME Keyring 或 KWallet，再重新打开念念。' : unreadable ? '本机数据已原样保留。请先别清除数据：若另一台设备还能打开念念，可以从那里关联新设备；也可以用已保存的恢复码找回身份。' : '请确认设备已解锁。如果系统提示解锁钥匙串或密码库，请先解锁，再重试。'}</p>
        <button className="btn primary" onClick={() => location.reload()}>重试</button>
      </div>
    </main>,
  );
});
