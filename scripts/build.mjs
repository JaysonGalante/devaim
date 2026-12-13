import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const outdir = path.join(rootDir, 'dist');
const nodeTarget = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outdir,
  outExtension: { '.js': '.cjs' },
  sourcemap: true,
  logLevel: 'warning',
};

await Promise.all([
  esbuild.build({ ...nodeTarget, entryPoints: { main: path.join(rootDir, 'src/main/main.ts') }, packages: 'external' }),
  esbuild.build({ ...nodeTarget, entryPoints: { preload: path.join(rootDir, 'src/preload/preload.ts') }, external: ['electron'] }),
  esbuild.build({
    entryPoints: { renderer: path.join(rootDir, 'src/renderer/index.ts') },
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'chrome130',
    outdir,
    sourcemap: true,
    logLevel: 'warning',
    loader: { '.woff': 'dataurl', '.woff2': 'dataurl', '.ttf': 'dataurl', '.svg': 'dataurl', '.md': 'text' },
    define: { __VUE_OPTIONS_API__: 'true', __VUE_PROD_DEVTOOLS__: 'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false' },
  }),
]);
