import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  ClientMessage,
  DEFAULT_FARE_TARGET,
  FARE_SPOTS,
  FareTarget,
  ITEM_CRATE_SPOTS,
  LobbyPlayerState,
  MAX_ROOM_PLAYERS,
  MIN_START_PLAYERS,
  MP_ACTIVE_CRATE_COUNT,
  MP_CRATE_RESPAWN_MS,
  MP_DEATHS_PER_FARE_PENALTY,
  MP_DRIFT_SCORE_REPORT_MAX,
  MP_DROPOFF_BONUS_SCORE,
  MP_DROPPED_PASSENGER_TTL_MS,
  MP_ITEMS_MAX_AMMO,
  MP_ITEM_WINDUP_MS,
  MP_PICKUP_CHANNEL_MS,
  MP_PICKUP_RESPAWN_MS,
  MP_POLICE_DISPATCH_DELAY_MS,
  MP_RESPAWN_MAX_SEC,
  MP_RESPAWN_POINTS,
  MP_SCAVENGER_CD_MS,
  MP_SHARED_PICKUP_COUNT,
  MP_SPAWN_POINTS,
  MP_SPAWN_PROTECTION_MS,
  MP_STREET_SMART_CHANNEL_MS,
  MP_STREET_SMART_PICKUP_RADIUS,
  DroppedPickupSlot,
  MatchEndReason,
  MatchStanding,
  MpItemId,
  MpSkillId,
  POSE_BROADCAST_INTERVAL_MS,
  PROTOCOL_WORLD_HALF_SIZE,
  PickupChannelState,
  PlayerPoseSample,
  PlayerRaceState,
  PoliceUnitSnapshot,
  ROOM_CODE_LEN,
  RaceStateSnapshot,
  RemotePoseEntry,
  RespawnPoint,
  RoomSnapshot,
  SIKE_KAR_COLORS,
  ServerErrorCode,
  ServerMessage,
  SharedCrateSlot,
  SharedPickupSlot,
  SpawnPoint,
  getColorOption,
  isValidColorId,
  isValidFareTarget,
  isValidMpSkillAction,
  isValidSkillId,
  isValidWreckReason,
  manhattanRouteMeters,
  normalizeRoomCode,
  pickConsistentDropoffIndex,
  rollMpItemId,
  sanitizeDisplayName,
} from '../src/shared/protocol.ts';
import { getTownSurfaceHeight, snapWorldPointToRoad } from '../src/shared/townGeometry.ts';
import type { MpDeathSource } from '../src/shared/version.ts';
import { MatchAnalyticsLogger, type MatchPlayerAnalytics } from './analytics.ts';
import { PoliceRoomSim, PoliceSimCallbacks, SimPlayerInput } from './policeSim.ts';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MATCH_TICK_INTERVAL_MS = 250;
const RACE_PERIODIC_SYNC_MS = 1000;
const CLAIM_PICKUP_TOLERANCE_SQ = 14 * 14;
const PICKUP_CHANNEL_RADIUS = 5.5;
const COMPLETE_DROPOFF_TOLERANCE_SQ = 15 * 15;
const CLAIM_CRATE_TOLERANCE_SQ = 12 * 12;

interface CarriedFareState {
  slotId: 0 | 1 | -1;
  pickupSpotIndex: number;
  dropoffSpotIndex: number;
}

interface ArmingItemState {
  itemId: MpItemId;
  fireAt: number;
}

interface MemberRaceData {
  faresDone: number;
  score: number;
  carriedFare: CarriedFareState | null;
  equippedItem: MpItemId | null;
  ammo: number;
  armingItem: ArmingItemState | null;
  deathsTowardPenalty: number;
  deathsTotal: number;
  deathsBySource: Partial<Record<MpDeathSource, number>>;
  lastDamageSource: MpDeathSource | null;
  lastDamageAt: number;
  respawningUntil: number;
  protectedUntil: number;
  scavengerReadyAt: number;
}

interface RoomMember {
  id: string;
  ws: WebSocket;
  state: LobbyPlayerState;
  pose: PlayerPoseSample | null;
  race: MemberRaceData;
}

interface ServerPickupSlot {
  slotId: 0 | 1;
  spotIndex: number;
  active: boolean;
  respawnAt: number;
  claimerX: number | null;
  claimerZ: number | null;
}

interface ServerDroppedPickup {
  droppedId: number;
  x: number;
  z: number;
  dropoffSpotIndex: number;
  expiresAt: number;
}

interface ServerPickupChannel {
  targetKind: 'slot' | 'dropped';
  targetId: number;
  playerId: string;
  startedAt: number;
}

interface ServerCrateSlot {
  crateId: number;
  x: number;
  z: number;
  itemId: MpItemId;
  active: boolean;
}

interface MatchState {
  startedAt: number;
  lastSimStepAt: number;
  pickups: ServerPickupSlot[];
  droppedPickups: ServerDroppedPickup[];
  nextDroppedId: number;
  pickupChannels: Map<string, ServerPickupChannel>;
  lastChannelSyncAt: number;
  lastAnyChannelOrContest: boolean;
  crates: ServerCrateSlot[];
  crateRespawnQueue: number[];
  policeSim: PoliceRoomSim;
  matchTimer: ReturnType<typeof setInterval> | null;
  lastPeriodicSyncAt: number;
  lastAnyBustedActive: boolean;
  lastAnyRoleModelWanted: boolean;
  lastScoreReportAt: Map<string, number>;
  departedStandings: Omit<MatchStanding, 'rank'>[];
  peakHeat: number;
  departedAnalytics: MatchPlayerAnalytics[];
}

interface RoomRecord {
  code: string;
  hostId: string;
  phase: 'lobby' | 'playing';
  fareTarget: FareTarget;
  members: RoomMember[];
  tickTimer: ReturnType<typeof setInterval> | null;
  matchState: MatchState | null;
}

function createInitialMemberRace(): MemberRaceData {
  return {
    faresDone: 0,
    score: 0,
    carriedFare: null,
    equippedItem: null,
    ammo: 0,
    armingItem: null,
    deathsTowardPenalty: 0,
    deathsTotal: 0,
    deathsBySource: {},
    lastDamageSource: null,
    lastDamageAt: 0,
    respawningUntil: 0,
    protectedUntil: 0,
    scavengerReadyAt: 0,
  };
}

export class RoomManager {
  private readonly rooms = new Map<string, RoomRecord>();
  private readonly socketMembership = new Map<WebSocket, { roomCode: string; playerId: string }>();
  private readonly analyticsLogger: MatchAnalyticsLogger;

  constructor(analyticsLogger?: MatchAnalyticsLogger) {
    this.analyticsLogger = analyticsLogger ?? new MatchAnalyticsLogger();
  }

  getRoomCount(): number {
    return this.rooms.size;
  }

  handleMessage(ws: WebSocket, msg: ClientMessage): void {
    switch (msg.type) {
      case 'create_room':
        this.handleCreateRoom(ws, msg);
        break;
      case 'join_room':
        this.handleJoinRoom(ws, msg);
        break;
      case 'update_member':
        this.handleUpdateMember(ws, msg);
        break;
      case 'set_fare_target':
        this.handleSetFareTarget(ws, msg.fareTarget);
        break;
      case 'start_match':
        this.handleStartMatch(ws);
        break;
      case 'pose':
        this.handlePose(ws, msg);
        break;
      case 'claim_pickup':
        this.handleStartPickupChannel(ws, {
          type: 'start_pickup_channel',
          kind: 'slot',
          slotId: msg.slotId,
        });
        break;
      case 'start_pickup_channel':
        this.handleStartPickupChannel(ws, msg);
        break;
      case 'complete_dropoff':
        this.handleCompleteDropoff(ws);
        break;
      case 'claim_crate':
        this.handleClaimCrate(ws, msg.crateId);
        break;
      case 'scavenger_crate_break':
        this.handleScavengerCrateBreak(ws, msg.crateIndex);
        break;
      case 'use_item':
        this.handleUseItem(ws, msg);
        break;
      case 'player_wrecked':
        this.handlePlayerWrecked(ws, msg.reason);
        break;
      case 'report_score':
        this.handleReportScore(ws, msg.delta);
        break;
      case 'use_skill':
        this.handleUseSkill(ws, msg);
        break;
      case 'pvp_ram':
        this.handlePvpRam(ws, msg);
        break;
      case 'leave_room':
        this.removeSocket(ws, 'left');
        break;
      default:
        this.sendError(ws, 'BAD_REQUEST', 'Unsupported message type.');
        break;
    }
  }

  handleDisconnect(ws: WebSocket): void {
    this.removeSocket(ws, 'disconnected');
  }

  disposeAll(): void {
    for (const room of this.rooms.values()) {
      this.stopRoomTimers(room);
    }
    this.rooms.clear();
    this.socketMembership.clear();
  }

