import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { IStarterKitService } from '@shared/contracts/services';
import { scaffoldStarterKitInputSchema } from '@shared/schemas';
import type { ScaffoldStarterKitInput, ScaffoldStarterKitResult, StarterKitInfo } from '@shared/types/domain';
import { slugify } from '@shared/utils/semver';
import { resolveWithin } from '../distribution/installPaths';

const TEXT_EXTENSIONS = new Set([
  '.md', '.txt', '.json', '.ts', '.tsx', '.js', '.mjs', '.cjs', '.html', '.css',
  '.gd', '.tscn', '.tres', '.godot', '.cfg', '.ini', '.uproject', '.cs', '.h', '.cpp', '.ps1', '.yml', '.yaml',
]);

export const STARTER_KITS: StarterKitInfo[] = [
  {
    id: 'canvas2d-multiplayer',
    name: '2D HTML5 Canvas + Full Menu & Lobby Kit',
    engine: 'HTML5 Canvas 2D + Vite',
    multiplayer: 'PeerJS Room Codes + Friday Builds Auto-Join',
    difficulty: 'Fastest',
    tagline: 'Complete 2D arcade kit with Title, Pause, Settings, Game Over, Web Audio SFX, and auto-join lobbies.',
    description: 'The fastest all-around kit for 2D weekend games and AI-assisted building. Ships with a full menu template (Title, Pause, Volume/Shake Settings, Scoreboard), procedural Web Audio synth SFX, WASD + Dash loop, and automatic Friday Builds Live Lobby joining.',
    features: [
      'Full Menu Template: Title, Pause (Esc), Settings, Game Over & Scoreboard',
      'Zero-asset procedural Web Audio SFX (click, dash, pickup, hit, win)',
      'PeerJS 4-letter room codes + automatic Friday Builds Lobby Join',
      'Pre-filled AGENT.md with this week’s theme, rules & deploy steps',
    ],
    includesAgentMd: true,
    deployHint: 'Run npm install && npm run build, then deploy dist/ in Friday Builds.',
  },
  {
    id: 'threejs-multiplayer',
    name: 'Three.js 3D + WebRTC Room Codes',
    engine: 'Three.js + Vite',
    multiplayer: 'PeerJS P2P + Friday Builds Auto-Join',
    difficulty: 'Fastest',
    tagline: 'Instant 3D web game with drop-in room-code multiplayer, auto-join, and LLM-ready AGENT.md.',
    description: 'Best for fast 3D weekend jams and non-coders pairing with an AI assistant. Includes a 3D arena, WASD + jump controller, Solo mode, Host/Join room codes over WebRTC, automatic Friday Builds Lobby Join, and one-command Vite build into dist/.',
    features: [
      '4-letter Room Code hosting (no port forwarding or servers)',
      'Automatic Host/Join when launched from Friday Builds Live Lobbies',
      'Solo fallback + clean HUD & pause menu',
      'Pre-filled AGENT.md with this week’s theme & deploy guide',
    ],
    includesAgentMd: true,
    deployHint: 'Run npm install && npm run build, then deploy the dist/ folder in Friday Builds.',
  },
  {
    id: 'godot4-multiplayer',
    name: 'Godot 4.3+ Multiplayer & UPnP Kit',
    engine: 'Godot 4.3+ (GDScript)',
    multiplayer: 'ENet UDP + Auto UPnP port forwarding / LAN / Tailscale',
    difficulty: 'Balanced',
    tagline: 'Open-and-play Godot 4 project with Host/Join lobby, MultiplayerSpawner, and Windows export preset.',
    description: 'Clean GDScript 2.0 foundation built around Godot 4 High-Level Multiplayer. Includes a NetworkManager autoload with automatic UPnP port mapping, synced CharacterBody3D players, Solo mode, and a ready Windows x64 export preset.',
    features: [
      'NetworkManager autoload with ENet + automatic UPnP forwarding',
      'MultiplayerSpawner + MultiplayerSynchronizer pre-wired',
      'Solo, Host, and Join-by-IP lobby UI',
      'Windows Desktop export preset + Godot 4 AGENT.md',
    ],
    includesAgentMd: true,
    deployHint: 'Export Windows Desktop into build/win64/, then deploy that folder in Friday Builds.',
  },
  {
    id: 'unreal5-multiplayer',
    name: 'Unreal Engine 5 Listen Server Kit',
    engine: 'Unreal Engine 5.4+ (C++ / BP)',
    multiplayer: 'Listen Server + Direct IP / LAN / Tailscale + Seamless Travel',
    difficulty: 'Advanced',
    tagline: 'UE5 multiplayer foundation with Blueprint-callable hosting, replicated character, and Windows packager.',
    description: 'Skip the boilerplate UE5 networking setup. Includes OnlineSubsystemNull + IpNetDriver config, Blueprint-callable HostListenServer and JoinByIPAddress nodes, a replicated Character class, and a PowerShell Windows Shipping packager.',
    features: [
      'Blueprint-callable HostListenServer, JoinByIPAddress & ServerTravel',
      'Replicated AJamCharacter & seamless-travel AJamGameMode',
      'One-command Windows Shipping packager script',
      'UE5 multiplayer authority rules in AGENT.md',
    ],
    includesAgentMd: true,
    deployHint: 'Package for Windows (or run scripts/package-windows.ps1), then deploy the Windows/ folder.',
  },
];

