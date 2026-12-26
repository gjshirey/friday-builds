import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Copy, Download, Play, Radio, Wifi, X } from 'lucide-react';
import type { LobbyMode, LobbySession, NetworkHints } from '@shared/types/domain';
import { useSnapshot } from '../state/AppContext';
import { dateLabel, voterIdFor } from '../state/presentation';
import { Button, ErrorBanner, Field, Modal, StatusPill } from './ui';

function randomRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 4; i += 1) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

export function LiveLobbiesBar({ onHost }: { onHost: (gameId?: string) => void }) {
  const { data, actions, pending, notify } = useSnapshot();
  const lobbies = data.config.lobbies ?? [];
  const myId = voterIdFor(data.auth);
  if (!lobbies.length) return null;

  async function copyJoinInfo(lobby: LobbySession) {
    const text = lobby.mode === 'room-code'
      ? (lobby.roomCode ?? '')
      : `${lobby.address ?? ''}:${lobby.port ?? 7777}`;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      notify(`Copied ${text} to clipboard.`);
    } catch {
      notify(`Join info: ${text}`, 'info');
    }
  }

  async function joinOrInstall(lobby: LobbySession) {
    const installed = data.installedGames[lobby.gameId];
    if (!installed) {
      const game = data.config.games.find((g) => g.id === lobby.gameId);
      if (!game?.latestRelease?.buildAsset) {
        notify('This game does not have an installable build yet.', 'error');
        return;
      }
      const ok = await actions.install(game.id, game.latestRelease.tagName);
      if (!ok) return;
    }
    await copyJoinInfo(lobby);
    await actions.joinLobby(lobby.id);
  }

  return <section className="panel live-lobbies" aria-label="Live multiplayer lobbies">
    <div className="section-heading">
      <div>
        <h2><Radio size={18} /> Live Lobbies <span className="section-count">{lobbies.length}</span></h2>
        <p>Join a friend’s active game session in one click.</p>
      </div>
      <Button size="small" variant="secondary" onClick={() => onHost()}><Wifi /> Host Lobby</Button>
    </div>
    <div className="lobby-list">
      {lobbies.map((lobby) => {
        const isHost = lobby.hostId === myId;
        const installed = Boolean(data.installedGames[lobby.gameId]);
        const joinLabel = lobby.mode === 'room-code'
          ? `Room ${lobby.roomCode}`
          : `${lobby.address}:${lobby.port ?? 7777}`;
        return <article key={lobby.id} className="lobby-row">
          <div className="lobby-meta">
            <div className="inline-list">
              <StatusPill tone="mint" dot>Live</StatusPill>
              <strong>{lobby.gameTitle}</strong>
              <span className="muted">Hosted by {lobby.hostName}</span>
            </div>
            <p className="muted">
              <code className="lobby-code">{joinLabel}</code>
              {lobby.note ? ` · ${lobby.note}` : ''} · Opened {dateLabel(lobby.createdAt, true)}
            </p>
          </div>
          <div className="button-row">
            <Button size="small" variant="ghost" onClick={() => void copyJoinInfo(lobby)}><Copy /> Copy</Button>
            {isHost ? (
              <Button size="small" variant="danger" busy={pending.has('lobby-close:' + lobby.id)} onClick={() => void actions.closeLobby(lobby.id)}>
                <X /> Close Lobby
              </Button>
            ) : (
              <Button
                size="small"
                variant="play"
                busy={pending.has('lobby-join:' + lobby.id) || pending.has('install:' + lobby.gameId)}
                onClick={() => void joinOrInstall(lobby)}
              >
                {installed ? <Play /> : <Download />} {installed ? 'Join Lobby' : 'Install & Join'}
              </Button>
            )}
          </div>
        </article>;
      })}
    </div>
  </section>;
}