  private handleCreateRoom(
    ws: WebSocket,
    msg: Extract<ClientMessage, { type: 'create_room' }>,
  ): void {
    this.removeSocket(ws, 'left');

    const code = this.generateUniqueCode();
    const playerId = this.generatePlayerId();
    const colorId = isValidColorId(msg.colorId)
      ? getColorOption(msg.colorId).id
      : SIKE_KAR_COLORS[0].id;
    const skillId: MpSkillId = isValidSkillId(msg.skillId) ? msg.skillId : 'boom';

    const member: RoomMember = {
      id: playerId,
      ws,
      state: {
        id: playerId,
        name: sanitizeDisplayName(msg.name),
        colorId,
        skillId,
        ready: false,
        slotIndex: 0,
      },
      pose: null,
      race: createInitialMemberRace(),
    };

    const room: RoomRecord = {
      code,
      hostId: playerId,
      phase: 'lobby',
      fareTarget: DEFAULT_FARE_TARGET,
      members: [member],
      tickTimer: null,
      matchState: null,
    };

    this.rooms.set(code, room);
    this.socketMembership.set(ws, { roomCode: code, playerId });

    this.send(ws, {
      type: 'room_joined',
      playerId,
      room: this.toSnapshot(room),
    });
  }

  private handleJoinRoom(
    ws: WebSocket,
    msg: Extract<ClientMessage, { type: 'join_room' }>,
  ): void {
    const code = normalizeRoomCode(msg.code);
    if (code.length !== ROOM_CODE_LEN) {
      this.sendError(ws, 'ROOM_NOT_FOUND', 'Enter a valid 4-character room code.');
      return;
    }

    const existingMembership = this.socketMembership.get(ws);
    if (existingMembership?.roomCode === code) {
      const currentRoom = this.rooms.get(code);
      if (currentRoom) {
        this.send(ws, {
          type: 'room_joined',
          playerId: existingMembership.playerId,
          room: this.toSnapshot(currentRoom),
        });
        return;
      }
    }

    const room = this.rooms.get(code);
    if (!room) {
      this.sendError(ws, 'ROOM_NOT_FOUND', `Room "${code}" was not found.`);
      return;
    }
    if (room.phase !== 'lobby') {
      this.sendError(ws, 'MATCH_IN_PROGRESS', `Room "${code}" has already started.`);
      return;
    }
    if (room.members.length >= MAX_ROOM_PLAYERS) {
      this.sendError(ws, 'ROOM_FULL', `Room "${code}" is full (4/4 players).`);
      return;
    }

    this.removeSocket(ws, 'left');

    const slotIndex = this.allocateSlotIndex(room);
    if (slotIndex === null) {
      this.sendError(ws, 'ROOM_FULL', `Room "${code}" is full (4/4 players).`);
      return;
    }

    const playerId = this.generatePlayerId();
    const colorId = this.pickColorForJoiner(room, msg.colorId, slotIndex);
    const skillId: MpSkillId = isValidSkillId(msg.skillId) ? msg.skillId : 'boom';

    const member: RoomMember = {
      id: playerId,
      ws,
      state: {
        id: playerId,
        name: sanitizeDisplayName(msg.name),
        colorId,
        skillId,
        ready: false,
        slotIndex,
      },
      pose: null,
      race: createInitialMemberRace(),
    };

    room.members.push(member);
    this.socketMembership.set(ws, { roomCode: code, playerId });

    const snapshot = this.toSnapshot(room);
    this.send(ws, {
      type: 'room_joined',
      playerId,
      room: snapshot,
    });
    this.broadcastExcept(room, playerId, {
      type: 'room_updated',
      room: snapshot,
    });
  }

  private handleUpdateMember(
    ws: WebSocket,
    msg: Extract<ClientMessage, { type: 'update_member' }>,
  ): void {
    const context = this.getMemberContext(ws);
    if (!context) {
      this.sendError(ws, 'BAD_REQUEST', 'You are not in a room.');
      return;
    }
    const { room, member } = context;
    if (room.phase !== 'lobby') {
      this.sendError(ws, 'MATCH_IN_PROGRESS', 'Lobby customization is locked during a match.');
      return;
    }

    let changed = false;
    if (msg.name !== undefined) {
      member.state.name = sanitizeDisplayName(msg.name);
      changed = true;
    }
    if (msg.colorId !== undefined) {
      if (!isValidColorId(msg.colorId)) {
        this.sendError(ws, 'BAD_REQUEST', 'Invalid Sike-Kar color choice.');
        return;
      }
      member.state.colorId = msg.colorId;
      changed = true;
    }
    if (msg.skillId !== undefined) {
      if (!isValidSkillId(msg.skillId)) {
        this.sendError(ws, 'BAD_REQUEST', 'Invalid skill selection.');
        return;
      }
      member.state.skillId = msg.skillId;
      changed = true;
    }
    if (msg.ready !== undefined) {
      if (typeof msg.ready !== 'boolean') {
        this.sendError(ws, 'BAD_REQUEST', 'Invalid ready flag.');
        return;
      }
      member.state.ready = msg.ready;
      changed = true;
    }

    if (changed) {
      this.broadcast(room, {
        type: 'room_updated',
        room: this.toSnapshot(room),
      });
    }
  }

  private handleSetFareTarget(ws: WebSocket, fareTarget: unknown): void {
    const context = this.getMemberContext(ws);
    if (!context) {
      this.sendError(ws, 'BAD_REQUEST', 'You are not in a room.');
      return;
    }
    const { room, member } = context;
    if (member.id !== room.hostId) {
      this.sendError(ws, 'NOT_HOST', 'Only the host can change the fare target.');
      return;
    }
    if (room.phase !== 'lobby') {
      this.sendError(ws, 'MATCH_IN_PROGRESS', 'Cannot change fare target after match start.');
      return;
    }
    if (!isValidFareTarget(fareTarget)) {
      this.sendError(ws, 'BAD_REQUEST', 'Fare target must be 3, 5, 7, or 10.');
      return;
    }

    room.fareTarget = fareTarget;
    this.broadcast(room, {
      type: 'room_updated',
      room: this.toSnapshot(room),
    });
  }

  private handleStartMatch(ws: WebSocket): void {
    const context = this.getMemberContext(ws);
    if (!context) {
      this.sendError(ws, 'BAD_REQUEST', 'You are not in a room.');
      return;
    }
    const { room, member } = context;
    if (member.id !== room.hostId) {
      this.sendError(ws, 'NOT_HOST', 'Only the host can start the match.');
      return;
    }
    if (room.phase !== 'lobby') {
      this.sendError(ws, 'MATCH_IN_PROGRESS', 'Match already started.');
      return;
    }
    if (room.members.length < MIN_START_PLAYERS) {
      this.sendError(ws, 'NOT_READY', 'At least 2 players are required to start.');
      return;
    }
    const allGuestsReady = room.members.every((m) => m.id === room.hostId || m.state.ready);
    if (!allGuestsReady) {
      this.sendError(ws, 'NOT_READY', 'All non-host riders must mark Ready before starting.');
      return;
    }

    room.phase = 'playing';
    const now = Date.now();
    const spawns: Record<string, SpawnPoint> = {};

    for (const m of room.members) {
      const spawn = MP_SPAWN_POINTS[m.state.slotIndex];
      spawns[m.id] = spawn;
      m.race = createInitialMemberRace();
      m.pose = {
        t: now,
        x: spawn.x,
        y: spawn.y,
        z: spawn.z,
        yaw: spawn.yaw,
        rollAngle: 0,
        pitchAngle: 0,
        speed: 0,
        steerVisual: 0,
        isDrifting: false,
        boostActive: false,
        invisible: false,
        respawning: false,
        protected: false,
        bellSeq: 0,
      };
    }

    this.stopRoomTimers(room);
    const matchState = this.createInitialMatchState(now);
    matchState.policeSim.initPlayerSkillTracks(
      room.members.map((m) => ({ id: m.id, skillId: m.state.skillId })),
      now,
    );
    room.matchState = matchState;

    room.tickTimer = setInterval(() => {
      this.broadcastWorldState(room);
    }, POSE_BROADCAST_INTERVAL_MS);

    matchState.matchTimer = setInterval(() => {
      this.tickMatchState(room);
    }, MATCH_TICK_INTERVAL_MS);

    this.broadcast(room, {
      type: 'match_started',
      room: this.toSnapshot(room),
      spawns,
      raceState: this.toRaceStateSnapshot(room, now),
    });
  }

