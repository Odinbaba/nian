import { existsSync, readdirSync, rmdirSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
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

export default defineConfig({
  base: './',
  plugins: [cleanDist(), react()],
  define: { 'import.meta.env.VITE_APP_VERSION': JSON.stringify(pkg.version) },
  build: { target: ['es2022', 'safari16'], outDir: 'dist', emptyOutDir: true, assetsInlineLimit: 0, sourcemap: false, chunkSizeWarningLimit: 1200 },
  server: { port: 5199, strictPort: true },
});
