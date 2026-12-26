import { createWriteStream } from 'node:fs';
import { lstat, mkdir, readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import JSZip from 'jszip';
import { MANIFEST_FILENAME } from '@shared/constants/fixtures';
import { releaseManifestSchema } from '@shared/schemas';
import { resolveWithin } from './installPaths';

interface ExtractionOptions {
  maxUncompressedBytes?: number;
  maxFileCount?: number;
  signal?: AbortSignal;
}

export const MAX_BUILD_BYTES = 2 * 1024 ** 3;
export const MAX_BUILD_FILES = 10_000;

function entryPath(name: string, directory: boolean, targetDir: string) {
  const normalized = name.replace(/\\/g, '/');
  const relative = directory && normalized.endsWith('/') ? normalized.slice(0, -1) : normalized;
  resolveWithin(targetDir, relative);
  return relative;
}

function validateUnicodePaths(buffer: Buffer, offset: number, end: number, targetDir: string) {
  while (offset < end) {
    if (offset + 4 > end) throw new Error('Invalid ZIP extra field');
    const type = buffer.readUInt16LE(offset);
    const length = buffer.readUInt16LE(offset + 2);
    const value = offset + 4;
    offset = value + length;
    if (offset > end) throw new Error('Invalid ZIP extra field size');
    if (type === 0x7075 && length >= 5 && buffer[value] === 1) {
      const name = buffer.toString('utf8', value + 5, offset);
      entryPath(name, /[\\/]$/.test(name), targetDir);
    }
  }
}

// JSZip normalizes names and can discard colliding entries before exposing its file map.
// Inspect the original names and sizes first, including directory records and local headers.
function validateZipDirectory(buffer: Buffer, targetDir: string, maxEntries: number, maxBytes: number) {
  const firstPossibleEnd = Math.max(0, buffer.length - 22 - 0xffff);
  let end = buffer.length - 22;
  for (; end >= firstPossibleEnd; end--) {
    if (buffer.readUInt32LE(end) === 0x06054b50 && end + 22 + buffer.readUInt16LE(end + 20) === buffer.length) break;
  }
  if (end < firstPossibleEnd) throw new Error('Invalid ZIP end record');

  const count = buffer.readUInt16LE(end + 10);
  if (count > maxEntries) throw new Error('ZIP exceeds the maximum file count');
  const directoryStart = buffer.readUInt32LE(end + 16);
  const directoryLength = buffer.readUInt32LE(end + 12);
  if (buffer.readUInt32LE(end + 4) !== 0 || count !== buffer.readUInt16LE(end + 8)
    || count === 0xffff || directoryStart + directoryLength !== end) {
    throw new Error('Invalid or unsupported ZIP directory');
  }

  let offset = directoryStart;
  let declaredBytes = 0;
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end || buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error('Invalid ZIP directory entry');
    }
    const nameLength = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 46;
    const extrasStart = nameStart + nameLength;
    const extrasEnd = extrasStart + buffer.readUInt16LE(offset + 30);
    const local = buffer.readUInt32LE(offset + 42);
    const localEnd = local + 30 + nameLength;
    if (extrasEnd > end || localEnd > directoryStart
      || buffer.readUInt32LE(local) !== 0x04034b50 || buffer.readUInt16LE(local + 26) !== nameLength) {
      throw new Error('Invalid ZIP local entry');
    }
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const localExtras = buffer.readUInt16LE(local + 28);
    if (localEnd + localExtras + compressedSize > directoryStart) throw new Error('Invalid ZIP file data size');
    const name = buffer.toString('utf8', nameStart, extrasStart);
    const localName = buffer.toString('utf8', local + 30, localEnd);
    if (name.replace(/\\/g, '/') !== localName.replace(/\\/g, '/')) {
      throw new Error('ZIP entry names do not match');
    }
    entryPath(name, /[\\/]$/.test(name), targetDir);
    validateUnicodePaths(buffer, extrasStart, extrasEnd, targetDir);

    const unixPermissions = buffer.readUInt16LE(offset + 40);
    if ((unixPermissions & 0o170000) === 0o120000) throw new Error('ZIP symlinks are forbidden');
    declaredBytes += buffer.readUInt32LE(offset + 24);
    if (declaredBytes > maxBytes) throw new Error('ZIP exceeds the maximum uncompressed size');
    offset = extrasEnd + buffer.readUInt16LE(offset + 32);
  }
  if (offset !== end) throw new Error('Invalid ZIP directory size');
  return count;
}

