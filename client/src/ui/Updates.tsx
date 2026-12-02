import { useCallback, useEffect, useRef, useState } from 'react';
import { APP_VERSION, type Platform } from '../platform';
import { isNewer, type Release } from '../platform/releases';
import { I } from './icons';
import { SheetHead, Toggle, copyText, useApp } from './kit';

const CHECK_INTERVAL = 12 * 60 * 60 * 1000;
const RETRY_INTERVAL = 5 * 60 * 1000;
const SETTINGS_KEY = 'nian.update-prefs';
const DEFAULT_PREFS = { auto: true, skipped: '' };
const labels = {
  exe: 'Windows 安装包', portable: 'Windows 便携版', apk: 'Android 安装包',
  mac: 'macOS 通用安装包', 'linux-x64': 'AppImage', 'linux-arm64': 'AppImage', 'deb-x64': 'Debian 安装包', 'deb-arm64': 'Debian 安装包',
};

function readPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}');
    return { auto: p.auto !== false, skipped: typeof p.skipped === 'string' ? p.skipped : '' };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function useReleaseUpdates(platform: Platform) {
  const [prefs, setPrefs] = useState(readPrefs);
  const [release, setRelease] = useState<Release>();
  const [status, setStatus] = useState<'idle' | 'checking' | 'ready' | 'error'>('idle');
  const [checkedAt, setCheckedAt] = useState(0);
  const [install, setInstall] = useState<{version?: string; state: 'idle' | 'downloading' | 'ready' | 'opening' | 'error'; percent: number}>({ state: 'idle', percent: 0 });
  const pending = useRef<Promise<void> | null>(null);
  const installing = useRef(false);
  const nextCheck = useRef(0);
  const failures = useRef(0);

  const check = useCallback(() => {
    if (pending.current) return pending.current;
    setStatus('checking');
    pending.current = platform.release.check().then((result) => {
      setRelease(result);
      setCheckedAt(Date.now());
      setStatus('ready');
      failures.current = 0;
      nextCheck.current = Date.now() + CHECK_INTERVAL;
    }, () => {
      setRelease(undefined);
      setStatus('error');
      nextCheck.current = Date.now() + Math.min(CHECK_INTERVAL, RETRY_INTERVAL * 2 ** Math.min(failures.current++, 8));
    }).finally(() => { pending.current = null; });
    return pending.current;
  }, [platform]);

  useEffect(() => {
    if (!prefs.auto || import.meta.env.DEV || import.meta.env.VITE_DEMO === '1') return;
    const poll = () => {
      if (!document.hidden && navigator.onLine && Date.now() >= nextCheck.current) void check();
    };
    const start = setTimeout(poll, 5000);
    const interval = setInterval(poll, RETRY_INTERVAL);
    document.addEventListener('visibilitychange', poll);
    window.addEventListener('online', poll);
    return () => {
      clearTimeout(start);
      clearInterval(interval);
      document.removeEventListener('visibilitychange', poll);
      window.removeEventListener('online', poll);
    };
  }, [check, prefs.auto]);

  useEffect(() => platform.onlineUpdate?.onProgress((percent) => {
    setInstall(p => p.state === 'downloading' ? { ...p, percent } : p);
  }), [platform]);

  const runInstaller = async (version: string, open: boolean) => {
    const updater = platform.onlineUpdate;
    if (!updater || installing.current) return;
    installing.current = true;
    setInstall({ version, state: open ? 'opening' : 'downloading', percent: open ? 100 : 0 });
    try {
      if (open) await updater.install(version);
      else await updater.download(version);
      setInstall({ version, state: 'ready', percent: 100 });
    } catch {
      setInstall({ version, state: 'error', percent: 0 });
    } finally {
      installing.current = false;
    }
  };

  const set = (next: typeof prefs) => {
    setPrefs(next);
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(next)); } catch { /* Preferences still work for this session. */ }
  };
  const newer = release && isNewer(release.version, APP_VERSION) ? release : undefined;
  const notice = newer && prefs.auto && prefs.skipped !== newer.version ? newer : undefined;
  return {
    status, checkedAt, newer, notice, auto: prefs.auto, check, install, runInstaller,
    setAuto: (auto: boolean) => set({ ...prefs, auto }),
    skip: () => { if (newer) set({ ...prefs, skipped: newer.version }); },
  };
}

export type ReleaseUpdates = ReturnType<typeof useReleaseUpdates>;

