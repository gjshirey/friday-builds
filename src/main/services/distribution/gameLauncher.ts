import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { lstat } from 'node:fs/promises';
import path from 'node:path';
import type { GameLaunchOptions, IInstalledGamesStore } from '@shared/contracts/services';
import type { RunningGameSession } from '@shared/types/domain';
import { resolveExistingWithin } from './installPaths';

interface RunningProcess {
  session: RunningGameSession;
  child: ChildProcess;
  finished: Promise<void>;
}

function spawnGame(executable: string, args: string[], cwd: string, extraEnv?: Record<string, string>) {
  if (args.some((arg) => arg.includes('\0'))) throw new Error('Invalid game argument');
  const env = extraEnv ? { ...process.env, ...extraEnv } : process.env;
  if (process.platform === 'win32' && ['.cmd', '.bat'].includes(path.extname(executable).toLowerCase())) {
    const systemRoot = process.env.SystemRoot;
    if (!systemRoot || !path.isAbsolute(systemRoot)) throw new Error('Windows system directory is unavailable');
    const tokens = [executable, ...args];
    // cmd strips the outer quotes after /s /c. Each token stays quoted and expansion is disabled or rejected.
    if (tokens.some((token) => /["%\p{Cc}]/u.test(token))) {
      throw new Error('Batch game path or arguments contain unsupported characters');
    }
    const command = `"${tokens.map((token) => `"${token}"`).join(' ')}"`;
    return spawn(path.join(systemRoot, 'System32', 'cmd.exe'), ['/d', '/s', '/v:off', '/c', command], {
      cwd,
      env,
      stdio: 'ignore',
      windowsHide: true,
      windowsVerbatimArguments: true,
    });
  }
  return spawn(executable, args, { cwd, env, stdio: 'ignore' });
}

export class GameLauncher {
  private readonly running = new Map<string, RunningProcess>();
  private readonly events = new EventEmitter();

  constructor(private readonly installed: IInstalledGamesStore) {}

  isRunning(gameId: string): boolean {
    return this.running.has(gameId.toLowerCase());
  }

  getRunningGames(): RunningGameSession[] {
    return [...this.running.values()].map(({ session }) => session);
  }

  onRunningGamesChanged(callback: (sessions: RunningGameSession[]) => void): () => void {
    this.events.on('changed', callback);
    return () => this.events.off('changed', callback);
  }

  async launchGame(gameId: string, options?: GameLaunchOptions): Promise<RunningGameSession> {
    const key = gameId.toLowerCase();
    if (this.running.has(key)) throw new Error('The game is already running');
    const game = await this.installed.get(gameId);
    if (!game) throw new Error('Install the game before launching it');
    if (!(await lstat(game.installPath)).isDirectory()) throw new Error('Invalid game install directory');
    const executable = await resolveExistingWithin(game.installPath, game.executableRelativePath);
    if (!(await lstat(executable)).isFile()) throw new Error('Build executable must be a file');
    const cwd = game.manifest.workingDir && game.manifest.workingDir !== '.'
      ? await resolveExistingWithin(game.installPath, game.manifest.workingDir)
      : game.installPath;
    if (this.running.has(key)) throw new Error('The game is already running');

    const started = performance.now();
    const isBatch = ['.cmd', '.bat'].includes(path.extname(executable).toLowerCase());
    const args = [...(game.manifest.args ?? []), ...(!isBatch ? (options?.extraArgs ?? []) : [])];
    const child = spawnGame(executable, args, cwd, options?.extraEnv);
    const finished = new Promise<void>((resolve) => child.once('close', resolve));
    return new Promise<RunningGameSession>((resolve, reject) => {
      child.once('error', reject);
      child.once('spawn', () => {
        if (child.pid === undefined) {
          reject(new Error('Game process did not start'));
          return;
        }
        const session: RunningGameSession = {
          gameId, pid: child.pid, startedAt: new Date().toISOString(), executablePath: executable,
        };
        const recorded = finished.then(async () => {
          const duration = Math.floor((performance.now() - started) / 1000);
          try {
            await this.installed.recordPlaySession(gameId, duration);
          } catch (error) {
            console.error('Could not record game play session', error);
          } finally {
            this.running.delete(key);
            this.events.emit('changed', this.getRunningGames());
          }
        });
        this.running.set(key, { session, child, finished: recorded });
        resolve(session);
        this.events.emit('changed', this.getRunningGames());
      });
    });
  }

  async stopGame(gameId: string): Promise<void> {
    const running = this.running.get(gameId.toLowerCase());
    if (!running) return;
    if (running.child.exitCode === null && running.child.signalCode === null && !running.child.kill()) {
      throw new Error('Could not stop the running game');
    }
    await running.finished;
  }
}
