import Peer, { type DataConnection } from 'peerjs';

export interface PlayerState {
  id: string;
  name: string;
  color: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
}

export type NetMessage =
  | { type: 'welcome'; players: Record<string, PlayerState> }
  | { type: 'player-state'; player: PlayerState }
  | { type: 'player-left'; id: string }
  | { type: 'game-event'; name: string; payload: unknown };

const ROOM_PREFIX = 'fb-jam-{{GAME_SLUG}}-';
const PALETTE = ['#f5b041', '#67e8f9', '#79dfaf', '#f472b6', '#a78bfa', '#fb923c'];

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 4; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

/**
 * Lightweight zero-server WebRTC multiplayer powered by PeerJS.
 * Host owns authoritative player roster and relays messages to all connected peers.
 */
export class NetworkClient {
  private peer: Peer | null = null;
  private hostConn: DataConnection | null = null;
  private clientConns = new Map<string, DataConnection>();
  public isHost = false;
  public roomCode = '';
  public localId = 'local';
  public players = new Map<string, PlayerState>();

  public onPlayersChanged?: () => void;
  public onGameEvent?: (name: string, payload: unknown, fromId: string) => void;
  public onDisconnect?: (reason: string) => void;

  startSolo(name: string): PlayerState {
    this.disconnect();
    this.isHost = true;
    this.localId = 'solo-player';
    const local: PlayerState = { id: this.localId, name, color: PALETTE[0], x: 0, y: 0.6, z: 0, rotY: 0 };
    this.players.set(local.id, local);
    this.onPlayersChanged?.();
    return local;
  }

  async hostRoom(name: string, requestedCode?: string): Promise<{ roomCode: string; localPlayer: PlayerState }> {
    this.disconnect();
    const code = (requestedCode?.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || generateRoomCode()).slice(0, 8);
    const peerId = `${ROOM_PREFIX}${code}`;

    return new Promise((resolve, reject) => {
      const peer = new Peer(peerId);
      this.peer = peer;
      this.isHost = true;
      this.roomCode = code;

      peer.once('open', (id) => {
        this.localId = id;
        const localPlayer: PlayerState = {
          id,
          name,
          color: PALETTE[0],
          x: 0,
          y: 0.6,
          z: 0,
          rotY: 0,
        };
        this.players.set(id, localPlayer);
        this.onPlayersChanged?.();
        resolve({ roomCode: code, localPlayer });
      });

      peer.on('connection', (conn) => {
        this.setupHostConnection(conn);
      });

      peer.once('error', (err) => {
        reject(new Error(`Could not host room: ${err.message}`));
      });
    });
  }

  async joinRoom(code: string, name: string): Promise<{ roomCode: string; localPlayer: PlayerState }> {
    this.disconnect();
    const normalized = code.trim().toUpperCase();
    if (!normalized) throw new Error('Enter a 4-letter room code.');

    return new Promise((resolve, reject) => {
      const peer = new Peer();
      this.peer = peer;
      this.isHost = false;
      this.roomCode = normalized;

      peer.once('open', (id) => {
        this.localId = id;
        const conn = peer.connect(`${ROOM_PREFIX}${normalized}`, { reliable: true });
        this.hostConn = conn;

        const color = PALETTE[Math.floor(Math.random() * PALETTE.length)];
        const localPlayer: PlayerState = {
          id,
          name,
          color,
          x: (Math.random() - 0.5) * 6,
          y: 0.6,
          z: (Math.random() - 0.5) * 6,
          rotY: 0,
        };

        conn.once('open', () => {
          this.players.set(id, localPlayer);
          conn.send({ type: 'player-state', player: localPlayer } satisfies NetMessage);
          this.onPlayersChanged?.();
          resolve({ roomCode: normalized, localPlayer });
        });

        conn.on('data', (raw) => this.handleMessage(raw as NetMessage, conn.peer));
        conn.on('close', () => this.onDisconnect?.('Disconnected from host.'));
        conn.once('error', (err) => reject(new Error(`Could not join room: ${err.message}`)));
      });

      peer.once('error', (err) => reject(new Error(`Connection failed: ${err.message}`)));
    });
  }

  sendLocalState(player: PlayerState): void {
    this.players.set(player.id, player);
    const msg: NetMessage = { type: 'player-state', player };
    if (this.isHost) {
      this.broadcast(msg);
    } else if (this.hostConn?.open) {
      this.hostConn.send(msg);
    }
  }

  sendGameEvent(name: string, payload: unknown): void {
    const msg: NetMessage = { type: 'game-event', name, payload };
    if (this.isHost) {
      this.broadcast(msg);
      this.onGameEvent?.(name, payload, this.localId);
    } else if (this.hostConn?.open) {
      this.hostConn.send(msg);
    }
  }

  disconnect(): void {
    this.clientConns.forEach((c) => c.close());
    this.clientConns.clear();
    this.hostConn?.close();
    this.hostConn = null;
    this.peer?.destroy();
    this.peer = null;
    this.players.clear();
    this.roomCode = '';
  }

  private setupHostConnection(conn: DataConnection): void {
    this.clientConns.set(conn.peer, conn);
    conn.on('open', () => {
      conn.send({
        type: 'welcome',
        players: Object.fromEntries(this.players.entries()),
      } satisfies NetMessage);
    });
    conn.on('data', (raw) => this.handleMessage(raw as NetMessage, conn.peer));
    conn.on('close', () => {
      this.clientConns.delete(conn.peer);
      this.players.delete(conn.peer);
      this.broadcast({ type: 'player-left', id: conn.peer });
      this.onPlayersChanged?.();
    });
  }

  private handleMessage(msg: NetMessage, fromId: string): void {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.type) {
      case 'welcome':
        for (const [id, player] of Object.entries(msg.players)) {
          if (id !== this.localId) this.players.set(id, player);
        }
        this.onPlayersChanged?.();
        break;
      case 'player-state':
        if (msg.player.id !== this.localId) {
          this.players.set(msg.player.id, msg.player);
          this.onPlayersChanged?.();
        }
        if (this.isHost) this.broadcast(msg, fromId);
        break;
      case 'player-left':
        this.players.delete(msg.id);
        this.onPlayersChanged?.();
        break;
      case 'game-event':
        this.onGameEvent?.(msg.name, msg.payload, fromId);
        if (this.isHost) this.broadcast(msg, fromId);
        break;
    }
  }

  private broadcast(msg: NetMessage, excludePeerId?: string): void {
    for (const [peerId, conn] of this.clientConns.entries()) {
      if (peerId !== excludePeerId && conn.open) {
        conn.send(msg);
      }
    }
  }
}
