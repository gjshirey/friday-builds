import { SoundEffects } from './audio';
import { NetworkClient2D, type PlayerState2D } from './network';
import { loadSettings, saveSettings } from './settings';

type Screen = 'title' | 'playing' | 'paused' | 'settings' | 'gameover';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;

const screens: Record<Exclude<Screen, 'playing'>, HTMLElement> = {
  title: document.getElementById('screen-title')!,
  paused: document.getElementById('screen-pause')!,
  settings: document.getElementById('screen-settings')!,
  gameover: document.getElementById('screen-gameover')!,
};

const statusBadge = document.getElementById('status-badge')!;
const scorePill = document.getElementById('score-pill')!;
const roomPill = document.getElementById('room-pill')!;
const roomCodeDisplay = document.getElementById('room-code-display')!;
const pauseBtn = document.getElementById('pause-btn')!;
const playerListEl = document.getElementById('player-list')!;
const titleError = document.getElementById('title-error')!;
const winnerHeading = document.getElementById('winner-heading')!;
const scoreboardEl = document.getElementById('scoreboard')!;

const playerNameInput = document.getElementById('player-name') as HTMLInputElement;
const joinCodeInput = document.getElementById('join-code') as HTMLInputElement;
const masterVolInput = document.getElementById('master-vol') as HTMLInputElement;
const masterVolVal = document.getElementById('master-vol-val')!;
const sfxVolInput = document.getElementById('sfx-vol') as HTMLInputElement;
const sfxVolVal = document.getElementById('sfx-vol-val')!;
const screenShakeInput = document.getElementById('screen-shake') as HTMLInputElement;

const settings = loadSettings();
const sfx = new SoundEffects(() => settings);
const network = new NetworkClient2D();

// Hydrate settings inputs
playerNameInput.value = settings.playerName;
masterVolInput.value = String(Math.round(settings.masterVolume * 100));
masterVolVal.textContent = `${masterVolInput.value}%`;
sfxVolInput.value = String(Math.round(settings.sfxVolume * 100));
sfxVolVal.textContent = `${sfxVolInput.value}%`;
screenShakeInput.checked = settings.screenShake;

let screen: Screen = 'title';
let settingsReturnTo: Screen = 'title';
let localPlayer: PlayerState2D | null = null;
let dashCooldown = 0;
let shakeTime = 0;
const WIN_SCORE = 10;

// Simple shared collectible orb (Host spawns & broadcasts new orb coordinates)
let orb = { x: 480, y: 180, radius: 12 };

function setScreen(next: Screen): void {
  screen = next;
  (Object.keys(screens) as Array<keyof typeof screens>).forEach((key) => {
    screens[key].classList.toggle('hidden', next !== key);
  });
  pauseBtn.classList.toggle('hidden', next !== 'playing');
  scorePill.classList.toggle('hidden', next === 'title');
  playerListEl.classList.toggle('hidden', next === 'title');
}

function showError(msg: string): void {
  titleError.textContent = msg;
  titleError.classList.toggle('hidden', !msg);
}

function renderPlayerList(): void {
  const sorted = [...network.players.values()].sort((a, b) => b.score - a.score);
  playerListEl.innerHTML = sorted
    .map((p) => `<div style="color:${p.color}">● ${p.name}${p.id === network.localId ? ' (You)' : ''} — <strong>${p.score}</strong></div>`)
    .join('');
  if (localPlayer) {
    scorePill.textContent = `Score: ${localPlayer.score} / ${WIN_SCORE}`;
  }
}

function triggerGameOver(winnerName: string): void {
  sfx.playWin();
  winnerHeading.textContent = `${winnerName} Wins!`;
  const sorted = [...network.players.values()].sort((a, b) => b.score - a.score);
  scoreboardEl.innerHTML = sorted
    .map((p, idx) => `<div style="display:flex;justify-content:space-between;color:${p.color}"><span>#${idx + 1} ${p.name}</span><strong>${p.score} pts</strong></div>`)
    .join('');
  setScreen('gameover');
}

network.onPlayersChanged = renderPlayerList;
network.onGameEvent = (name, payload) => {
  if (name === 'orb-moved' && payload && typeof payload === 'object') {
    const next = payload as { x: number; y: number };
    orb.x = next.x;
    orb.y = next.y;
  } else if (name === 'round-won' && payload && typeof payload === 'object') {
    triggerGameOver(String((payload as { winner?: string }).winner ?? 'Someone'));
  } else if (name === 'round-reset') {
    if (localPlayer) {
      localPlayer.score = 0;
      network.sendLocalState(localPlayer);
    }
    setScreen('playing');
    renderPlayerList();
  }
};
network.onDisconnect = (reason) => {
  showError(reason);
  setScreen('title');
};

