import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const sharedConfig = {
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  sourcemap: true,
  external: ['electron'],
  alias: {
    '@shared': path.resolve(rootDir, 'src/shared'),
    '@main': path.resolve(rootDir, 'src/main'),
  },
};

await Promise.all([
  esbuild.build({
    ...sharedConfig,
    entryPoints: [path.resolve(rootDir, 'src/main/index.ts')],
    outfile: path.resolve(rootDir, 'dist-electron/main/index.js'),
  }),
  esbuild.build({
    ...sharedConfig,
    entryPoints: [path.resolve(rootDir, 'src/preload/index.ts')],
    outfile: path.resolve(rootDir, 'dist-electron/preload/index.js'),
  }),
]);

console.log('Built Electron main & preload bundles.');
