import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createReadStream, readFileSync } from 'node:fs';
import { copyFile, mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { artifactNames, manifestProof } from '../client/electron/release-manifest.mjs';

const { version } = JSON.parse(readFileSync(new URL('../client/package.json', import.meta.url), 'utf8'));
const args = process.argv.slice(2);
const publicRelease = args.includes('--public');
const windowsPreview = args.includes('--link-windows-preview');
const [source, destination] = args.filter(arg => arg !== '--public' && arg !== '--link-windows-preview').map((path) => resolve(path));
if (!source || !destination) throw new Error('Usage: node scripts/stage-downloads.mjs <artifacts> <download-dir> [--public]');

const candidates = artifactNames(version);
let signer;
const origin = process.env.VITE_NIAN_UPDATE_SITE ? new URL(process.env.VITE_NIAN_UPDATE_SITE).origin : '';
if (origin && (!origin.startsWith('https://') || ![origin, `${origin}/`].includes(process.env.VITE_NIAN_UPDATE_SITE))) throw new Error('Invalid update origin');
if (publicRelease) {
  const { NIAN_RELEASE_KEY_FILE: file, NIAN_RELEASE_KEY_PASSWORD: passphrase, NIAN_RELEASE_PUBLIC_KEY: pinned } = process.env;
  if (!file || !pinned) throw new Error('Public staging requires a release signing key and pinned public key');
  signer = createPrivateKey({ key: readFileSync(file), passphrase });
  if (signer.asymmetricKeyType !== 'ed25519' || Buffer.from(createPublicKey(signer).export({ format: 'jwk' }).x, 'base64url').toString('hex') !== pinned.toLowerCase()) {
    throw new Error('Release signing key does not match pinned public key');
  }
}

const input = [];
for (const [platform, name] of Object.entries(candidates)) {
  const from = join(source, name);
  const info = await stat(from).catch(e => { if (e.code !== 'ENOENT') throw e; });
  if (info?.isFile() && info.size) input.push({ platform, name, from });
}
if (!input.length) throw new Error(`No ${version} packages in ${source}`);

const exes = input.filter(f => f.platform === 'exe' || f.platform === 'portable');
if (windowsPreview && (exes.length || !publicRelease || !origin)) throw new Error('A preview link is only valid for a signed site channel without Windows binaries');
function verifyWindows(paths) {
  const { NIAN_RELEASE_KEY_FILE, NIAN_RELEASE_KEY_PASSWORD, ...env } = process.env;
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-File',
    fileURLToPath(new URL('./verify-windows-signatures.ps1', import.meta.url)),
    ...paths], { stdio: 'inherit', env });
}
if (publicRelease) {
  if (exes.length) {
    if (process.platform !== 'win32') throw new Error('Stage Windows public artifacts on Windows to verify Authenticode signatures.');
    verifyWindows(exes.map(f => f.from));
  }
}

await mkdir(dirname(destination), { recursive: true });
// The public path must be claimed exclusively, even if two release jobs run at once.
await mkdir(destination, { recursive: !publicRelease });
const files = {};
for (const { platform, name, from } of input) {
  const to = join(destination, name);
  if (from !== to) await copyFile(from, to);
  const hash = createHash('sha256');
  let size = 0;
  for await (const chunk of createReadStream(to)) {
    hash.update(chunk);
    size += chunk.length;
  }
  files[platform] = { name, size, sha256: hash.digest('hex') };
}
const manifest = { version, date: new Date().toISOString(), files, windowsPublisher: publicRelease && exes.length ? process.env.NIAN_WINDOWS_PUBLISHER : null };
if (windowsPreview) manifest.windowsPreview = true;
if (publicRelease) {
  if (exes.length) verifyWindows(exes.map(f => join(destination, f.name)));
  const doc = origin ? manifest : {
    tag_name: `v${version}`, prerelease: false, draft: false,
    assets: Object.values(files).map(f => ({ name: f.name, size: f.size, state: 'uploaded', digest: `sha256:${f.sha256}` })),
  };
  manifest.signature = sign(null, manifestProof(doc, origin).bytes, signer).toString('hex');
  if (!origin) console.log(`Include this line in the GitHub release body:\n<!-- nian-manifest-v1:${manifest.signature} -->`);
}
await writeFile(join(destination, 'SHA256SUMS.txt'), Object.values(files).map((f) => `${f.sha256}  ${f.name}\n`).join(''));
await writeFile(join(destination, 'release.json'), JSON.stringify(manifest, null, 2) + '\n');
