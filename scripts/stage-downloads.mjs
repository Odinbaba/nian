import { createHash } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';
import { copyFile, mkdir, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const { version } = JSON.parse(readFileSync(new URL('../client/package.json', import.meta.url), 'utf8'));
const [source, destination] = process.argv.slice(2).map((path) => resolve(path));
if (!source || !destination) throw new Error('Usage: node scripts/stage-downloads.mjs <artifacts> <download-dir>');

const candidates = {
  apk: `Nian-${version}.apk`,
  exe: `Nian-Setup-${version}.exe`,
  portable: `Nian-Portable-${version}.exe`,
  mac: `Nian-mac-${version}-universal.dmg`,
  'linux-x64': `Nian-linux-${version}-x86_64.AppImage`,
  'linux-arm64': `Nian-linux-${version}-arm64.AppImage`,
  'deb-x64': `Nian-linux-${version}-amd64.deb`,
  'deb-arm64': `Nian-linux-${version}-arm64.deb`,
};

await mkdir(destination, { recursive: true });
const files = {};
for (const [platform, name] of Object.entries(candidates)) {
  const from = join(source, name);
  const info = await stat(from).catch((e) => {
    if (e.code !== 'ENOENT') throw e;
  });
  if (!info?.isFile() || !info.size) continue;
  const to = join(destination, name);
  if (from !== to) await copyFile(from, to);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(to)) hash.update(chunk);
  files[platform] = { name, size: info.size, sha256: hash.digest('hex') };
}
if (!Object.keys(files).length) throw new Error(`No ${version} packages in ${source}`);
await writeFile(join(destination, 'SHA256SUMS.txt'), Object.values(files).map((f) => `${f.sha256}  ${f.name}\n`).join(''));
await writeFile(join(destination, 'release.json'), JSON.stringify({ version, date: new Date().toISOString(), files }, null, 2) + '\n');