  private handlePose(ws: WebSocket, msg: Extract<ClientMessage, { type: 'pose' }>): void {
    const context = this.getMemberContext(ws);
    if (!context) return;
    const { room, member } = context;
    if (room.phase !== 'playing') return;

    const sanitized = this.validatePose(msg);
    if (!sanitized) return;
    const now = Date.now();
    if (member.race.respawningUntil > now) {
      if (member.pose) {
        member.pose.t = now;
        member.pose.respawning = true;
        member.pose.speed = 0;
        member.pose.protected = false;
        member.pose.invisible = false;
        member.pose.bruteActive = false;
        member.pose.policeDisguiseActive = false;
        member.pose.tollPassActive = false;
      } else {
        sanitized.respawning = true;
        sanitized.speed = 0;
        sanitized.protected = false;
        sanitized.invisible = false;
        sanitized.bruteActive = false;
        sanitized.policeDisguiseActive = false;
        sanitized.tollPassActive = false;
        member.pose = sanitized;
      }
      return;
    }
    if (now < member.race.protectedUntil) {
      if (sanitized.respawning) return;
      sanitized.protected = true;
    } else {
      sanitized.protected = false;
    }
    if (room.matchState) {
      sanitized.bruteActive = room.matchState.policeSim.isBruteActive(member.id, now);
      sanitized.invisible = room.matchState.policeSim.isInvisible(member.id, now);
      sanitized.policeDisguiseActive = room.matchState.policeSim.isPoliceDisguised(member.id, now);
      sanitized.tollPassActive = room.matchState.policeSim.isTollPassActive(member.id, now);
    } else {
      sanitized.bruteActive = false;
      sanitized.invisible = false;
      sanitized.policeDisguiseActive = false;
      sanitized.tollPassActive = false;
    }
    member.pose = sanitized;
  }

  private getMemberPickupRadius(room: RoomRecord, m: RoomMember, now: number): number {
    const isStreetSmart =
      m.state.skillId === 'street_smart' &&
      !(room.matchState?.policeSim.isEmpSuppressed(m.id, now) ?? false);
    return isStreetSmart ? MP_STREET_SMART_PICKUP_RADIUS : PICKUP_CHANNEL_RADIUS;
  }

  private getMemberChannelDurationMs(room: RoomRecord, playerId: string, now: number): number {
    const member = room.members.find((m) => m.id === playerId);
    const isStreetSmart =
      member?.state.skillId === 'street_smart' &&
      !(room.matchState?.policeSim.isEmpSuppressed(playerId, now) ?? false);
    return isStreetSmart ? MP_STREET_SMART_CHANNEL_MS : MP_PICKUP_CHANNEL_MS;
  }

  private getEligiblePlayersAtPickup(
    room: RoomRecord,
    tx: number,
    tz: number,
    now: number,
  ): RoomMember[] {
    const out: RoomMember[] = [];
    for (const m of room.members) {
      if (m.race.respawningUntil > now || m.race.carriedFare || !m.pose) continue;
      if (m.pose.y >= 1.5) continue;
      const r = this.getMemberPickupRadius(room, m, now);
      const dx = m.pose.x - tx;
      const dz = m.pose.z - tz;
      if (dx * dx + dz * dz <= r * r) {
        out.push(m);
      }
    }
    return out;
  }

  private handleStartPickupChannel(
    ws: WebSocket,
    msg: Extract<ClientMessage, { type: 'start_pickup_channel' }>,
  ): void {
    const context = this.getMemberContext(ws);
    if (!context) return;
    const { room, member } = context;
    if (room.phase !== 'playing' || !room.matchState) return;

    const now = Date.now();
    if (member.race.respawningUntil > now || member.race.carriedFare || !member.pose) return;

    let tx = 0;
    let tz = 0;
    let targetKind: 'slot' | 'dropped';
    let targetId: number;

    if (msg.kind === 'slot') {
      if (msg.slotId !== 0 && msg.slotId !== 1) return;
      const slot = room.matchState.pickups[msg.slotId];
      if (!slot || !slot.active) return;
      const spot = FARE_SPOTS[slot.spotIndex];
      if (!spot) return;
      tx = spot.x;
      tz = spot.z;
      targetKind = 'slot';
      targetId = slot.slotId;
    } else if (msg.kind === 'dropped') {
      if (typeof msg.droppedId !== 'number' || !Number.isInteger(msg.droppedId)) return;
      const dropped = room.matchState.droppedPickups.find(
        (d) => d.droppedId === msg.droppedId && d.expiresAt > now,
      );
      if (!dropped) return;
      tx = dropped.x;
      tz = dropped.z;
      targetKind = 'dropped';
      targetId = dropped.droppedId;
    } else {
      return;
    }

    const dx = member.pose.x - tx;
    const dz = member.pose.z - tz;
    if (dx * dx + dz * dz > CLAIM_PICKUP_TOLERANCE_SQ) return;

    const eligible = this.getEligiblePlayersAtPickup(room, tx, tz, now);
    const key = `${targetKind}:${targetId}`;
    if (eligible.length >= 2) {
      room.matchState.pickupChannels.delete(key);
      this.broadcastRaceState(room, now);
      return;
    }
    if (!eligible.some((m) => m.id === member.id)) return;

    // Remove any other channel owned by this member first
    for (const [k, ch] of room.matchState.pickupChannels.entries()) {
      if (ch.playerId === member.id && k !== key) {
        room.matchState.pickupChannels.delete(k);
      }
    }

    if (!room.matchState.pickupChannels.has(key)) {
      room.matchState.pickupChannels.set(key, {
        targetKind,
        targetId,
        playerId: member.id,
        startedAt: now,
      });
      this.broadcastRaceState(room, now);
    }
  }

  private stepPickupChannelsAndDrops(room: RoomRecord, now: number): void {
    const match = room.matchState;
    if (!match) return;

    let dirty = false;

    // 1. Expire unclaimed dropped passengers after 30s
    for (let i = match.droppedPickups.length - 1; i >= 0; i--) {
      if (now >= match.droppedPickups[i].expiresAt) {
        const expired = match.droppedPickups[i];
        match.pickupChannels.delete(`dropped:${expired.droppedId}`);
        match.droppedPickups.splice(i, 1);
        dirty = true;
      }
    }

    let anyActiveOrContested = false;

    // 2. Evaluate landmark pickup slots
    for (const slot of match.pickups) {
      const key = `slot:${slot.slotId}`;
      if (!slot.active) {
        if (match.pickupChannels.delete(key)) dirty = true;
        continue;
      }
      const spot = FARE_SPOTS[slot.spotIndex];
      if (!spot) continue;
      const eligible = this.getEligiblePlayersAtPickup(room, spot.x, spot.z, now);
      if (eligible.length >= 2) {
        anyActiveOrContested = true;
        if (match.pickupChannels.delete(key)) dirty = true;
        continue;
      }
      const ch = match.pickupChannels.get(key);
      if (!ch) continue;
      const channeler = eligible.find((m) => m.id === ch.playerId);
      if (!channeler) {
        match.pickupChannels.delete(key);
        dirty = true;
        continue;
      }
      anyActiveOrContested = true;
      const slotChannelMs = this.getMemberChannelDurationMs(room, ch.playerId, now);
      if (now - ch.startedAt >= slotChannelMs) {
        match.pickupChannels.delete(key);
        slot.active = false;
        slot.respawnAt = now + MP_PICKUP_RESPAWN_MS;
        slot.claimerX = channeler.pose!.x;
        slot.claimerZ = channeler.pose!.z;

        const dropoffSpotIndex = pickConsistentDropoffIndex(spot.index);
        const dropoff = FARE_SPOTS[dropoffSpotIndex] ?? FARE_SPOTS[0];
        channeler.race.carriedFare = {
          slotId: slot.slotId,
          pickupSpotIndex: spot.index,
          dropoffSpotIndex: dropoff.index,
        };
        this.send(channeler.ws, {
          type: 'fare_assigned',
          slotId: slot.slotId,
          pickupSpotIndex: spot.index,
          dropoffSpotIndex: dropoff.index,
          dropoffName: dropoff.name,
          x: dropoff.x,
          z: dropoff.z,
          routeMeters: manhattanRouteMeters(spot.x, spot.z, dropoff.x, dropoff.z),
        });
        dirty = true;
      }
    }

    // 3. Evaluate dropped road passengers
    for (let i = match.droppedPickups.length - 1; i >= 0; i--) {
      const dropped = match.droppedPickups[i];
      const key = `dropped:${dropped.droppedId}`;
      const eligible = this.getEligiblePlayersAtPickup(room, dropped.x, dropped.z, now);
      if (eligible.length >= 2) {
        anyActiveOrContested = true;
        if (match.pickupChannels.delete(key)) dirty = true;
        continue;
      }
      const ch = match.pickupChannels.get(key);
      if (!ch) continue;
      const channeler = eligible.find((m) => m.id === ch.playerId);
      if (!channeler) {
        match.pickupChannels.delete(key);
        dirty = true;
        continue;
      }
      anyActiveOrContested = true;
      const slotChannelMs = this.getMemberChannelDurationMs(room, ch.playerId, now);
      if (now - ch.startedAt >= slotChannelMs) {
        match.pickupChannels.delete(key);
        match.droppedPickups.splice(i, 1);

        const dropoff = FARE_SPOTS[dropped.dropoffSpotIndex] ?? FARE_SPOTS[0];
        channeler.race.carriedFare = {
          slotId: -1,
          pickupSpotIndex: -1,
          dropoffSpotIndex: dropoff.index,
        };
        this.send(channeler.ws, {
          type: 'fare_assigned',
          slotId: -1,
          pickupSpotIndex: -1,
          dropoffSpotIndex: dropoff.index,
          dropoffName: dropoff.name,
          x: dropoff.x,
          z: dropoff.z,
          routeMeters: manhattanRouteMeters(dropped.x, dropped.z, dropoff.x, dropoff.z),
        });
        dirty = true;
      }
    }

    const contestStateChanged = anyActiveOrContested !== match.lastAnyChannelOrContest;
    match.lastAnyChannelOrContest = anyActiveOrContested;
    if (
      dirty ||
      contestStateChanged ||
      (anyActiveOrContested && now - match.lastChannelSyncAt >= 100)
    ) {
      match.lastChannelSyncAt = now;
      this.broadcastRaceState(room, now);
    }
  }

