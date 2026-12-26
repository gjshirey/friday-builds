import { BUILTIN_ARTWORK_KEYS as art, SAMPLE_FIXTURE_FILES as files } from '@shared/constants/fixtures';
import type { AppBootstrapData, AuthSession, Developer, GameProject, ReleaseInfo } from '@shared/types/domain';

const date = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const activeId = 'signal-horizon';
const archiveId = 'clockwork-echoes';
const developers: Developer[] = [
  { id: 'mara', githubUsername: 'maravoss', displayName: 'Mara Voss', role: 'Game design', accentColor: '#e8913a' },
  { id: 'kai', githubUsername: 'kaitorres', displayName: 'Kai Torres', role: 'Programming', accentColor: '#83c4ba' },
  { id: 'nia', githubUsername: 'niapark', displayName: 'Nia Park', role: 'Art & sound', accentColor: '#b99be4' },
  { id: 'eli', githubUsername: 'eliraine', displayName: 'Eli Raine', role: 'Systems', accentColor: '#e4a282' },
];

export const demoSession: AuthSession = {
  authenticated: false, mode: 'demo', user: null, scopes: [], storageBackend: 'memory',
};

export function sampleRelease(id: string, version: '1.0.0' | '1.1.0'): ReleaseInfo {
  const game = id === 'signal-drift' ? 'Signal Drift' : 'Ember Courier';
  const file = id === 'ember-courier' ? files.EMBER_COURIER_V1_ZIP
    : version === '1.1.0' ? files.SIGNAL_DRIFT_V1_1_ZIP : files.SIGNAL_DRIFT_V1_ZIP;
  const tagName = 'v' + version;
  const body = version === '1.1.0'
    ? 'Improved cockpit visibility, rebalanced relay checkpoints, and added a second route through the storm.'
    : 'First playable Windows build. Includes the opening route, checkpoints, and the full jam soundtrack.';
  return {
    id: id + '-' + tagName, name: game + ' ' + tagName, tagName, version, body,
    publishedAt: date(version === '1.1.0' ? 0 : -2),
    htmlUrl: 'https://github.com/friday-builds/' + id + '/releases/tag/' + tagName, prerelease: false,
    buildAsset: { id: file, name: file, size: 25_165_824, downloadUrl: 'fixture://' + file, contentType: 'application/zip' },
    manifestAsset: null,
    manifest: { schemaVersion: 1, gameId: id, name: game, version, executable: id + '.exe', platform: 'win32' },
  };
}

function game(
  id: string, jamId: string, title: string, tagline: string, description: string,
  developerId: string, engine: string, coverArtwork: string, status: GameProject['status'],
  latestRelease: ReleaseInfo | null = null,
): GameProject {
  const repoUrl = 'https://github.com/friday-builds/' + id;
  return {
    id, slug: id, jamId, title, tagline, description, developerId, engine, coverArtwork, status,
    repoOwner: 'friday-builds', repoName: id, repoUrl, defaultBranch: 'main', latestRelease,
    releases: latestRelease ? [latestRelease] : [], screenshots: [], tags: [],
    recentCommits: [
      { sha: 'a17c92f41b9', shortSha: 'a17c92f', message: 'Tune the opening sequence and checkpoint timing', author: developers.find((developer) => developer.id === developerId)?.githubUsername ?? developerId, date: date(-0.2), url: repoUrl + '/commits/main' },
      { sha: 'd42f3c9a782', shortSha: 'd42f3c9', message: 'Prepare the first jam build', author: developers.find((developer) => developer.id === developerId)?.githubUsername ?? developerId, date: date(-2), url: repoUrl + '/commits/main' },
    ],
    devlogs: [{ id: id + '-first', authorId: developerId, title: 'First playable milestone', body: 'The core loop is in place. Our next pass is all about making each run easier to read and more rewarding to explore.', createdAt: date(-2), tags: ['milestone'] }],
    createdAt: date(-5), updatedAt: date(-0.2),
  };
}

export function createPreviewData(): AppBootstrapData {
  const games = [
    game('signal-drift', activeId, 'Signal Drift', 'Ride the last transmission.', 'A low-altitude flight game about tracing a lost distress signal through an electric desert.', 'mara', 'Godot', art.GAME_SIGNAL_DRIFT, 'playable', sampleRelease('signal-drift', '1.0.0')),
    game('ember-courier', activeId, 'Ember Courier', 'Keep the last light moving.', 'An arcade delivery run through a volcanic frontier, where every package burns a little more of your remaining heat.', 'kai', 'Unity', art.GAME_EMBER_COURIER, 'submitted', sampleRelease('ember-courier', '1.0.0')),
    game('rust-orbit', archiveId, 'Rust Orbit', 'What remains above the planet.', 'Salvage a decaying orbital foundry before its last mechanical systems fail.', 'eli', 'Godot', art.GAME_RUST_ORBIT, 'released'),
    game('glass-harbor', archiveId, 'Glass Harbor', 'The tide remembers.', 'A small atmospheric mystery about a lighthouse and an impossible tide.', 'nia', 'Unreal Engine', art.GAME_GLASS_HARBOR, 'released'),
  ];
  return {
    auth: { ...demoSession },
    settings: {
      installRootDir: 'C:\\Friday Builds\\Games', configRepo: null, githubOAuthClientId: '', autoCheckReleasesOnLaunch: true,
      syncIntervalMinutes: 15, localProjectFolders: {}, launchMinimizesLauncher: false, demoModeEnabled: true,
    },
    syncStatus: { state: 'success', source: 'demo', lastSyncedAt: date(0) },
    installedGames: {}, activeDownloads: [], runningGames: [], appVersion: '0.1.0', platform: 'browser',
    config: {
      schemaVersion: 1, communityName: 'Friday Builds', activeJamId: activeId, developers, updatedAt: date(-0.2), games,
      jams: [
        {
          id: activeId, number: 4, title: 'Signal Horizon', theme: 'Lost Transmission',
          description: 'A signal arrives from somewhere it shouldn’t. Follow it, amplify it, or let it disappear into the static.',
          rules: ['Build around the jam theme.', 'Work solo or with other jam participants.', 'Submit a playable Windows build through GitHub Releases.'],
          startsAt: date(-3), deadlineAt: date(2.41), status: 'active', starterRepoUrl: 'https://github.com/friday-builds/starter',
          recommendedEngines: ['Godot', 'Unity', 'Unreal Engine'], developers, gameIds: ['signal-drift', 'ember-courier'],
          bannerArtwork: art.JAM_BANNER_SIGNAL, createdAt: date(-5), updatedAt: date(-0.2),
        },
        {
          id: archiveId, number: 3, title: 'Clockwork Echoes', theme: 'Borrowed Time', description: 'Everything ticks, until it doesn’t.',
          rules: [], startsAt: date(-33), deadlineAt: date(-29), status: 'archived', archivedAt: date(-28),
          recommendedEngines: ['Godot', 'Unreal Engine'], developers, gameIds: ['rust-orbit', 'glass-harbor'],
          bannerArtwork: art.JAM_BANNER_CLOCKWORK, createdAt: date(-33), updatedAt: date(-28),
        },
      ],
    },
  };
}
