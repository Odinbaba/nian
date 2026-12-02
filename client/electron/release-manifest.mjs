// This byte representation is shared by the offline signer, the renderer and the native installer.
export function artifactNames(version) {
  return {
    apk: `Nian-${version}.apk`, exe: `Nian-Setup-${version}.exe`, portable: `Nian-Portable-${version}.exe`,
    mac: `Nian-mac-${version}-universal.dmg`,
    'linux-x64': `Nian-linux-${version}-x86_64.AppImage`, 'linux-arm64': `Nian-linux-${version}-arm64.AppImage`,
    'deb-x64': `Nian-linux-${version}-amd64.deb`, 'deb-arm64': `Nian-linux-${version}-arm64.deb`,
  };
}

export function manifestProof(doc, origin) {
  const github = !origin;
  const version = github && typeof doc?.tag_name === 'string' && doc.tag_name.startsWith('v') ? doc.tag_name.slice(1) : doc?.version;
  if (typeof version !== 'string' || !/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(version) ||
      (github && (doc.tag_name !== `v${version}` || doc.draft !== false || doc.prerelease !== false))) throw new Error('Invalid stable release');
  const entries = [];
  for (const [id, name] of Object.entries(artifactNames(version))) {
    const found = github ? (doc.assets ?? []).filter(f => f?.state === 'uploaded' && f.name === name) :
      (Object.hasOwn(doc.files ?? {}, id) ? [doc.files[id]] : []);
    if (!found.length) continue;
    const [f] = found;
    const hash = github ? /^sha256:([a-f0-9]{64})$/.exec(f.digest)?.[1] : f?.sha256;
    if (found.length !== 1 || f?.name !== name || !Number.isSafeInteger(f.size) || f.size < 1 || f.size > 2 ** 31 ||
        typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) throw new Error('Invalid release artifact');
    entries.push([id, name, f.size, hash]);
  }
  if (!entries.length) throw new Error('No recognized release artifacts');
  const matches = github && typeof doc.body === 'string' ? [...doc.body.matchAll(/<!-- nian-manifest-v1:([a-f0-9]{128}) -->/g)] : [];
  const signature = github ? (matches.length === 1 ? matches[0][1] : '') : doc.signature;
  return {
    bytes: new TextEncoder().encode(JSON.stringify(['nian.release.v1', origin || 'github:Odinbaba/nian', version, entries])),
    signature: typeof signature === 'string' && /^[a-f0-9]{128}$/.test(signature) ? signature : '',
  };
}