  private spawnDroppedPassengerIfCarrying(
    room: RoomRecord,
    member: RoomMember,
    now: number,
  ): void {
    const match = room.matchState;
    if (!match || !member.race.carriedFare || !member.pose) return;
    const snapped = snapWorldPointToRoad(member.pose.x, member.pose.z);
    match.droppedPickups.push({
      droppedId: match.nextDroppedId++,
      x: snapped.x,
      z: snapped.z,
      dropoffSpotIndex: member.race.carriedFare.dropoffSpotIndex,
      expiresAt: now + MP_DROPPED_PASSENGER_TTL_MS,
    });
    member.race.carriedFare = null;
  }

  private clearMemberPickupChannels(room: RoomRecord, playerId: string): void {
    const match = room.matchState;
    if (!match) return;
    for (const [k, ch] of match.pickupChannels.entries()) {
      if (ch.playerId === playerId) {
        match.pickupChannels.delete(k);
      }
    }
  }

  private applyMemberDeath(
    room: RoomRecord,
    member: RoomMember,
    now: number,
    deathSource: MpDeathSource,
  ): void {
    this.cancelMemberArming(room, member);
    this.spawnDroppedPassengerIfCarrying(room, member, now);
    this.clearMemberPickupChannels(room, member.id);

    member.race.deathsTotal += 1;
    member.race.deathsBySource[deathSource] = (member.race.deathsBySource[deathSource] ?? 0) + 1;
    member.race.lastDamageSource = null;
    member.race.lastDamageAt = 0;

    member.race.deathsTowardPenalty += 1;
    if (member.race.deathsTowardPenalty >= MP_DEATHS_PER_FARE_PENALTY) {
      member.race.deathsTowardPenalty = 0;
      member.race.faresDone = Math.max(0, member.race.faresDone - 1);
      this.broadcast(room, {
        type: 'fare_penalty',
        playerId: member.id,
        faresDone: member.race.faresDone,
        deathsReset: true,
      });
    }

    const stepSec = room.fareTarget <= 5 ? 4 : 2;
    const respawnSec = Math.min(MP_RESPAWN_MAX_SEC, 3 + member.race.faresDone * stepSec);
    member.race.respawningUntil = now + respawnSec * 1000;
    member.race.protectedUntil = 0;
    member.race.scavengerReadyAt = 0;
    if (member.pose) {
      member.pose.respawning = true;
      member.pose.speed = 0;
      member.pose.invisible = false;
      member.pose.protected = false;
      member.pose.bruteActive = false;
      member.pose.policeDisguiseActive = false;
      member.pose.tollPassActive = false;
    }
  }

  private handleCompleteDropoff(ws: WebSocket): void {
    const context = this.getMemberContext(ws);
    if (!context) return;
    const { room, member } = context;
    if (room.phase !== 'playing' || !room.matchState) return;

    const now = Date.now();
    if (member.race.respawningUntil > now || !member.race.carriedFare || !member.pose) return;

    const dropoff = FARE_SPOTS[member.race.carriedFare.dropoffSpotIndex];
    if (!dropoff) return;

    const dx = member.pose.x - dropoff.x;
    const dz = member.pose.z - dropoff.z;
    if (dx * dx + dz * dz > COMPLETE_DROPOFF_TOLERANCE_SQ) return;

    member.race.carriedFare = null;
    member.race.faresDone += 1;
    member.race.score += MP_DROPOFF_BONUS_SCORE;
    room.matchState.policeSim.applyFareCooldownReduction(member.id, member.state.skillId, now);
    const skillSync = room.matchState.policeSim.getAuthoritativeSkillSync(
      member.id,
      member.state.skillId,
      now,
    );
    if (skillSync.maxCharges > 0) {
      this.send(member.ws, {
        type: 'skill_state_sync',
        ...skillSync,
      });
    }

    const nowTotalFares = room.members.reduce((sum, m) => sum + m.race.faresDone, 0);
    const nextHeat = Math.min(5, 1 + nowTotalFares);
    if (nextHeat > room.matchState.policeSim.heatLevel) {
      room.matchState.policeSim.step(
        0,
        now,
        now - room.matchState.startedAt,
        this.toSimPlayers(room, now),
        this.createPoliceCallbacks(room, now),
      );
    }

    this.send(member.ws, {
      type: 'fare_delivered',
      faresDone: member.race.faresDone,
      faresRequired: room.fareTarget,
      bonusScore: MP_DROPOFF_BONUS_SCORE,
    });

    this.broadcastRaceState(room, now);

    if (member.race.faresDone >= room.fareTarget) {
      this.endMatch(room, member.id, 'target_reached');
    }
  }

  private handleClaimCrate(ws: WebSocket, crateIdRaw: unknown): void {
    const context = this.getMemberContext(ws);
    if (!context) return;
    const { room, member } = context;
    if (room.phase !== 'playing' || !room.matchState) return;
    if (typeof crateIdRaw !== 'number' || !Number.isInteger(crateIdRaw)) return;
    if (crateIdRaw < 0 || crateIdRaw >= room.matchState.crates.length) return;

    const now = Date.now();
    if (member.race.respawningUntil > now || !member.pose) return;
    // No auto-overwrite while holding an item
    if (member.race.equippedItem !== null && member.race.ammo > 0) return;

    const crate = room.matchState.crates[crateIdRaw];
    if (!crate || !crate.active) return;

    const dx = member.pose.x - crate.x;
    const dz = member.pose.z - crate.z;
    if (dx * dx + dz * dz > CLAIM_CRATE_TOLERANCE_SQ) return;

    crate.active = false;
    room.matchState.crateRespawnQueue.push(now + MP_CRATE_RESPAWN_MS);

    const maxAmmo = MP_ITEMS_MAX_AMMO[crate.itemId];
    member.race.equippedItem = crate.itemId;
    member.race.ammo = maxAmmo;

    this.send(member.ws, {
      type: 'crate_granted',
      crateId: crate.crateId,
      itemId: crate.itemId,
      ammo: maxAmmo,
      maxAmmo,
    });

    this.broadcastRaceState(room, now);
  }

  private handleScavengerCrateBreak(ws: WebSocket, crateIndexRaw: unknown): void {
    const context = this.getMemberContext(ws);
    if (!context) return;
    const { room, member } = context;
    if (room.phase !== 'playing' || !room.matchState) return;
    if (typeof crateIndexRaw !== 'number' || !Number.isInteger(crateIndexRaw)) return;
    if (crateIndexRaw < 0 || crateIndexRaw >= 22) return;

    const now = Date.now();
    if (member.race.respawningUntil > now || !member.pose) return;
    if (member.state.skillId !== 'scavenger') return;
    if (room.matchState.policeSim.isEmpSuppressed(member.id, now)) return;
    if (member.race.equippedItem !== null && member.race.ammo > 0) return;
    if (now < member.race.scavengerReadyAt) return;

    member.race.scavengerReadyAt = now + MP_SCAVENGER_CD_MS;
    const itemId = rollMpItemId();
    const maxAmmo = MP_ITEMS_MAX_AMMO[itemId];
    member.race.equippedItem = itemId;
    member.race.ammo = maxAmmo;

    this.send(member.ws, {
      type: 'crate_granted',
      crateId: -1,
      itemId,
      ammo: maxAmmo,
      maxAmmo,
    });
  }

  private cancelMemberArming(room: RoomRecord, member: RoomMember): void {
    if (!member.race.armingItem) return;
    member.race.armingItem = null;
    this.broadcast(room, {
      type: 'item_arm_cancelled',
      playerId: member.id,
    });
  }

