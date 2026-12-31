import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StarterKitService } from '@main/services/kits/starterKitService';

const kitsRootDir = fileURLToPath(new URL('../../starter-kits', import.meta.url));

describe('StarterKitService', () => {
  let root: string;
  let service: StarterKitService;

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'friday-kits-'));
    service = new StarterKitService(kitsRootDir);
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('lists all four multiplayer starter kits with AGENT.md support', () => {
    const kits = service.listKits();
    expect(kits.map((k) => k.id)).toEqual(['canvas2d-multiplayer', 'threejs-multiplayer', 'godot4-multiplayer', 'unreal5-multiplayer']);
    expect(kits.every((k) => k.includesAgentMd)).toBe(true);
  });

  it('scaffolds the 2D Canvas kit with full menu/audio/lobby templates and personalized AGENT.md', async () => {
    const result = await service.scaffoldKit(
      {
        kitId: 'canvas2d-multiplayer',
        projectName: 'Neon Dash',
        destinationParentDir: root,
      },
      {
        theme: 'One Button',
        description: 'Every mechanic in the game must be triggered from a single input.',
        deadlineAt: '2027-01-04T23:00:00Z',
        rules: ['Must support 2+ players'],
      },
    );
    expect(result.projectDir).toBe(path.join(root, 'neon-dash'));
    expect(await readFile(path.join(result.projectDir, 'src', 'audio.ts'), 'utf8')).toContain('SoundEffects');
    const agent = await readFile(result.agentMdPath, 'utf8');
    expect(agent).toContain('Neon Dash');
    expect(agent).toContain('One Button');
    expect(agent).toContain('Every mechanic in the game must be triggered from a single input.');
    expect(agent).not.toContain('{{');
  });

  it('scaffolds the Three.js kit with personalized project name and active jam theme in AGENT.md', async () => {
    const result = await service.scaffoldKit(
      {
        kitId: 'threejs-multiplayer',
        projectName: 'Orbit Pong',
        destinationParentDir: root,
      },
      {
        theme: 'Zero Gravity',
        deadlineAt: '2026-12-31T23:00:00Z',
        rules: ['Keep matches under 3 minutes', 'At least 2 players'],
      },
    );

    expect(result.projectDir).toBe(path.join(root, 'orbit-pong'));
    expect(result.filesCreated).toBeGreaterThanOrEqual(7);

    const pkg = JSON.parse(await readFile(path.join(result.projectDir, 'package.json'), 'utf8')) as { name: string };
    expect(pkg.name).toBe('orbit-pong');

    const agentMd = await readFile(result.agentMdPath, 'utf8');
    expect(agentMd).toContain('Orbit Pong');
    expect(agentMd).toContain('Zero Gravity');
    expect(agentMd).toContain('Keep matches under 3 minutes');
    expect(agentMd).not.toContain('{{');
  });

  it('scaffolds Godot 4 and Unreal 5 kits cleanly and refuses to overwrite non-empty folders', async () => {
    const godot = await service.scaffoldKit({
      kitId: 'godot4-multiplayer',
      projectName: 'Star Relay',
      destinationParentDir: root,
    });
    const projectGodot = await readFile(path.join(godot.projectDir, 'project.godot'), 'utf8');
    expect(projectGodot).toContain('config/name="Star Relay"');
    expect(await readFile(godot.agentMdPath, 'utf8')).toContain('Godot 4.3+');

    const unreal = await service.scaffoldKit({
      kitId: 'unreal5-multiplayer',
      projectName: 'Cinder Arena',
      destinationParentDir: root,
    });
    const defaultGame = await readFile(path.join(unreal.projectDir, 'Config', 'DefaultGame.ini'), 'utf8');
    expect(defaultGame).toContain('ProjectName=Cinder Arena');
    expect(await readFile(unreal.agentMdPath, 'utf8')).toContain('Unreal Engine 5');

    // Refuses to clobber existing non-empty folder
    await writeFile(path.join(godot.projectDir, 'extra.txt'), 'keep');
    await expect(service.scaffoldKit({
      kitId: 'godot4-multiplayer',
      projectName: 'Star Relay',
      destinationParentDir: root,
    })).rejects.toThrow(/not empty/i);
  });
});
