import * as THREE from 'three';
import {
  ApexDriftTier,
  EventBus,
  InputState,
  SIKE_KAR_RADIUS,
  SkillId,
  WORLD_HALF_SIZE,
  forwardFromYaw,
  normalizeAngle,
  rightFromYaw,
} from '../types';
import { SikeKarMesh } from '../entities/SikeKarMesh';
import type { RivalColliderInfo } from '../entities/RemotePlayerManager';
import { TownWorld } from '../world/TownWorld';
import { SoundEngine } from '../audio/SoundEngine';

export interface SikeKarUpdateCallbacks {
  onImpact?: (strength: number, pos: THREE.Vector3) => void;
  onDriftSpark?: (pos: THREE.Vector3, superTier: boolean) => void;
  onBoostBurst?: (pos: THREE.Vector3, superTier: boolean) => void;
  onPropKnocked?: (pos: THREE.Vector3) => void;
  onSkidPoint?: (wheelPositions: THREE.Vector3[], intensity: number) => void;
  onCrateShatter?: (pos: THREE.Vector3, crateIndex: number) => void;
  onOilSlickTriggered?: (pos: THREE.Vector3) => void;
  onLaphetYayCollected?: () => void;
  onJumpLand?: (pos: THREE.Vector3) => void;
  onBigDrift?: (tier: 0 | 1 | 2 | 3 | 4) => void;
  onApexDriftExit?: (tier: ApexDriftTier) => void;
}

export class SikeKarController {
  readonly position = new THREE.Vector3(0, 0, 38);
  readonly velocity = new THREE.Vector3();

  yaw = 0;
  moveYaw = 0;
  speed = 0;

  verticalVel = 0;
  isAirborne = false;
  hasPassenger = false;

  tarExposure = 0;
  crateSlowTimer = 0;
  sabotageSlowTimer = 0;
  sabotageSlowFactor = 1.0;
  spinoutTimer = 0;
  spinoutDir = 1;
  private oilSlickCooldownTimer = 0;
  policeDisguiseActive = false;
  tollPassActive = false;
  timeSincePoliceHit = 99;
  private readonly rivalRamCooldowns = new Map<string, number>();

  // Repair Shop & Edge Curfew
  repairDwellTimer = 0;
  repairCooldown = 0;
  edgeLoiterTimer = 0;
  private perimeterWarnShown = false;

  // Suspension visual state
  rollAngle = 0.02;
  private rollVel = 0;
  pitchAngle = 0;
  private pitchVel = 0;
  lateralG = 0;

  // Drift & Boost state
  isDrifting = false;
  driftDir = 0;
  driftCharge = 0;
  driftScoreAccum = 0;
  bestDriftScore = 0;
  driftCombo = 0;
  driftComboTimer = 0;
  boostTimer = 0;
  boostPower = 0;
  rocketTimer = 0;
  accelerateActive = false;
  invulnTimer = 0;
  spawnProtectTimer = 0;
  wreckedLocked = false;

  health = 100;
  maxHealth = 100;
  lastDamageSource: 'cop' | 'crash' = 'crash';

  // Laphet Yay (Tea) HoT state
  teaHotTimer = 0;
  teaHotMaxDuration = 5.0;
  teaHotRate = 10;
  private teaHotEmitAccum = 0;

  // Passive & active ability state
  passiveSkill: SkillId = 'boom';
  passiveSuppressed = false;
  mpAuthoritative = false;
  bruteActive = false;
  apexDrifterActive = false;
  apexDrifterImmune = false;
  tarCastSlowFactor = 1.0;
  guardianShield = 0;
  readonly guardianMaxShield = 25;
  guardianUndamagedTimer = 0;

  // Accelerate clean-run combo state
  private cleanRunActive = false;
  private cleanRunScoreAccum = 0;
  private cleanRunRankTier: 0 | 1 | 2 | 3 | 4 = 0;

  readonly baseMaxSpeed = 23.5;
  readonly boostExtraSpeed = 9.5;
  readonly accelForce = 18.5;
  readonly reverseSpeed = -8.0;

