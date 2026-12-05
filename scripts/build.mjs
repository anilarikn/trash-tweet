// Production build for the Chrome extension.
//  1. popup (HTML entry, ES modules — allowed in extension pages)
//  2. content script (single classic IIFE — MV3 static content scripts cannot be modules)
// Static files (manifest, _locales, icons, content.css) come from /public.
import { build } from 'vite';
import { rmSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'dist');
const watch = process.argv.includes('--watch') ? {} : null;
const target = 'chrome116';

rmSync(outDir, { recursive: true, force: true });

await build({
  configFile: false,
  root: resolve(root, 'src'),
  base: './',
  publicDir: resolve(root, 'public'),
  logLevel: 'warn',
  build: {
    outDir,
    emptyOutDir: false,
    target,
    modulePreload: { polyfill: false },
    rollupOptions: { input: { popup: resolve(root, 'src/popup/index.html') } },
    watch,
  },
});

await build({
  configFile: false,
  root,
  publicDir: false,
  logLevel: 'warn',
  build: {
    outDir,
    emptyOutDir: false,
    target,
    lib: {
      entry: resolve(root, 'src/content/index.ts'),
      formats: ['iife'],
      name: 'TrashTweet',
      fileName: () => 'content.js',
    },
    watch,
  },
});

console.log(watch ? 'Trash Tweet: watching for changes → dist/' : 'Trash Tweet: built → dist/');
