import { describe, expect, it } from 'vitest';
import { compareVersions, formatBytes, isNewerVersion, releaseManifestSchema } from '@shared/index';

describe('shared utilities & schemas', () => {
  it('compares semantic versions accurately', () => {
    expect(compareVersions('v1.1.0', '1.0.0')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('1.0.0-beta.1', '1.0.0')).toBeLessThan(0);
    expect(isNewerVersion('1.2.0', '1.1.9')).toBe(true);
    expect(isNewerVersion('1.0.0', '1.0.0')).toBe(false);
  });

  it('formats byte sizes cleanly', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(1024 * 1024 * 12.5)).toBe('12.5 MB');
  });

  it('rejects unsafe executable paths in release manifests', () => {
    const valid = releaseManifestSchema.safeParse({
      schemaVersion: 1,
      gameId: 'signal-drift',
      name: 'Signal Drift',
      version: '1.0.0',
      executable: 'bin/signal-drift.cmd',
      platform: 'win32',
    });
    expect(valid.success).toBe(true);

    const traversal = releaseManifestSchema.safeParse({
      schemaVersion: 1,
      gameId: 'signal-drift',
      name: 'Signal Drift',
      version: '1.0.0',
      executable: '../../Windows/System32/cmd.exe',
      platform: 'win32',
    });
    expect(traversal.success).toBe(false);

    const absolute = releaseManifestSchema.safeParse({
      schemaVersion: 1,
      gameId: 'signal-drift',
      name: 'Signal Drift',
      version: '1.0.0',
      executable: 'C:\\evil.exe',
      platform: 'win32',
    });
    expect(absolute.success).toBe(false);
  });
});
