import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DownloadManager } from '@main/services/distribution/downloadManager';

const payload = Buffer.from('Friday Builds test fixture bytes');
const sha256 = createHash('sha256').update(payload).digest('hex');

describe('build downloads', () => {
  let root: string;
  let fixtures: string;
  let destination: string;
  let manager: DownloadManager;
  let servers: Server[];

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'friday-download-'));
    fixtures = path.join(root, 'fixtures');
    destination = path.join(root, 'download.zip');
    manager = new DownloadManager(fixtures);
    servers = [];
    await mkdir(fixtures);
    await writeFile(path.join(fixtures, 'game.zip'), payload);
  });

  afterEach(async () => {
    await Promise.all(servers.map((server) => new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    })));
    await rm(root, { force: true, recursive: true });
  });

  async function listen(host: string, handler: RequestListener) {
    const server = createServer(handler);
    servers.push(server);
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, host, resolve);
    });
    return `http://${host}:${(server.address() as AddressInfo).port}`;
  }

  it('copies a local fixture, reports progress and verifies the streaming SHA-256', async () => {
    const onProgress = vi.fn();
    await expect(manager.download({
      url: 'fixture://game.zip', destination, expectedSha256: sha256, onProgress,
    })).resolves.toEqual({ sha256, bytesReceived: payload.length });
    await expect(readFile(destination)).resolves.toEqual(payload);
    expect(onProgress).toHaveBeenLastCalledWith({
      bytesReceived: payload.length, totalBytes: payload.length, percent: 100, speedBytesPerSec: expect.any(Number),
    });
    expect(await readdir(root)).toEqual(['download.zip', 'fixtures']);
  });

  it.each(['fixture://../game.zip', 'fixture://folder/game.zip', 'fixture://%2e%2e%2fgame.zip'])(
    'rejects non-basename fixture URL %s',
    async (url) => {
      await expect(manager.download({ url, destination })).rejects.toThrow(/single local filename/i);
    },
  );

  it('limits local builds to a single safe filename in the local builds directory', async () => {
    const localBuilds = path.join(root, 'local-builds');
    await mkdir(localBuilds);
    await writeFile(path.join(localBuilds, 'game.zip'), 'local archive');
    const downloader = new DownloadManager(fixtures, localBuilds);
    await downloader.download({ url: 'local-build://game.zip', destination });
    await expect(readFile(destination, 'utf8')).resolves.toBe('local archive');
    for (const name of ['../game.zip', 'folder/game.zip', '%2e%2e%2fgame.zip', 'game.zip?x=1', 'game.zip:stream']) {
      await expect(downloader.download({ url: `local-build://${name}`, destination })).rejects.toThrow(/single local filename/i);
    }
  });

  it('rejects a mismatched checksum and removes the partial download', async () => {
    await expect(manager.download({
      url: 'fixture://game.zip', destination, expectedSha256: '0'.repeat(64),
    })).rejects.toThrow(/checksum mismatch/i);
    expect(await readdir(root)).toEqual(['fixtures']);
  });

  it('keeps authorization on the original host and strips it on a cross-host redirect', async () => {
    const auth: Array<string | undefined> = [];
    const asset = await listen('localhost', (request, response) => {
      auth.push(request.headers.authorization);
      response.writeHead(200, { 'Content-Length': payload.length });
      response.end(payload);
    });
    const api = await listen('127.0.0.1', (request, response) => {
      auth.push(request.headers.authorization);
      response.writeHead(302, { Location: request.url === '/release' ? '/asset' : asset + '/build.zip' });
      response.end();
    });
    await expect(manager.download({
      url: api + '/release', destination, headers: { aUtHoRiZaTiOn: 'Bearer test-token' }, expectedSha256: sha256,
    })).resolves.toMatchObject({ sha256 });
    expect(auth).toEqual(['Bearer test-token', 'Bearer test-token', undefined]);
    await expect(readFile(destination)).resolves.toEqual(payload);
  });

  it('cancels an in-flight response and cleans up its partial file', async () => {
    const server = await listen('127.0.0.1', (_request, response) => {
      response.writeHead(200, { 'Content-Type': 'application/zip' });
      response.write(payload);
    });
    const controller = new AbortController();
    const result = manager.download({ url: server, destination, signal: controller.signal });
    const rejected = expect(result).rejects.toMatchObject({ name: 'AbortError' });
    try {
      await vi.waitFor(async () => {
        const partial = (await readdir(root)).find((name) => name.endsWith('.part'));
        expect(partial).toBeDefined();
        expect((await stat(path.join(root, partial!))).size).toBeGreaterThan(0);
      });
    } finally {
      controller.abort();
      await rejected;
    }
    expect(await readdir(root)).toEqual(['fixtures']);
  });
});