  private handleUseItem(ws: WebSocket, _msg: Extract<ClientMessage, { type: 'use_item' }>): void {
    const context = this.getMemberContext(ws);
    if (!context) return;
    const { room, member } = context;
    if (room.phase !== 'playing' || !room.matchState) return;

    const now = Date.now();
    if (member.race.respawningUntil > now || !member.pose) return;
    if (!member.race.equippedItem || member.race.ammo <= 0) return;
    if (member.race.armingItem !== null) return;

    const armItem = member.race.equippedItem;
    member.race.armingItem = {
      itemId: armItem,
      fireAt: now + MP_ITEM_WINDUP_MS,
    };

    const armMsg: ServerMessage = {
      type: 'item_arming',
      playerId: member.id,
      itemId: armItem,
      durationMs: MP_ITEM_WINDUP_MS,
    };
    if (member.pose.invisible) {
      this.send(member.ws, armMsg);
    } else {
      this.broadcast(room, armMsg);
    }
  }

  private stepArmingItems(room: RoomRecord, now: number): void {
    const match = room.matchState;
    if (!match) return;
    for (const member of room.members) {
      const arm = member.race.armingItem;
      if (!arm) continue;
      if (member.race.respawningUntil > now || !member.pose) {
        this.cancelMemberArming(room, member);
        continue;
      }
      if (now < arm.fireAt) continue;

      member.race.armingItem = null;
      if (!member.race.equippedItem || member.race.ammo <= 0) {
        this.broadcast(room, { type: 'item_arm_cancelled', playerId: member.id });
        continue;
      }

      const usedItem = arm.itemId;
      const fireX = member.pose.x;
      const fireZ = member.pose.z;
      const fireY =
        usedItem === 'spikes'
          ? getTownSurfaceHeight(fireX, fireZ, member.pose.y)
          : member.pose.y;
      const fireYaw = member.pose.yaw;

      member.race.ammo -= 1;
      if (member.race.ammo <= 0) {
        member.race.ammo = 0;
        member.race.equippedItem = null;
      }

      this.send(member.ws, {
        type: 'item_inventory',
        itemId: member.race.equippedItem,
        ammo: member.race.ammo,
        maxAmmo: member.race.equippedItem ? MP_ITEMS_MAX_AMMO[member.race.equippedItem] : 0,
      });

      const payload: ServerMessage = {
        type: 'item_used',
        playerId: member.id,
        itemId: usedItem,
        x: fireX,
        y: fireY,
        z: fireZ,
        yaw: fireYaw,
      };
      if ((usedItem === 'rocket' || usedItem === 'toll_pass') && member.pose.invisible) {
        this.send(member.ws, payload);
      } else {
        this.broadcast(room, payload);
      }

      match.policeSim.spawnItem(
        member.id,
        usedItem,
        fireX,
        fireY,
        fireZ,
        fireYaw,
        this.toSimPlayers(room, now),
        now,
        this.createPoliceCallbacks(room, now),
      );
    }
  }

  private handleUseSkill(ws: WebSocket, msg: Extract<ClientMessage, { type: 'use_skill' }>): void {
    const context = this.getMemberContext(ws);
    if (!context) return;
    const { room, member } = context;
    if (room.phase !== 'playing' || !room.matchState) return;
    if (!isValidMpSkillAction(msg.action)) return;

    const now = Date.now();
    if (member.race.respawningUntil > now) return;

    const limit = PROTOCOL_WORLD_HALF_SIZE + 20;
    const nums = [msg.x, msg.y, msg.z, msg.yaw];
    if (
      nums.some((n) => typeof n !== 'number' || !Number.isFinite(n)) ||
      Math.abs(msg.x) > limit ||
      Math.abs(msg.z) > limit ||
      msg.y < -10 ||
      msg.y > 60
    ) {
      return;
    }

    const isMapTargeted = msg.action === 'road_blocker' || msg.action === 'tar_bomb';
    let sx = msg.x;
    let sy = msg.y;
    let sz = msg.z;
    let syaw = msg.yaw;
    if (!isMapTargeted) {
      if (!member.pose) return;
      sx = member.pose.x;
      sy = member.pose.y;
      sz = member.pose.z;
      syaw = member.pose.yaw;
      if (msg.action === 'tar_drop') {
        sx += Math.sin(syaw) * 2.2;
        sz += Math.cos(syaw) * 2.2;
      }
    }

    const ok = room.matchState.policeSim.handleSkillAction(
      member.id,
      msg.action,
      sx,
      sy,
      sz,
      syaw,
      this.toSimPlayers(room, now),
      now,
      this.createPoliceCallbacks(room, now),
      msg.durationMs,
    );
    if (!ok) {
      if (msg.action === 'guardian_detonate') {
        this.send(member.ws, {
          type: 'race_state',
          ...this.toRaceStateSnapshot(room, now),
        });
      } else if (msg.action !== 'tar_drop' && msg.action !== 'tar_stop') {
        const sync = room.matchState.policeSim.getAuthoritativeSkillSync(
          member.id,
          member.state.skillId,
          now,
        );
        this.send(member.ws, {
          type: 'skill_state_sync',
          ...sync,
        });
      }
      return;
    }

    if (msg.action === 'invisible' && member.pose) {
      member.pose.invisible = true;
    } else if (msg.action === 'brute' && member.pose) {
      member.pose.bruteActive = true;
    } else if (msg.action === 'police_disguise' && member.pose) {
      member.pose.policeDisguiseActive = true;
    }

    if (
      msg.action === 'invisible' ||
      msg.action === 'tar_drop' ||
      msg.action === 'road_blocker' ||
      msg.action === 'tar_bomb' ||
      member.pose?.invisible === true
    ) {
      return;
    }

    const clampedApexDurationMs =
      msg.action === 'apex_drifter'
        ? msg.durationMs === 8000
          ? 8000
          : msg.durationMs === 5000
            ? 5000
            : 3000
        : undefined;

    this.broadcast(room, {
      type: 'skill_used',
      playerId: member.id,
      action: msg.action,
      x: sx,
      y: sy,
      z: sz,
      yaw: syaw,
      ...(clampedApexDurationMs !== undefined ? { durationMs: clampedApexDurationMs } : {}),
    });
  }

  private handlePvpRam(ws: WebSocket, msg: Extract<ClientMessage, { type: 'pvp_ram' }>): void {
    const context = this.getMemberContext(ws);
    if (!context) return;
    const { room, member } = context;
    if (room.phase !== 'playing' || !room.matchState) return;
    if (typeof msg.targetId !== 'string' || msg.targetId === member.id) return;
    if (
      typeof msg.closingSpeed !== 'number' ||
      !Number.isFinite(msg.closingSpeed) ||
      typeof msg.nx !== 'number' ||
      !Number.isFinite(msg.nx) ||
      typeof msg.nz !== 'number' ||
      !Number.isFinite(msg.nz)
    ) {
      return;
    }

    const target = room.members.find((m) => m.id === msg.targetId);
    if (!target) return;

    const now = Date.now();
    const simPlayers = this.toSimPlayers(room, now);
    const attackerInput = simPlayers.find((p) => p.id === member.id);
    const targetInput = simPlayers.find((p) => p.id === target.id);
    if (!attackerInput || !targetInput) return;

    room.matchState.policeSim.handlePvpRam(
      attackerInput,
      targetInput,
      msg.closingSpeed,
      msg.nx,
      msg.nz,
      now,
      this.createPoliceCallbacks(room, now),
    );
  }

  private handlePlayerWrecked(ws: WebSocket, reasonRaw: unknown): void {
    const context = this.getMemberContext(ws);
    if (!context) return;
    const { room, member } = context;
    if (room.phase !== 'playing' || !room.matchState) return;
    if (!isValidWreckReason(reasonRaw) || reasonRaw === 'busted') return;

    const now = Date.now();
    if (member.race.respawningUntil > now) return;

    let deathSource: MpDeathSource;
    if (reasonRaw === 'out_of_bounds') {
      deathSource = 'out_of_bounds';
    } else if (member.race.lastDamageSource && now - member.race.lastDamageAt <= 6000) {
      deathSource = member.race.lastDamageSource;
    } else {
      deathSource = 'crash';
    }

    room.matchState.policeSim.recordPlayerWrecked(member.id, this.toSimPlayers(room, now), now);
    room.matchState.policeSim.clearPlayerOnRespawnOrLeave(member.id, now);
    this.applyMemberDeath(room, member, now, deathSource);

    this.broadcastRaceState(room, now);
  }

  private handleReportScore(ws: WebSocket, deltaRaw: unknown): void {
    const context = this.getMemberContext(ws);
    if (!context) return;
    const { room, member } = context;
    if (room.phase !== 'playing' || !room.matchState) return;
    if (typeof deltaRaw !== 'number' || !Number.isFinite(deltaRaw)) return;

    const rounded = Math.round(deltaRaw);
    if (rounded < 1) return;
    const delta = Math.min(MP_DRIFT_SCORE_REPORT_MAX, rounded);

    const now = Date.now();
    const lastReport = room.matchState.lastScoreReportAt.get(member.id) ?? 0;
    if (now - lastReport < 120) return;
    room.matchState.lastScoreReportAt.set(member.id, now);

    member.race.score += delta;
    this.broadcastRaceState(room, now);
  }