export async function readSafeZip(archivePath: string, options: ExtractionOptions = {}) {
  const { maxUncompressedBytes = MAX_BUILD_BYTES, maxFileCount = MAX_BUILD_FILES, signal } = options;
  if ((await stat(archivePath)).size > MAX_BUILD_BYTES + 64 * 1024 ** 2) {
    throw new Error('ZIP exceeds the maximum archive size');
  }
  const targetDir = path.dirname(path.resolve(archivePath));
  const archive = await readFile(archivePath, { signal });
  const count = validateZipDirectory(archive, targetDir, maxFileCount, maxUncompressedBytes);
  const zip = await JSZip.loadAsync(archive);
  const entries = Object.values(zip.files).map((entry) => {
    if ((Number(entry.unixPermissions ?? 0) & 0o170000) === 0o120000) throw new Error('ZIP symlinks are forbidden');
    return { entry, name: entryPath(entry.unsafeOriginalName ?? entry.name, entry.dir, targetDir) };
  });
  const paths = new Set(entries.map(({ name }) => name.toLowerCase()));
  if (entries.length !== count || paths.size !== count) throw new Error('ZIP contains colliding entry paths');
  return entries;
}

export async function extractSafeZip(archivePath: string, targetDir: string, options: ExtractionOptions = {}) {
  const { maxUncompressedBytes = MAX_BUILD_BYTES, signal } = options;
  const entries = await readSafeZip(archivePath, options);

  const files = entries.filter(({ entry }) => !entry.dir);
  const wrapper = files[0]?.name.split('/')[0];
  const prefix = wrapper && files.some(({ name }) => name === `${wrapper}/${MANIFEST_FILENAME}`)
    && entries.every(({ name, entry }) => (name === wrapper && entry.dir) || name.startsWith(`${wrapper}/`))
    ? `${wrapper}/` : '';
  if (!files.some(({ name }) => name === prefix + MANIFEST_FILENAME)) {
    throw new Error(`ZIP is missing ${MANIFEST_FILENAME}`);
  }

  await mkdir(targetDir, { recursive: true });
  if (!(await lstat(targetDir)).isDirectory() || (await readdir(targetDir)).length !== 0) {
    throw new Error('ZIP extraction requires an empty directory');
  }

  let sizeBytes = 0;
  for (const { entry, name } of entries) {
    signal?.throwIfAborted();
    if (prefix && name === wrapper) continue;
    const target = resolveWithin(targetDir, name.slice(prefix.length));
    if (entry.dir) {
      await mkdir(target, { recursive: true });
      continue;
    }
    await mkdir(path.dirname(target), { recursive: true });
    let entryBytes = 0;
    const guard = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        entryBytes += chunk.length;
        sizeBytes += chunk.length;
        if (sizeBytes > maxUncompressedBytes) {
          callback(new Error('ZIP exceeds the maximum uncompressed size'));
        } else if (name === prefix + MANIFEST_FILENAME && entryBytes > 1024 ** 2) {
          callback(new Error('ZIP manifest exceeds the maximum size'));
        } else {
          callback(null, chunk);
        }
      },
    });
    await pipeline(entry.nodeStream(), guard, createWriteStream(target, { flags: 'wx' }), { signal });
  }

  const manifest = releaseManifestSchema.parse(JSON.parse(await readFile(
    resolveWithin(targetDir, MANIFEST_FILENAME), { encoding: 'utf8', signal },
  )));
  const executablePath = resolveWithin(targetDir, manifest.executable);
  if (!(await lstat(executablePath)).isFile()) throw new Error('Build executable must be a file');
  if (manifest.workingDir && manifest.workingDir !== '.'
    && !(await lstat(resolveWithin(targetDir, manifest.workingDir))).isDirectory()) {
    throw new Error('Build working directory must be a directory');
  }
  return { manifest, sizeBytes };
}
