import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { inspectBuildSource, packageBuildSource } from '@main/services/distribution/buildPackager';
import { MANIFEST_FILENAME } from '@shared/constants/fixtures';

let root: string;
beforeEach(async () => { root = await mkdtemp(path.join(tmpdir(), 'friday-packager-')); });
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

async function saveZip(name: string, zip: JSZip) {
  const file = path.join(root, name);
  await writeFile(file, await zip.generateAsync({ type: 'nodebuffer', platform: 'UNIX' }));
  return file;
}

describe('build source inspection and packaging', () => {
  it('ranks desktop entry points and skips helpers, ignored directories and links', async () => {
    const folder = path.join(root, 'my-cool-game-win64');
    await Promise.all(['bin', 'node_modules', '.git', '__MACOSX'].map((name) => mkdir(path.join(folder, name), { recursive: true })));
    const files = ['MyCoolGame.exe', 'Alternate.exe', 'index.html', 'start.cmd', 'bin/Nested.exe', 'info.htm', 'CrashReporter.exe', 'unins000.exe', 'node_modules/skip.exe', '.git/skip.exe', '__MACOSX/skip.exe'];
    await Promise.all(files.map((name) => writeFile(path.join(folder, name), '123')));
    if (process.platform !== 'win32') await symlink(path.join(folder, 'Alternate.exe'), path.join(folder, 'Link.exe'));
    const inspected = await inspectBuildSource(folder);
    expect(inspected).toMatchObject({ sourceType: 'folder', suggestedTitle: 'My Cool Game', totalBytes: 24, fileCount: 8 });
    expect(inspected.executables.map(({ relativePath }) => relativePath)).toEqual([
      'MyCoolGame.exe', 'Alternate.exe', 'index.html', 'start.cmd', 'bin/Nested.exe', 'info.htm',
    ]);
    expect(inspected.executables[0]).toMatchObject({ kind: 'exe', recommended: true });
    expect(inspected.executables.filter(({ recommended }) => recommended)).toHaveLength(1);
  });

  it('unwraps a single ZIP export and packages an HTML entry with both manifests and the archive checksum', async () => {
    const source = await saveZip('my-cool-game-win64.zip', new JSZip()
      .file('Game Export/index.htm', 'page')
      .file('Game Export/assets/ship.png', 'sprite')
      .file('Game Export/guide.html', 'guide')
      .file('Game Export/friday-builds.manifest.json', '{}')
      .file('__MACOSX/ignore', 'ignored'));
    expect(await inspectBuildSource(source)).toMatchObject({
      sourcePath: source, sourceType: 'zip', suggestedTitle: 'My Cool Game', totalBytes: 17, fileCount: 4,
      executables: [{ relativePath: 'index.htm', kind: 'html', recommended: true }, { relativePath: 'guide.html', recommended: false }],
    });
    const options = { sourcePath: source, targetDir: path.join(root, 'out'), executableRelativePath: 'index.htm',
      gameId: 'my-cool-game', title: 'My Cool Game', version: '1.2.3' };
    const packaged = await packageBuildSource(options);
    const bytes = await readFile(packaged.zipPath);
    const zip = await JSZip.loadAsync(bytes);
    expect(Object.keys(zip.files)).toEqual(['index.htm', 'assets/ship.png', 'guide.html', MANIFEST_FILENAME, 'LaunchGame.cmd']);
    expect(await zip.file('assets/ship.png')!.async('string')).toBe('sprite');
    const launchCmd = await zip.file('LaunchGame.cmd')!.async('string');
    expect(launchCmd).toContain('set "FRIDAY_BUILDS_HTML=%~dp0index.htm"');
    expect(launchCmd).toContain('FRIDAY_BUILDS_ROOM_CODE');
    const { sha256, ...embedded } = packaged.manifest;
    expect(JSON.parse(await zip.file(MANIFEST_FILENAME)!.async('string'))).toEqual(embedded);
    expect(JSON.parse(await readFile(path.join(options.targetDir, packaged.manifestFileName), 'utf8'))).toEqual(packaged.manifest);
    expect(sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    expect(packaged.zipSize).toBe(bytes.length);
    await expect(packageBuildSource({ ...options, executableRelativePath: 'missing.exe' })).rejects.toThrow('Choose a playable file');
  });

  it('rejects unsafe archives during inspection', async () => {
    const traversal = await saveZip('traversal.zip', new JSZip().file('../game.exe', 'data', { createFolders: false }));
    await expect(inspectBuildSource(traversal)).rejects.toThrow(/unsafe path/i);
    const links = await saveZip('link.zip', new JSZip().file('game.exe', 'somewhere', { unixPermissions: 0o120777 }));
    await expect(inspectBuildSource(links)).rejects.toThrow(/symlinks are forbidden/i);
  });
});
