import * as THREE from 'three';

export type GameState =
  | 'landing'
  | 'setup'
  | 'mp_entry'
  | 'mp_lobby'
  | 'guide'
  | 'settings'
  | 'playing'
  | 'paused'
  | 'gameover';

export type SessionMode = 'solo' | 'multiplayer';

export interface RivalRadarMarker {
  id: string;
  x: number;
  z: number;
  yaw: number;
  colorCss: string;
  disguisedAsPolice?: boolean;
}

export interface RadarObjectiveMarker {
  x: number;
  z: number;
  isDropoff: boolean;
  isDropped?: boolean;
}

export interface RemoteNameplateData {
  id: string;
  name: string;
  colorCss: string;
  x: number;
  y: number;
  distance: number;
}

export type GameOverReason =
  | 'busted'
  | 'wrecked'
  | 'survived'
  | 'out_of_bounds'
  | 'quota_missed'
  | 'mp_match_over';

export type GameMode = 'infinite' | 'survival';
export type SurvivalDurationSec = 60 | 180 | 300; // 1m (default), 3m, 5m
export type SoloDifficulty = 'easy' | 'normal' | 'hard';
export type ApexDriftTier = 2 | 3 | 4;

export function livesForSoloDifficulty(diff: SoloDifficulty): number {
  switch (diff) {
    case 'easy':
      return 3;
    case 'normal':
      return 2;
    case 'hard':
      return 1;
  }
}
export type SkillId =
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
export type SkillKind = 'active' | 'passive';
export type SkillHighlight = 'none' | 'rammed_boost' | 'rammed_penalty' | 'active_toggle';

export type ItemId = 'spikes' | 'barrel' | 'jammer' | 'rocket' | 'oil_slick' | 'toll_pass';

export type PlatformMode = 'pc' | 'mobile';
export type MobileControlScheme = 'joystick' | 'buttons';

export function requiredFaresForDuration(sec: SurvivalDurationSec): number {
  switch (sec) {
    case 60:
      return 1;
    case 180:
      return 3;
    case 300:
      return 5;
  }
}

export interface SkillMeta {
  id: SkillId;
  name: string;
  kind: SkillKind;
  maxCharges?: number;
  mpOnly?: boolean;
  passiveSubtitle?: string;
  icon: string;
  cooldownLabel: string;
  shortDesc: string;
  detailDesc: string;
}

