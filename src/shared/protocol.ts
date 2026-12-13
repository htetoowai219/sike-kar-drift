export type FareTarget = 3 | 5 | 7 | 10;
export type MpSkillId =
  | 'boom'
  | 'jump'
  | 'time_trace'
  | 'tar'
  | 'invisible'
  | 'road_blocker'
  | 'thingyan_splash'
  | 'police_disguise'
  | 'tar_bomb'
  | 'accelerate'
  | 'guardian'
  | 'godlike_drifter'
  | 'role_model'
  | 'brute'
  | 'flash'
  | 'street_smart'
  | 'adrenaline'
  | 'scavenger';
export type MpItemId = 'spikes' | 'barrel' | 'jammer' | 'rocket' | 'oil_slick' | 'toll_pass';
export type WreckReason = 'wrecked' | 'out_of_bounds' | 'busted';
export type MatchEndReason = 'target_reached' | 'opponents_left';

export const FARE_TARGET_OPTIONS: readonly FareTarget[] = [3, 5, 7, 10] as const;
export const DEFAULT_FARE_TARGET: FareTarget = 5;

export const MP_SKILL_IDS: readonly MpSkillId[] = [
  'boom',
  'jump',
  'time_trace',
  'tar',
  'invisible',
  'road_blocker',
  'thingyan_splash',
  'police_disguise',
  'tar_bomb',
  'accelerate',
  'guardian',
  'godlike_drifter',
  'role_model',
  'brute',
  'flash',
  'street_smart',
  'adrenaline',
  'scavenger',
] as const;

export const MP_ITEM_IDS: readonly MpItemId[] = [
  'spikes',
  'barrel',
  'jammer',
  'rocket',
  'oil_slick',
  'toll_pass',
] as const;

export const MP_ITEMS_MAX_AMMO: Record<MpItemId, number> = {
  spikes: 1,
  barrel: 1,
  jammer: 1,
  rocket: 1,
  oil_slick: 1,
  toll_pass: 1,
};

export const MAX_ROOM_PLAYERS = 4;
export const MIN_START_PLAYERS = 2;
export const MAX_NAME_LEN = 16;
export const ROOM_CODE_LEN = 4;
export const POSE_BROADCAST_HZ = 20;
export const POSE_BROADCAST_INTERVAL_MS = 1000 / POSE_BROADCAST_HZ;
export const PROTOCOL_WORLD_HALF_SIZE = 216;
export const MP_SHARED_PICKUP_COUNT = 2;
export const MP_PICKUP_RESPAWN_MS = 2000;
export const MP_CRATE_RESPAWN_MS = 18000;
export const MP_ACTIVE_CRATE_COUNT = 6;
export const MP_ITEM_WINDUP_MS = 1000;
export const MP_PICKUP_CHANNEL_MS = 2000;
export const MP_STREET_SMART_CHANNEL_MS = 1000;
export const MP_STREET_SMART_PICKUP_RADIUS = 7.5;
export const MP_SCAVENGER_CD_MS = 10000;
export const MP_TOLL_PASS_MS = 10000;
export const MP_SCAVENGER_TOLL_PASS_MS = 15000;
export const MP_OIL_SLICK_DURATION_SEC = 16;
export const MP_DROPPED_PASSENGER_TTL_MS = 30000;
export const MP_HIT_IFRAME_MS = 750;
export const MP_DEATHS_PER_FARE_PENALTY = 3;
export const MP_RESPAWN_COOLDOWN_MS = 3000;
export const MP_RESPAWN_MAX_SEC = 15;
export const MP_SPAWN_PROTECTION_MS = 2500;
export const MP_DROPOFF_BONUS_SCORE = 500;
export const MP_DRIFT_SCORE_REPORT_MAX = 1500;
export const MP_POLICE_DISPATCH_DELAY_MS = 15000;
export const MP_POLICE_CHASE_PERSIST_SEC = 10.0;
export const MP_POLICE_DETECT_RADIUS = 42;
export const MP_PVP_RAM_COOLDOWN_MS = 700;
export const MP_PVP_RAM_MIN_CLOSING_SPEED = 5.5;
export const MP_TAR_MAX_PUDDLES = 65;