export function UpdateNotice({ onOpen }: { onOpen(): void }) {
  const { updates } = useApp();
  if (!updates.notice) return null;
  return (
    <aside className="update-notice" aria-label="版本更新">
      <button className="update-link" onClick={onOpen}><I.download width={17} /> {updates.notice.files.length ? '有更新可用' : '有新版本'} · {updates.notice.version}</button>
      <button className="icon-btn" onClick={updates.skip} aria-label="暂不提醒这个版本"><I.close width={16} /></button>
    </aside>
  );
}

export function UpdatesSheet() {
  const { platform, updates, toast } = useApp();
  const { newer, status, checkedAt } = updates;
  const target = platform.release.target;
  const available = newer?.files.length;
  const installStatus = updates.install;
  const online = !!platform.onlineUpdate && newer?.files.some(f => f.id === 'exe');
  const installerReady = installStatus.version === newer?.version && installStatus.state === 'ready';
  const working = installStatus.state === 'downloading' || installStatus.state === 'opening';
  const guidance =
    target === 'android' ? '用同一签名的 APK 覆盖安装，不用先卸载。安装前核对文件校验值。' :
    target === 'portable' ? '先退出正在运行的念念，再用新文件替换便携版。' :
    target === 'windows' ? '下载后，核对 Windows 显示的发布者，再运行安装程序。无需卸载旧版。' :
    target === 'mac' ? '打开 DMG 前核对签名，不要绕过系统的安全提示。' :
    target.startsWith('linux') ? 'AppImage 请退出旧版再替换；Debian 包请通过系统软件安装器覆盖更新。' : '';
  const result = {
    idle: '还没检查过。',
    checking: '正在读取发布信息…',
    ready: newer ? (newer.manualOnly ? '有新版本了，可以到发布页查看。' : available ? '新版本已到，选下面适合这台设备的安装包。' : '有新版本说明，暂时没有适合这台设备的正式安装包。') : '已是当前渠道的最新版本。',
    error: '这次没能确认版本信息。可以稍后重试，不影响收发来信。',
  }[status];

  return (
    <div className="update-sheet">
      <SheetHead title="版本更新" />
      <div className="card update-status release-stamp">
        <div className="release-stamp-head">
          <div><div className="h-eyebrow">{platform.release.website ? '官网发布' : 'GitHub 发布'}</div><h3><small>本机版本</small> {APP_VERSION}</h3></div>
          <span className="release-mark" aria-hidden="true"><I.knot width={32} /></span>
        </div>
        <p className="small muted" role="status" aria-live="polite">{result}</p>
        <div className="release-stamp-foot">
          {checkedAt > 0 ? <time dateTime={new Date(checkedAt).toISOString()}>上次核对 · {new Date(checkedAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</time> : <span>版本检查不会读取聊天内容</span>}
          <button className="btn" disabled={status === 'checking'} onClick={() => void updates.check()}>{status === 'checking' ? '检查中…' : status === 'error' ? '重新检查' : '检查更新'}</button>
        </div>
      </div>
      {newer && (
        <div className="card update-status">
          <h3>念念 {newer.version}</h3>
          {!!available && <p className="small muted">{guidance}</p>}
          {online && (
            <>
              {installStatus.state === 'downloading' && <progress className="release-progress" max={100} value={installStatus.percent} aria-label="安装包下载进度" />}
              <button className="btn primary" disabled={working} onClick={() => void updates.runInstaller(newer.version, installerReady)}>
                {installStatus.state === 'downloading' ? `下载并校验中 · ${installStatus.percent}%` :
                  installStatus.state === 'opening' ? '正在打开安装程序…' : installerReady ? '退出念念并安装' : '在念念里下载'}
              </button>
              {installStatus.state === 'error' && <p className="small muted" role="status">未能下载、验证或打开安装包。没有运行更新；可重试，或前往发布页。</p>}
            </>
          )}
          {newer.files.map(file => (
            <div key={file.id} className="update-file">
              <button className={`btn ${online ? '' : 'primary'}`} onClick={() => platform.openExternal(file.url)}>下载{labels[file.id]} · {(file.size / 1048576).toFixed(1)} MB</button>
              <button className="btn ghost" onClick={async () => {
                if (await copyText(file.sha256)) toast('已复制 SHA-256 校验值');
                else toast('复制失败，可在下载页查看校验值。');
              }}>复制校验值</button>
            </div>
          ))}
          <button className="btn ghost" onClick={() => platform.openExternal(newer.notes)}>查看发布页</button>
        </div>
      )}
      <div className="row update-setting">
        <div className="grow"><b>自动检查</b><p className="small muted">仅请求公开的版本信息，不发送设备名、身份或聊天内容。</p></div>
        <Toggle on={updates.auto} onChange={updates.setAuto} label="自动检查更新" />
      </div>
    </div>
  );
}