  private broadcastWorldState(room: RoomRecord): void {
    if (room.phase !== 'playing' || room.members.length === 0 || !room.matchState) return;

    const now = Date.now();
    const rawDt = (now - room.matchState.lastSimStepAt) / 1000;
    room.matchState.lastSimStepAt = now;
    const dt = Math.max(0.01, Math.min(0.1, rawDt));

    this.stepArmingItems(room, now);
    this.stepPickupChannelsAndDrops(room, now);

    const simPlayers = this.toSimPlayers(room, now);
    room.matchState.policeSim.step(
      dt,
      now,
      now - room.matchState.startedAt,
      simPlayers,
      this.createPoliceCallbacks(room, now),
    );
    room.matchState.peakHeat = Math.max(room.matchState.peakHeat, room.matchState.policeSim.heatLevel);

    const poses: RemotePoseEntry[] = [];
    for (const member of room.members) {
      if (!member.pose) continue;
      poses.push({
        id: member.id,
        ...member.pose,
      });
    }

    const cops: PoliceUnitSnapshot[] = room.matchState.policeSim.getPoliceSnapshots();

    this.broadcast(room, {
      type: 'world_state',
      serverTime: now,
      poses,
      cops,
    });
  }

  private toSimPlayers(room: RoomRecord, now: number): SimPlayerInput[] {
    return room.members.map((m) => ({
      id: m.id,
      skillId: m.state.skillId,
      pose: m.pose,
      respawning: m.race.respawningUntil > now,
      faresDone: m.race.faresDone,
    }));
  }

  private createPoliceCallbacks(room: RoomRecord, now: number): PoliceSimCallbacks {
    return {
      onPlayerHit: (hit) => {
        const target = room.members.find((m) => m.id === hit.targetId);
        if (target && target.race.respawningUntil <= now) {
          target.race.lastDamageSource = hit.source;
          target.race.lastDamageAt = now;
        }
        this.broadcast(room, {
          type: 'player_hit',
          ...hit,
        });
      },
      onPlayerBusted: (playerId) => {
        const target = room.members.find((m) => m.id === playerId);
        if (!target || target.race.respawningUntil > now) return;
        room.matchState?.policeSim.recordPlayerWrecked(playerId, this.toSimPlayers(room, now), now);
        room.matchState?.policeSim.clearPlayerOnRespawnOrLeave(playerId, now);
        this.applyMemberDeath(room, target, now, 'busted');
        this.broadcast(room, {
          type: 'player_busted',
          playerId,
        });
        this.broadcastRaceState(room, now);
      },
      onPoliceEvent: (ev) => {
        this.broadcast(room, {
          type: 'police_event',
          ...ev,
        });
        this.broadcastRaceState(room, now);
      },
      onScoreAward: (playerId, delta) => {
        const target = room.members.find((m) => m.id === playerId);
        if (!target || delta <= 0) return;
        target.race.score += delta;
        this.broadcastRaceState(room, now);
      },
      onTarSpawned: (ownerId, x, z) => {
        this.broadcast(room, {
          type: 'tar_spawned',
          ownerId,
          x,
          z,
        });
      },
      onRoadBlockerSpawned: (ownerId, x, z, spanAxis, durationSec) => {
        this.broadcast(room, {
          type: 'road_blocker_spawned',
          ownerId,
          x,
          z,
          spanAxis,
          durationSec,
        });
      },
      onTarBombSpawned: (ownerId, x, z, delaySec, radius, durationSec) => {
        this.broadcast(room, {
          type: 'tar_bomb_spawned',
          ownerId,
          x,
          z,
          delaySec,
          radius,
          durationSec,
        });
      },
      onTarCleared: (x, z, yaw, reach, halfAngleRad) => {
        this.broadcast(room, {
          type: 'tar_cleared',
          x,
          z,
          yaw,
          reach,
          halfAngleRad,
        });
      },
      onOilSlickSpawned: (ownerId, x, y, z, radius, durationSec) => {
        this.broadcast(room, {
          type: 'oil_slick_spawned',
          ownerId,
          x,
          y,
          z,
          radius,
          durationSec,
        });
      },
    };
  }

  private removeSocket(ws: WebSocket, reason: 'left' | 'disconnected'): void {
    const membership = this.socketMembership.get(ws);
    if (!membership) return;
    this.socketMembership.delete(ws);

    const room = this.rooms.get(membership.roomCode);
    if (!room) return;

    const idx = room.members.findIndex((m) => m.id === membership.playerId);
    if (idx === -1) return;
    const [removed] = room.members.splice(idx, 1);

    if (room.members.length === 0) {
      this.stopRoomTimers(room);
      room.matchState = null;
      this.rooms.delete(room.code);
      return;
    }

    if (room.phase === 'playing' && room.matchState) {
      const now = Date.now();
      this.cancelMemberArming(room, removed);
      this.spawnDroppedPassengerIfCarrying(room, removed, now);
      this.clearMemberPickupChannels(room, membership.playerId);
      room.matchState.policeSim.removePlayer(membership.playerId);
      room.matchState.departedStandings.push({
        id: removed.id,
        name: removed.state.name,
        colorId: removed.state.colorId,
        faresDone: removed.race.faresDone,
        score: removed.race.score,
        connected: false,
      });
      room.matchState.departedAnalytics.push({
        playerId: removed.id,
        skillId: removed.state.skillId,
        won: false,
        connectedAtEnd: false,
        faresDone: removed.race.faresDone,
        score: removed.race.score,
        deathsTotal: removed.race.deathsTotal,
        deathsBySource: { ...removed.race.deathsBySource },
      });
    }

    if (room.hostId === membership.playerId) {
      room.hostId = room.members[0].id;
      this.broadcast(room, {
        type: 'host_changed',
        hostId: room.hostId,
      });
    }

    this.broadcast(room, {
      type: 'player_left',
      playerId: membership.playerId,
      reason,
    });

    if (room.phase === 'playing') {
      if (room.members.length < 2) {
        this.endMatch(room, room.members[0].id, 'opponents_left');
        return;
      }
      this.broadcast(room, {
        type: 'room_updated',
        room: this.toSnapshot(room),
      });
      this.broadcastRaceState(room, Date.now());
      return;
    }

    this.broadcast(room, {
      type: 'room_updated',
      room: this.toSnapshot(room),
    });
  }

  private getMemberContext(ws: WebSocket): { room: RoomRecord; member: RoomMember } | null {
    const membership = this.socketMembership.get(ws);
    if (!membership) return null;
    const room = this.rooms.get(membership.roomCode);
    if (!room) {
      this.socketMembership.delete(ws);
      return null;
    }
    const member = room.members.find((m) => m.id === membership.playerId);
    if (!member) {
      this.socketMembership.delete(ws);
      return null;
    }
    return { room, member };
  }

  private allocateSlotIndex(room: RoomRecord): 0 | 1 | 2 | 3 | null {
    const used = new Set(room.members.map((m) => m.state.slotIndex));
    for (const slot of [0, 1, 2, 3] as const) {
      if (!used.has(slot)) return slot;
    }
    return null;
  }

  private pickColorForJoiner(
    room: RoomRecord,
    requested: unknown,
    slotIndex: 0 | 1 | 2 | 3,
  ): string {
    const used = new Set(room.members.map((m) => m.state.colorId));
    if (isValidColorId(requested) && !used.has(requested)) {
      return requested;
    }
    const free = SIKE_KAR_COLORS.find((c) => !used.has(c.id));
    if (free) return free.id;
    return isValidColorId(requested)
      ? requested
      : SIKE_KAR_COLORS[slotIndex % SIKE_KAR_COLORS.length].id;
  }