export type MpSkillAction =
  | 'boom'
  | 'jump'
  | 'time_trace'
  | 'tar_start'
  | 'tar_drop'
  | 'tar_stop'
  | 'invisible'
  | 'road_blocker'
  | 'thingyan_splash'
  | 'police_disguise'
  | 'tar_bomb'
  | 'apex_drifter'
  | 'brute'
  | 'guardian_detonate';

export type HitSourceKind =
  | 'ram'
  | 'cop'
  | 'spikes'
  | 'barrel'
  | 'jammer'
  | 'boom'
  | 'guardian'
  | 'thingyan_splash'
  | 'oil_slick';

export type PoliceEventKind = 'dispatched' | 'heat_up' | 'cop_juked' | 'cop_wrecked';

export const MP_SKILL_ACTIONS: readonly MpSkillAction[] = [
  'boom',
  'jump',
  'time_trace',
  'tar_start',
  'tar_drop',
  'tar_stop',
  'invisible',
  'road_blocker',
  'thingyan_splash',
  'police_disguise',
  'tar_bomb',
  'apex_drifter',
  'brute',
  'guardian_detonate',
] as const;

export interface FareLandmark {
  index: number;
  name: string;
  x: number;
  z: number;
}

export const FARE_SPOTS: readonly FareLandmark[] = [
  { index: 0, name: 'Market Plaza', x: 96, z: -96 },
  { index: 1, name: 'Banyan Park', x: 120, z: -48 },
  { index: 2, name: 'Grand Tea Shop', x: -96, z: -48 },
  { index: 3, name: 'Heritage Monument', x: -144, z: 14 },
  { index: 4, name: 'Repair Garage', x: -96, z: 96 },
  { index: 5, name: 'Drift Arena', x: 96, z: 96 },
  { index: 6, name: 'South Avenue', x: 48, z: 144 },
  { index: 7, name: 'West Avenue', x: -144, z: -96 },
  { index: 8, name: 'East Avenue', x: 144, z: 0 },
] as const;

export const ITEM_CRATE_SPOTS: readonly (readonly [number, number])[] = [
  [-48, -96],
  [48, -96],
  [-48, 96],
  [48, 96],
  [-96, 0],
  [96, 0],
  [0, -48],
  [0, 48],
  [96, 96],
  [-144, 48],
  [144, -48],
] as const;

export interface RespawnPoint {
  x: number;
  z: number;
  yaw: number;
}

const RESPAWN_AVENUE_COORDS = [-96, -48, 0, 48, 96] as const;

export const MP_RESPAWN_POINTS: readonly RespawnPoint[] = (() => {
  const pts: RespawnPoint[] = [];
  for (const x of RESPAWN_AVENUE_COORDS) {
    for (const z of RESPAWN_AVENUE_COORDS) {
      if (x === 0 && z === 0) continue; // Golden Pagoda landmark sits at (0, 0)
      pts.push({ x, z, yaw: Math.atan2(x, z) });
    }
  }
  return pts;
})();

export interface SikeKarColorOption {
  id: string;
  label: string;
  frameHex: number;
  cssHex: string;
}

export const SIKE_KAR_COLORS: readonly SikeKarColorOption[] = [
  { id: 'jade', label: 'Jade', frameHex: 0x1e6b4a, cssHex: '#2a9d6f' },
  { id: 'crimson', label: 'Crimson', frameHex: 0xc9352b, cssHex: '#e0483e' },
  { id: 'cobalt', label: 'Cobalt', frameHex: 0x2563eb, cssHex: '#3b82f6' },
  { id: 'saffron', label: 'Saffron', frameHex: 0xd97706, cssHex: '#f59e0b' },
  { id: 'plum', label: 'Plum', frameHex: 0x7c3aed, cssHex: '#a855f7' },
  { id: 'teal', label: 'Teal', frameHex: 0x0d9488, cssHex: '#14b8a6' },
] as const;

