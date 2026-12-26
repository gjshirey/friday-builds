import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MANIFEST_FILENAME } from '@shared/constants/fixtures';
import { extractSafeZip } from '@main/services/distribution/safeZipExtractor';

const manifest = {
  schemaVersion: 1, gameId: 'test-game', name: 'Test Game', version: '1.0.0',
  executable: 'bin/Game.exe', platform: 'win32',
};

describe('safe ZIP extraction', () => {
  let root: string;
  let archive: string;
  let target: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'friday-zip-'));
    archive = path.join(root, 'release.zip');
    target = path.join(root, 'installed');
  });

  afterEach(async () => {
    await rm(root, { force: true, recursive: true });
  });

  async function save(zip: JSZip) {
    await writeFile(archive, await zip.generateAsync({ type: 'nodebuffer', platform: 'UNIX', compression: 'DEFLATE' }));
  }

  function build(prefix = '') {
    const zip = new JSZip();
    zip.file(prefix + MANIFEST_FILENAME, JSON.stringify(manifest));
    zip.file(prefix + manifest.executable, 'player bytes');
    return zip;
  }

  it.each(['', 'Windows Build/'])('extracts a valid build with prefix "%s"', async (prefix) => {
    await save(build(prefix));
    await expect(extractSafeZip(archive, target)).resolves.toEqual({
      manifest,
      sizeBytes: Buffer.byteLength(JSON.stringify(manifest)) + Buffer.byteLength('player bytes'),
    });
    await expect(readFile(path.join(target, manifest.executable), 'utf8')).resolves.toBe('player bytes');
  });

  it.each(['../escape.txt', 'C:\\evil.txt', '/abs.txt', '\\abs.txt', 'bad\0name', 'game.exe:stream'])(
    'rejects an unsafe entry named %j',
    async (name) => {
      const zip = build();
      zip.file(name, 'extra', { createFolders: false });
      await save(zip);
      await expect(extractSafeZip(archive, target)).rejects.toThrow(/unsafe path/i);
    },
  );

  it('rejects unsafe directory entries even when they have no files', async () => {
    const zip = build();
    zip.folder('../ignored');
    await save(zip);
    await expect(extractSafeZip(archive, target)).rejects.toThrow(/unsafe path/i);
  });

  it('rejects POSIX symlinks', async () => {
    const zip = build();
    zip.file('redirect', '../outside', { unixPermissions: 0o120777 });
    await save(zip);
    await expect(extractSafeZip(archive, target)).rejects.toThrow(/symlink/i);
  });

  it('rejects excessive uncompressed bytes', async () => {
    const zip = build();
    zip.file('large', Buffer.alloc(4096));
    await save(zip);
    await expect(extractSafeZip(archive, target, { maxUncompressedBytes: 512 })).rejects.toThrow(/uncompressed size/i);
  });

  it('enforces the byte limit against actual inflated data', async () => {
    const zip = build();
    zip.file('large', Buffer.alloc(4096));
    await save(zip);
    const bytes = await readFile(archive);
    const end = bytes.length - 22;
    let offset = bytes.readUInt32LE(end + 16);
    while (offset < end) {
      const nameLength = bytes.readUInt16LE(offset + 28);
      if (bytes.toString('utf8', offset + 46, offset + 46 + nameLength) === 'large') {
        bytes.writeUInt32LE(1, offset + 24);
        bytes.writeUInt32LE(1, bytes.readUInt32LE(offset + 42) + 22);
        break;
      }
      offset += 46 + nameLength + bytes.readUInt16LE(offset + 30) + bytes.readUInt16LE(offset + 32);
    }
    await writeFile(archive, bytes);
    await expect(extractSafeZip(archive, target, { maxUncompressedBytes: 512 })).rejects.toThrow(/uncompressed size/i);
  });

  it('rejects excessive entry count', async () => {
    await save(build());
    await expect(extractSafeZip(archive, target, { maxFileCount: 1 })).rejects.toThrow(/file count/i);
  });

  it('rejects a missing manifest', async () => {
    const zip = build();
    zip.remove(MANIFEST_FILENAME);
    await save(zip);
    await expect(extractSafeZip(archive, target)).rejects.toThrow(/missing friday-builds.manifest.json/i);
  });

  it.each(['../escape.exe', 'bin/Bad.exe:hidden'])('rejects unsafe manifest executable %j', async (executable) => {
    const zip = build();
    zip.file(MANIFEST_FILENAME, JSON.stringify({ ...manifest, executable }));
    await save(zip);
    await expect(extractSafeZip(archive, target)).rejects.toThrow(/safe relative path|unsafe path/i);
  });

  it('rejects a manifest whose executable is absent', async () => {
    const zip = build();
    zip.remove(manifest.executable);
    await save(zip);
    await expect(extractSafeZip(archive, target)).rejects.toThrow(/ENOENT/);
  });
});
