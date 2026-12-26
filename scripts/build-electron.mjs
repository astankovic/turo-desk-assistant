import { build } from 'esbuild';
import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const outDir = resolve(rootDir, 'dist-electron');

mkdirSync(outDir, { recursive: true });

await Promise.all([
  build({
    entryPoints: [resolve(rootDir, 'electron/main.ts')],
    outfile: resolve(outDir, 'main.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    sourcemap: true,
    external: ['electron'],
  }),
  build({
    entryPoints: [resolve(rootDir, 'electron/preload.ts')],
    outfile: resolve(outDir, 'preload.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    sourcemap: true,
    external: ['electron'],
  }),
]);

// Copy sql.js wasm binary into dist-electron so it works both in dev and packaged .app
const wasmSource = resolve(rootDir, 'node_modules/sql.js/dist/sql-wasm.wasm');
const wasmTarget = resolve(outDir, 'sql-wasm.wasm');
if (existsSync(wasmSource)) {
  copyFileSync(wasmSource, wasmTarget);
  console.log('Copied sql-wasm.wasm to dist-electron/');
} else {
  console.warn('Warning: sql-wasm.wasm not found at', wasmSource);
}

// Copy app icon for dev Dock / window icon
const iconSource = resolve(rootDir, 'build/icon.png');
const iconTarget = resolve(outDir, 'icon.png');
if (existsSync(iconSource)) {
  copyFileSync(iconSource, iconTarget);
}

console.log('Electron build complete.');
