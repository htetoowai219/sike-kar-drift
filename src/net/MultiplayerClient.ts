import type {
  ClientMessage,
  FareTarget,
  MpSkillAction,
  MpSkillId,
  PlayerPoseSample,
  PoliceUnitSnapshot,
  RaceStateSnapshot,
  RemotePoseEntry,
  RoomSnapshot,
  ServerErrorCode,
  ServerMessage,
  SpawnPoint,
  WreckReason,
} from '../shared/protocol';

export interface MultiplayerClientHandlers {
  onRoomJoined?: (playerId: string, room: RoomSnapshot) => void;
  onRoomUpdated?: (room: RoomSnapshot) => void;
  onMatchStarted?: (
    room: RoomSnapshot,
    spawns: Record<string, SpawnPoint>,
    raceState: RaceStateSnapshot,
  ) => void;
  onWorldState?: (
    serverTime: number,
    poses: RemotePoseEntry[],
    cops: PoliceUnitSnapshot[],
  ) => void;
  onRaceState?: (raceState: RaceStateSnapshot) => void;
  onFareAssigned?: (msg: Extract<ServerMessage, { type: 'fare_assigned' }>) => void;
  onFareDelivered?: (msg: Extract<ServerMessage, { type: 'fare_delivered' }>) => void;
  onFarePenalty?: (msg: Extract<ServerMessage, { type: 'fare_penalty' }>) => void;
  onCrateGranted?: (msg: Extract<ServerMessage, { type: 'crate_granted' }>) => void;
  onItemInventory?: (msg: Extract<ServerMessage, { type: 'item_inventory' }>) => void;
  onItemArming?: (msg: Extract<ServerMessage, { type: 'item_arming' }>) => void;
  onItemArmCancelled?: (msg: Extract<ServerMessage, { type: 'item_arm_cancelled' }>) => void;
  onItemUsed?: (msg: Extract<ServerMessage, { type: 'item_used' }>) => void;
  onSkillUsed?: (msg: Extract<ServerMessage, { type: 'skill_used' }>) => void;
  onSkillStateSync?: (msg: Extract<ServerMessage, { type: 'skill_state_sync' }>) => void;
  onTarSpawned?: (msg: Extract<ServerMessage, { type: 'tar_spawned' }>) => void;
  onRoadBlockerSpawned?: (msg: Extract<ServerMessage, { type: 'road_blocker_spawned' }>) => void;
  onTarBombSpawned?: (msg: Extract<ServerMessage, { type: 'tar_bomb_spawned' }>) => void;
  onTarCleared?: (msg: Extract<ServerMessage, { type: 'tar_cleared' }>) => void;
  onOilSlickSpawned?: (msg: Extract<ServerMessage, { type: 'oil_slick_spawned' }>) => void;
  onPlayerHit?: (msg: Extract<ServerMessage, { type: 'player_hit' }>) => void;
  onPlayerBusted?: (msg: Extract<ServerMessage, { type: 'player_busted' }>) => void;
  onPoliceEvent?: (msg: Extract<ServerMessage, { type: 'police_event' }>) => void;
  onPlayerRespawned?: (msg: Extract<ServerMessage, { type: 'player_respawned' }>) => void;
  onMatchEnded?: (msg: Extract<ServerMessage, { type: 'match_ended' }>) => void;
  onPlayerLeft?: (playerId: string, reason: 'left' | 'disconnected') => void;
  onHostChanged?: (hostId: string) => void;
  onServerError?: (code: ServerErrorCode, message: string) => void;
  onDisconnected?: (reason: string) => void;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private connectPromise: Promise<void> | null = null;
  private intentionalClose = false;
  private playerId: string | null = null;
  private room: RoomSnapshot | null = null;

  constructor(private handlers: MultiplayerClientHandlers = {}) {}

  setHandlers(handlers: MultiplayerClientHandlers): void {
    this.handlers = handlers;
  }