  private readonly tmpFwd = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly knockbackVel = new THREE.Vector3();
  private readonly tmpWheelPositions = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  ];
  private prevTier: 0 | 1 | 2 = 0;
  private driftRankTier: 0 | 1 | 2 | 3 | 4 = 0;
  private calloutThrottle = 0;
  private skidSpawnAccum = 0;

  constructor(
    readonly mesh: SikeKarMesh,
    private readonly bus: EventBus,
    private readonly sound: SoundEngine,
  ) {
    this.reset();
  }

  reset(): void {
    this.resetAt(0, 38, 0);
  }

  respawnAt(x: number, z: number, yaw = 0): void {
    const savedBestDrift = this.bestDriftScore;
    this.resetAt(x, z, yaw);
    this.bestDriftScore = savedBestDrift;
  }

  resetAt(x: number, z: number, yaw = 0): void {
    this.position.set(x, 0, z);
    this.velocity.set(0, 0, 0);
    this.knockbackVel.set(0, 0, 0);
    this.yaw = yaw;
    this.moveYaw = yaw;
    this.speed = 0;
    this.verticalVel = 0;
    this.isAirborne = false;
    this.hasPassenger = false;
    this.tarExposure = 0;
    this.crateSlowTimer = 0;
    this.sabotageSlowTimer = 0;
    this.sabotageSlowFactor = 1.0;
    this.spinoutTimer = 0;
    this.spinoutDir = 1;
    this.oilSlickCooldownTimer = 0;
    this.policeDisguiseActive = false;
    this.tollPassActive = false;
    this.rivalRamCooldowns.clear();
    this.timeSincePoliceHit = 99;
    this.repairDwellTimer = 0;
    this.repairCooldown = 0;
    this.edgeLoiterTimer = 0;
    this.perimeterWarnShown = false;
    this.rollAngle = 0.02;
    this.rollVel = 0;
    this.pitchAngle = 0;
    this.pitchVel = 0;
    this.lateralG = 0;
    this.isDrifting = false;
    this.driftDir = 0;
    this.driftCharge = 0;
    this.driftScoreAccum = 0;
    this.bestDriftScore = 0;
    this.driftCombo = 0;
    this.driftComboTimer = 0;
    this.driftRankTier = 0;
    this.calloutThrottle = 0;
    this.boostTimer = 0;
    this.boostPower = 0;
    this.rocketTimer = 0;
    this.accelerateActive = false;
    this.invulnTimer = 0;
    this.spawnProtectTimer = 0;
    this.wreckedLocked = false;
    this.passiveSuppressed = false;
    this.bruteActive = false;
    this.apexDrifterActive = false;
    this.apexDrifterImmune = false;
    this.tarCastSlowFactor = 1.0;
    this.guardianShield = 0;
    this.guardianUndamagedTimer = 0;
    this.cleanRunActive = false;
    this.cleanRunScoreAccum = 0;
    this.cleanRunRankTier = 0;
    this.teaHotTimer = 0;
    this.teaHotEmitAccum = 0;
    this.health = this.maxHealth;
    this.lastDamageSource = 'crash';
    this.prevTier = 0;
    this.mesh.setHasPassenger(false);
    this.mesh.setStealthVisual(false);
    this.mesh.setPoliceDisguise(false);
    this.mesh.setTollPassVisual(false);
    this.mesh.setRespawnState(false, false);
    this.mesh.setScaleTarget(1.0);
    this.syncTransform();
    this.emitHealthChanged();
    this.bus.emit('teaHotChanged', {
      active: false,
      remaining: 0,
      maxDuration: this.teaHotMaxDuration,
      ratePerSec: this.teaHotRate,
    });
    this.bus.emit('driftChanged', { isDrifting: false, charge: 0, tier: 0, boostActive: false });
    this.bus.emit('driftCallout', {
      phase: 'clear',
      points: 0,
      combo: 0,
      comboTimeFrac: 0,
      rankLabel: '',
      tier: 0,
    });
    this.bus.emit('perimeterWarning', { active: false, secondsLeft: 5 });
    this.bus.emit('repairProgress', { active: false, progress: 0 });
  }

  private rankForDriftScore(pts: number): { tier: 0 | 1 | 2 | 3 | 4; label: string } {
    if (pts >= 520) return { tier: 4, label: 'GODLIKE SIKE-KAR!!' };
    if (pts >= 320) return { tier: 3, label: 'MONSTER DRIFT!' };
    if (pts >= 180) return { tier: 2, label: 'SUPER SLIDE!' };
    if (pts >= 80) return { tier: 1, label: 'NICE DRIFT!' };
    return { tier: 0, label: '' };
  }

  private rankForCleanRunScore(pts: number): { tier: 0 | 1 | 2 | 3 | 4; label: string } {
    if (pts >= 520) return { tier: 4, label: 'LIGHTNING STREAK!!' };
    if (pts >= 320) return { tier: 3, label: 'APEX RUNNER!' };
    if (pts >= 180) return { tier: 2, label: 'TURBO WEAVE!' };
    if (pts >= 80) return { tier: 1, label: 'CLEAN LINE!' };
    return { tier: 0, label: '' };
  }

  private clearCleanRunCombo(): void {
    if (
      this.cleanRunActive ||
      this.cleanRunScoreAccum > 0 ||
      this.driftCombo > 0 ||
      this.driftComboTimer > 0
    ) {
      this.cleanRunActive = false;
      this.cleanRunScoreAccum = 0;
      this.cleanRunRankTier = 0;
      this.driftCombo = 0;
      this.driftComboTimer = 0;
      this.calloutThrottle = 0;
      this.bus.emit('driftCallout', {
        phase: 'clear',
        points: 0,
        combo: 0,
        comboTimeFrac: 0,
        rankLabel: '',
        tier: 0,
      });
    }
  }

  getCollisionRadius(): number {
    return SIKE_KAR_RADIUS * (this.bruteActive ? 1.45 : 1.0);
  }

  setHasPassenger(val: boolean): void {
    this.hasPassenger = val;
    this.mesh.setHasPassenger(val);
  }

  setWreckedLocked(locked: boolean): void {
    this.wreckedLocked = locked;
    if (locked) {
      this.velocity.set(0, 0, 0);
      this.speed = 0;
      this.verticalVel = 0;
      this.isAirborne = false;
      this.isDrifting = false;
      this.driftDir = 0;
      this.driftCharge = 0;
      this.boostTimer = 0;
      this.boostPower = 0;
      this.rocketTimer = 0;
      this.accelerateActive = false;
      this.bruteActive = false;
      this.policeDisguiseActive = false;
      this.tollPassActive = false;
      this.spinoutTimer = 0;
      this.apexDrifterActive = false;
      this.apexDrifterImmune = false;
      this.tarCastSlowFactor = 1.0;
      this.passiveSuppressed = false;
      this.guardianShield = 0;
      this.guardianUndamagedTimer = 0;
      this.cleanRunActive = false;
      this.cleanRunScoreAccum = 0;
      this.cleanRunRankTier = 0;
      this.cancelTeaHot(false);
      this.edgeLoiterTimer = 0;
      this.perimeterWarnShown = false;
      this.hasPassenger = false;
      this.mesh.setHasPassenger(false);
      this.mesh.setPoliceDisguise(false);
      this.mesh.setTollPassVisual(false);
      this.mesh.setRespawnState(true, false);
      this.mesh.setScaleTarget(1.0);
      this.emitHealthChanged();
      this.bus.emit('perimeterWarning', { active: false, secondsLeft: 5 });
      this.bus.emit('driftChanged', { isDrifting: false, charge: 0, tier: 0, boostActive: false });
      this.bus.emit('driftCallout', {
        phase: 'clear',
        points: 0,
        combo: 0,
        comboTimeFrac: 0,
        rankLabel: '',
        tier: 0,
      });
    } else {
      this.mesh.setRespawnState(false, this.spawnProtectTimer > 0);
    }
  }

  grantSpawnProtection(seconds: number): void {
    this.invulnTimer = Math.max(this.invulnTimer, seconds);
    this.spawnProtectTimer = Math.max(this.spawnProtectTimer, seconds);
    this.mesh.setRespawnState(this.wreckedLocked, this.spawnProtectTimer > 0);
  }

  launchJump(upVel: number, minForwardSpeed = 10): void {
    if (!this.isAirborne) {
      this.verticalVel = upVel;
      this.isAirborne = true;
      if (this.speed >= 0) {
        this.speed = Math.max(this.speed, minForwardSpeed);
      }
    }
  }

  /** Activates Rocket Booster: 1.5x max speed and forced forward throttle (no brakes/stopping). */
  activateRocket(duration = 5.0): void {
    this.rocketTimer = Math.max(this.rocketTimer, duration);
  }

  setAccelerateActive(active: boolean): void {
    this.accelerateActive = !this.wreckedLocked && active;
  }

  configurePassive(skillId: SkillId): void {
    this.passiveSkill = skillId;
    this.maxHealth = 100;
    this.passiveSuppressed = false;
    this.bruteActive = false;
    this.apexDrifterActive = false;
    this.apexDrifterImmune = false;
    this.tarCastSlowFactor = 1.0;
    this.guardianShield = 0;
    this.guardianUndamagedTimer = 0;
    this.cleanRunActive = false;
    this.cleanRunScoreAccum = 0;
    this.cleanRunRankTier = 0;
    this.mesh.setScaleTarget(1.0);
    this.health = Math.min(this.health, this.maxHealth);
    this.emitHealthChanged();
  }

  setPassiveSuppressed(suppressed: boolean): void {
    const prev = this.passiveSuppressed;
    this.passiveSuppressed = suppressed;
    if (suppressed) {
      this.apexDrifterActive = false;
      this.apexDrifterImmune = false;
      this.bruteActive = false;
      this.mesh.setScaleTarget(1.0);
    }
    if (prev !== suppressed && this.passiveSkill === 'guardian') {
      this.emitHealthChanged();
    }
  }

  setBruteActive(active: boolean): void {
    const next = !this.wreckedLocked && !this.passiveSuppressed && active;
    this.bruteActive = next;
    this.mesh.setScaleTarget(next ? 1.45 : 1.0);
  }

  setPoliceDisguiseActive(active: boolean): void {
    const next = !this.wreckedLocked && active;
    this.policeDisguiseActive = next;
    this.mesh.setPoliceDisguise(next);
  }

  setTollPassActive(active: boolean): void {
    const next = !this.wreckedLocked && active;
    this.tollPassActive = next;
    this.mesh.setTollPassVisual(next);
  }

  setMultiplayerMode(mp: boolean): void {
    this.mpAuthoritative = mp;
  }

  syncGuardianShield(shield: number): void {
    if (this.passiveSkill !== 'guardian') return;
    const clamped = THREE.MathUtils.clamp(shield, 0, this.guardianMaxShield);
    if (Math.abs(clamped - this.guardianShield) > 0.05) {
      this.guardianShield = clamped;
      if (clamped <= 0) {
        this.guardianUndamagedTimer = 0;
      }
      this.emitHealthChanged();
    }
  }

  triggerSpinout(duration = 1.0, dir = 1): boolean {
    if (
      this.wreckedLocked ||
      this.spawnProtectTimer > 0 ||
      this.spinoutTimer > 0 ||
      (this.apexDrifterImmune && !this.passiveSuppressed)
    ) {
      return false;
    }
    this.spinoutTimer = Math.max(this.spinoutTimer, duration);
    this.spinoutDir = dir !== 0 ? Math.sign(dir) : Math.random() < 0.5 ? 1 : -1;
    this.isDrifting = false;
    this.driftDir = 0;
    this.driftCharge = 0;
    this.driftScoreAccum = 0;
    this.prevTier = 0;
    this.driftRankTier = 0;
    if (this.passiveSkill === 'accelerate') {
      this.clearCleanRunCombo();
    }
    return true;
  }

  getAdrenalineTier(): { mult: number; bonusPct: number; label: string } {
    if (this.passiveSkill !== 'adrenaline' || this.passiveSuppressed) {
      return { mult: 1.0, bonusPct: 0, label: 'IDLE' };
    }
    const frac = this.health / Math.max(1, this.maxHealth);
    if (frac <= 0.1) return { mult: 1.5, bonusPct: 50, label: 'SURGE +50%' };
    if (frac <= 0.3) return { mult: 1.2, bonusPct: 20, label: 'SURGE +20%' };
    if (frac <= 0.5) return { mult: 1.1, bonusPct: 10, label: 'SURGE +10%' };
    if (frac <= 0.7) return { mult: 1.05, bonusPct: 5, label: 'SURGE +5%' };
    return { mult: 1.0, bonusPct: 0, label: 'READY (>70% HP)' };
  }

  setTarCastSlowFactor(factor: number): void {
    this.tarCastSlowFactor = THREE.MathUtils.clamp(factor, 0.7, 1.0);
  }

  setApexDrifterActive(active: boolean, immune = active): void {
    const on = !this.wreckedLocked && !this.passiveSuppressed && active;
    this.apexDrifterActive = on;
    this.apexDrifterImmune = on && immune;
  }

  resetGuardianState(): void {
    this.guardianShield = 0;
    this.guardianUndamagedTimer = 0;
    this.emitHealthChanged();
  }

  consumeGuardianShield(): number {
    const spent = Math.floor(this.guardianShield);
    this.guardianShield = 0;
    this.guardianUndamagedTimer = 0;
    this.emitHealthChanged();
    return spent;
  }

  stepGuardianShield(dt: number): void {
    if (this.passiveSkill !== 'guardian' || this.wreckedLocked) return;
    if (this.passiveSuppressed) return;
    this.guardianUndamagedTimer += dt;
    if (this.guardianUndamagedTimer >= 5.0 && this.guardianShield < this.guardianMaxShield) {
      const prevFloor = Math.floor(this.guardianShield);
      this.guardianShield = Math.min(this.guardianMaxShield, this.guardianShield + 2.0 * dt);
      if (
        Math.floor(this.guardianShield) !== prevFloor ||
        this.guardianShield >= this.guardianMaxShield
      ) {
        this.emitHealthChanged();
      }
    }
  }

  emitHealthChanged(): void {
    const isGuardian = this.passiveSkill === 'guardian';
    this.bus.emit('healthChanged', {
      health: this.health,
      maxHealth: this.maxHealth,
      shield: isGuardian ? this.guardianShield : 0,
      maxShield: isGuardian ? this.guardianMaxShield : 0,
      shieldJammed: isGuardian && this.passiveSuppressed,
    });
  }

  cancelTeaHot(notify = false): void {
    if (this.teaHotTimer <= 0) return;
    this.teaHotTimer = 0;
    this.teaHotEmitAccum = 0;
    this.bus.emit('teaHotChanged', {
      active: false,
      remaining: 0,
      maxDuration: this.teaHotMaxDuration,
      ratePerSec: this.teaHotRate,
    });
    if (notify) {
      this.bus.emit('popup', { text: 'TEA HEAL INTERRUPTED!', tone: 'danger' });
    }
  }

  applyDamage(
    amount: number,
    ignoreInvuln = false,
    cancelTea = true,
    isItemDamage = false,
    damageSource: 'cop' | 'crash' = 'crash',
  ): boolean {
    if (amount <= 0) return false;
    if (this.apexDrifterImmune && !this.passiveSuppressed) return false;
    if (!ignoreInvuln && this.invulnTimer > 0) return false;

    let finalDmg = this.passiveSkill === 'flash' ? amount * 1.5 : amount;
    if (isItemDamage && this.passiveSkill === 'scavenger' && !this.passiveSuppressed) {
      finalDmg *= 0.8;
    }
    if (this.bruteActive && !this.passiveSuppressed) {
      finalDmg *= 0.3;
    }
    // In MP, server is authoritative on Guardian shield; local crash scrapes must not desync it.
    const syncLocalGuardian = !(this.mpAuthoritative && damageSource === 'crash' && !ignoreInvuln);
    if (syncLocalGuardian) {
      this.guardianUndamagedTimer = 0;
    }
    if (this.passiveSkill === 'accelerate') {
      this.clearCleanRunCombo();
    }
    if (cancelTea && this.teaHotTimer > 0) {
      this.cancelTeaHot(true);
    }

    let absorbed = 0;
    let hpDmg = finalDmg;
    if (
      syncLocalGuardian &&
      this.passiveSkill === 'guardian' &&
      !this.passiveSuppressed &&
      this.guardianShield > 0
    ) {
      absorbed = Math.min(this.guardianShield, finalDmg);
      this.guardianShield = Math.max(0, this.guardianShield - absorbed);
      hpDmg = finalDmg - absorbed;
    }

    const prev = this.health;
    this.health = Math.max(0, this.health - hpDmg);
    this.lastDamageSource = damageSource;
    this.invulnTimer = 0.75;
    this.emitHealthChanged();
    const lost = Math.round(prev - this.health);
    if (lost > 0) {
      this.bus.emit('floatingText', {
        worldPos: this.position.clone().add(new THREE.Vector3(0, 1.8, 0)),
        text: `-${lost}`,
        kind: 'damage',
      });
    } else if (Math.round(absorbed) > 0) {
      this.bus.emit('floatingText', {
        worldPos: this.position.clone().add(new THREE.Vector3(0, 1.8, 0)),
        text: `SHD -${Math.round(absorbed)}`,
        kind: 'score',
      });
    }
    return true;
  }

  syncTransform(): void {
    this.mesh.root.position.copy(this.position);
    this.mesh.root.rotation.y = this.yaw;
  }

  clearSabotageEffects(): void {
    this.sabotageSlowTimer = 0;
    this.sabotageSlowFactor = 1.0;
    this.spinoutTimer = 0;
    this.knockbackVel.set(0, 0, 0);
  }

  /** Applies server-authoritative MP hit (server already enforces i-frames and Scavenger 0.8× item scaling). */
  applyMpSabotageHit(
    impulseX: number,
    impulseZ: number,
    damage: number,
    slowSec: number,
    slowMaxFrac = 0.45,
  ): boolean {
    if (
      this.wreckedLocked ||
      this.spawnProtectTimer > 0 ||
      (this.apexDrifterImmune && !this.passiveSuppressed)
    ) {
      return false;
    }
    let hitApplied = false;
    if (damage > 0) {
      hitApplied = this.applyDamage(damage, true, true, false);
      if (!hitApplied) return false;
    } else if (impulseX !== 0 || impulseZ !== 0 || slowSec > 0) {
      hitApplied = true;
    }
    if (impulseX !== 0 || impulseZ !== 0) {
      const kbScale = this.bruteActive && !this.passiveSuppressed ? 0.2 : 1.0;
      const sx = impulseX * kbScale;
      const sz = impulseZ * kbScale;
      this.knockbackVel.x += sx;
      this.knockbackVel.z += sz;
      const kbLen = Math.hypot(this.knockbackVel.x, this.knockbackVel.z);
      if (kbLen > 22) {
        this.knockbackVel.x = (this.knockbackVel.x / kbLen) * 22;
        this.knockbackVel.z = (this.knockbackVel.z / kbLen) * 22;
      }
      this.speed = Math.max(2, this.speed * (kbScale < 1 ? 0.88 : 0.65));
      const bump = Math.hypot(sx, sz);
      if (bump > 0.1) {
        this.position.x += (sx / bump) * 0.25 * kbScale;
        this.position.z += (sz / bump) * 0.25 * kbScale;
      }
      this.timeSincePoliceHit = 0;
    }
    if (slowSec > 0) {
      this.sabotageSlowTimer = Math.max(this.sabotageSlowTimer, slowSec);
      this.sabotageSlowFactor = Math.min(this.sabotageSlowFactor, slowMaxFrac);
    }
    return hitApplied;
  }

  resolveRivalCollisions(
    rivals: readonly RivalColliderInfo[],
    localId: string,
    onHighSpeedImpact: (targetId: string, closingSpeed: number, nx: number, nz: number) => void,
  ): void {
    if (this.wreckedLocked || this.spawnProtectTimer > 0) return;
    const now = performance.now();
    const myRadius = this.getCollisionRadius();
    const kbScale = this.bruteActive && !this.passiveSuppressed ? 0.2 : 1.0;

    for (const rival of rivals) {
      if (rival.respawning || rival.protected) continue;
      if (Math.abs(this.position.y - rival.pos.y) >= 1.5) continue;

      const hitDist = myRadius + rival.radius;
      const dx = rival.pos.x - this.position.x;
      const dz = rival.pos.z - this.position.z;
      const dSq = dx * dx + dz * dz;
      if (dSq >= hitDist * hitDist || dSq <= 1e-6) continue;

      const d = Math.sqrt(dSq);
      const nx = dx / d;
      const nz = dz / d;
      const overlap = hitDist - d;

      const pushFrac = this.bruteActive && !this.passiveSuppressed ? 0.25 : 0.55;
      this.position.x -= nx * overlap * pushFrac;
      this.position.z -= nz * overlap * pushFrac;

      const rivalVx = -Math.sin(rival.yaw) * rival.speed;
      const rivalVz = -Math.cos(rival.yaw) * rival.speed;
      const relVx = this.velocity.x - rivalVx;
      const relVz = this.velocity.z - rivalVz;
      const closing = relVx * nx + relVz * nz;

      if (closing > 0.5) {
        const bounce = Math.min(8.0, closing * 0.45) * kbScale;
        this.knockbackVel.x -= nx * bounce;
        this.knockbackVel.z -= nz * bounce;
        const kbLen = Math.hypot(this.knockbackVel.x, this.knockbackVel.z);
        if (kbLen > 22) {
          this.knockbackVel.x = (this.knockbackVel.x / kbLen) * 22;
          this.knockbackVel.z = (this.knockbackVel.z / kbLen) * 22;
        }
        this.speed = Math.max(2, this.speed * (kbScale < 1 ? 0.9 : 0.72));
      }

      const minClosing = this.bruteActive && !this.passiveSuppressed ? 4.5 : 5.5;
      if (closing >= minClosing) {
        const speedDiff = Math.abs(this.speed) - Math.abs(rival.speed);
        const isInitiator =
          (this.bruteActive && !this.passiveSuppressed) ||
          speedDiff > 1.0 ||
          (Math.abs(speedDiff) <= 1.0 && localId < rival.id);
        const lastEmit = this.rivalRamCooldowns.get(rival.id) ?? 0;
        if (isInitiator && now - lastEmit >= 350) {
          this.rivalRamCooldowns.set(rival.id, now);
          onHighSpeedImpact(rival.id, closing, nx, nz);
        }
      }
    }
  }

  update(
    dt: number,
    input: InputState,
    world: TownWorld,
    callbacks: SikeKarUpdateCallbacks,
  ): { driftSlipRatio: number; outOfBounds: boolean } {
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.spawnProtectTimer > 0) this.spawnProtectTimer = Math.max(0, this.spawnProtectTimer - dt);
    this.mesh.setRespawnState(this.wreckedLocked, this.spawnProtectTimer > 0);

    if (this.wreckedLocked) {
      this.knockbackVel.set(0, 0, 0);
      this.syncTransform();
      this.mesh.updateVisuals(dt, 0, 0, this.rollAngle, this.pitchAngle, 0);
      return { driftSlipRatio: 0, outOfBounds: false };
    }

    if (this.crateSlowTimer > 0) this.crateSlowTimer = Math.max(0, this.crateSlowTimer - dt);
    if (this.sabotageSlowTimer > 0) {
      this.sabotageSlowTimer = Math.max(0, this.sabotageSlowTimer - dt);
      if (this.sabotageSlowTimer === 0) this.sabotageSlowFactor = 1.0;
    }
    if (this.spinoutTimer > 0) {
      this.spinoutTimer = Math.max(0, this.spinoutTimer - dt);
    }
    if (this.oilSlickCooldownTimer > 0) {
      this.oilSlickCooldownTimer = Math.max(0, this.oilSlickCooldownTimer - dt);
    }
    if (this.repairCooldown > 0) this.repairCooldown = Math.max(0, this.repairCooldown - dt);
    this.timeSincePoliceHit = Math.min(99, this.timeSincePoliceHit + dt);

    if (this.boostTimer > 0) {
      this.boostTimer = Math.max(0, this.boostTimer - dt);
      if (this.boostTimer === 0) this.boostPower = 0;
    }
    if (this.rocketTimer > 0) {
      this.rocketTimer = Math.max(0, this.rocketTimer - dt);
    }
    if (this.teaHotTimer > 0) {
      const tick = Math.min(dt, this.teaHotTimer);
      this.teaHotTimer = Math.max(0, this.teaHotTimer - dt);
      if (this.health < this.maxHealth) {
        const prevFloor = Math.floor(this.health);
        this.health = Math.min(this.maxHealth, this.health + this.teaHotRate * tick);
        if (Math.floor(this.health) !== prevFloor || this.health >= this.maxHealth) {
          this.emitHealthChanged();
        }
      }
      this.teaHotEmitAccum += dt;
      if (this.teaHotTimer <= 0 || this.teaHotEmitAccum >= 0.1) {
        this.teaHotEmitAccum = 0;
        this.bus.emit('teaHotChanged', {
          active: this.teaHotTimer > 0,
          remaining: this.teaHotTimer,
          maxDuration: this.teaHotMaxDuration,
          ratePerSec: this.teaHotRate,
        });
      }
    }

    // Surface / Flyover elevation
    const groundY = world.getSurfaceHeight(this.position.x, this.position.z, this.position.y);
    if (this.position.y > groundY + 0.04 || this.verticalVel > 0) {
      const wasHigh = this.position.y - groundY > 0.7;
      this.verticalVel -= 24.0 * dt;
      this.position.y += this.verticalVel * dt;
      const newGroundY = world.getSurfaceHeight(this.position.x, this.position.z, this.position.y);
      if (this.position.y <= newGroundY) {
        this.position.y = newGroundY;
        this.verticalVel = 0;
        this.isAirborne = false;
        if (wasHigh) {
          this.sound.playImpact(0.3);
          callbacks.onJumpLand?.(this.position);
        }
      } else {
        this.isAirborne = true;
      }
    } else {
      this.position.y = groundY;
      this.verticalVel = 0;
      this.isAirborne = false;
    }

    const heightAboveGround = Math.max(0, this.position.y - groundY);

    // Tar slowdown (20% up to 80%; Flash cuts slowdown by 50% when un-suppressed)
    let tarFactor = 1.0;
    if (this.position.y < 0.65 && world.isPointInTar(this.position.x, this.position.z, true)) {
      this.tarExposure = Math.min(3.0, this.tarExposure + dt);
      const baseTarSlow = 0.2 + 0.6 * (this.tarExposure / 3.0);
      const tarSlowMult = this.passiveSkill === 'flash' && !this.passiveSuppressed ? 0.5 : 1.0;
      tarFactor = 1 - baseTarSlow * tarSlowMult;
    } else {
      this.tarExposure = Math.max(0, this.tarExposure - dt * 2.0);
    }

    const crateFactor = this.crateSlowTimer > 0 ? 0.6 : 1.0;
    const sabotageFactor = this.sabotageSlowTimer > 0 ? this.sabotageSlowFactor : 1.0;
    const rocketActive = this.rocketTimer > 0;
    const accelBoost = this.accelerateActive;
    const isSpinningOut = this.spinoutTimer > 0;
    let passiveSpeedMult = 1.0;
    if (!this.passiveSuppressed) {
      if (this.bruteActive) passiveSpeedMult = 0.75;
      else if (this.passiveSkill === 'flash') passiveSpeedMult = 1.25;
      else if (this.passiveSkill === 'adrenaline') passiveSpeedMult = this.getAdrenalineTier().mult;
      else if (this.passiveSkill === 'godlike_drifter' && this.apexDrifterActive) {
        passiveSpeedMult = 1.35;
      }
    }
    const activeMaxSpeed =
      (this.baseMaxSpeed + (this.boostTimer > 0 ? this.boostPower : 0)) *
      tarFactor *
      this.tarCastSlowFactor *
      crateFactor *
      sabotageFactor *
      (rocketActive ? 1.5 : 1.0) *
      (accelBoost ? 1.5 : 1.0) *
      passiveSpeedMult;

    // Rocket locks throttle to 100% with no brakes; Accelerate auto-throttles forward unless braking; spinout locks controls
    const effBrake = isSpinningOut ? 0 : rocketActive ? 0 : input.brake;
    const effThrottle = isSpinningOut
      ? 0
      : rocketActive
        ? 1.0
        : effBrake > 0
          ? 0
          : accelBoost
            ? 1.0
            : input.throttle;
    const effSteer = isSpinningOut ? 0 : input.steer;

    const accelWeightBonus = this.hasPassenger ? 1.0 : 1.06;
    let targetAccel = 0;
    if (effThrottle > 0) {
      targetAccel = this.accelForce * accelWeightBonus * effThrottle * (tarFactor < 1 ? 0.72 : 1.0);
      if (this.boostTimer > 0) targetAccel *= 1.45;
      if (rocketActive) targetAccel *= 1.65;
      if (accelBoost) targetAccel *= 1.55;
      if (!this.passiveSuppressed) {
        if (this.passiveSkill === 'flash') targetAccel *= 1.15;
        else if (this.passiveSkill === 'adrenaline' && passiveSpeedMult > 1) {
          targetAccel *= Math.sqrt(passiveSpeedMult);
        } else if (this.passiveSkill === 'godlike_drifter' && this.apexDrifterActive) {
          targetAccel *= 1.35;
        }
      }
    } else if (effBrake > 0) {
      if (this.speed > 0.8) {
        targetAccel = -30.0 * effBrake;
      } else {
        targetAccel = -10.5 * effBrake;
      }
    } else {
      targetAccel = isSpinningOut ? -this.speed * 1.8 : -this.speed * 1.15;
    }

    const driftTopSpeedFactor = this.isDrifting ? 0.9 : 1.0;
    this.speed += targetAccel * dt;
    const maxFwd = activeMaxSpeed * driftTopSpeedFactor;
    if (this.speed > maxFwd) {
      this.speed = THREE.MathUtils.lerp(this.speed, maxFwd, Math.min(1, dt * 8.5));
    }
    this.speed = Math.max(this.reverseSpeed * tarFactor, this.speed);

    if (Math.abs(this.speed) < 0.05 && effThrottle === 0 && effBrake === 0) {
      this.speed = 0;
    }

    const absSpeed = Math.abs(this.speed);
    const speedRatio = THREE.MathUtils.clamp(absSpeed / this.baseMaxSpeed, 0, 1.2);
    const signDir = this.speed >= -0.05 ? 1 : -1;

    // Drift state (Accelerate completely disables drift initiation; spinout also disables drift)
    const driftDisabled = this.passiveSkill === 'accelerate' || isSpinningOut;
    if (driftDisabled) {
      if (this.isDrifting) {
        this.isDrifting = false;
        this.driftDir = 0;
        this.driftCharge = 0;
        this.driftScoreAccum = 0;
        this.prevTier = 0;
        this.driftRankTier = 0;
      }
    } else if (!this.isDrifting) {
      if (!this.isAirborne && input.drift && this.speed > 6.0 && Math.abs(effSteer) > 0.12) {
        this.isDrifting = true;
        this.driftDir = Math.sign(effSteer);
        this.driftCharge = 0;
        this.driftScoreAccum = 0;
        this.prevTier = 0;
      }
    } else {
      const keepDrift = input.drift && this.speed > 4.2;
      if (!keepDrift) {
        this.releaseDrift(callbacks);
      }
    }

    // Steering & Dynamic Passenger-Side Pull
    const maxSteerRate = accelBoost ? 2.45 * 1.22 : 2.45;
    let steerTurnRate = 0;
    const pullMultiplier = (this.hasPassenger ? 1.0 : 0.42) * (accelBoost ? 0.5 : 1.0);

    if (isSpinningOut) {
      const spinRate = this.spinoutDir * 7.8;
      this.yaw = normalizeAngle(this.yaw + spinRate * dt);
      steerTurnRate = spinRate;
    } else if (absSpeed > 0.25) {
      const lowSpeedBoost = 0.35 + 0.65 * Math.min(1, absSpeed / 6.0);
      const airControl = this.isAirborne ? 0.45 : 1.0;

      if (this.isDrifting) {
        const driftSteer = this.driftDir * 1.35 + effSteer * 1.15;
        steerTurnRate = driftSteer * lowSpeedBoost * airControl;
        const slipMag = Math.abs(normalizeAngle(this.yaw - this.moveYaw));
        if (!this.isAirborne) {
          this.driftCharge = Math.min(100, this.driftCharge + (34 + slipMag * 46) * dt);
          this.driftScoreAccum += (45 + slipMag * 90) * dt;
        }
      } else {
        const asymFactor = effSteer < 0 ? (this.hasPassenger ? 1.12 : 1.05) : this.hasPassenger ? 0.9 : 0.96;
        steerTurnRate = effSteer * maxSteerRate * asymFactor * lowSpeedBoost * signDir * airControl;
      }

      this.yaw = normalizeAngle(this.yaw + steerTurnRate * dt);

      if (this.speed > 0.5 && !this.isAirborne) {
        const basePull = 0.16 * pullMultiplier;
        const accelPull = 0.22 * pullMultiplier;
        const rightYawPull =
          (basePull * Math.min(1, speedRatio) +
            accelPull * effThrottle * (1 - 0.35 * Math.min(1, speedRatio))) *
          dt;
        this.yaw = normalizeAngle(this.yaw - rightYawPull);
      }
    }

    if (isSpinningOut) {
      // Keep velocity trajectory sliding while chassis spins
    } else if (this.isDrifting) {
      const maxSlip = 0.68;
      const desiredMoveYaw = normalizeAngle(this.yaw - this.driftDir * 0.44);
      const diff = normalizeAngle(desiredMoveYaw - this.moveYaw);
      this.moveYaw = normalizeAngle(this.moveYaw + diff * Math.min(1, dt * 4.2));
      const clampedSlip = THREE.MathUtils.clamp(
        normalizeAngle(this.yaw - this.moveYaw),
        -maxSlip,
        maxSlip,
      );
      this.moveYaw = normalizeAngle(this.yaw - clampedSlip);
    } else {
      const gripAlignRate = this.isAirborne ? 3.5 : accelBoost ? 16.0 : 11.5;
      const diff = normalizeAngle(this.yaw - this.moveYaw);
      this.moveYaw = normalizeAngle(this.moveYaw + diff * Math.min(1, dt * gripAlignRate));
    }

    forwardFromYaw(this.moveYaw, this.tmpFwd);
    this.velocity.copy(this.tmpFwd).multiplyScalar(this.speed).add(this.knockbackVel);
    const moveDist = Math.hypot(this.velocity.x, this.velocity.z) * dt;
    const substeps = Math.min(4, Math.max(1, Math.ceil(moveDist / 0.9)));
    const subDt = dt / substeps;
    const colRadius = this.getCollisionRadius();

    let anyCollided = false;
    let maxImpactSpeed = 0;
    for (let s = 0; s < substeps; s++) {
      this.position.x += this.velocity.x * subDt;
      this.position.z += this.velocity.z * subDt;
      const stepCol = world.resolveCircleCollision(this.position, this.velocity, colRadius);
      world.enforceFlyoverGuardrails(this.position, this.velocity, colRadius);
      if (stepCol.collided) {
        anyCollided = true;
        maxImpactSpeed = Math.max(maxImpactSpeed, stepCol.impactSpeed);
      }
    }

    const kbDecay = Math.exp(-5.5 * dt);
    this.knockbackVel.multiplyScalar(kbDecay);
    if (this.knockbackVel.lengthSq() < 0.04) {
      this.knockbackVel.set(0, 0, 0);
    }

    if (anyCollided) {
      this.knockbackVel.multiplyScalar(0.25);
      const postSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      if (postSpeed > 0.5) {
        const newMoveYaw = Math.atan2(-this.velocity.x, -this.velocity.z);
        if (Math.abs(normalizeAngle(newMoveYaw - this.moveYaw)) < Math.PI * 0.65) {
          this.moveYaw = newMoveYaw;
          this.speed = Math.min(
            postSpeed,
            Math.max(this.baseMaxSpeed + this.boostExtraSpeed, activeMaxSpeed),
          );
        } else {
          this.speed *= 0.4;
        }
      } else {
        this.speed = 0;
      }

      if (maxImpactSpeed > 6.5) {
        if (this.passiveSkill === 'accelerate') {
          this.clearCleanRunCombo();
        }
        const dmg = Math.min(16, (maxImpactSpeed - 5.5) * 1.15);
        const isHeavyWallHit = maxImpactSpeed > 11.0;
        if (this.applyDamage(dmg, false, isHeavyWallHit)) {
          this.sound.playImpact(Math.min(1, maxImpactSpeed / 22));
          callbacks.onImpact?.(Math.min(1, maxImpactSpeed / 20), this.position);
        }
      }
      if (maxImpactSpeed > 9.0 && (this.driftCombo > 0 || this.driftComboTimer > 0)) {
        this.driftCombo = 0;
        this.driftComboTimer = 0;
        this.bus.emit('driftCallout', {
          phase: 'clear',
          points: 0,
          combo: 0,
          comboTimeFrac: 0,
          rankLabel: '',
          tier: 0,
        });
      }
    }

    // Dynamic Obstacles: Toll Gates, Breakable Crates, Ramps (ground level)
    if (this.position.y < 1.5) {
      const gateCol = world.checkTollGateCollision(
        this.position,
        this.velocity,
        heightAboveGround,
        colRadius,
      );
      if (gateCol.collided) {
        this.speed = Math.max(0, this.speed * 0.32);
        if (this.applyDamage(10)) {
          this.sound.playImpact(0.75);
          callbacks.onImpact?.(0.65, this.position);
          this.bus.emit('popup', { text: 'CLOSED TOLL GATE!', tone: 'danger' });
        }
      }

      if (
        world.checkCrateCollisions(
          this.position,
          heightAboveGround,
          colRadius,
          (cratePos, crateIndex) => {
            callbacks.onCrateShatter?.(cratePos, crateIndex);
          },
        )
      ) {
        this.speed *= 0.52;
        this.crateSlowTimer = 0.65;
        this.sound.playImpact(0.55);
        this.bus.emit('scoreChanged', { score: 0, delta: 40 });
        this.bus.emit('popup', { text: 'CRATE SMASH! SLOWED', tone: 'danger' });
      }

      if (heightAboveGround <= 0.1) {
        const rampVel = world.checkRampLaunch(this.position, this.speed, this.moveYaw);
        if (rampVel > 0) {
          this.launchJump(rampVel, 12);
          this.sound.playJump();
          this.bus.emit('scoreChanged', { score: 0, delta: 100 });
          this.bus.emit('popup', { text: 'RAMP AIR! +100', tone: 'gold' });
        }
      }
    }

    // Oil Slick overlap spinout (1.0s) in Solo (ground & flyover); MP uses server-authoritative player_hit
    if (
      !this.mpAuthoritative &&
      heightAboveGround <= 0.4 &&
      this.spinoutTimer <= 0 &&
      this.oilSlickCooldownTimer <= 0 &&
      world.checkOilSlickOverlap(this.position.x, this.position.z, this.position.y, true)
    ) {
      if (this.triggerSpinout(1.0)) {
        this.oilSlickCooldownTimer = 2.6;
        this.sound.playOilSlip();
        this.bus.emit('popup', { text: 'OIL SLICK! SPINOUT!', tone: 'danger' });
        callbacks.onOilSlickTriggered?.(this.position);
      }
    }

    if (heightAboveGround < 0.6 && this.position.y < 0.8) {
      this.checkProps(world, callbacks);
    }
    this.checkPickups(world, callbacks);

    // Repair Shop Bay (stand still for 5s -> full 100 HP heal)
    const distRepair = Math.hypot(
      this.position.x - world.repairShopPos.x,
      this.position.z - world.repairShopPos.z,
    );
    if (
      distRepair < world.repairShopRadius &&
      absSpeed < 1.8 &&
      this.health < this.maxHealth &&
      this.repairCooldown <= 0
    ) {
      this.repairDwellTimer += dt;
      this.bus.emit('repairProgress', { active: true, progress: Math.min(1, this.repairDwellTimer / 5.0) });
      if (this.repairDwellTimer >= 5.0) {
        const healed = Math.round(this.maxHealth - this.health);
        this.health = this.maxHealth;
        this.repairDwellTimer = 0;
        this.repairCooldown = 60.0;
        this.sound.playPickup();
        this.emitHealthChanged();
        this.bus.emit('repairProgress', { active: false, progress: 0 });
        this.bus.emit('floatingText', {
          worldPos: this.position.clone().add(new THREE.Vector3(0, 2.0, 0)),
          text: `+${healed} FULL REPAIR`,
          kind: 'heal',
        });
        this.bus.emit('popup', { text: 'REPAIRED TO FULL HP!', tone: 'heal' });
      }
    } else if (this.repairDwellTimer > 0) {
      this.repairDwellTimer = 0;
      this.bus.emit('repairProgress', { active: false, progress: 0 });
    }

    // Perimeter Edge-Camping Curfew (between outer buildings & fence: > 201m)
    const inEdge = Math.max(Math.abs(this.position.x), Math.abs(this.position.z)) > WORLD_HALF_SIZE - 15;
    let outOfBounds = false;
    if (inEdge) {
      this.edgeLoiterTimer += dt;
      if (this.edgeLoiterTimer > 3.0) {
        this.perimeterWarnShown = true;
        const left = Math.max(0, 8.0 - this.edgeLoiterTimer);
        this.bus.emit('perimeterWarning', { active: true, secondsLeft: left });
        if (this.edgeLoiterTimer >= 8.0) {
          outOfBounds = true;
        }
      }
    } else if (this.edgeLoiterTimer > 0 || this.perimeterWarnShown) {
      this.edgeLoiterTimer = 0;
      this.perimeterWarnShown = false;
      this.bus.emit('perimeterWarning', { active: false, secondsLeft: 5 });
    }

    // Chassis Suspension Visuals
    const slipAngle = normalizeAngle(this.yaw - this.moveYaw);
    const yawRateApprox = steerTurnRate + slipAngle * 1.8;
    this.lateralG = THREE.MathUtils.clamp(yawRateApprox * absSpeed * 0.14, -14, 14);
    const staticPassengerRoll = this.hasPassenger ? 0.054 : 0.02;
    const leftTurnExtraCompression =
      input.steer > 0 ? (this.hasPassenger ? 0.028 : 0.012) * input.steer * speedRatio : 0;
    const targetRoll = THREE.MathUtils.clamp(
      staticPassengerRoll + this.lateralG * 0.016 + leftTurnExtraCompression,
      -0.16,
      0.28,
    );

    this.rollVel += ((targetRoll - this.rollAngle) * 75 - this.rollVel * 11) * dt;
    this.rollAngle += this.rollVel * dt;

    const airPitch = this.isAirborne ? THREE.MathUtils.clamp(this.verticalVel * 0.024, -0.22, 0.28) : 0;
    const slopePitch =
      this.position.x >= -52.6 && this.position.x <= -43.4 && Math.abs(this.position.z) <= 44 && !this.isAirborne
        ? (this.position.z < -16 ? 0.16 : this.position.z > 16 ? -0.16 : 0) * Math.cos(this.yaw)
        : 0;
    const targetPitch = THREE.MathUtils.clamp(-targetAccel * 0.0028 + airPitch + slopePitch, -0.24, 0.3);
    this.pitchVel += ((targetPitch - this.pitchAngle) * 80 - this.pitchVel * 12) * dt;
    this.pitchAngle += this.pitchVel * dt;

    this.syncTransform();
    this.mesh.updateVisuals(dt, this.speed, input.steer, this.rollAngle, this.pitchAngle, this.lateralG);

    const driftSlipRatio =
      this.isDrifting && !this.isAirborne
        ? THREE.MathUtils.clamp(Math.abs(slipAngle) / 0.55 + 0.35, 0, 1)
        : 0;

    if (this.isDrifting) {
      if (this.driftCombo > 0) {
        this.driftComboTimer = 3.0;
      }

      const tier: 0 | 1 | 2 = this.driftCharge >= 85 ? 2 : this.driftCharge >= 40 ? 1 : 0;
      if (tier !== this.prevTier) {
        this.prevTier = tier;
      }
      this.bus.emit('driftChanged', {
        isDrifting: true,
        charge: this.driftCharge,
        tier,
        boostActive:
          this.boostTimer > 0 ||
          this.rocketTimer > 0 ||
          this.accelerateActive ||
          this.apexDrifterActive,
      });

      const activeMult = 1 + Math.min(8, Math.max(0, this.driftCombo)) * 0.25;
      const livePts = Math.round(this.driftScoreAccum * activeMult);
      const rank = this.rankForDriftScore(livePts);
      const displayCombo = this.driftCombo + 1;

      if (rank.tier > this.driftRankTier) {
        this.driftRankTier = rank.tier;
        this.sound.playDriftRankUp(rank.tier);
        this.calloutThrottle = 0;
        this.bus.emit('driftCallout', {
          phase: 'rank_up',
          points: livePts,
          combo: displayCombo,
          comboTimeFrac: 1,
          rankLabel: rank.label,
          tier: rank.tier,
        });
      } else if (livePts >= 45 || this.driftCombo >= 1) {
        this.calloutThrottle += dt;
        if (this.calloutThrottle >= 0.065) {
          this.calloutThrottle = 0;
          this.bus.emit('driftCallout', {
            phase: 'live',
            points: livePts,
            combo: displayCombo,
            comboTimeFrac: 1,
            rankLabel: rank.label,
            tier: rank.tier,
          });
        }
      }

      if (!this.isAirborne) {
        this.skidSpawnAccum += dt;
        if (this.skidSpawnAccum >= 0.035) {
          this.skidSpawnAccum = 0;
          this.computeWheelWorldPositions();
          callbacks.onSkidPoint?.(this.tmpWheelPositions, driftSlipRatio);
          if (tier >= 1) {
            callbacks.onDriftSpark?.(this.tmpWheelPositions[2], tier === 2);
          }
        }
      }
    } else {
      // Accelerate clean-run speedrunner scoring & combo callouts
      if (this.passiveSkill === 'accelerate') {
        const runningClean =
          this.accelerateActive && this.speed > 20 && !this.isAirborne && !this.wreckedLocked;
        if (runningClean) {
          this.cleanRunActive = true;
          this.cleanRunScoreAccum += dt * (55 + Math.max(0, this.speed - 20) * 2.2);
          if (this.driftCombo > 0) {
            this.driftComboTimer = 3.0;
          }
          const activeMult = 1 + Math.min(8, Math.max(0, this.driftCombo)) * 0.25;
          const livePts = Math.round(this.cleanRunScoreAccum * activeMult);
          const rank = this.rankForCleanRunScore(livePts);
          const displayCombo = this.driftCombo + 1;
          if (rank.tier > this.cleanRunRankTier) {
            this.cleanRunRankTier = rank.tier;
            this.sound.playDriftRankUp(rank.tier);
            this.calloutThrottle = 0;
            this.bus.emit('driftCallout', {
              phase: 'rank_up',
              points: livePts,
              combo: displayCombo,
              comboTimeFrac: 1,
              rankLabel: rank.label,
              tier: rank.tier,
            });
          } else if (livePts >= 45 || this.driftCombo >= 1) {
            this.calloutThrottle += dt;
            if (this.calloutThrottle >= 0.065) {
              this.calloutThrottle = 0;
              this.bus.emit('driftCallout', {
                phase: 'live',
                points: livePts,
                combo: displayCombo,
                comboTimeFrac: 1,
                rankLabel: rank.label,
                tier: rank.tier,
              });
            }
          }
        } else if (this.cleanRunActive) {
          this.cashInCleanRun();
        }
      }

      if (!this.cleanRunActive && this.driftComboTimer > 0) {
        this.driftComboTimer = Math.max(0, this.driftComboTimer - dt);
        if (this.driftComboTimer <= 0) {
          this.driftCombo = 0;
          this.bus.emit('driftCallout', {
            phase: 'clear',
            points: 0,
            combo: 0,
            comboTimeFrac: 0,
            rankLabel: '',
            tier: 0,
          });
        }
      }

      this.bus.emit('driftChanged', {
        isDrifting: false,
        charge: 0,
        tier: 0,
        boostActive:
          this.boostTimer > 0 ||
          this.rocketTimer > 0 ||
          this.accelerateActive ||
          this.apexDrifterActive,
      });
    }

    return { driftSlipRatio, outOfBounds };
  }

  private cashInCleanRun(): void {
    const baseScore = Math.round(this.cleanRunScoreAccum);
    if (baseScore >= 25) {
      this.driftCombo = this.driftComboTimer > 0 ? Math.min(10, this.driftCombo + 1) : 1;
      this.driftComboTimer = 3.0;
      const mult = 1 + Math.min(8, this.driftCombo - 1) * 0.25;
      const scoreEarned = Math.round(baseScore * mult);

      this.bestDriftScore = Math.max(this.bestDriftScore, scoreEarned);
      this.bus.emit('scoreChanged', { score: 0, delta: scoreEarned });

      const rank = this.rankForCleanRunScore(scoreEarned);
      if (rank.tier >= 1 || this.driftCombo >= 2) {
        const cashTier = Math.max(1, rank.tier) as 1 | 2 | 3 | 4;
        this.sound.playDriftCashIn(cashTier);
        this.bus.emit('driftCallout', {
          phase: 'cash_in',
          points: scoreEarned,
          combo: this.driftCombo,
          comboTimeFrac: 1,
          rankLabel: rank.label || `${this.driftCombo}× COMBO!`,
          tier: cashTier,
        });
      } else {
        this.bus.emit('popup', { text: `NITRO RUN +${scoreEarned}`, tone: 'gold' });
        this.bus.emit('driftCallout', {
          phase: 'clear',
          points: 0,
          combo: 0,
          comboTimeFrac: 0,
          rankLabel: '',
          tier: 0,
        });
      }
    } else if (this.driftCombo === 0) {
      this.bus.emit('driftCallout', {
        phase: 'clear',
        points: 0,
        combo: 0,
        comboTimeFrac: 0,
        rankLabel: '',
        tier: 0,
      });
    }
    this.cleanRunActive = false;
    this.cleanRunScoreAccum = 0;
    this.cleanRunRankTier = 0;
    this.calloutThrottle = 0;
  }

  private releaseDrift(callbacks: SikeKarUpdateCallbacks): void {
    const baseScore = Math.round(this.driftScoreAccum);
    if (baseScore >= 25) {
      this.driftCombo = this.driftComboTimer > 0 ? Math.min(10, this.driftCombo + 1) : 1;
      this.driftComboTimer = 3.0;
      const mult = 1 + Math.min(8, this.driftCombo - 1) * 0.25;
      const scoreEarned = Math.round(baseScore * mult);

      this.bestDriftScore = Math.max(this.bestDriftScore, scoreEarned);
      this.bus.emit('scoreChanged', { score: 0, delta: scoreEarned });

      const rank = this.rankForDriftScore(scoreEarned);
      if (rank.tier >= 1 || this.driftCombo >= 2) {
        const cashTier = Math.max(1, rank.tier) as 1 | 2 | 3 | 4;
        this.sound.playDriftCashIn(cashTier);
        this.bus.emit('driftCallout', {
          phase: 'cash_in',
          points: scoreEarned,
          combo: this.driftCombo,
          comboTimeFrac: 1,
          rankLabel: rank.label || `${this.driftCombo}× COMBO!`,
          tier: cashTier,
        });
        if (rank.tier >= 3) {
          callbacks.onBigDrift?.(rank.tier);
        }
        const bestTier = Math.max(rank.tier, this.driftRankTier);
        if (bestTier >= 2) {
          callbacks.onApexDriftExit?.(Math.min(4, bestTier) as ApexDriftTier);
        }
      } else {
        this.bus.emit('popup', { text: `DRIFT +${scoreEarned}`, tone: 'gold' });
        this.bus.emit('driftCallout', {
          phase: 'clear',
          points: 0,
          combo: 0,
          comboTimeFrac: 0,
          rankLabel: '',
          tier: 0,
        });
      }
    } else if (this.driftCombo === 0) {
      this.bus.emit('driftCallout', {
        phase: 'clear',
        points: 0,
        combo: 0,
        comboTimeFrac: 0,
        rankLabel: '',
        tier: 0,
      });
    }

    if (this.driftCharge >= 40) {
      const superTier = this.driftCharge >= 85;
      this.boostTimer = superTier ? 1.55 : 0.95;
      this.boostPower = superTier ? this.boostExtraSpeed * 1.2 : this.boostExtraSpeed;
      const spdMult =
        !this.passiveSuppressed && this.bruteActive
          ? 0.75
          : !this.passiveSuppressed && this.passiveSkill === 'flash'
            ? 1.25
            : 1.0;
      this.speed = Math.max(this.speed, (this.baseMaxSpeed + this.boostPower * 0.7) * spdMult);
      this.sound.playBoost(superTier);
      this.bus.emit('popup', {
        text: superTier ? 'SUPER SIKE BOOST!' : 'MINI BOOST!',
        tone: 'gold',
      });
      callbacks.onBoostBurst?.(this.position, superTier);
    }

    this.isDrifting = false;
    this.driftDir = 0;
    this.driftCharge = 0;
    this.driftScoreAccum = 0;
    this.prevTier = 0;
    this.driftRankTier = 0;
    this.calloutThrottle = 0;
  }

  private checkProps(world: TownWorld, callbacks: SikeKarUpdateCallbacks): void {
    const hitRadiusSq = (this.getCollisionRadius() + 0.45) ** 2;
    for (const prop of world.props) {
      if (prop.knocked) continue;
      const dx = prop.pos.x - this.position.x;
      const dz = prop.pos.z - this.position.z;
      if (dx * dx + dz * dz < hitRadiusSq) {
        prop.knocked = true;
        prop.resetTimer = 8.0;
        const kick = Math.max(6, Math.abs(this.speed) * 0.85);
        const len = Math.max(0.01, Math.hypot(dx, dz));
        prop.vel.set(
          (dx / len) * kick + this.velocity.x * 0.4,
          4.5 + Math.random() * 3,
          (dz / len) * kick + this.velocity.z * 0.4,
        );
        prop.angVel.set(
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
        );
        this.sound.playImpact(0.25);
        this.bus.emit('scoreChanged', { score: 0, delta: 25 });
        callbacks.onPropKnocked?.(prop.pos);
      }
    }
  }

  private checkPickups(world: TownWorld, callbacks: SikeKarUpdateCallbacks): void {
    if (this.position.y > 1.8) return;
    for (let i = 0; i < world.pickups.length; i++) {
      const pk = world.pickups[i];
      if (!pk.active) continue;
      const dx = pk.pos.x - this.position.x;
      const dz = pk.pos.z - this.position.z;
      if (dx * dx + dz * dz < (this.getCollisionRadius() + 1.1) ** 2) {
        pk.active = false;
        pk.group.visible = false;
        pk.respawnTimer = i === 0 ? 8.0 : 12.0;

        const rate = 10;
        const totalHeal = rate * 5;
        this.teaHotRate = rate;
        this.teaHotMaxDuration = 5.0;
        this.teaHotTimer = 5.0;
        this.teaHotEmitAccum = 0;
        this.sound.playPickup();
        this.bus.emit('teaHotChanged', {
          active: true,
          remaining: this.teaHotTimer,
          maxDuration: this.teaHotMaxDuration,
          ratePerSec: this.teaHotRate,
        });
        this.bus.emit('scoreChanged', { score: 0, delta: 150 });
        this.bus.emit('floatingText', {
          worldPos: this.position.clone().add(new THREE.Vector3(0, 1.9, 0)),
          text: `+${rate} HP/s (5s)`,
          kind: 'heal',
        });
        this.bus.emit('popup', {
          text: `LAPHET YAY! +${totalHeal} HP OVER 5s`,
          tone: 'heal',
        });
        callbacks.onLaphetYayCollected?.();
      }
    }
  }

  private computeWheelWorldPositions(): void {
    forwardFromYaw(this.yaw, this.tmpFwd);
    rightFromYaw(this.yaw, this.tmpRight);

    this.tmpWheelPositions[0]
      .copy(this.position)
      .addScaledVector(this.tmpRight, -0.46)
      .addScaledVector(this.tmpFwd, -0.84);
    this.tmpWheelPositions[1]
      .copy(this.position)
      .addScaledVector(this.tmpRight, 0.98)
      .addScaledVector(this.tmpFwd, -0.16);
    this.tmpWheelPositions[2]
      .copy(this.position)
      .addScaledVector(this.tmpRight, 0.25)
      .addScaledVector(this.tmpFwd, -0.65);
  }
}