export const SKILLS_CATALOG: Record<SkillId, SkillMeta> = {
  boom: {
    id: 'boom',
    name: 'Boom!',
    kind: 'active',
    maxCharges: 2,
    icon: '/assets/skills/boom.webp',
    cooldownLabel: '18s / chg · ×2',
    shortDesc: 'Speed burst + blast away ramming cops (up to 2 charges).',
    detailDesc:
      'Holds up to 2 charges (starts match with 1). Triggers a 2s speed burst; any police car crowding within 6.8m is violently blasted away and stunned.',
  },
  jump: {
    id: 'jump',
    name: 'Jump!',
    kind: 'active',
    maxCharges: 2,
    icon: '/assets/skills/jump.webp',
    cooldownLabel: '9s / chg · ×2',
    shortDesc: 'Leap over obstacles, gates, tar & cops (up to 2 charges).',
    detailDesc:
      'Holds up to 2 charges (starts match with 1; grounded jumps only, no mid-air double-jump). Launches airborne over cops, closed toll gates, crates, and tar. Escaping while rammed adds +9s cooldown.',
  },
  time_trace: {
    id: 'time_trace',
    name: 'Time Trace',
    kind: 'active',
    icon: '/assets/skills/time-trace.webp',
    cooldownLabel: '15s CD',
    shortDesc: 'Rewind 3s back in position & speed (never lowers HP).',
    detailDesc:
      'Snaps back to your exact location and velocity from 3 seconds ago, keeping the higher of your current or past HP while clearing the Busted meter.',
  },
  tar: {
    id: 'tar',
    name: 'Tar Spill',
    kind: 'active',
    icon: '/assets/skills/tar.webp',
    cooldownLabel: '3.5–18s (Toggle)',
    shortDesc: 'Spill slowing tar up to 10s (gradually slows you to 0.70×).',
    detailDesc:
      'Press to spill sticky tar behind you; press again early to shorten cooldown. Slows ANY vehicle on tar by 20%–80%, and gradually slows the caster down to 0.70× while spilling.',
  },
  invisible: {
    id: 'invisible',
    name: 'Invisible',
    kind: 'active',
    icon: '/assets/skills/invisible.webp',
    cooldownLabel: '20s CD',
    shortDesc: 'Vanish 5.5s so police lose lock.',
    detailDesc:
      'Turns your Sike-Kar translucent for 5.5s. Police immediately lose sight and wander randomly until you reappear.',
  },
  road_blocker: {
    id: 'road_blocker',
    name: 'Road Blocker',
    kind: 'active',
    maxCharges: 3,
    icon: '/assets/skills/road-blocker.webp',
    cooldownLabel: '25s / chg · ×3',
    shortDesc: 'Open live map to drop a 5s jump-proof barrier (up to 3 charges).',
    detailDesc:
      'Holds up to 3 charges (starts match with 1). Opens the live town map in Target Mode; confirm any avenue lane to drop a tall 5s barricade that blocks cars and cops and cannot be jumped over. Canceling spends 0 charges.',
  },
  thingyan_splash: {
    id: 'thingyan_splash',
    name: 'Thingyan Splash',
    kind: 'active',
    icon: '/assets/skills/thingyan-splash.webp',
    cooldownLabel: '14s CD',
    shortDesc: '14m water cone clears tar, shoves/slows rivals (0 DMG) & blinds cops 3.5s.',
    detailDesc:
      'Blasts a 14m forward cone (±38°) of Thingyan water: clears all tar puddles & Tar-Bomb zones inside the cone, knocks back (14 m/s) and slows MP rivals (0.55× for 3.0s) with 0 damage, and blinds cops in the cone for 3.5s so they lose lock and wander.',
  },
  police_disguise: {
    id: 'police_disguise',
    name: 'Police Disguise',
    kind: 'active',
    mpOnly: true,
    icon: '/assets/skills/police-disguise.webp',
    cooldownLabel: '24s CD · MP Only',
    shortDesc: '5s police car disguise: hides nameplate, shows as cop on radar & 1.5× ram.',
    detailDesc:
      'MP-only infiltration: puffs into a police cruiser for 5.0s. Hides your nameplate from rivals, disguises you as a police dot on rival minimaps/full maps, makes all cops ignore you, and grants 1.5× PvP ram damage (including vs. Role Models). Stays disguised on rival hits; only EMP cancels it.',
  },
  tar_bomb: {
    id: 'tar_bomb',
    name: 'Tar-Bomb',
    kind: 'active',
    icon: '/assets/skills/tar-bomb.webp',
    cooldownLabel: '18s CD',
    shortDesc: 'Open live map to drop a 10m slowing tar bomb after a 1.2s warning.',
    detailDesc:
      'Opens the live town map in Target Mode (canceling spends 0 CD). Confirm any spot to drop a 1.2s pulsing warning ring that detonates into a 10m radius tar zone (10s lifetime), slowing all vehicles inside. Cleared by Thingyan Splash.',
  },
  accelerate: {
    id: 'accelerate',
    name: 'Accelerate',
    kind: 'passive',
    passiveSubtitle: 'Nitro Grip',
    icon: '/assets/skills/accelerate.webp',
    cooldownLabel: 'Passive · No Drift',
    shortDesc: 'Disables Drift. Hold Accel for 1.5× speed, crisp grip & clean-run combos.',
    detailDesc:
      'Pure speedrunner passive: disables drifting completely. Hold Accel (Space/Right-Click or mobile ACCEL) for 1.5× speed with sharper cornering and reduced sidecar pull (10s drain, 2.5s idle, 10s recharge; fares refill). Clean high-speed runs build combo callouts; wall hits or damage reset the streak. EMP suppresses for 3s.',
  },
  guardian: {
    id: 'guardian',
    name: 'The Guardian',
    kind: 'active',
    icon: '/assets/skills/guardian.webp',
    cooldownLabel: 'Shield · >10 Detonate',
    shortDesc: '5s undamaged builds +2 shield/s (max 25). Cast >10 to blast nearby foes.',
    detailDesc:
      'Active/Passive hybrid: after 5.0s undamaged, regenerates +2 Shield/sec up to 25 max (absorbs damage before HP). Press Skill above 10 Shield to spend all Shield in an 8.5m AoE blast dealing damage equal to Shield spent (11–25), with stronger knockback & longer cop stun at full 25. EMP pauses regen, bypasses Shield, and blocks detonate for 3s.',
  },
  godlike_drifter: {
    id: 'godlike_drifter',
    name: 'God-Like Drifter',
    kind: 'passive',
    maxCharges: 2,
    passiveSubtitle: 'Apex Drifter',
    icon: '/assets/skills/godlike-drifter.webp',
    cooldownLabel: 'Passive · ×2 · 5/14/20s CD',
    shortDesc:
      '2 charges — Super Slide (3s speed+ram), Monster (5s) & God-Like (8s) add immunity.',
    detailDesc:
      'Holds 2 charges (recharges sequentially). Super Slide (3s / 5s CD) grants 1.35× speed & 1.5× PvP ram (no immunity). Monster Drift (5s / 14s CD) and God-Like Sike-Kar (8s / 20s CD) also grant full damage immunity. Suppressed for 3s by EMP.',
  },
  role_model: {
    id: 'role_model',
    name: 'The Role Model',
    kind: 'passive',
    mpOnly: true,
    passiveSubtitle: 'Model Citizen',
    icon: '/assets/skills/role-model.webp',
    cooldownLabel: 'Passive · MP Only',
    shortDesc: 'Cops ignore you unless hitting cops or using items/skills on rivals nearby.',
    detailDesc:
      'Police ignore you unless you bump/damage a cop, hit a rival with an item or skill, or wreck a rival within 42m of police (PvP ramming excluded), flagging WANTED for 10s. EMP strips immunity for 3s.',
  },
  brute: {
    id: 'brute',
    name: 'The Brute',
    kind: 'active',
    icon: '/assets/skills/brute.webp',
    cooldownLabel: '6s Active · 18s CD',
    shortDesc: 'Enlarge 1.45× for 6s: 70% DR, 80% knockback resist & 2.25× ram (0.75× speed).',
    detailDesc:
      'Active Juggernaut (standard 100 HP & full Tea heal): grows 1.45× larger for 6s with a bigger hitbox, 0.75× speed, 70% damage reduction, 80% knockback/cop-shove resistance, 2.25× PvP ram damage, and bonus Solo cop-ram damage. EMP cancels immediately and locks recast for 3s.',
  },
  flash: {
    id: 'flash',
    name: 'The Flash',
    kind: 'passive',
    passiveSubtitle: 'Blitz Pedal',
    icon: '/assets/skills/flash.webp',
    cooldownLabel: 'Passive · Blitz Pedal',
    shortDesc: '1.25× speed, spike immunity & 50% tar resist; 1.5× DMG taken.',
    detailDesc:
      '1.25× top speed, complete immunity to rival Road Spikes, and 50% reduced tar slowdown—at the cost of 1.5× damage taken from all sources. EMP removes speed, spike, and tar perks for 3s.',
  },
  street_smart: {
    id: 'street_smart',
    name: 'Street Smart',
    kind: 'passive',
    passiveSubtitle: 'Urban Router',
    icon: '/assets/skills/street-smart.webp',
    cooldownLabel: 'Passive · ×2 Solo / Fast MP',
    shortDesc: 'Solo: carry 2 passengers at once. MP: 1.0s pickup channel & 7.5m range.',
    detailDesc:
      'In Solo, carry up to 2 simultaneous passengers with independent live drop-offs (overhead arrow tracks the nearest drop-off). In Multiplayer, halves pickup channel time to 1.0s and widens interact/contest radius to 7.5m. EMP suppresses MP perks for 3s.',
  },
  adrenaline: {
    id: 'adrenaline',
    name: 'Adrenaline',
    kind: 'passive',
    passiveSubtitle: 'Surge Engine',
    icon: '/assets/skills/adrenaline.webp',
    cooldownLabel: 'Passive · Low-HP Speed',
    shortDesc: 'Low-HP speed surge: ≤70% +5%, ≤50% +10%, ≤30% +20%, ≤10% +50%.',
    detailDesc:
      'Boosts top speed as HP drops: +5% at ≤70% HP, +10% at ≤50% HP, +20% at ≤30% HP, and +50% at ≤10% HP. Suppressed for 3s by EMP.',
  },
  scavenger: {
    id: 'scavenger',
    name: 'Scavenger',
    kind: 'passive',
    passiveSubtitle: 'Crate Raider',
    icon: '/assets/skills/scavenger.webp',
    cooldownLabel: 'Passive · Crate Loot',
    shortDesc: 'Wooden crates grant a road item (10s CD, empty slot only); ±20% item DMG.',
    detailDesc:
      'Smashing a breakable wooden crate grants a random road item (10s internal CD) ONLY when your item slot is empty. Also grants +20% item damage dealt, −20% item damage taken, 4.0m Oil Slick radius, and 15s Toll Pass duration. EMP suppresses for 3s.',
  },
};

