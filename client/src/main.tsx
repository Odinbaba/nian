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
  const [{ openLocalEngine }, { createPlatform }, { App }] = await Promise.all([
    import('./core/startup'),
    import('./platform'),
    import('./ui/App'),
  ]);
  const platform = await createPlatform();
  const demo = (import.meta.env.DEV || import.meta.env.VITE_DEMO === '1') && new URLSearchParams(location.search).has('demo');
  const key = demo ? crypto.getRandomValues(new Uint8Array(32)) : await platform.dataKey();
  const engine = await openLocalEngine(key, platform, demo ? null : 'nian');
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
  const { VaultUpgradeError } = await import('./core/device-store');
  if (import.meta.env.DEV) console.error(e);
  const unreadable = e instanceof VaultReadError || (e instanceof Error && e.message.includes('nian-vault-key-unavailable'));
  const keyringRequired = e instanceof Error && e.message.includes('nian-keyring-required');
  const upgrade = e instanceof VaultUpgradeError ? {
    busy: '请退出其他仍在运行的念念窗口或标签页，再重试。',
    newer: '这份资料来自更新的念念。请安装较新的版本，不要降级或清除数据。',
    storage: '资料升级没有提交。请确认磁盘还有可用空间，并允许念念写入本机存储，再重试。',
  }[e.reason] : undefined;
  document.getElementById('boot')?.remove();
  root.render(
    <main className="boot-error" aria-labelledby="boot-title">
      <div className="card">
        <div className="h-eyebrow">念念</div>
        <h1 id="boot-title" className="h-title">{keyringRequired ? '请先启用系统密码库' : unreadable ? '这台设备的数据暂时读不了' : '念念暂时打不开'}</h1>
        <p className="h-sub">{upgrade ?? (keyringRequired ? '念念不会用弱密钥保存本机数据。请启用并解锁 GNOME Keyring 或 KWallet，再重新打开念念。' : unreadable ? '本机数据已原样保留。请先别卸载或清除数据，确认使用的是原来的系统账户。若换了电脑，可在新设备上从另一台设备关联，或用此前保存的恢复码找回身份。' : '请确认设备已解锁。如果系统提示解锁钥匙串或密码库，请先解锁，再重试。')}</p>
        <button className="btn primary" onClick={() => location.reload()}>重试</button>
      </div>
    </main>,
  );
});
