import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { link, lstat, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PassThrough, Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import JSZip from 'jszip';
import { MANIFEST_FILENAME } from '@shared/constants/fixtures';
import { releaseManifestSchema } from '@shared/schemas';
import type { DetectedExecutable, InspectBuildSourceResult } from '@shared/types/domain';
import { slugify } from '@shared/utils/semver';
import { isSafeGameId, resolveExistingWithin, resolveWithin, statIfPresent } from './installPaths';
import { MAX_BUILD_BYTES, MAX_BUILD_FILES, readSafeZip } from './safeZipExtractor';

const IGNORED_DIRECTORIES = new Set(['.git', 'node_modules', '__macosx']);
const LAUNCHER_FILENAME = 'LaunchGame.cmd';
const BUILD_SUFFIX = /(?:[\s_.-]+(?:windows(?:[_.-]?(?:x64|x86|64|32|arm64))?|win(?:32|64)?|x64|x86|arm64|amd64|webgl|html5|web|v?\d+\.\d+\.\d+))+$/i;

interface SourceFile {
  name: string;
  size?: number;
  open: () => Readable;
}

interface PackageBuildOptions {
  sourcePath: string;
  targetDir: string;
  executableRelativePath: string;
  gameId: string;
  title: string;
  version: string;
  engine?: string;
  releaseNotes?: string;
}

function toNodeReadable(stream: NodeJS.ReadableStream): Readable {
  if (stream instanceof Readable) return stream;
  const pass = new PassThrough();
  stream.on('error', (error) => pass.destroy(error));
  return stream.pipe(pass);
}

function limitSize(bytes: number) {
  if (bytes > MAX_BUILD_BYTES) throw new Error('Build exceeds the maximum uncompressed size');
}

function limitCount(count: number) {
  if (count > MAX_BUILD_FILES) throw new Error('Build exceeds the maximum file count');
}

async function folderFiles(root: string) {
  const files: SourceFile[] = [];
  const directories = [''];
  let totalBytes = 0;
  while (directories.length) {
    const parent = directories.pop()!;
    const entries = await readdir(path.join(root, parent), { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink() || IGNORED_DIRECTORIES.has(entry.name.toLowerCase())) continue;
      const name = parent ? `${parent}/${entry.name}` : entry.name;
      const target = resolveWithin(root, name);
      if (entry.isDirectory()) directories.push(name);
      if (!entry.isFile()) continue;
      const { size } = await lstat(target);
      totalBytes += size;
      limitSize(totalBytes);
      limitCount(files.length + 1);
      files.push({ name, size, open: () => Readable.from((async function* () {
        const file = await resolveExistingWithin(root, name);
        yield* createReadStream(file);
      })()) });
    }
  }
  return files;
}

function validateFilePaths(root: string, files: SourceFile[]) {
  const fileNames = new Set<string>();
  const directories = new Map<string, string>();
  for (const { name } of files) {
    resolveWithin(root, name);
    const folded = name.toLowerCase();
    if (fileNames.has(folded)) throw new Error('Build contains colliding paths');
    fileNames.add(folded);
    for (let index = name.indexOf('/'); index >= 0; index = name.indexOf('/', index + 1)) {
      const parent = name.slice(0, index);
      const key = parent.toLowerCase();
      if (directories.has(key) && directories.get(key) !== parent) throw new Error('Build contains colliding paths');
      directories.set(key, parent);
    }
  }
  if ([...fileNames].some((name) => directories.has(name))) throw new Error('Build contains colliding paths');
}

async function scanSource(sourcePath: string) {
  if (!sourcePath || !path.isAbsolute(sourcePath)) throw new Error('Choose an absolute path to a build folder or ZIP file');
  const root = path.resolve(sourcePath);
  const info = await statIfPresent(root);
  const sourceType = info?.isDirectory() ? 'folder' : 'zip';
  let files: SourceFile[];
  if (sourceType === 'folder') {
    files = await folderFiles(root);
  } else {
    if (!info?.isFile() || path.extname(root).toLowerCase() !== '.zip') {
      throw new Error('Choose an existing build folder or ZIP file');
    }
    const relevant = (await readSafeZip(root)).filter(({ name }) =>
      !name.split('/').some((part) => IGNORED_DIRECTORIES.has(part.toLowerCase())),
    );
    const entries = relevant.filter(({ entry }) => !entry.dir);
    const wrapper = entries[0]?.name.split('/')[0];
    const prefix = wrapper && entries.length && relevant.every(({ name, entry }) =>
      (entry.dir && name === wrapper) || name.startsWith(`${wrapper}/`),
    ) ? `${wrapper}/` : '';
    files = entries.map(({ name, entry }) => ({ name: name.slice(prefix.length), open: () => toNodeReadable(entry.nodeStream()) }));
  }
  validateFilePaths(root, files);

  const basename = sourceType === 'zip' ? path.basename(root).slice(0, -4) : path.basename(root);
  const title = basename.replace(BUILD_SUFFIX, '').replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[\s_.-]+/g, ' ').trim();
  const suggestedTitle = title.replace(/(^| )\p{L}/gu, (letter) => letter.toUpperCase()) || 'Untitled Game';
  const comparableName = (value: string) => slugify(value).replace(/-/g, '');
  const sourceNames = new Set([comparableName(basename), comparableName(suggestedTitle)]);
  const candidates = files.flatMap(({ name }) => {
    const base = path.posix.basename(name);
    const extension = path.posix.extname(base).toLowerCase();
    const atRoot = base === name;
    let kind: DetectedExecutable['kind'];
    let score: number;
    if (extension === '.exe' && !/^(?:unins|vc_redist)|crashhandler|crashreport|prereq/i.test(base)) {
      kind = 'exe';
      score = atRoot ? (sourceNames.has(comparableName(base.slice(0, -4))) ? 7 : 6) : 3;
    } else if (extension === '.html' || extension === '.htm') {
      kind = 'html';
      score = /^index\.html?$/i.test(base) ? 5 : 1;
    } else if (extension === '.cmd' || extension === '.bat') {
      kind = 'script';
      score = atRoot ? 4 : 2;
    } else {
      return [];
    }
    return [{ relativePath: name, kind, score }];
  });
  candidates.sort((a, b) => b.score - a.score
    || a.relativePath.split('/').length - b.relativePath.split('/').length
    || a.relativePath.localeCompare(b.relativePath, 'en'));
  const executables = candidates.map(({ relativePath, kind }, index) => ({ relativePath, kind, recommended: index === 0 }));
  return { sourcePath: root, sourceType, suggestedTitle, executables, files } as const;
}