export function isPassiveSkill(id: SkillId): boolean {
  return SKILLS_CATALOG[id]?.kind === 'passive';
}

export function isMpOnlySkill(id: SkillId): boolean {
  return Boolean(SKILLS_CATALOG[id]?.mpOnly);
}

export interface ItemMeta {
  id: ItemId;
  name: string;
  icon: string;
  maxAmmo: number;
  shortDesc: string;
}

export const ITEMS_CATALOG: Record<ItemId, ItemMeta> = {
  spikes: {
    id: 'spikes',
    name: 'Road Spikes',
    icon: '/assets/items/spikes.webp',
    maxAmmo: 1,
    shortDesc: '1s windup · Drop spike strip — instant puncture wreck on police.',
  },
  barrel: {
    id: 'barrel',
    name: 'Rolling Barrel',
    icon: '/assets/items/barrel.webp',
    maxAmmo: 1,
    shortDesc: '1s windup · Roll drum backward — 60 DMG & stun on hit.',
  },
  jammer: {
    id: 'jammer',
    name: 'Signal Jammer',
    icon: '/assets/items/jammer.webp',
    maxAmmo: 1,
    shortDesc: '1s windup · 24m EMP pulse — stuns cops (35 DMG, 4.5s) & disables rival spells (3s).',
  },
  rocket: {
    id: 'rocket',
    name: 'Rocket Booster',
    icon: '/assets/items/rocket.webp',
    maxAmmo: 1,
    shortDesc: '1s windup · 1.5× speed for 5s — cannot brake or stop, steer to survive!',
  },
  oil_slick: {
    id: 'oil_slick',
    name: 'Oil Slick',
    icon: '/assets/items/oil-slick.webp',
    maxAmmo: 1,
    shortDesc: '1s windup · Drop 16s slick puddle — 1.0s rival spinout (1.5s vs cops).',
  },
  toll_pass: {
    id: 'toll_pass',
    name: 'Toll Pass',
    icon: '/assets/items/toll-pass.webp',
    maxAmmo: 1,
    shortDesc: '1s windup · 10s VIP pass (15s Scavenger) — auto-lifts toll gates within 24m.',
  },
};

