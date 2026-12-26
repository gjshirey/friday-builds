import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';

const windowsDevice = /^(?:con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i;

export function isSafePathComponent(component: string): boolean {
  return Boolean(component) && !/[<>:"/\\|?*\p{Cc}]/u.test(component)
    && !/[. ]$/.test(component) && !windowsDevice.test(component);
}

export function isSafeGameId(gameId: string): boolean {
  return /^[\w.-]+$/.test(gameId) && isSafePathComponent(gameId);
}

export function resolveWithin(root: string, relativePath: string): string {
  const components = relativePath.split(/[\\/]/);
  if (!components.every(isSafePathComponent)) {
    throw new Error('Unsafe path inside build directory');
  }
  const base = path.resolve(root);
  const target = path.resolve(base, ...components);
  const prefix = base.endsWith(path.sep) ? base : base + path.sep;
  if (target === base || !target.startsWith(prefix)) {
    throw new Error('Path escapes the build directory');
  }
  return target;
}

export async function statIfPresent(target: string) {
  try {
    return await lstat(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return null;
  }
}

export async function resolveExistingWithin(root: string, relativePath: string): Promise<string> {
  const base = await realpath(root);
  const target = await realpath(resolveWithin(base, relativePath));
  resolveWithin(base, path.relative(base, target));
  return target;
}