function formatDeadline(iso?: string): string {
  if (!iso || !Number.isFinite(Date.parse(iso))) return 'See Friday Builds for deadline';
  return new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
}

function formatRules(rules?: string[]): string {
  if (!rules || !rules.length) return '- Ship a playable Windows build before the deadline!';
  return rules.map((rule) => `- ${rule}`).join('\n');
}

function formatDescription(description?: string): string {
  const trimmed = description?.trim();
  return trimmed || 'No additional brief provided — interpret the theme however you like!';
}

function applyTemplate(content: string, vars: Record<string, string>): string {
  let result = content;
  for (const [token, value] of Object.entries(vars)) {
    result = result.split(token).join(value);
  }
  return result;
}

export class StarterKitService implements IStarterKitService {
  constructor(private readonly kitsRootDir: string) {}

  listKits(): StarterKitInfo[] {
    return STARTER_KITS.map((kit) => ({ ...kit, features: [...kit.features] }));
  }

  async scaffoldKit(
    rawInput: ScaffoldStarterKitInput,
    jam?: { title?: string; theme: string; description?: string; deadlineAt: string; rules: string[] } | null
  ): Promise<ScaffoldStarterKitResult> {
    const input = scaffoldStarterKitInputSchema.parse(rawInput);
    const kit = STARTER_KITS.find((candidate) => candidate.id === input.kitId);
    if (!kit) throw new Error('Choose a valid starter kit.');

    const parentDir = path.resolve(input.destinationParentDir);
    const parentStat = await stat(parentDir).catch(() => null);
    if (!parentStat?.isDirectory()) {
      throw new Error('Choose an existing destination folder.');
    }

    const projectName = input.projectName.trim();
    const slug = slugify(projectName);
    const safeFolder = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(slug) ? `game-${slug}` : slug;
    const projectDir = resolveWithin(parentDir, safeFolder);

    const existing = await stat(projectDir).catch(() => null);
    if (existing) {
      if (!existing.isDirectory()) throw new Error('A file with that project name already exists in the chosen folder.');
      const entries = await readdir(projectDir);
      if (entries.length > 0) {
        throw new Error(`Folder "${safeFolder}" already exists and is not empty. Choose another name or folder.`);
      }
    }

    const sourceDir = resolveWithin(this.kitsRootDir, kit.id);
    const sourceStat = await stat(sourceDir).catch(() => null);
    if (!sourceStat?.isDirectory()) {
      throw new Error('Starter kit files are missing from this installation.');
    }

    const vars: Record<string, string> = {
      '{{GAME_TITLE}}': projectName,
      '{{GAME_SLUG}}': safeFolder,
      '{{JAM_THEME}}': jam?.theme || 'Open Theme',
      '{{JAM_DESCRIPTION}}': formatDescription(jam?.description),
      '{{JAM_DEADLINE}}': formatDeadline(jam?.deadlineAt),
      '{{JAM_RULES}}': formatRules(jam?.rules),
    };

    await mkdir(projectDir, { recursive: true });
    let filesCreated = 0;

    const copyDir = async (relDir: string): Promise<void> => {
      const currentSrc = relDir ? path.join(sourceDir, relDir) : sourceDir;
      const entries = await readdir(currentSrc, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name === 'node_modules' || entry.name === '.git' || entry.isSymbolicLink()) continue;
        const relPath = relDir ? path.posix.join(relDir, entry.name) : entry.name;
        const srcFile = path.join(sourceDir, relPath);
        const destFile = resolveWithin(projectDir, relPath);

        if (entry.isDirectory()) {
          await mkdir(destFile, { recursive: true });
          await copyDir(relPath);
        } else if (entry.isFile()) {
          await mkdir(path.dirname(destFile), { recursive: true });
          const ext = path.extname(entry.name).toLowerCase();
          if (TEXT_EXTENSIONS.has(ext)) {
            const raw = await readFile(srcFile, 'utf8');
            await writeFile(destFile, applyTemplate(raw, vars), 'utf8');
          } else {
            const raw = await readFile(srcFile);
            await writeFile(destFile, raw);
          }
          filesCreated += 1;
        }
      }
    };

    await copyDir('');
    return {
      kitId: kit.id,
      projectDir,
      projectName,
      filesCreated,
      agentMdPath: path.join(projectDir, 'AGENT.md'),
    };
  }
}