  private validatePose(raw: Extract<ClientMessage, { type: 'pose' }>): PlayerPoseSample | null {
    const limit = PROTOCOL_WORLD_HALF_SIZE + 20;
    const nums = [
      raw.t,
      raw.x,
      raw.y,
      raw.z,
      raw.yaw,
      raw.rollAngle,
      raw.pitchAngle,
      raw.speed,
      raw.steerVisual,
      raw.bellSeq,
    ];
    if (nums.some((n) => typeof n !== 'number' || !Number.isFinite(n))) {
      return null;
    }
    if (
      Math.abs(raw.x) > limit ||
      Math.abs(raw.z) > limit ||
      raw.y < -10 ||
      raw.y > 60
    ) {
      return null;
    }
    if (
      typeof raw.isDrifting !== 'boolean' ||
      typeof raw.boostActive !== 'boolean' ||
      typeof raw.invisible !== 'boolean' ||
      typeof raw.respawning !== 'boolean' ||
      typeof raw.protected !== 'boolean'
    ) {
      return null;
    }

    return {
      t: raw.t,
      x: raw.x,
      y: raw.y,
      z: raw.z,
      yaw: raw.yaw,
      rollAngle: Math.max(-1.2, Math.min(1.2, raw.rollAngle)),
      pitchAngle: Math.max(-1.2, Math.min(1.2, raw.pitchAngle)),
      speed: Math.max(-40, Math.min(80, raw.speed)),
      steerVisual: Math.max(-1.5, Math.min(1.5, raw.steerVisual)),
      isDrifting: raw.isDrifting,
      boostActive: raw.boostActive,
      invisible: raw.invisible,
      respawning: raw.respawning,
      protected: raw.protected,
      bruteActive: typeof raw.bruteActive === 'boolean' ? raw.bruteActive : false,
      policeDisguiseActive:
        typeof raw.policeDisguiseActive === 'boolean' ? raw.policeDisguiseActive : false,
      tollPassActive: typeof raw.tollPassActive === 'boolean' ? raw.tollPassActive : false,
      bellSeq: Math.max(0, Math.floor(raw.bellSeq)),
    };
  }

  private stopRoomTimers(room: RoomRecord): void {
    if (room.tickTimer) {
      clearInterval(room.tickTimer);
      room.tickTimer = null;
    }
    if (room.matchState?.matchTimer) {
      clearInterval(room.matchState.matchTimer);
      room.matchState.matchTimer = null;
    }
  }

  private createInitialMatchState(now: number): MatchState {
    const [spot0, spot1] = this.pickInitialSharedPickups();
    const pickups: ServerPickupSlot[] = [
      { slotId: 0, spotIndex: spot0, active: true, respawnAt: 0, claimerX: null, claimerZ: null },
      { slotId: 1, spotIndex: spot1, active: true, respawnAt: 0, claimerX: null, claimerZ: null },
    ];
    const crateIndices = ITEM_CRATE_SPOTS.map((_, idx) => idx);
    for (let i = crateIndices.length - 1; i > 0; i--) {
      const j = crypto.randomInt(i + 1);
      [crateIndices[i], crateIndices[j]] = [crateIndices[j], crateIndices[i]];
    }
    const initialActiveCrates = new Set(crateIndices.slice(0, MP_ACTIVE_CRATE_COUNT));
    const crates: ServerCrateSlot[] = ITEM_CRATE_SPOTS.map(([x, z], crateId) => ({
      crateId,
      x,
      z,
      itemId: rollMpItemId(),
      active: initialActiveCrates.has(crateId),
    }));

    return {
      startedAt: now,
      lastSimStepAt: now,
      pickups,
      droppedPickups: [],
      nextDroppedId: 1,
      pickupChannels: new Map(),
      lastChannelSyncAt: now,
      lastAnyChannelOrContest: false,
      crates,
      crateRespawnQueue: [],
      policeSim: new PoliceRoomSim(),
      matchTimer: null,
      lastPeriodicSyncAt: now,
      lastAnyBustedActive: false,
      lastAnyRoleModelWanted: false,
      lastScoreReportAt: new Map(),
      departedStandings: [],
      peakHeat: 1,
      departedAnalytics: [],
    };
  }

  private pickInitialSharedPickups(): [number, number] {
    const candidates = FARE_SPOTS.filter((s) => Math.hypot(s.x, s.z - 38) >= 65);
    const pool = candidates.length >= MP_SHARED_PICKUP_COUNT ? candidates : [...FARE_SPOTS];
    const first = pool[crypto.randomInt(pool.length)];
    const secondPool = pool.filter(
      (s) => s.index !== first.index && Math.hypot(s.x - first.x, s.z - first.z) >= 95,
    );
    const secondFallback = pool.filter((s) => s.index !== first.index);
    const finalSecondPool = secondPool.length > 0 ? secondPool : secondFallback;
    const second = finalSecondPool[crypto.randomInt(finalSecondPool.length)] ?? FARE_SPOTS[1];
    return [first.index, second.index];
  }

  private pickReplacementPickupSpot(
    otherSpotIndex: number,
    claimerX: number | null,
    claimerZ: number | null,
  ): number {
    const preferred = FARE_SPOTS.filter((s) => {
      if (s.index === otherSpotIndex) return false;
      if (claimerX !== null && claimerZ !== null) {
        return Math.hypot(s.x - claimerX, s.z - claimerZ) >= 65;
      }
      return true;
    });
    const fallback = FARE_SPOTS.filter((s) => s.index !== otherSpotIndex);
    const pool = preferred.length > 0 ? preferred : fallback;
    return pool[crypto.randomInt(pool.length)].index;
  }

  private pickSafeRespawnPoint(room: RoomRecord, respawningMemberId: string): RespawnPoint {
    const activeRivalPoses = room.members
      .filter((m) => m.id !== respawningMemberId && m.pose && !m.pose.respawning)
      .map((m) => m.pose!);

    if (activeRivalPoses.length === 0) {
      return MP_RESPAWN_POINTS[crypto.randomInt(MP_RESPAWN_POINTS.length)];
    }

    const safe: RespawnPoint[] = [];
    let bestPoint = MP_RESPAWN_POINTS[0];
    let bestMinDist = -1;

    for (const pt of MP_RESPAWN_POINTS) {
      let minDist = Infinity;
      for (const pose of activeRivalPoses) {
        const d = Math.hypot(pt.x - pose.x, pt.z - pose.z);
        if (d < minDist) minDist = d;
      }
      if (minDist >= 28) {
        safe.push(pt);
      }
      if (minDist > bestMinDist) {
        bestMinDist = minDist;
        bestPoint = pt;
      }
    }

    if (safe.length > 0) {
      return safe[crypto.randomInt(safe.length)];
    }
    return bestPoint;
  }

  private tickMatchState(room: RoomRecord): void {
    const match = room.matchState;
    if (room.phase !== 'playing' || !match) return;

    const now = Date.now();
    let dirty = false;

    for (const slot of match.pickups) {
      if (!slot.active && slot.respawnAt > 0 && now >= slot.respawnAt) {
        const other = match.pickups[slot.slotId === 0 ? 1 : 0];
        slot.spotIndex = this.pickReplacementPickupSpot(
          other.spotIndex,
          slot.claimerX,
          slot.claimerZ,
        );
        slot.active = true;
        slot.respawnAt = 0;
        slot.claimerX = null;
        slot.claimerZ = null;
        dirty = true;
      }
    }

    for (let i = match.crateRespawnQueue.length - 1; i >= 0; i--) {
      if (now >= match.crateRespawnQueue[i]) {
        match.crateRespawnQueue.splice(i, 1);
        const inactive = match.crates.filter((c) => !c.active);
        if (inactive.length > 0) {
          const picked = inactive[crypto.randomInt(inactive.length)];
          picked.itemId = rollMpItemId();
          picked.active = true;
          dirty = true;
        }
      }
    }

    let anyRespawning = false;
    for (const member of room.members) {
      if (member.race.respawningUntil > 0) {
        if (now >= member.race.respawningUntil) {
          member.race.respawningUntil = 0;
          member.race.lastDamageSource = null;
          member.race.lastDamageAt = 0;
          member.race.protectedUntil = now + MP_SPAWN_PROTECTION_MS;
          match.policeSim.clearPlayerOnRespawnOrLeave(member.id, now);
          const pt = this.pickSafeRespawnPoint(room, member.id);
          member.pose = {
            t: now,
            x: pt.x,
            y: 0,
            z: pt.z,
            yaw: pt.yaw,
            rollAngle: 0,
            pitchAngle: 0,
            speed: 0,
            steerVisual: 0,
            isDrifting: false,
            boostActive: false,
            invisible: false,
            respawning: false,
            protected: true,
            bellSeq: member.pose?.bellSeq ?? 0,
          };
          this.broadcast(room, {
            type: 'player_respawned',
            playerId: member.id,
            x: pt.x,
            z: pt.z,
            yaw: pt.yaw,
            protectionMs: MP_SPAWN_PROTECTION_MS,
          });
          dirty = true;
        } else {
          anyRespawning = true;
        }
      }
    }

    const anyBustedActive = room.members.some(
      (m) => match.policeSim.getPlayerBustedProgress(m.id) > 0,
    );
    const anyRoleModelWanted = room.members.some(
      (m) => match.policeSim.getPlayerRoleModelWantedSec(m.id) > 0,
    );
    const bustedTransitioned = anyBustedActive || match.lastAnyBustedActive;
    const roleModelTransitioned = anyRoleModelWanted !== match.lastAnyRoleModelWanted;
    match.lastAnyBustedActive = anyBustedActive;
    match.lastAnyRoleModelWanted = anyRoleModelWanted;
    const dispatchCountdownActive =
      now - match.startedAt < MP_POLICE_DISPATCH_DELAY_MS;
    if (
      dirty ||
      bustedTransitioned ||
      roleModelTransitioned ||
      ((anyRespawning || dispatchCountdownActive || anyRoleModelWanted) &&
        now - match.lastPeriodicSyncAt >= RACE_PERIODIC_SYNC_MS)
    ) {
      this.broadcastRaceState(room, now);
    } else if (now - match.lastPeriodicSyncAt >= RACE_PERIODIC_SYNC_MS * 2) {
      this.broadcastRaceState(room, now);
    }
  }

