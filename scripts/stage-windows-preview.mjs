import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { artifactNames } from '../client/electron/release-manifest.mjs';

const [source, download] = process.argv.slice(2);
if (!source || !download) throw new Error('Usage: node scripts/stage-windows-preview.mjs <QA-approved-site-EXEs> <site-download-dir>');
const { version } = JSON.parse(await readFile(new URL('../client/package.json', import.meta.url)));
const stable = JSON.parse(await readFile(join(download, 'release.json')));
const semver = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
const rank = v => v.split('.').reduce((n, part) => n * 1000000n + BigInt(part), 0n);
if (!semver.test(stable.version) || !semver.test(version) || rank(version) < rank(stable.version) ||
    stable.windowsPreview !== true || !stable.signature || !stable.files || stable.files.exe || stable.files.portable) {
  throw new Error('The stable site does not link a compatible preview channel');
}
const names = artifactNames(version);
const entries = ['exe', 'portable'];
for (const id of entries) {
  const info = await stat(join(source, names[id]));
  if (!info.isFile() || info.size < 1 || info.size > 2 ** 31) throw new Error(`Invalid preview: ${names[id]}`);
}
const parent = resolve(download, 'preview', 'windows');
await mkdir(parent, { recursive: true });
const out = join(parent, version);
await mkdir(out);
const files = {};
for (const id of entries) {
  const name = names[id];
  const to = join(out, name);
  await copyFile(join(source, name), to);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(to)) hash.update(chunk);
  files[id] = { name, size: (await stat(to)).size, sha256: hash.digest('hex') };
}
await writeFile(join(out, 'SHA256SUMS.txt'), Object.values(files).map(f => `${f.sha256}  ${f.name}\n`).join(''));
const manifest = JSON.stringify({ version, channel: 'windows-preview', files }, null, 2) + '\n';
await writeFile(join(out, 'preview.json'), manifest);
const temp = join(out, 'latest.tmp');
await writeFile(temp, manifest);
await rename(temp, join(parent, 'latest.json'));