export interface SkillHudState {
  skillId: SkillId;
  kind: SkillKind;
  icon: string;
  name: string;
  charges: number;
  maxCharges: number;
  cooldownRemaining: number;
  maxCooldown: number;
  activeRemaining: number;
  maxActive: number;
  disabledRemaining: number;
  highlight: SkillHighlight;
  badgeText: string;
  gasLevel: number;
  gasIdleRemaining: number;
  isAccelerating: boolean;
  targetingActive: boolean;
  isPassive: boolean;
  passiveStatusText: string;
  passiveAlert?: boolean;
  shield: number;
  maxShield: number;
  guardianDetonateReady?: boolean;
}

export interface ItemHudState {
  itemId: ItemId | null;
  icon: string;
  name: string;
  ammo: number;
  maxAmmo: number;
  armingRemaining: number;
  armingMax: number;
  tollPassRemaining: number;
  tollPassMax: number;
}

export interface FareHudState {
  hasPassenger: boolean;
  passengersAboard: number;
  maxPassengers: number;
  pickupProgress: number; // 0..1
  channelProgress: number; // 0..1
  channelContested: boolean;
  destinationName: string;
  faresDone: number;
  faresRequired: number;
  canInteract: boolean;
  interactAction: 'none' | 'pickup' | 'dropoff';
}