  private toRaceStateSnapshot(room: RoomRecord, now: number): RaceStateSnapshot {
    const match = room.matchState;
    const pickups: SharedPickupSlot[] = match
      ? match.pickups.map((p) => ({
          slotId: p.slotId,
          spotIndex: p.spotIndex,
          active: p.active,
        }))
      : [];
    const droppedPickups: DroppedPickupSlot[] = match
      ? match.droppedPickups.map((d) => ({
          droppedId: d.droppedId,
          x: d.x,
          z: d.z,
          dropoffSpotIndex: d.dropoffSpotIndex,
          expiresInMs: Math.max(0, d.expiresAt - now),
        }))
      : [];
    const pickupChannels: PickupChannelState[] = [];
    if (match) {
      for (const slot of match.pickups) {
        if (!slot.active) continue;
        const spot = FARE_SPOTS[slot.spotIndex];
        if (!spot) continue;
        const eligible = this.getEligiblePlayersAtPickup(room, spot.x, spot.z, now);
        if (eligible.length >= 2) {
          pickupChannels.push({
            targetKind: 'slot',
            targetId: slot.slotId,
            playerId: null,
            progress: 0,
            contested: true,
          });
        } else {
          const ch = match.pickupChannels.get(`slot:${slot.slotId}`);
          if (ch) {
            const durMs = this.getMemberChannelDurationMs(room, ch.playerId, now);
            pickupChannels.push({
              targetKind: 'slot',
              targetId: slot.slotId,
              playerId: ch.playerId,
              progress: Math.max(0, Math.min(1, (now - ch.startedAt) / durMs)),
              contested: false,
            });
          }
        }
      }
      for (const d of match.droppedPickups) {
        const eligible = this.getEligiblePlayersAtPickup(room, d.x, d.z, now);
        if (eligible.length >= 2) {
          pickupChannels.push({
            targetKind: 'dropped',
            targetId: d.droppedId,
            playerId: null,
            progress: 0,
            contested: true,
          });
        } else {
          const ch = match.pickupChannels.get(`dropped:${d.droppedId}`);
          if (ch) {
            const durMs = this.getMemberChannelDurationMs(room, ch.playerId, now);
            pickupChannels.push({
              targetKind: 'dropped',
              targetId: d.droppedId,
              playerId: ch.playerId,
              progress: Math.max(0, Math.min(1, (now - ch.startedAt) / durMs)),
              contested: false,
            });
          }
        }
      }
    }
    const crates: SharedCrateSlot[] = match
      ? match.crates.map((c) => ({
          crateId: c.crateId,
          x: c.x,
          z: c.z,
          itemId: c.itemId,
          active: c.active,
        }))
      : [];

    const heatLevel = match?.policeSim.heatLevel ?? 1;
    const policeDispatchMsLeft = match
      ? Math.max(0, MP_POLICE_DISPATCH_DELAY_MS - (now - match.startedAt))
      : 0;

    const players: PlayerRaceState[] = room.members
      .map((m) => ({
        id: m.id,
        name: m.state.name,
        colorId: m.state.colorId,
        faresDone: m.race.faresDone,
        score: m.race.score,
        hasPassenger: m.race.carriedFare !== null,
        respawning: m.race.respawningUntil > now,
        respawnMsLeft: Math.max(0, m.race.respawningUntil - now),
        bustedProgress: Math.round(match?.policeSim.getPlayerBustedProgress(m.id) ?? 0),
        deathsTowardPenalty: m.race.deathsTowardPenalty,
        roleModelWantedSec:
          Math.round((match?.policeSim.getPlayerRoleModelWantedSec(m.id) ?? 0) * 10) / 10,
        guardianShield:
          m.state.skillId === 'guardian'
            ? Math.round((match?.policeSim.getPlayerGuardianShield(m.id) ?? 0) * 10) / 10
            : undefined,
      }))
      .sort((a, b) => {
        if (b.faresDone !== a.faresDone) return b.faresDone - a.faresDone;
        if (b.score !== a.score) return b.score - a.score;
        return a.name.localeCompare(b.name);
      });

    return {
      serverTime: now,
      heatLevel,
      policeDispatchMsLeft,
      pickups,
      droppedPickups,
      pickupChannels,
      crates,
      players,
    };
  }

  private broadcastRaceState(room: RoomRecord, now: number): void {
    if (room.phase !== 'playing' || !room.matchState) return;
    room.matchState.lastPeriodicSyncAt = now;
    this.broadcast(room, {
      type: 'race_state',
      ...this.toRaceStateSnapshot(room, now),
    });
  }

  private endMatch(room: RoomRecord, winnerId: string, reason: MatchEndReason): void {
    const now = Date.now();
    const matchState = room.matchState;
    const startedAt = matchState?.startedAt ?? now;
    const departed = matchState?.departedStandings ?? [];
    const durationSec = Math.max(1, Math.round((now - startedAt) / 1000));
    const peakHeat = Math.max(matchState?.peakHeat ?? 1, matchState?.policeSim.heatLevel ?? 1);

    const analyticsPlayers: MatchPlayerAnalytics[] = [
      ...room.members.map((m) => ({
        playerId: m.id,
        skillId: m.state.skillId,
        won: m.id === winnerId,
        connectedAtEnd: true,
        faresDone: m.race.faresDone,
        score: m.race.score,
        deathsTotal: m.race.deathsTotal,
        deathsBySource: { ...m.race.deathsBySource },
      })),
      ...(matchState?.departedAnalytics ?? []),
    ];
    const winnerSkillId = analyticsPlayers.find((p) => p.playerId === winnerId)?.skillId ?? null;

    this.stopRoomTimers(room);

    const combined: Omit<MatchStanding, 'rank'>[] = [
      ...room.members.map((m) => ({
        id: m.id,
        name: m.state.name,
        colorId: m.state.colorId,
        faresDone: m.race.faresDone,
        score: m.race.score,
        connected: true,
      })),
      ...departed,
    ];

    combined.sort((a, b) => {
      if (a.connected !== b.connected) return a.connected ? -1 : 1;
      if (b.faresDone !== a.faresDone) return b.faresDone - a.faresDone;
      if (b.score !== a.score) return b.score - a.score;
      return a.name.localeCompare(b.name);
    });

    const standings: MatchStanding[] = combined.map((entry, idx) => ({
      ...entry,
      rank: idx + 1,
    }));

    room.matchState = null;
    room.phase = 'lobby';
    for (const member of room.members) {
      member.state.ready = false;
      member.race = createInitialMemberRace();
      member.pose = null;
    }

    this.analyticsLogger.recordMatch({
      roomCode: room.code,
      reason,
      fareTarget: room.fareTarget,
      durationSec,
      peakHeat,
      winnerId,
      winnerSkillId,
      players: analyticsPlayers,
    });

    this.broadcast(room, {
      type: 'match_ended',
      winnerId,
      reason,
      fareTarget: room.fareTarget,
      durationSec,
      standings,
      room: this.toSnapshot(room),
    });
  }

  private generateUniqueCode(): string {
    for (let attempt = 0; attempt < 200; attempt++) {
      let code = '';
      for (let i = 0; i < ROOM_CODE_LEN; i++) {
        code += ROOM_CODE_ALPHABET[crypto.randomInt(ROOM_CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    throw new Error('Exhausted room codes');
  }

  private generatePlayerId(): string {
    return `p_${crypto.randomBytes(5).toString('hex')}`;
  }

  private toSnapshot(room: RoomRecord): RoomSnapshot {
    return {
      code: room.code,
      hostId: room.hostId,
      phase: room.phase,
      fareTarget: room.fareTarget,
      players: room.members.map((m) => ({ ...m.state })),
    };
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  private sendError(ws: WebSocket, code: ServerErrorCode, message: string): void {
    this.send(ws, { type: 'error', code, message });
  }

  private broadcast(room: RoomRecord, msg: ServerMessage): void {
    const payload = JSON.stringify(msg);
    for (const member of room.members) {
      if (member.ws.readyState === member.ws.OPEN) {
        member.ws.send(payload);
      }
    }
  }

  private broadcastExcept(room: RoomRecord, excludedPlayerId: string, msg: ServerMessage): void {
    const payload = JSON.stringify(msg);
    for (const member of room.members) {
      if (member.id !== excludedPlayerId && member.ws.readyState === member.ws.OPEN) {
        member.ws.send(payload);
      }
    }
  }
}
