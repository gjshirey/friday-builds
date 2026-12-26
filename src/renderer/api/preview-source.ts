import JSZip from 'jszip';
import type { DetectedExecutable, InspectBuildSourceResult } from '@shared/types/domain';

interface BuildFile {
  path: string;
  size: number;
}

function detectedExecutables(files: BuildFile[]): DetectedExecutable[] {
  const kinds = { exe: 0, html: 1, script: 2 } as const;
  const executables = files.flatMap(({ path }): DetectedExecutable[] => {
    const kind = /\.exe$/i.test(path) ? 'exe'
      : /(?:^|\/)index\.html$/i.test(path) ? 'html'
        : /\.cmd$/i.test(path) ? 'script' : undefined;
    return kind ? [{ relativePath: path, kind, recommended: false }] : [];
  });
  executables.sort((a, b) => kinds[a.kind] - kinds[b.kind]
    || a.relativePath.split('/').length - b.relativePath.split('/').length
    || a.relativePath.localeCompare(b.relativePath));
  if (executables[0]) executables[0].recommended = true;
  return executables;
}

export function createPreviewSourcePicker() {
  let chosen: { path: string; type: 'folder' | 'zip'; files: File[] } | undefined;

  async function select(type: 'folder' | 'zip') {
    if (typeof document === 'undefined') throw new Error('Choose a build in the browser or desktop app.');
    const input = document.createElement('input');
    input.type = 'file';
    if (type === 'folder') input.webkitdirectory = true;
    else input.accept = '.zip,application/zip';

    const files = await new Promise<File[]>((resolve) => {
      input.addEventListener('change', () => resolve(Array.from(input.files ?? [])), { once: true });
      input.addEventListener('cancel', () => resolve([]), { once: true });
      input.click();
    });
    if (!files[0]) return null;
    const path = type === 'zip' ? files[0].name : files[0].webkitRelativePath.split('/')[0];
    chosen = { path, type, files };
    return path;
  }

  async function inspect(sourcePath: string): Promise<InspectBuildSourceResult> {
    const source = chosen;
    if (source?.path !== sourcePath) throw new Error('Choose a game folder or ZIP file first.');
    let files: BuildFile[];
    let totalBytes: number;
    if (source.type === 'zip') {
      const [file] = source.files;
      const archive = await JSZip.loadAsync(await file.arrayBuffer());
      files = Object.values(archive.files)
        .filter((entry) => !entry.dir)
        .map((entry) => ({ path: entry.name, size: 0 }));
      totalBytes = file.size;
    } else {
      files = source.files.map((file) => ({ path: file.webkitRelativePath.split('/').slice(1).join('/'), size: file.size }));
      totalBytes = files.reduce((sum, file) => sum + file.size, 0);
    }
    return {
      sourcePath, sourceType: source.type,
      suggestedTitle: sourcePath.replace(/\.zip$/i, '').replace(/[_-]+/g, ' ').trim(),
      executables: detectedExecutables(files), totalBytes, fileCount: files.length,
    };
  }

  return { select, inspect };
}