function enterSession(player: PlayerState2D, label: string, roomCode = ''): void {
  localPlayer = player;
  showError('');
  statusBadge.textContent = label;
  statusBadge.classList.toggle('online', Boolean(roomCode));
  roomPill.classList.toggle('hidden', !roomCode);
  roomCodeDisplay.textContent = roomCode || '----';
  setScreen('playing');
  renderPlayerList();
}

// --- Menu Button Wiring ---
document.getElementById('solo-btn')!.addEventListener('click', () => {
  sfx.playClick();
  settings.playerName = playerNameInput.value.trim() || 'Player';
  saveSettings(settings);
  enterSession(network.startSolo(settings.playerName), 'Solo');
});

document.getElementById('host-btn')!.addEventListener('click', async () => {
  sfx.playClick();
  settings.playerName = playerNameInput.value.trim() || 'Host';
  saveSettings(settings);
  try {
    const { roomCode, localPlayer: player } = await network.hostRoom(settings.playerName);
    enterSession(player, 'Hosting', roomCode);
  } catch (err) {
    showError(err instanceof Error ? err.message : String(err));
  }
});

document.getElementById('join-btn')!.addEventListener('click', async () => {
  sfx.playClick();
  settings.playerName = playerNameInput.value.trim() || 'Player';
  saveSettings(settings);
  try {
    const { roomCode, localPlayer: player } = await network.joinRoom(joinCodeInput.value, settings.playerName);
    enterSession(player, 'Connected', roomCode);
  } catch (err) {
    showError(err instanceof Error ? err.message : String(err));
  }
});

document.getElementById('copy-code-btn')!.addEventListener('click', () => {
  sfx.playClick();
  if (network.roomCode) void navigator.clipboard.writeText(network.roomCode);
});

pauseBtn.addEventListener('click', () => {
  sfx.playClick();
  setScreen('paused');
});

document.getElementById('resume-btn')!.addEventListener('click', () => {
  sfx.playClick();
  setScreen('playing');
});

document.getElementById('open-settings-btn')!.addEventListener('click', () => {
  sfx.playClick();
  settingsReturnTo = 'title';
  setScreen('settings');
});

document.getElementById('pause-settings-btn')!.addEventListener('click', () => {
  sfx.playClick();
  settingsReturnTo = 'paused';
  setScreen('settings');
});

document.getElementById('settings-back-btn')!.addEventListener('click', () => {
  sfx.playClick();
  saveSettings(settings);
  setScreen(settingsReturnTo);
});

document.getElementById('leave-btn')!.addEventListener('click', () => {
  sfx.playClick();
  network.disconnect();
  localPlayer = null;
  statusBadge.textContent = 'Menu';
  statusBadge.classList.remove('online');
  roomPill.classList.add('hidden');
  setScreen('title');
});

document.getElementById('play-again-btn')!.addEventListener('click', () => {
  sfx.playClick();
  network.sendGameEvent('round-reset', {});
});

document.getElementById('gameover-menu-btn')!.addEventListener('click', () => {
  sfx.playClick();
  network.disconnect();
  localPlayer = null;
  setScreen('title');
});

document.getElementById('fullscreen-btn')!.addEventListener('click', () => {
  sfx.playClick();
  if (!document.fullscreenElement) void document.documentElement.requestFullscreen().catch(() => undefined);
  else void document.exitFullscreen().catch(() => undefined);
});

masterVolInput.addEventListener('input', () => {
  settings.masterVolume = Number(masterVolInput.value) / 100;
  masterVolVal.textContent = `${masterVolInput.value}%`;
  saveSettings(settings);
});
sfxVolInput.addEventListener('input', () => {
  settings.sfxVolume = Number(sfxVolInput.value) / 100;
  sfxVolVal.textContent = `${sfxVolInput.value}%`;
  saveSettings(settings);
});
screenShakeInput.addEventListener('change', () => {
  settings.screenShake = screenShakeInput.checked;
  saveSettings(settings);
});

