import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { BUILTIN_ARTWORK_KEYS, FIXTURE_PROTOCOL, SAMPLE_FIXTURE_FILES } from '@shared/constants/fixtures';
import { releaseManifestSchema } from '@shared/schemas';
import type {
  Developer,
  GameProject,
  Jam,
  JamConfigDocument,
  ReleaseAsset,
  ReleaseInfo,
  ReleaseManifest,
} from '@shared/types/domain';

const artwork = BUILTIN_ARTWORK_KEYS;
const fixture = SAMPLE_FIXTURE_FILES;
const signalJamId = 'jam-12';
const clockworkJamId = 'jam-11';
const alex: Developer = {
  id: 'alex-chen',
  githubUsername: 'alexchen-dev',
  displayName: 'Alex Chen',
  role: 'Gameplay and audio',
  accentColor: '#67e8f9',
};
const maya: Developer = {
  id: 'maya-patel',
  githubUsername: 'mayapatel-dev',
  displayName: 'Maya Patel',
  role: 'Art and systems',
  accentColor: '#fb923c',
};

const games = [
  {
    id: 'signal-drift',
    jamId: signalJamId,
    title: 'Signal Drift',
    tagline: 'Recover the last signals from a relay that has gone dark.',
    description: 'Pilot a small relay craft through the rings of a blue gas giant. Collect cyan signals from a lost crew and dodge the coral interference until you have enough fragments to send home.',
    developer: alex,
    engine: 'Godot',
    status: 'playable',
    coverArtwork: artwork.GAME_SIGNAL_DRIFT,
    tags: ['Arcade', 'Space', 'Atmospheric'],
    logs: [
      ['Antenna tuning is in', 'The signal now splits into a clear carrier and a noisy sideband. You can solve a transmission by watching the scope or listening to the beat frequency.', 'audio'],
      ['The last message', 'The opening section now teaches the scanner with a nearby distress beacon. Later rooms hide the relay channels behind doors you can bypass out of order.', 'level design'],
    ],
    commits: ['Add carrier lock and frequency drift feedback', 'Wire evacuation logs into the terminal', 'Rebalance battery drain while tuning'],
  },
  {
    id: 'ember-courier',
    jamId: signalJamId,
    title: 'Ember Courier',
    tagline: 'Carry the last ember through the ash and light three lanterns.',
    description: 'A short delivery game about a courier carrying a fading ember through a volcanic village. Dodge the drifting ash and bring fire to three signal lanterns before the ember dies.',
    developer: maya,
    engine: 'Unity',
    status: 'playable',
    coverArtwork: artwork.GAME_EMBER_COURIER,
    tags: ['Platformer', 'Delivery', 'Pixel art'],
    logs: [
      ['Reading the ash', 'Added silhouettes for moving platforms and a brighter edge to safe roofs. You can now see a route before the gust pushes you into it.', 'art'],
      ['A gentler first run', 'Moved the first long gap past the warm-up tower and added a mid-route radio check. The second delivery still leaves the fast route open.', 'playtesting'],
    ],
    commits: ['Build cinder weather layers and wind cues', 'Add first-delivery checkpoint', 'Tune courier jump buffering'],
  },
  {
    id: 'rust-orbit',
    jamId: clockworkJamId,
    title: 'Rust Orbit',
    tagline: 'Salvage the station in the minute before it resets.',
    description: 'Pilot a battered tug through a clockwork junkyard in low orbit. Every minute the debris snaps back to its starting position, but your tethered cargo stays with you. Learn the sweep of each gear and build a route before the next reset.',
    developer: alex,
    engine: 'Godot',
    status: 'released',
    coverArtwork: artwork.GAME_RUST_ORBIT,
    tags: ['Physics', 'Time loop', 'Arcade'],
    logs: [
      ['The final lap', 'Added a ghost line for the longest tow and fixed a spinout when the tether wraps around a resetting gear. The final jam build is submitted.', 'release'],
    ],
    commits: ['Fix tether reset during a tow', 'Add one-minute run timer'],
  },
  {
    id: 'glass-harbor',
    jamId: clockworkJamId,
    title: 'Glass Harbor',
    tagline: 'Turn an entire harbor into a lighthouse in sixty seconds.',
    description: 'Redirect a beam through folding glass buoys to steer a ship into port. Every minute the tide returns the buoys to their moorings. Save your best arrangement as a ghost and refine it on the next tide.',
    developer: maya,
    engine: 'Godot',
    status: 'released',
    coverArtwork: artwork.GAME_GLASS_HARBOR,
    tags: ['Puzzle', 'Time loop', 'Short'],
    logs: [
      ['Safe passage', 'The harbor now draws the last successful beam path on the replay screen. Submitted the final four puzzles with a quieter audio mix.', 'release'],
    ],
    commits: ['Add previous-loop beam preview', 'Polish tide reset and final puzzle'],
  },
] as const;

