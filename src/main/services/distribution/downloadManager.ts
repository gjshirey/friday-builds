import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { rename, rm, stat } from 'node:fs/promises';
import { Readable, Transform } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import { pipeline } from 'node:stream/promises';
import { FIXTURE_PROTOCOL, LOCAL_BUILD_PROTOCOL } from '@shared/constants/fixtures';
import type { DownloadProgress } from '@shared/types/domain';
import { isSafePathComponent, resolveExistingWithin } from './installPaths';

type TransferProgress = Pick<DownloadProgress, 'bytesReceived' | 'totalBytes' | 'percent' | 'speedBytesPerSec'>;

interface DownloadOptions {
  url: string;
  destination: string;
  expectedSha256?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  onProgress?: (progress: TransferProgress) => void;
  onVerifying?: () => void;
}

const redirectStatuses = new Set([301, 302, 303, 307, 308]);

function httpUrl(input: string, base?: URL) {
  const url = new URL(input, base);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Build downloads require an HTTP or HTTPS URL');
  }
  return url;
}

async function openHttp(input: string, headers: Headers, signal?: AbortSignal) {
  let url = httpUrl(input);
  for (let hops = 0; ; hops++) {
    const response = await fetch(url, { headers, signal, redirect: 'manual' });
    if (redirectStatuses.has(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location || hops === 10) throw new Error('Invalid build download redirect chain');
      const next = httpUrl(location, url);
      if (next.host !== url.host || (url.protocol === 'https:' && next.protocol === 'http:')) {
        headers.delete('Authorization');
      }
      url = next;
      continue;
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new Error(`Build download failed (HTTP ${response.status})`);
    }
    const length = Number(response.headers.get('content-length'));
    const totalBytes = Number.isSafeInteger(length) && length > 0 ? length : 0;
    return { stream: Readable.fromWeb(response.body as unknown as NodeWebReadableStream), totalBytes };
  }
}

export class DownloadManager {
  constructor(private readonly fixturesDir: string, private readonly localBuildsDir?: string) {}

  async download(options: DownloadOptions) {
    const { url, destination, expectedSha256, signal, onProgress, onVerifying } = options;
    const partial = `${destination}.${randomUUID()}.part`;
    const hash = createHash('sha256');
    let bytesReceived = 0;
    try {
      signal?.throwIfAborted();
      const { stream, totalBytes } = await this.openSource(url, new Headers(options.headers), signal);
      const startedAt = performance.now();
      let lastReportAt = startedAt;
      const report = (complete = false) => {
        const now = performance.now();
        onProgress?.({
          bytesReceived,
          totalBytes,
          percent: complete ? 100 : totalBytes ? Math.min(100, bytesReceived / totalBytes * 100) : 0,
          speedBytesPerSec: bytesReceived * 1000 / Math.max(1, now - startedAt),
        });
        lastReportAt = now;
      };
      const measure = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          bytesReceived += chunk.length;
          hash.update(chunk);
          if (performance.now() - lastReportAt >= 100) report();
          callback(null, chunk);
        },
      });
      await pipeline(stream, measure, createWriteStream(partial, { flags: 'wx' }), { signal });
      report(true);
      onVerifying?.();
      signal?.throwIfAborted();
      const sha256 = hash.digest('hex');
      if (expectedSha256 && sha256 !== expectedSha256.toLowerCase()) {
        throw new Error('Build SHA-256 checksum mismatch');
      }
      await rename(partial, destination);
      return { sha256, bytesReceived };
    } finally {
      await rm(partial, { force: true });
    }
  }

  private openSource(url: string, headers: Headers, signal?: AbortSignal) {
    if (url.startsWith(FIXTURE_PROTOCOL)) {
      return this.openLocalFile(this.fixturesDir, url.slice(FIXTURE_PROTOCOL.length), 'Fixture');
    }
    if (url.startsWith(LOCAL_BUILD_PROTOCOL)) {
      if (!this.localBuildsDir) throw new Error('Local build storage is unavailable');
      return this.openLocalFile(this.localBuildsDir, url.slice(LOCAL_BUILD_PROTOCOL.length), 'Local build');
    }
    return openHttp(url, headers, signal);
  }

  private async openLocalFile(directory: string, filename: string, label: string) {
    if (!isSafePathComponent(filename) || !/^[\w.-]+$/.test(filename)) {
      throw new Error(`${label} URL must specify a single local filename`);
    }
    const file = await resolveExistingWithin(directory, filename);
    const info = await stat(file);
    if (!info.isFile()) throw new Error(`${label} is not a file`);
    return { stream: createReadStream(file), totalBytes: info.size };
  }
}
