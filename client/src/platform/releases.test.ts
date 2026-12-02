import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { manifestProof } from '../../electron/release-manifest.mjs';
import { isNewer, parseRelease } from './releases';

const host = 'https://updates.example.test';
const sha = '9'.repeat(64);
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const pin = Buffer.from(publicKey.export({ format: 'jwk' }).x!, 'base64url').toString('hex');
const signature = (doc: unknown, channel: string) => sign(null, manifestProof(doc, channel).bytes, privateKey).toString('hex');

describe('public update metadata', () => {
  it('orders stable numeric versions without taking pre-releases or downgrades', () => {
    expect(isNewer('1.10.0', '1.9.42')).toBe(true);
    expect(isNewer('2.0.0', '2.0.0')).toBe(false);
    expect(isNewer('1.3.0', '2.0.0')).toBe(false);
    expect(isNewer('2.1.0-beta', '2.0.0')).toBe(false);
  });

  it('authenticates the channel, version, platform, names, sizes and hashes; never trusts supplied URLs', () => {
    const file = { name: 'Nian-linux-1.3.0-x86_64.AppImage', size: 50, sha256: sha, url: 'https://wrong.example.test/' };
    const doc = { version: '1.3.0', files: { 'linux-x64': file }, signature: '' };
    doc.signature = signature(doc, host);
    const parse = (data: unknown) => parseRelease(data, 'linux-x64', host, pin);
    expect(parse(doc).files.map(f => f.url)).toEqual([`${host}/download/${file.name}`]);
    expect(parseRelease(doc, 'ios', host, pin).files).toEqual([]);
    expect(() => parseRelease(doc, 'linux-x64', 'https://other.example.test', pin)).toThrow();
    for (const change of [{ size: 51 }, { name: '../' + file.name }, { sha256: '0'.repeat(64) }]) {
      expect(() => parse({ ...doc, files: { 'linux-x64': { ...file, ...change } } })).toThrow();
    }
    expect(() => parse({ ...doc, version: '1.3.1' })).toThrow();
    expect(() => parse({ ...doc, files: { 'linux-arm64': file } })).toThrow();
    expect(() => parse({ ...doc, signature: undefined })).toThrow();
    expect(parseRelease(doc, 'linux-x64', host, '')).toMatchObject({ manualOnly: true, files: [], notes: `${host}/#download` });
  });

  it('authenticates GitHub uploaded stable assets against a signature in the release notes', () => {
    const apk = { state: 'uploaded', name: 'Nian-1.3.0.apk', size: 99, digest: `sha256:${sha}`, browser_download_url: 'https://wrong.example.test' };
    const doc = { tag_name: 'v1.3.0', prerelease: false, draft: false, assets: [apk], body: '' };
    doc.body = `Release notes\n<!-- nian-manifest-v1:${signature(doc, '')} -->`;
    const parse = (v: unknown) => parseRelease(v, 'android', '', pin);
    expect(parse(doc).files.map(f => f.url)).toEqual([`https://github.com/Odinbaba/nian/releases/download/v1.3.0/${apk.name}`]);
    expect(parseRelease(doc, 'windows', '', pin).files).toEqual([]);
    for (const change of [{ body: '' }, { body: doc.body + doc.body }, { assets: [apk, apk] }, { assets: [{ ...apk, state: 'new' }] }, { draft: true }, { prerelease: true }]) {
      expect(() => parse({ ...doc, ...change })).toThrow();
    }
  });
});