interface SampleReleaseFiles {
  zip: string;
  manifest: string;
}

const signalV1 = { zip: fixture.SIGNAL_DRIFT_V1_ZIP, manifest: fixture.SIGNAL_DRIFT_V1_MANIFEST };
const signalV11 = { zip: fixture.SIGNAL_DRIFT_V1_1_ZIP, manifest: fixture.SIGNAL_DRIFT_V1_1_MANIFEST };
const emberV1 = { zip: fixture.EMBER_COURIER_V1_ZIP, manifest: fixture.EMBER_COURIER_V1_MANIFEST };
const sampleBuilds = [
  { files: signalV1, game: games[0], version: '1.0.0' },
  { files: signalV11, game: games[0], version: '1.1.0' },
  { files: emberV1, game: games[1], version: '1.0.0' },
];

async function readFixture(fixturesDir: string, file: string): Promise<Buffer | undefined> {
  try {
    return await readFile(join(fixturesDir, file));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return undefined;
  }
}

function sampleAsset(name: string, contentType: string, bytes?: Buffer): ReleaseAsset {
  return {
    id: name,
    name,
    size: bytes?.length ?? 0,
    downloadUrl: `${FIXTURE_PROTOCOL}${name}`,
    contentType,
    ...(bytes && { sha256: createHash('sha256').update(bytes).digest('hex') }),
  };
}