  getPlayerId(): string | null {
    return this.playerId;
  }

  getRoom(): RoomSnapshot | null {
    return this.room;
  }

  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  private resolveWsUrl(): string {
    const envUrl = (import.meta.env.VITE_WS_URL ?? '').trim();
    if (envUrl) return envUrl;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/ws`;
  }

  async connect(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return;
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }

    const url = this.resolveWsUrl();
    this.intentionalClose = false;

    this.connectPromise = new Promise<void>((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(url);
      this.ws = ws;

      const timeoutId = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        this.connectPromise = null;
        try {
          ws.close();
        } catch {
          // Ignore close error on timeout
        }
        reject(new Error('Connection timed out. Is the multiplayer server running?'));
      }, 8000);

      ws.addEventListener('open', () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeoutId);
        this.connectPromise = null;
        resolve();
      });

      ws.addEventListener('error', () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timeoutId);
          this.connectPromise = null;
          this.ws = null;
          reject(new Error('Could not reach the multiplayer server.'));
        }
      });

      ws.addEventListener('message', (event) => {
        this.handleMessage(String(event.data));
      });

      ws.addEventListener('close', () => {
        window.clearTimeout(timeoutId);
        if (!settled) {
          settled = true;
          this.connectPromise = null;
          this.ws = null;
          reject(new Error('Server closed the connection.'));
          return;
        }
        const wasIntentional = this.intentionalClose;
        this.ws = null;
        this.connectPromise = null;
        const hadRoom = this.room !== null;
        this.playerId = null;
        this.room = null;
        if (!wasIntentional && hadRoom) {
          this.handlers.onDisconnected?.('Disconnected from room.');
        }
      });
    });

    return this.connectPromise;
  }

  async createRoom(name: string, colorId: string, skillId: MpSkillId): Promise<void> {
    await this.connect();
    this.send({ type: 'create_room', name, colorId, skillId });
  }

  async joinRoom(code: string, name: string, colorId: string, skillId: MpSkillId): Promise<void> {
    await this.connect();
    this.send({ type: 'join_room', code, name, colorId, skillId });
  }

  updateMember(patch: {
    name?: string;
    colorId?: string;
    skillId?: MpSkillId;
    ready?: boolean;
  }): void {
    this.send({ type: 'update_member', ...patch });
  }

  setFareTarget(fareTarget: FareTarget): void {
    this.send({ type: 'set_fare_target', fareTarget });
  }

  startMatch(): void {
    this.send({ type: 'start_match' });
  }

  sendPose(pose: PlayerPoseSample): void {
    if (!this.isConnected()) return;
    this.send({ type: 'pose', ...pose });
  }

  startPickupChannel(
    target: { kind: 'slot'; slotId: 0 | 1 } | { kind: 'dropped'; droppedId: number },
  ): void {
    if (target.kind === 'slot') {
      this.send({ type: 'start_pickup_channel', kind: 'slot', slotId: target.slotId });
    } else {
      this.send({ type: 'start_pickup_channel', kind: 'dropped', droppedId: target.droppedId });
    }
  }

  completeDropoff(): void {
    this.send({ type: 'complete_dropoff' });
  }

  claimCrate(crateId: number): void {
    this.send({ type: 'claim_crate', crateId });
  }

  sendScavengerCrateBreak(crateIndex: number): void {
    this.send({ type: 'scavenger_crate_break', crateIndex });
  }

  useItem(x: number, y: number, z: number, yaw: number): void {
    this.send({ type: 'use_item', x, y, z, yaw });
  }

  sendSkillAction(
    action: MpSkillAction,
    x: number,
    y: number,
    z: number,
    yaw: number,
    durationMs?: number,
  ): void {
    this.send({
      type: 'use_skill',
      action,
      x,
      y,
      z,
      yaw,
      ...(durationMs !== undefined ? { durationMs } : {}),
    });
  }

  sendPvpRam(targetId: string, closingSpeed: number, nx: number, nz: number): void {
    this.send({ type: 'pvp_ram', targetId, closingSpeed, nx, nz });
  }

  reportWrecked(reason: WreckReason): void {
    this.send({ type: 'player_wrecked', reason });
  }

  reportScoreDelta(delta: number): void {
    const rounded = Math.round(delta);
    if (rounded < 1) return;
    this.send({ type: 'report_score', delta: rounded });
  }

  leaveRoom(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.send({ type: 'leave_room' });
    }
    this.disconnect();
  }

  disconnect(): void {
    this.intentionalClose = true;
    this.playerId = null;
    this.room = null;
    this.connectPromise = null;
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
  }

  private send(msg: ClientMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(msg));
  }

  private handleMessage(raw: string): void {
    let msg: ServerMessage;
    try {
      msg = JSON.parse(raw) as ServerMessage;
    } catch {
      return;
    }

    switch (msg.type) {
      case 'room_joined':
        this.playerId = msg.playerId;
        this.room = msg.room;
        this.handlers.onRoomJoined?.(msg.playerId, msg.room);
        break;
      case 'room_updated':
        this.room = msg.room;
        this.handlers.onRoomUpdated?.(msg.room);
        break;
      case 'match_started':
        this.room = msg.room;
        this.handlers.onMatchStarted?.(msg.room, msg.spawns, msg.raceState);
        break;
      case 'world_state':
        this.handlers.onWorldState?.(msg.serverTime, msg.poses, msg.cops ?? []);
        break;
      case 'race_state':
        this.handlers.onRaceState?.(msg);
        break;
      case 'fare_assigned':
        this.handlers.onFareAssigned?.(msg);
        break;
      case 'fare_delivered':
        this.handlers.onFareDelivered?.(msg);
        break;
      case 'fare_penalty':
        this.handlers.onFarePenalty?.(msg);
        break;
      case 'crate_granted':
        this.handlers.onCrateGranted?.(msg);
        break;
      case 'item_inventory':
        this.handlers.onItemInventory?.(msg);
        break;
      case 'item_arming':
        this.handlers.onItemArming?.(msg);
        break;
      case 'item_arm_cancelled':
        this.handlers.onItemArmCancelled?.(msg);
        break;
      case 'item_used':
        this.handlers.onItemUsed?.(msg);
        break;
      case 'skill_used':
        this.handlers.onSkillUsed?.(msg);
        break;
      case 'skill_state_sync':
        this.handlers.onSkillStateSync?.(msg);
        break;
      case 'tar_spawned':
        this.handlers.onTarSpawned?.(msg);
        break;
      case 'road_blocker_spawned':
        this.handlers.onRoadBlockerSpawned?.(msg);
        break;
      case 'tar_bomb_spawned':
        this.handlers.onTarBombSpawned?.(msg);
        break;
      case 'tar_cleared':
        this.handlers.onTarCleared?.(msg);
        break;
      case 'oil_slick_spawned':
        this.handlers.onOilSlickSpawned?.(msg);
        break;
      case 'player_hit':
        this.handlers.onPlayerHit?.(msg);
        break;
      case 'player_busted':
        this.handlers.onPlayerBusted?.(msg);
        break;
      case 'police_event':
        this.handlers.onPoliceEvent?.(msg);
        break;
      case 'player_respawned':
        this.handlers.onPlayerRespawned?.(msg);
        break;
      case 'match_ended':
        this.room = msg.room;
        this.handlers.onMatchEnded?.(msg);
        break;
      case 'player_left':
        this.handlers.onPlayerLeft?.(msg.playerId, msg.reason);
        break;
      case 'host_changed':
        this.handlers.onHostChanged?.(msg.hostId);
        break;
      case 'error':
        this.handlers.onServerError?.(msg.code, msg.message);
        break;
    }
  }
}
