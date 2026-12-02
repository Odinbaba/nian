import { existsSync, readdirSync, rmdirSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import pkg from './package.json' with { type: 'json' };

/**
 * Wipe the resolved outDir before every build so no stale chunk ships. Neither `emptyOutDir` nor `fs.rmSync`
 * reliably deletes under non-ASCII Windows paths on Node 24 (they silently no-op), so walk the tree explicitly.
 */
function wipe(dir: string) {
  if (!existsSync(dir)) return;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const f = join(dir, e.name);
    if (e.isDirectory()) wipe(f);
    else unlinkSync(f);
  }
  rmdirSync(dir);
}

const cleanDist = (): Plugin => {
  let outDir = '';
  return {
    name: 'nian-clean-dist',
    apply: 'build',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir);
    },
    buildStart() {
      if (outDir) wipe(outDir);
    },
  };
};

export default defineConfig(({ mode }) => {
  const { VITE_NIAN_UPDATE_SITE: site = '' } = loadEnv(mode, process.cwd(), 'VITE_NIAN_');
  const origin = site ? new URL(site).origin : '';
  const publisher = process.env.NIAN_WINDOWS_PUBLISHER?.trim() ?? '';
  const releaseKey = process.env.NIAN_RELEASE_PUBLIC_KEY?.trim().toLowerCase() ?? '';
  if (releaseKey && !/^[a-f0-9]{64}$/.test(releaseKey)) throw new Error('Expected a 32-byte Ed25519 release public key (hex)');
  if (site && (!site.startsWith('https://') || ![origin, `${origin}/`].includes(site))) throw new Error('VITE_NIAN_UPDATE_SITE must be an HTTPS origin');
  return {
    base: './',
    plugins: [cleanDist(), react(), {
      name: 'nian-distribution',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'distribution.json', source: JSON.stringify({ origin, publisher, releaseKey }) });
      },
    }],
    define: {
      'import.meta.env.VITE_APP_VERSION': JSON.stringify(pkg.version),
      'import.meta.env.VITE_NIAN_UPDATE_SITE': JSON.stringify(origin),
      'import.meta.env.VITE_NIAN_RELEASE_PUBLIC_KEY': JSON.stringify(releaseKey),
    },
    build: { target: ['es2022', 'safari16'], outDir: 'dist', emptyOutDir: true, assetsInlineLimit: 0, sourcemap: false, chunkSizeWarningLimit: 1200 },
    server: { port: 5199, strictPort: true },
  };
});
