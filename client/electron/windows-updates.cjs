'use strict';

const { execFile } = require('node:child_process');
const { createHash } = require('node:crypto');
const { createReadStream, createWriteStream } = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { promisify } = require('node:util');

const exec = promisify(execFile);
const VERSION = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
const GENERIC = 'https://github.com/Odinbaba/nian/releases/download';

function compareRelease(next, previous) {
  if (!VERSION.test(next) || !VERSION.test(previous)) return false;
  const a = next.split('.').map(Number);
  const b = previous.split('.').map(Number);
  const difference = a.findIndex((part, i) => part !== b[i]);
  return difference >= 0 && a[difference] > b[difference];
}

function installerURL(origin, version) {
  return `${origin ? `${origin}/download` : `${GENERIC}/v${version}`}/Nian-Setup-${version}.exe`;
}

async function fetchInstaller(fetch, url, destination, size, onProgress) {
  const source = new URL(url);
  if (source.protocol !== 'https:' || source.username || source.password) throw new Error('Invalid installer source');
  const controller = new AbortController();
  let timer;
  const resetTimeout = () => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), 25000);
  };
  resetTimeout();
  try {
    const options = { redirect: 'manual', credentials: 'omit', signal: controller.signal };
    let response = await fetch(url, options);
    if (response.status >= 300 && response.status < 400 && source.origin === 'https://github.com') {
      const location = new URL(response.headers.get('Location'));
      if (location.origin !== 'https://release-assets.githubusercontent.com' || location.username || location.password) {
        throw new Error('Unexpected release redirect');
      }
      response = await fetch(location.toString(), options);
    }
    if (!response.ok || !response.body) throw new Error('Installer not available');
    if (response.headers.get('Content-Length') && Number(response.headers.get('Content-Length')) !== size) throw new Error('Unexpected installer size');
    let received = 0;
    let reported = -1;
    const measure = new Transform({
      transform(chunk, _encoding, cb) {
        resetTimeout();
        received += chunk.length;
        if (received > size) return cb(new Error('Installer exceeded the declared size'));
        const percent = Math.floor(received * 100 / size);
        if (reported !== percent) onProgress(reported = percent);
        cb(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(response.body), measure, createWriteStream(destination, { flags: 'wx', mode: 0o600 }), { signal: controller.signal });
    if (received !== size) throw new Error('Incomplete installer');
  } finally {
    controller.abort();
    clearTimeout(timer);
  }
}

// Fail closed (including missing PowerShell/WinVerifyTrust); check again before starting a cached installer.
async function verifyInstaller(file, version, publisher, sha256) {
  if (sha256) {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    if (hash.digest('hex') !== sha256) throw new Error('Installer checksum mismatch');
  }
  const source = `
    $ErrorActionPreference = 'Stop'
    $p = $env:NIAN_INSTALLER_FILE
    $s = Get-AuthenticodeSignature -LiteralPath $p
    if ($s.Status -ne 'Valid' -or !$s.TimeStamperCertificate -or $s.SignerCertificate.Subject -cne $env:NIAN_INSTALLER_PUBLISHER) { exit 1 }
    $actual = (Get-Item -LiteralPath $p).VersionInfo.ProductVersion
    if ($actual -cne $env:NIAN_INSTALLER_VERSION -and $actual -cne ($env:NIAN_INSTALLER_VERSION + '.0')) { exit 1 }
  `;
  await exec(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(source, 'utf16le').toString('base64')], {
      windowsHide: true,
      timeout: 25000,
      env: { ...process.env, NIAN_INSTALLER_FILE: file, NIAN_INSTALLER_PUBLISHER: publisher, NIAN_INSTALLER_VERSION: version },
    });
}

function createWindowsUpdater({ origin, publisher }, { fetch, open, confirm, select, current, directory, onProgress }) {
  if (process.platform !== 'win32' || process.env.PORTABLE_EXECUTABLE_FILE || !publisher || !/CN=/i.test(publisher)) return null;
  let pending = false;
  let ready;
  const discard = async (file) => {
    await fs.unlink(file).catch(() => undefined);
    await fs.rmdir(path.dirname(file)).catch(() => undefined);
  };

  return {
    async download(version) {
      if (pending || typeof version !== 'string' || !compareRelease(version, current)) throw new Error('Invalid update request');
      if (ready?.version === version) return;
      pending = true;
      let temp;
      try {
        const { size, sha256 } = await select(version);
        if (!Number.isSafeInteger(size) || size < 1 || size > 512 * 1024 * 1024 || typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(sha256)) {
          throw new Error('Invalid installer metadata');
        }
        const digest = sha256.toLowerCase();
        await fs.mkdir(directory, { recursive: true, mode: 0o700 });
        temp = await fs.mkdtemp(path.join(directory, 'pending-'));
        const file = path.join(temp, `Nian-Setup-${version}.exe`);
        await fetchInstaller(fetch, installerURL(origin, version), file, size, onProgress);
        await verifyInstaller(file, version, publisher, digest);
        if (ready) await discard(ready.file);
        ready = { file, version, sha256: digest };
      } finally {
        if (temp && path.dirname(ready?.file ?? '') !== temp) {
          await discard(path.join(temp, `Nian-Setup-${version}.exe`));
        }
        pending = false;
      }
    },
    async install(version) {
      if (!ready || pending || ready.version !== version) throw new Error('No verified installer');
      pending = true;
      try {
        const { file, sha256 } = ready;
        if (!await confirm(version)) return;
        const latest = await select(version);
        if (typeof latest.sha256 !== 'string' || latest.sha256.toLowerCase() !== sha256) throw new Error('The release no longer matches this installer');
        await verifyInstaller(file, version, publisher, sha256);
        await open(file);
      } finally {
        pending = false;
      }
    },
  };
}

module.exports = { compareRelease, createWindowsUpdater, fetchInstaller, verifyInstaller };
