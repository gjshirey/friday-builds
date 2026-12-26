import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createServer } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

async function start() {
  const viteServer = await createServer({
    configFile: path.resolve(rootDir, 'vite.config.ts'),
  });
  await viteServer.listen();
  const address = viteServer.resolvedUrls?.local[0] ?? 'http://localhost:5173';
  console.log(`Renderer dev server listening at ${address}`);

  const buildProc = spawn(process.execPath, [path.resolve(rootDir, 'scripts/build-electron.mjs')], {
    stdio: 'inherit',
    cwd: rootDir,
  });

  await new Promise((resolve, reject) => {
    buildProc.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Electron build failed with exit code ${code}`));
    });
  });

  const electronBin = path.resolve(
    rootDir,
    'node_modules/.bin',
    process.platform === 'win32' ? 'electron.cmd' : 'electron'
  );

  const electronEnv = {
    ...process.env,
    FRIDAY_BUILDS_DEV_URL: address,
  };
  delete electronEnv.ELECTRON_RUN_AS_NODE;

  const electronProc = spawn(electronBin, ['.'], {
    cwd: rootDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: electronEnv,
  });

  electronProc.on('exit', async (code) => {
    await viteServer.close();
    process.exit(code ?? 0);
  });
}

start().catch((err) => {
  console.error(err);
  process.exit(1);
});