export interface SpawnPoint {
  slotIndex: 0 | 1 | 2 | 3;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export const MP_SPAWN_POINTS: readonly SpawnPoint[] = [
  { slotIndex: 0, x: -7.5, y: 0, z: 38, yaw: 0 },
  { slotIndex: 1, x: -2.5, y: 0, z: 38, yaw: 0 },
  { slotIndex: 2, x: 2.5, y: 0, z: 38, yaw: 0 },
  { slotIndex: 3, x: 7.5, y: 0, z: 38, yaw: 0 },
] as const;

export interface LobbyPlayerState {
  id: string;
  name: string;
  colorId: string;
  skillId: MpSkillId;
  ready: boolean;
  slotIndex: 0 | 1 | 2 | 3;
}

export type RoomPhase = 'lobby' | 'playing';

export interface RoomSnapshot {
  code: string;
  hostId: string;
  phase: RoomPhase;
  fareTarget: FareTarget;
  players: LobbyPlayerState[];
}

export interface PlayerPoseSample {
  t: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  rollAngle: number;
  pitchAngle: number;
  speed: number;
  steerVisual: number;
  isDrifting: boolean;
  boostActive: boolean;
  invisible: boolean;
  respawning: boolean;
  protected: boolean;
  bruteActive?: boolean;
  policeDisguiseActive?: boolean;
  tollPassActive?: boolean;
  bellSeq: number;
}

export interface SharedPickupSlot {
  slotId: 0 | 1;
  spotIndex: number;
  active: boolean;
}

export interface DroppedPickupSlot {
  droppedId: number;
  x: number;
  z: number;
  dropoffSpotIndex: number;
  expiresInMs: number;
}

export interface PickupChannelState {
  targetKind: 'slot' | 'dropped';
  targetId: number;
  playerId: string | null;
  progress: number;
  contested: boolean;
}

export interface SharedCrateSlot {
  crateId: number;
  x: number;
  z: number;
  itemId: MpItemId;
  active: boolean;
}

export interface PlayerRaceState {
  id: string;
  name: string;
  colorId: string;
  faresDone: number;
  score: number;
  hasPassenger: boolean;
  respawning: boolean;
  respawnMsLeft: number;
  bustedProgress: number;
  deathsTowardPenalty: number;
  roleModelWantedSec?: number;
  guardianShield?: number;
}

export interface PoliceUnitSnapshot {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  stunned: boolean;
  isChasing: boolean;
  targetId: string | null;
}

export interface RaceStateSnapshot {
  serverTime: number;
  heatLevel: number;
  policeDispatchMsLeft: number;
  pickups: SharedPickupSlot[];
  droppedPickups: DroppedPickupSlot[];
  pickupChannels: PickupChannelState[];
  crates: SharedCrateSlot[];
  players: PlayerRaceState[];
}

export interface MatchStanding {
  id: string;
  name: string;
  colorId: string;
  faresDone: number;
  score: number;
  rank: number;
  connected: boolean;
}

export interface RemotePoseEntry extends PlayerPoseSample {
  id: string;
}

export type ServerErrorCode =
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'MATCH_IN_PROGRESS'
  | 'NOT_HOST'
  | 'NOT_READY'
  | 'BAD_REQUEST';

export type ClientMessage =
  | {
      type: 'create_room';
      name: string;
      colorId?: string;
      skillId?: MpSkillId;
    }
  | {
      type: 'join_room';
      code: string;
      name: string;
      colorId?: string;
      skillId?: MpSkillId;
    }
  | {
      type: 'update_member';
      name?: string;
      colorId?: string;
      skillId?: MpSkillId;
      ready?: boolean;
    }
  | {
      type: 'set_fare_target';
      fareTarget: FareTarget;
    }
  | {
      type: 'start_match';
    }
  | ({
      type: 'pose';
    } & PlayerPoseSample)
  | {
      type: 'claim_pickup';
      slotId: 0 | 1;
    }
  | {
      type: 'start_pickup_channel';
      kind: 'slot';
      slotId: 0 | 1;
    }
  | {
      type: 'start_pickup_channel';
      kind: 'dropped';
      droppedId: number;
    }
  | {
      type: 'complete_dropoff';
    }
  | {
      type: 'claim_crate';
      crateId: number;
    }
  | {
      type: 'scavenger_crate_break';
      crateIndex: number;
    }
  | {
      type: 'use_item';
      x: number;
      y: number;
      z: number;
      yaw: number;
    }
  | {
      type: 'player_wrecked';
      reason: WreckReason;
    }
  | {
      type: 'report_score';
      delta: number;
    }
  | {
      type: 'use_skill';
      action: MpSkillAction;
      x: number;
      y: number;
      z: number;
      yaw: number;
      durationMs?: number;
    }
  | {
      type: 'pvp_ram';
      targetId: string;
      closingSpeed: number;
      nx: number;
      nz: number;
    }
  | {
      type: 'leave_room';
    };

export type ServerMessage =
  | {
      type: 'room_joined';
      playerId: string;
      room: RoomSnapshot;
    }
  | {
      type: 'room_updated';
      room: RoomSnapshot;
    }
  | {
      type: 'match_started';
      room: RoomSnapshot;
      spawns: Record<string, SpawnPoint>;
      raceState: RaceStateSnapshot;
    }
  | {
      type: 'world_state';
      serverTime: number;
      poses: RemotePoseEntry[];
      cops: PoliceUnitSnapshot[];
    }
  | ({
      type: 'race_state';
    } & RaceStateSnapshot)
  | {
      type: 'fare_assigned';
      slotId: 0 | 1 | -1;
      pickupSpotIndex: number;
      dropoffSpotIndex: number;
      dropoffName: string;
      x: number;
      z: number;
      routeMeters: number;
    }
  | {
      type: 'fare_delivered';
      faresDone: number;
      faresRequired: number;
      bonusScore: number;
    }
  | {
      type: 'fare_penalty';
      playerId: string;
      faresDone: number;
      deathsReset: boolean;
    }
  | {
      type: 'crate_granted';
      crateId: number;
      itemId: MpItemId;
      ammo: number;
      maxAmmo: number;
    }
  | {
      type: 'item_inventory';
      itemId: MpItemId | null;
      ammo: number;
      maxAmmo: number;
    }
  | {
      type: 'item_arming';
      playerId: string;
      itemId: MpItemId;
      durationMs: number;
    }
  | {
      type: 'item_arm_cancelled';
      playerId: string;
    }
  | {
      type: 'item_used';
      playerId: string;
      itemId: MpItemId;
      x: number;
      y: number;
      z: number;
      yaw: number;
    }
  | {
      type: 'skill_state_sync';
      charges: number;
      maxCharges: number;
      cooldownMsLeft: number;
      maxCooldownMs: number;
    }
  | {
      type: 'skill_used';
      playerId: string;
      action: MpSkillAction;
      x: number;
      y: number;
      z: number;
      yaw: number;
      durationMs?: number;
    }
  | {
      type: 'tar_spawned';
      ownerId: string;
      x: number;
      z: number;
    }
  | {
      type: 'road_blocker_spawned';
      ownerId: string;
      x: number;
      z: number;
      spanAxis: 'x' | 'z';
      durationSec: number;
    }
  | {
      type: 'tar_bomb_spawned';
      ownerId: string;
      x: number;
      z: number;
      delaySec: number;
      radius: number;
      durationSec: number;
    }
  | {
      type: 'tar_cleared';
      x: number;
      z: number;
      yaw: number;
      reach: number;
      halfAngleRad: number;
    }
  | {
      type: 'oil_slick_spawned';
      ownerId: string;
      x: number;
      y?: number;
      z: number;
      radius: number;
      durationSec: number;
    }
  | {
      type: 'player_hit';
      targetId: string;
      attackerId: string | null;
      source: HitSourceKind;
      damage: number;
      impulseX: number;
      impulseZ: number;
      stunSec: number;
      slowSec: number;
      spinoutSec?: number;
      disableSkillSec?: number;
      label: string;
    }
  | {
      type: 'player_busted';
      playerId: string;
    }
  | {
      type: 'police_event';
      kind: PoliceEventKind;
      copId?: number;
      heatLevel: number;
      byPlayerId?: string;
      x?: number;
      z?: number;
    }
  | {
      type: 'player_respawned';
      playerId: string;
      x: number;
      z: number;
      yaw: number;
      protectionMs: number;
    }
  | {
      type: 'match_ended';
      winnerId: string;
      reason: MatchEndReason;
      fareTarget: FareTarget;
      durationSec: number;
      standings: MatchStanding[];
      room: RoomSnapshot;
    }
  | {
      type: 'player_left';
      playerId: string;
      reason: 'left' | 'disconnected';
    }
  | {
      type: 'host_changed';
      hostId: string;
    }
  | {
      type: 'error';
      code: ServerErrorCode;
      message: string;
    };

export function sanitizeDisplayName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Rider';
  const collapsed = raw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, MAX_NAME_LEN);
  return collapsed.length > 0 ? collapsed : 'Rider';
}