export interface FloatingTextEvent {
  worldPos: THREE.Vector3;
  text: string;
  kind: 'damage' | 'heal' | 'hit_cop' | 'score';
}

export interface GameSettings {
  muted: boolean;
  reduceShake: boolean;
  showFps: boolean;
  platformMode: PlatformMode;
  mobileControlScheme: MobileControlScheme;
  selectedMode: GameMode;
  survivalDuration: SurvivalDurationSec;
  soloDifficulty: SoloDifficulty;
  selectedSkill: SkillId;
}

export interface AABB {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
  kind?: 'building' | 'pagoda' | 'boundary';
}

export interface RoadNode {
  id: number;
  x: number;
  z: number;
  neighbors: number[];
}

export interface PopupMessage {
  text: string;
  tone: 'gold' | 'danger' | 'heal';
}

export interface GameEvents {
  stateChanged: { state: GameState; reason?: GameOverReason };
  scoreChanged: { score: number; delta: number };
  heatChanged: { heat: number };
  healthChanged: {
    health: number;
    maxHealth: number;
    shield?: number;
    maxShield?: number;
    shieldJammed?: boolean;
  };
  bustedChanged: { progress: number };
  driftChanged: { isDrifting: boolean; charge: number; tier: 0 | 1 | 2; boostActive: boolean };
  driftCallout: {
    phase: 'live' | 'rank_up' | 'cash_in' | 'clear';
    points: number;
    combo: number;
    comboTimeFrac: number;
    rankLabel: string;
    tier: 0 | 1 | 2 | 3 | 4;
  };
  skillChanged: SkillHudState;
  itemChanged: ItemHudState;
  fareChanged: FareHudState;
  floatingText: FloatingTextEvent;
  extractionChanged: { active: boolean; distMeters: number; quotaMet: boolean; faresLeft: number };
  graceChanged: { waitingForInput: boolean; graceSeconds: number };
  perimeterWarning: { active: boolean; secondsLeft: number };
  repairProgress: { active: boolean; progress: number };
  teaHotChanged: { active: boolean; remaining: number; maxDuration: number; ratePerSec: number };
  popup: PopupMessage;
  settingsChanged: GameSettings;
}

export class EventBus {
  private listeners = new Map<keyof GameEvents, Set<(payload: never) => void>>();

  on<K extends keyof GameEvents>(event: K, fn: (payload: GameEvents[K]) => void): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(fn as (payload: never) => void);
    return () => {
      set?.delete(fn as (payload: never) => void);
    };
  }

  emit<K extends keyof GameEvents>(event: K, payload: GameEvents[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      (fn as (p: GameEvents[K]) => void)(payload);
    }
  }
}

export interface InputState {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (right) .. +1 (left)
  drift: boolean;
  lookBack: boolean;
  bellPressed: boolean;
  skillPressed: boolean;
  accelHeld: boolean;
  itemPressed: boolean;
  interactPressed: boolean;
}

export const WORLD_HALF_SIZE = 216;
export const SIKE_KAR_RADIUS = 1.12;
export const POLICE_RADIUS = 1.68;

export function forwardFromYaw(yaw: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(-Math.sin(yaw), 0, -Math.cos(yaw));
}

export function rightFromYaw(yaw: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(Math.cos(yaw), 0, -Math.sin(yaw));
}

export function normalizeAngle(a: number): number {
  let angle = a;
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}