// --- Input ---
const keys = new Set<string>();
window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'Escape') {
    if (screen === 'playing') setScreen('paused');
    else if (screen === 'paused') setScreen('playing');
    else if (screen === 'settings') setScreen(settingsReturnTo);
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

// --- Auto-Host / Auto-Join from Friday Builds Launcher ---
const params = new URLSearchParams(window.location.search);
const launcherMode = params.get('mode');
const launcherRoom = params.get('room');
const launcherName = params.get('name');
if (launcherName) {
  playerNameInput.value = launcherName;
  settings.playerName = launcherName;
}
if (launcherRoom) {
  joinCodeInput.value = launcherRoom;
  if (launcherMode === 'host') {
    void network.hostRoom(settings.playerName, launcherRoom)
      .then(({ roomCode, localPlayer: p }) => enterSession(p, 'Hosting', roomCode))
      .catch((err) => showError(err instanceof Error ? err.message : String(err)));
  } else if (launcherMode === 'join') {
    void network.joinRoom(launcherRoom, settings.playerName)
      .then(({ roomCode, localPlayer: p }) => enterSession(p, 'Connected', roomCode))
      .catch((err) => showError(err instanceof Error ? err.message : String(err)));
  }
}

// --- Fixed-Timestep 2D Loop ---
let lastTime = performance.now();
let netTimer = 0;

function update(dt: number): void {
  if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);
  if (dashCooldown > 0) dashCooldown = Math.max(0, dashCooldown - dt);
  if (screen !== 'playing' || !localPlayer) return;

  let dx = 0;
  let dy = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) dy -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) dy += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) dx -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) dx += 1;

  const speed = 260;
  if (dx !== 0 || dy !== 0) {
    const len = Math.hypot(dx, dy);
    dx /= len;
    dy /= len;
    if (keys.has('Space') && dashCooldown === 0) {
      localPlayer.vx = dx * 680;
      localPlayer.vy = dy * 680;
      dashCooldown = 0.7;
      sfx.playDash();
    } else {
      localPlayer.vx += (dx * speed - localPlayer.vx) * Math.min(1, dt * 12);
      localPlayer.vy += (dy * speed - localPlayer.vy) * Math.min(1, dt * 12);
    }
  } else {
    localPlayer.vx *= Math.pow(0.001, dt);
    localPlayer.vy *= Math.pow(0.001, dt);
  }

  localPlayer.x = Math.max(24, Math.min(canvas.width - 24, localPlayer.x + localPlayer.vx * dt));
  localPlayer.y = Math.max(24, Math.min(canvas.height - 24, localPlayer.y + localPlayer.vy * dt));

  // Collectible check
  if (Math.hypot(localPlayer.x - orb.x, localPlayer.y - orb.y) < 30) {
    localPlayer.score += 1;
    sfx.playPickup();
    if (settings.screenShake) shakeTime = 0.14;
    const nextOrb = {
      x: 60 + Math.random() * (canvas.width - 120),
      y: 60 + Math.random() * (canvas.height - 120),
    };
    orb.x = nextOrb.x;
    orb.y = nextOrb.y;
    network.sendGameEvent('orb-moved', nextOrb);
    network.sendLocalState(localPlayer);
    renderPlayerList();
    if (localPlayer.score >= WIN_SCORE) {
      network.sendGameEvent('round-won', { winner: localPlayer.name });
    }
  }

  netTimer += dt;
  if (netTimer >= 0.05) {
    netTimer = 0;
    network.sendLocalState(localPlayer);
  }
}

function render(): void {
  ctx.save();
  if (shakeTime > 0 && settings.screenShake) {
    ctx.translate((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8);
  }

  // Background & subtle grid
  ctx.fillStyle = '#0f131b';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#1b2230';
  ctx.lineWidth = 1;
  for (let x = 0; x <= canvas.width; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }
  for (let y = 0; y <= canvas.height; y += 48) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }

  // Collectible orb
  ctx.fillStyle = '#f5b041';
  ctx.beginPath();
  ctx.arc(orb.x, orb.y, orb.radius, 0, Math.PI * 2);
  ctx.fill();

  // Players
  for (const player of network.players.values()) {
    ctx.fillStyle = player.color;
    ctx.beginPath();
    ctx.arc(player.x, player.y, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f0f2f6';
    ctx.font = '600 12px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${player.name} (${player.score})`, player.x, player.y - 26);
  }

  ctx.restore();
}

function loop(now: number): void {
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;
  update(dt);
  render();
  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