function parseManifest(bytes: Buffer | undefined): ReleaseManifest | undefined {
  if (!bytes) return undefined;
  try {
    const parsed = releaseManifestSchema.safeParse(JSON.parse(bytes.toString('utf8')));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

async function sampleRelease(
  game: (typeof games)[number],
  version: string,
  files: SampleReleaseFiles,
  fixturesDir: string,
  publishedAt: string,
): Promise<ReleaseInfo> {
  const [zip, json] = await Promise.all([readFixture(fixturesDir, files.zip), readFixture(fixturesDir, files.manifest)]);
  const buildAsset = sampleAsset(files.zip, 'application/zip', zip);
  const manifestAsset = sampleAsset(files.manifest, 'application/json', json);
  const manifest = parseManifest(json);
  const sha256 = buildAsset.sha256 ?? manifest?.sha256;
  const notes = version === '1.1.0'
    ? 'Catch gold shield relays to absorb one collision.'
    : manifest?.notes ?? 'First playable Windows build for Signal Horizon.';
  return {
    id: `${game.id}-v${version}`,
    tagName: `v${version}`,
    version,
    name: `${game.title} v${version}`,
    body: notes,
    publishedAt,
    htmlUrl: `https://github.com/${game.developer.githubUsername}/${game.id}/releases/tag/v${version}`,
    prerelease: false,
    buildAsset,
    manifestAsset,
    manifest: {
      schemaVersion: 1,
      gameId: game.id,
      name: game.title,
      version,
      executable: game.id === 'signal-drift' ? 'SignalDrift.cmd' : 'EmberCourier.cmd',
      platform: 'win32',
      engine: 'HTML5 / Canvas',
      notes,
      ...manifest,
      ...(sha256 && { sha256 }),
    },
  };
}

export async function createSampleV11Release(gameId: string, fixturesDir: string): Promise<ReleaseInfo> {
  if (gameId !== 'signal-drift') throw new Error('The sample update is available for Signal Drift.');
  return sampleRelease(games[0], '1.1.0', signalV11, fixturesDir, new Date().toISOString());
}

export async function refreshSampleAssets(config: JamConfigDocument, fixturesDir: string): Promise<boolean> {
  let changed = false;
  const refresh = async (release: ReleaseInfo) => {
    const build = sampleBuilds.find(({ files }) => release.buildAsset?.downloadUrl === `${FIXTURE_PROTOCOL}${files.zip}`);
    if (!build) return release;
    const sample = await sampleRelease(build.game, build.version, build.files, fixturesDir, release.publishedAt);
    if (isDeepStrictEqual(sample, release)) return release;
    changed = true;
    return sample;
  };
  for (const game of config.games) {
    const latest = game.latestRelease;
    if (game.releases) game.releases = await Promise.all(game.releases.map(refresh));
    if (latest) {
      game.latestRelease = game.releases?.find((release) => release.id === latest.id) ?? await refresh(latest);
    }
  }
  return changed;
}

export async function createSampleJamData(fixturesDir: string): Promise<JamConfigDocument> {
  const now = Date.now();
  const at = (days: number) => new Date(now + days * 86_400_000).toISOString();
  const developers = [alex, maya];
  const jams: Jam[] = [
    {
      id: signalJamId,
      number: 12,
      title: 'Signal Horizon',
      theme: 'Lost Transmissions',
      description: 'Build a small game around a message that never reached its destination. Use sound, light, or an unlikely messenger to tell the player what happened.',
      rules: ['Make a playable Windows build.', 'Keep a full playthrough under fifteen minutes.', 'Credit all third-party assets in your release notes.'],
      startsAt: at(-2),
      deadlineAt: at(5),
      status: 'active',
      recommendedEngines: ['Godot', 'Unity', 'GameMaker'],
      developers,
      gameIds: ['signal-drift', 'ember-courier'],
      bannerArtwork: artwork.JAM_BANNER_SIGNAL,
      createdAt: at(-4),
      updatedAt: at(-1),
    },
    {
      id: clockworkJamId,
      number: 11,
      title: 'Clockwork Echoes',
      theme: 'One Minute Loop',
      description: 'Make a game that changes meaning when the same sixty seconds repeat.',
      rules: ['Use a sixty-second loop as a core mechanic.', 'Include a Windows build and controls in your release notes.'],
      startsAt: at(-33),
      deadlineAt: at(-26),
      status: 'archived',
      archivedAt: at(-25),
      recommendedEngines: ['Godot', 'Unity'],
      developers,
      gameIds: ['rust-orbit', 'glass-harbor'],
      bannerArtwork: artwork.JAM_BANNER_CLOCKWORK,
      createdAt: at(-37),
      updatedAt: at(-25),
    },
  ];

  const releases = await Promise.all([
    sampleRelease(games[0], '1.0.0', signalV1, fixturesDir, at(-1)),
    sampleRelease(games[1], '1.0.0', emberV1, fixturesDir, at(-1)),
  ]);
  const projects: GameProject[] = games.map((game, index) => {
    const created = game.jamId === signalJamId ? -2 : -32;
    const updated = game.jamId === signalJamId ? -1 : -26;
    const repoUrl = `https://github.com/${game.developer.githubUsername}/${game.id}`;
    const release = releases[index] ?? null;
    return {
      id: game.id,
      jamId: game.jamId,
      title: game.title,
      slug: game.id,
      tagline: game.tagline,
      description: game.description,
      developerId: game.developer.id,
      repoOwner: game.developer.githubUsername,
      repoName: game.id,
      repoUrl,
      defaultBranch: 'main',
      engine: game.engine,
      status: game.status,
      coverArtwork: game.coverArtwork,
      screenshots: [],
      tags: [...game.tags],
      devlogs: game.logs.map(([title, body, tag], entry) => ({
        id: `${game.id}-devlog-${entry + 1}`,
        title,
        body,
        authorId: game.developer.id,
        createdAt: at(updated - (game.logs.length - entry - 1) / 5),
        tags: [tag],
      })),
      recentCommits: game.commits.map((message, entry) => {
        const sha = createHash('sha256').update(`${game.id}:${message}`).digest('hex').slice(0, 40);
        return {
          sha,
          shortSha: sha.slice(0, 7),
          message,
          author: game.developer.displayName,
          date: at(updated - entry / 8),
          url: `${repoUrl}/commit/${sha}`,
        };
      }),
      latestRelease: release,
      releases: release ? [release] : [],
      createdAt: at(created),
      updatedAt: at(updated),
    };
  });
  return {
    schemaVersion: 1,
    communityName: 'Friday Builds',
    updatedAt: at(0),
    activeJamId: signalJamId,
    developers,
    jams,
    games: projects,
    votes: [],
    themeNominations: [],
  };
}
