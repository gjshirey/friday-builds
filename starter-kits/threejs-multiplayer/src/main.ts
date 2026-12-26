import * as THREE from 'three';
import { NetworkClient, type PlayerState } from './network';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const lobbyEl = document.getElementById('lobby-overlay')!;
const statusBadge = document.getElementById('status-badge')!;
const roomPill = document.getElementById('room-pill')!;
const roomCodeDisplay = document.getElementById('room-code-display')!;
const copyCodeBtn = document.getElementById('copy-code-btn')!;
const playerNameInput = document.getElementById('player-name') as HTMLInputElement;
const joinCodeInput = document.getElementById('join-code') as HTMLInputElement;
const lobbyError = document.getElementById('lobby-error')!;
const playerListEl = document.getElementById('player-list')!;

// --- Three.js Scene Setup ---
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#0c1018');
scene.fog = new THREE.Fog('#0c1018', 24, 65);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 120);
camera.position.set(0, 10, 14);

scene.add(new THREE.HemisphereLight('#bfd7ff', '#1e2230', 0.85));
const sun = new THREE.DirectionalLight('#ffd7a1', 1.25);
sun.position.set(12, 22, 10);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
scene.add(sun);

// Starter Arena Floor + Grid
const floor = new THREE.Mesh(
  new THREE.BoxGeometry(36, 1, 36),
  new THREE.MeshStandardMaterial({ color: '#171c26', roughness: 0.85 })
);
floor.position.y = -0.5;
floor.receiveShadow = true;
scene.add(floor);
scene.add(new THREE.GridHelper(36, 18, '#364157', '#212836'));

// --- Multiplayer & Avatars ---
const network = new NetworkClient();
const avatars = new Map<string, THREE.Mesh>();
let localPlayer: PlayerState | null = null;
let velY = 0;
let playing = false;

function getOrCreateAvatar(player: PlayerState): THREE.Mesh {
  let mesh = avatars.get(player.id);
  if (!mesh) {
    mesh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.45, 0.8, 6, 12),
      new THREE.MeshStandardMaterial({ color: player.color, roughness: 0.35 })
    );
    mesh.castShadow = true;
    scene.add(mesh);
    avatars.set(player.id, mesh);
  }
  return mesh;
}

function syncAvatars(): void {
  for (const [id, mesh] of avatars.entries()) {
    if (!network.players.has(id)) {
      scene.remove(mesh);
      avatars.delete(id);
    }
  }
  const lines: string[] = [];
  for (const player of network.players.values()) {
    const mesh = getOrCreateAvatar(player);
    if (player.id !== network.localId) {
      mesh.position.set(player.x, player.y, player.z);
      mesh.rotation.y = player.rotY;
    }
    lines.push(`<div style="color:${player.color}">● ${player.name}${player.id === network.localId ? ' (You)' : ''}</div>`);
  }
  playerListEl.innerHTML = lines.join('');
  playerListEl.classList.toggle('hidden', !playing);
}

network.onPlayersChanged = syncAvatars;
network.onDisconnect = (reason) => {
  showError(reason);
  lobbyEl.classList.remove('hidden');
  playing = false;
};

// --- Input ---
const keys = new Set<string>();
window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'Escape' && playing) {
    lobbyEl.classList.toggle('hidden');
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

// --- Lobby Buttons ---
function showError(msg: string): void {
  lobbyError.textContent = msg;
  lobbyError.classList.toggle('hidden', !msg);
}

function enterGame(player: PlayerState, label: string, roomCode = ''): void {
  localPlayer = player;
  playing = true;
  showError('');
  lobbyEl.classList.add('hidden');
  statusBadge.textContent = label;
  statusBadge.classList.toggle('online', Boolean(roomCode));
  roomPill.classList.toggle('hidden', !roomCode);
  roomCodeDisplay.textContent = roomCode || '----';
  syncAvatars();
}

document.getElementById('solo-btn')!.addEventListener('click', () => {
  const player = network.startSolo(playerNameInput.value.trim() || 'Player');
  enterGame(player, 'Solo');
});

document.getElementById('host-btn')!.addEventListener('click', async () => {
  try {
    showError('');
    const { roomCode, localPlayer: player } = await network.hostRoom(playerNameInput.value.trim() || 'Host');
    enterGame(player, 'Hosting', roomCode);
  } catch (err) {
    showError(err instanceof Error ? err.message : String(err));
  }
});

document.getElementById('join-btn')!.addEventListener('click', async () => {
  try {
    showError('');
    const { roomCode, localPlayer: player } = await network.joinRoom(
      joinCodeInput.value,
      playerNameInput.value.trim() || 'Guest'
    );
    enterGame(player, 'Connected', roomCode);
  } catch (err) {
    showError(err instanceof Error ? err.message : String(err));
  }
});

copyCodeBtn.addEventListener('click', () => {
  if (network.roomCode) void navigator.clipboard.writeText(network.roomCode);
});

// Auto-Host / Auto-Join when launched from a Friday Builds Live Lobby
const launcherParams = new URLSearchParams(window.location.search);
const launcherMode = launcherParams.get('mode');
const launcherRoom = launcherParams.get('room');
const launcherName = launcherParams.get('name');
if (launcherName) playerNameInput.value = launcherName;
if (launcherRoom) {
  joinCodeInput.value = launcherRoom;
  if (launcherMode === 'host') {
    void network.hostRoom(playerNameInput.value.trim() || 'Host', launcherRoom)
      .then(({ roomCode, localPlayer: player }) => enterGame(player, 'Hosting', roomCode))
      .catch((err) => showError(err instanceof Error ? err.message : String(err)));
  } else if (launcherMode === 'join') {
    void network.joinRoom(launcherRoom, playerNameInput.value.trim() || 'Guest')
      .then(({ roomCode, localPlayer: player }) => enterGame(player, 'Connected', roomCode))
      .catch((err) => showError(err instanceof Error ? err.message : String(err)));
  }
}

// --- Main Game Loop ---
const clock = new THREE.Clock();
let netTimer = 0;

function tick(): void {
  requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), 0.05);

  if (playing && localPlayer) {
    const speed = 8;
    let dx = 0;
    let dz = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) dz -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) dz += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) dx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) dx += 1;

    if (dx !== 0 || dz !== 0) {
      const len = Math.hypot(dx, dz);
      localPlayer.x = THREE.MathUtils.clamp(localPlayer.x + (dx / len) * speed * dt, -17, 17);
      localPlayer.z = THREE.MathUtils.clamp(localPlayer.z + (dz / len) * speed * dt, -17, 17);
      localPlayer.rotY = Math.atan2(dx, dz);
    }

    if (keys.has('Space') && localPlayer.y <= 0.61) {
      velY = 8.5;
    }
    velY -= 22 * dt;
    localPlayer.y = Math.max(0.6, localPlayer.y + velY * dt);
    if (localPlayer.y === 0.6) velY = 0;

    const mesh = getOrCreateAvatar(localPlayer);
    mesh.position.set(localPlayer.x, localPlayer.y, localPlayer.z);
    mesh.rotation.y = localPlayer.rotY;

    camera.position.lerp(new THREE.Vector3(localPlayer.x, localPlayer.y + 8.5, localPlayer.z + 11), 0.08);
    camera.lookAt(localPlayer.x, localPlayer.y + 0.5, localPlayer.z);

    netTimer += dt;
    if (netTimer >= 0.05) {
      netTimer = 0;
      network.sendLocalState(localPlayer);
    }
  }

  renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

tick();
