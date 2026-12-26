export interface GameSettings {
  playerName: string;
  masterVolume: number;
  sfxVolume: number;
  screenShake: boolean;
}

const STORAGE_KEY = 'friday-builds-{{GAME_SLUG}}-settings';

const DEFAULTS: GameSettings = {
  playerName: 'Player',
  masterVolume: 0.7,
  sfxVolume: 0.8,
  screenShake: true,
};

export function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULTS };
    return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<GameSettings>) };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors in restricted contexts
  }
}