export function HostLobbyModal({ initialGameId, close }: { initialGameId?: string; close: () => void }) {
  const { data, actions, pending } = useSnapshot();
  const games = data.config.games;
  const [gameId, setGameId] = useState(initialGameId || games[0]?.id || '');
  const selectedGame = games.find((g) => g.id === gameId);
  const isWebEngine = Boolean(selectedGame && /html|web|three|canvas|js/i.test(selectedGame.engine));
  const [mode, setMode] = useState<LobbyMode>(isWebEngine ? 'room-code' : 'direct-ip');
  const [hints, setHints] = useState<NetworkHints>();
  const [address, setAddress] = useState('');
  const [port, setPort] = useState('7777');
  const [roomCode, setRoomCode] = useState(() => randomRoomCode());
  const [note, setNote] = useState('');
  const [launchGame, setLaunchGame] = useState(true);
  const [error, setError] = useState('');
  const busy = pending.has('lobby-open');
  const isInstalled = Boolean(gameId && data.installedGames[gameId]);

  useEffect(() => {
    let alive = true;
    void actions.getNetworkInfo().then((info) => {
      if (!alive) return;
      setHints(info);
      setAddress((prev) => prev || info.tailscaleIp || info.lanIp || '');
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [actions]);

  function onGameChange(nextId: string) {
    setGameId(nextId);
    const nextGame = games.find((g) => g.id === nextId);
    if (nextGame && /html|web|three|canvas|js/i.test(nextGame.engine)) {
      setMode('room-code');
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!gameId) {
      setError('Deploy or select a game before opening a lobby.');
      return;
    }
    const parsedPort = Number.parseInt(port, 10);
    if (mode === 'direct-ip') {
      if (!address.trim()) {
        setError('Enter your Tailscale or local IP address.');
        return;
      }
      if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
        setError('Enter a valid UDP/TCP port (1–65535).');
        return;
      }
    } else if (roomCode.trim().length < 2) {
      setError('Enter a room code (e.g. 4 letters).');
      return;
    }

    setError('');
    const result = await actions.openLobby({
      gameId,
      mode,
      address: mode === 'direct-ip' ? address.trim() : undefined,
      port: mode === 'direct-ip' ? parsedPort : undefined,
      roomCode: mode === 'room-code' ? roomCode.trim().toUpperCase() : undefined,
      note: note.trim() || undefined,
      launchGame: isInstalled && launchGame,
    });
    if (result) close();
  }

  return <Modal title="Host a Live Lobby" onClose={close} closeDisabled={busy}>
    <form className="stack" onSubmit={submit}>
      <p className="muted">Announce your session to everyone’s launcher so friends can join your PC in one click.</p>
      {!games.length ? <ErrorBanner>Deploy at least one game first before hosting a lobby.</ErrorBanner> : <>
        <Field label="Game to host">
          <select value={gameId} onChange={(e) => onGameChange(e.target.value)} disabled={busy}>
            {games.map((g) => <option key={g.id} value={g.id}>{g.title}{data.installedGames[g.id] ? '' : ' (Not installed locally)'}</option>)}
          </select>
        </Field>
        <div className="filter-tabs workflow-tabs" role="group" aria-label="Hosting mode">
          <button type="button" className={mode === 'direct-ip' ? 'active' : undefined} aria-pressed={mode === 'direct-ip'} onClick={() => setMode('direct-ip')}>Direct IP / Tailscale (Godot / Unreal / .exe)</button>
          <button type="button" className={mode === 'room-code' ? 'active' : undefined} aria-pressed={mode === 'room-code'} onClick={() => setMode('room-code')}>Room Code (Three.js / 2D Web)</button>
        </div>
        {mode === 'direct-ip' ? <>
          <div className="deploy-title-fields">
            <Field label="Host IP Address" hint="Use your Tailscale IP for internet play, or LAN IP on the same Wi-Fi.">
              <input required value={address} onChange={(e) => setAddress(e.target.value)} placeholder="100.x.y.z or 192.168.1.x" disabled={busy} />
            </Field>
            <Field label="Port">
              <input required value={port} onChange={(e) => setPort(e.target.value)} placeholder="7777" disabled={busy} />
            </Field>
          </div>
          {(hints?.tailscaleIp || hints?.lanIp) && <div className="button-row">
            {hints.tailscaleIp && <Button size="small" variant="ghost" onClick={() => setAddress(hints.tailscaleIp!)}>Use Tailscale ({hints.tailscaleIp})</Button>}
            {hints.lanIp && <Button size="small" variant="ghost" onClick={() => setAddress(hints.lanIp!)}>Use LAN ({hints.lanIp})</Button>}
          </div>}
        </> : <div className="deploy-title-fields">
          <Field label="Room Code" hint="Starter kits auto-host this exact room code when launched.">
            <input required maxLength={12} value={roomCode} onChange={(e) => setRoomCode(e.target.value.toUpperCase())} disabled={busy} />
          </Field>
          <div className="field">
            <span>&nbsp;</span>
            <Button variant="secondary" onClick={() => setRoomCode(randomRoomCode())} disabled={busy}>New Code</Button>
          </div>
        </div>}
        <Field label="Lobby Note" hint="Optional (e.g. 'Playtesting v1.1!').">
          <input maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Come hop in!" disabled={busy} />
        </Field>
        {isInstalled && <label className="check-row">
          <input type="checkbox" checked={launchGame} onChange={(e) => setLaunchGame(e.target.checked)} disabled={busy} />
          Launch game on my PC automatically as Host
        </label>}
      </>}
      {error && <ErrorBanner>{error}</ErrorBanner>}
      <div className="button-row end">
        <Button onClick={close} disabled={busy}>Cancel</Button>
        <Button type="submit" variant="primary" busy={busy} disabled={!games.length}><Wifi /> Open Lobby</Button>
      </div>
    </form>
  </Modal>;
}