export function normalizeRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, ROOM_CODE_LEN);
}

export function getColorOption(colorId: string): SikeKarColorOption {
  return SIKE_KAR_COLORS.find((c) => c.id === colorId) ?? SIKE_KAR_COLORS[0];
}

export function isValidColorId(raw: unknown): raw is string {
  return typeof raw === 'string' && SIKE_KAR_COLORS.some((c) => c.id === raw);
}

export function isValidSkillId(raw: unknown): raw is MpSkillId {
  return typeof raw === 'string' && (MP_SKILL_IDS as readonly string[]).includes(raw);
}

export function isValidFareTarget(raw: unknown): raw is FareTarget {
  return typeof raw === 'number' && (FARE_TARGET_OPTIONS as readonly number[]).includes(raw);
}

export function isValidWreckReason(raw: unknown): raw is WreckReason {
  return raw === 'wrecked' || raw === 'out_of_bounds' || raw === 'busted';
}

export function isValidMpSkillAction(raw: unknown): raw is MpSkillAction {
  return typeof raw === 'string' && (MP_SKILL_ACTIONS as readonly string[]).includes(raw);
}

export function manhattanRouteMeters(
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  return Math.round(Math.abs(bx - ax) + Math.abs(bz - az));
}

/**
 * Picks a drop-off landmark index whose Manhattan road distance from `pickupIndex`
 * lies within 192m..336m (4..7 town blocks), falling back to 170m..340m if needed.
 */