export async function inspectBuildSource(sourcePath: string): Promise<InspectBuildSourceResult> {
  const { files, ...source } = await scanSource(sourcePath);
  let totalBytes = 0;
  for (const file of files) {
    if (file.size !== undefined) {
      totalBytes += file.size;
    } else {
      for await (const chunk of file.open() as AsyncIterable<Buffer>) {
        totalBytes += chunk.length;
        limitSize(totalBytes);
      }
    }
  }
  return { ...source, fileCount: files.length, totalBytes };
}

function htmlLauncher(executable: string, gameId: string, version: string) {
  if (/["\r\n\0&|<>^!]/.test(executable)) {
    throw new Error('HTML entry path contains characters not supported by the Windows launcher');
  }
  const htmlPath = executable.replace(/\//g, '\\').replace(/%/g, '%%');
  return [
    '@echo off',
    'setlocal DisableDelayedExpansion',
    'set "FRIDAY_BUILDS_RECEIPT=%~dp0last-launch.json"',
    `set "FRIDAY_BUILDS_HTML=%~dp0${htmlPath}"`,
    '"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoLogo -NoProfile -NonInteractive '
      + `-Command "$receipt = @{ gameId = '${gameId}'; version = '${version}'; launchedAt = [DateTimeOffset]::UtcNow.ToString('o') }; `
      + '$receipt | ConvertTo-Json -Compress | Set-Content -LiteralPath $env:FRIDAY_BUILDS_RECEIPT -Encoding Ascii -ErrorAction Stop"',
    'if errorlevel 1 exit /b 1',
    'setlocal EnableDelayedExpansion',
    'if "!FRIDAY_BUILDS_HEADLESS!"=="1" exit /b 0',
    'endlocal',
    '"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoLogo -NoProfile -NonInteractive '
      + '-Command "$uri = ([System.Uri](Resolve-Path -LiteralPath $env:FRIDAY_BUILDS_HTML).Path).AbsoluteUri; '
      + '$q = @(); '
      + 'if ($env:FRIDAY_BUILDS_MODE) { $q += \'mode=\' + [System.Uri]::EscapeDataString($env:FRIDAY_BUILDS_MODE) }; '
      + 'if ($env:FRIDAY_BUILDS_ROOM_CODE) { $q += \'room=\' + [System.Uri]::EscapeDataString($env:FRIDAY_BUILDS_ROOM_CODE) }; '
      + 'if ($env:FRIDAY_BUILDS_PLAYER_NAME) { $q += \'name=\' + [System.Uri]::EscapeDataString($env:FRIDAY_BUILDS_PLAYER_NAME) }; '
      + 'if ($q.Count -gt 0) { $uri = $uri + \'?\' + ($q -join \'&\') }; '
      + 'Start-Process $uri"',
    '',
  ].join('\r\n');
}

export async function packageBuildSource(options: PackageBuildOptions) {
  const { sourcePath, targetDir, gameId, title, version, engine, releaseNotes } = options;
  if (!isSafeGameId(gameId) || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error('Build requires a safe game ID and version');
  }
  const source = await scanSource(sourcePath);
  const selected = source.executables.find(({ relativePath }) => relativePath === options.executableRelativePath.replace(/\\/g, '/'));
  if (!selected) throw new Error('Choose a playable file from the selected source');
  const isHtml = selected.kind === 'html';
  const directory = path.posix.dirname(selected.relativePath);
  const embeddedManifest = releaseManifestSchema.parse({
    schemaVersion: 1,
    gameId,
    name: title,
    version,
    platform: 'win32',
    ...(engine ? { engine } : {}),
    ...(releaseNotes ? { notes: releaseNotes } : {}),
    executable: isHtml ? LAUNCHER_FILENAME : selected.relativePath,
    ...(!isHtml && directory !== '.' ? { workingDir: directory } : {}),
  });
  const embeddedJson = `${JSON.stringify(embeddedManifest, null, 2)}\n`;
  const launcher = isHtml ? htmlLauncher(selected.relativePath, gameId, version) : '';
  const files = source.files.filter(({ name }) => name.toLowerCase() !== MANIFEST_FILENAME);
  const file = (name: string, content: string): SourceFile => ({ name, open: () => Readable.from([Buffer.from(content)]) });
  files.push(file(MANIFEST_FILENAME, embeddedJson));
  if (isHtml) files.push(file(LAUNCHER_FILENAME, launcher));
  limitCount(files.length);
  validateFilePaths(targetDir, files);

  const archive = new JSZip();
  let totalBytes = 0;
  for (const { name, open } of files) {
    const bounded = async function* () {
      for await (const chunk of open() as AsyncIterable<Buffer>) {
        totalBytes += chunk.length;
        limitSize(totalBytes);
        yield chunk;
      }
    };
    archive.file(name, Readable.from(bounded()), { createFolders: false });
  }
  const zipFileName = `${gameId}-win64-v${version}.zip`;
  const manifestFileName = `${gameId}-v${version}.manifest.json`;
  const zipPath = resolveWithin(targetDir, zipFileName);
  const manifestPath = resolveWithin(targetDir, manifestFileName);
  await mkdir(targetDir, { recursive: true });
  const staged = await mkdtemp(path.join(targetDir, '.package-'));
  try {
    const stagedZip = path.join(staged, zipFileName);
    const stagedManifest = path.join(staged, manifestFileName);
    const hash = createHash('sha256');
    let zipSize = 0;
    const checksum = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        zipSize += chunk.length;
        hash.update(chunk);
        callback(null, chunk);
      },
    });
    await pipeline(archive.generateNodeStream({ streamFiles: true }), checksum, createWriteStream(stagedZip));
    const sha256 = hash.digest('hex');
    const manifest = releaseManifestSchema.parse({ ...embeddedManifest, sha256 });
    const manifestJson = `${JSON.stringify(manifest, null, 2)}\n`;
    await writeFile(stagedManifest, manifestJson);
    await link(stagedZip, zipPath);
    try {
      await link(stagedManifest, manifestPath);
    } catch (error) {
      await rm(zipPath, { force: true });
      throw error;
    }
    return { zipPath, zipFileName, zipSize, sha256, manifest, manifestJson, manifestFileName };
  } finally {
    await rm(staged, { recursive: true, force: true });
  }
}
