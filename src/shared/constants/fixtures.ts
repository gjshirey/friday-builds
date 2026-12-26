export const FIXTURE_PROTOCOL = 'fixture://';
export const LOCAL_BUILD_PROTOCOL = 'local-build://';

export const SAMPLE_FIXTURE_FILES = {
  SIGNAL_DRIFT_V1_ZIP: 'signal-drift-win64-v1.0.0.zip',
  SIGNAL_DRIFT_V1_MANIFEST: 'signal-drift-v1.0.0.manifest.json',
  SIGNAL_DRIFT_V1_1_ZIP: 'signal-drift-win64-v1.1.0.zip',
  SIGNAL_DRIFT_V1_1_MANIFEST: 'signal-drift-v1.1.0.manifest.json',
  EMBER_COURIER_V1_ZIP: 'ember-courier-win64-v1.0.0.zip',
  EMBER_COURIER_V1_MANIFEST: 'ember-courier-v1.0.0.manifest.json',
} as const;

export const MANIFEST_FILENAME = 'friday-builds.manifest.json';

export const BUILTIN_ARTWORK_KEYS = {
  JAM_BANNER_SIGNAL: 'artwork://jam-signal-horizon',
  JAM_BANNER_CLOCKWORK: 'artwork://jam-clockwork-echoes',
  GAME_SIGNAL_DRIFT: 'artwork://game-signal-drift',
  GAME_EMBER_COURIER: 'artwork://game-ember-courier',
  GAME_RUST_ORBIT: 'artwork://game-rust-orbit',
  GAME_GLASS_HARBOR: 'artwork://game-glass-harbor',
} as const;