export function pickConsistentDropoffIndex(
  pickupIndex: number,
  randomFn: () => number = Math.random,
): number {
  const pickup = FARE_SPOTS[pickupIndex] ?? FARE_SPOTS[0];
  const primary: number[] = [];
  const secondary: number[] = [];
  const fallback: number[] = [];

  for (const spot of FARE_SPOTS) {
    if (spot.index === pickup.index) continue;
    fallback.push(spot.index);
    const manhattan = Math.abs(spot.x - pickup.x) + Math.abs(spot.z - pickup.z);
    if (manhattan >= 192 && manhattan <= 336) {
      primary.push(spot.index);
    } else if (manhattan >= 170 && manhattan <= 340) {
      secondary.push(spot.index);
    }
  }

  const pool = primary.length > 0 ? primary : secondary.length > 0 ? secondary : fallback;
  return pool[Math.floor(randomFn() * pool.length) % pool.length];
}

export function rollMpItemId(randomFn: () => number = Math.random): MpItemId {
  const r = randomFn();
  if (r < 0.18) return 'spikes';
  if (r < 0.36) return 'barrel';
  if (r < 0.54) return 'jammer';
  if (r < 0.72) return 'oil_slick';
  if (r < 0.87) return 'toll_pass';
  return 'rocket';
}
