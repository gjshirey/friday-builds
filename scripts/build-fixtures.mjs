import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import JSZip from 'jszip';

const source = fileURLToPath(new URL('../fixtures/sample-game/', import.meta.url));
const output = path.join(source, 'dist');
const timestamp = new Date('2026-01-01T00:00:00Z');
const builds = [
  {
    gameId: 'signal-drift', name: 'Signal Drift', executable: 'SignalDrift.cmd', version: '1.0.0',
    notes: 'First flight. Catch cyan signals and dodge coral interference.',
  },
  {
    gameId: 'signal-drift', name: 'Signal Drift', executable: 'SignalDrift.cmd', version: '1.1.0',
    notes: 'New in 1.1.0: Catch gold shield relays to absorb one collision.',
    updated: true,
  },
  {
    gameId: 'ember-courier', name: 'Ember Courier', executable: 'EmberCourier.cmd', version: '1.0.0',
    notes: 'Carry a fading ember across the village and light all three lanterns.',
  },
];

await mkdir(output, { recursive: true });
const launcher = await readFile(path.join(source, 'launch-game.cmd'), 'utf8');
for (const { updated = false, ...build } of builds) {
  const { gameId, name, executable, version, notes } = build;
  const manifest = { schemaVersion: 1, ...build, platform: 'win32', engine: 'HTML5 / Canvas' };
  const html = (await readFile(path.join(source, gameId, 'game.html'), 'utf8'))
    .replaceAll('@VERSION@', version)
    .replaceAll('@NOTES@', notes)
    .replaceAll('@UPDATED@', String(updated));
  const cmd = launcher
    .replaceAll('@GAME_ID@', gameId)
    .replaceAll('@VERSION@', version)
    .replace(/\r?\n/g, '\r\n');

  const zip = new JSZip();
  const fileOptions = { date: timestamp };
  zip.file('friday-builds.manifest.json', JSON.stringify(manifest, null, 2) + '\n', fileOptions);
  zip.file(executable, cmd, fileOptions);
  zip.file('game.html', html, fileOptions);
  zip.file('README.txt', `${name} v${version}\r\n\r\n${notes}\r\n\r\nRun ${executable} to play.\r\n`, fileOptions);
  const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const zipName = `${gameId}-win64-v${version}.zip`;
  await writeFile(path.join(output, zipName), bytes);
  await writeFile(path.join(output, `${gameId}-v${version}.manifest.json`), JSON.stringify({ ...manifest, sha256 }, null, 2) + '\n');
  console.log(`${zipName}  ${sha256}`);
}
