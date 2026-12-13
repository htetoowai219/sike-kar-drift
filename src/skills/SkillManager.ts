import * as THREE from 'three';
import {
  ApexDriftTier,
  EventBus,
  SKILLS_CATALOG,
  SkillHighlight,
  SkillHudState,
  SkillId,
  forwardFromYaw,
  isPassiveSkill,
} from '../types';
import { SikeKarController } from '../physics/SikeKarController';
import { PoliceManager } from '../entities/PoliceManager';
import { TownWorld } from '../world/TownWorld';
import { EffectsManager } from '../fx/EffectsManager';
import { SoundEngine } from '../audio/SoundEngine';
import type { MpSkillAction } from '../shared/protocol';
import { ROAD_BLOCKER_DURATION_SEC, RoadBlockerSpanAxis } from '../shared/townGeometry';

const ACCELERATE_DRAIN_SEC = 10.0;
const ACCELERATE_IDLE_DELAY_SEC = 2.5;
const ACCELERATE_RECHARGE_SEC = 10.0;

interface TraceSample {
  x: number;
  y: number;
  z: number;
  yaw: number;
  moveYaw: number;
  speed: number;
  health: number;
}

export class SkillManager {
  private skillId: SkillId = 'boom';
  private charges = 1;
  private maxCharges = 1;
  private cooldownRemaining = 0;
  private maxCooldown = 18;
  private activeRemaining = 0;
  private maxActive = 0;
  private disabledRemaining = 0;

  private readonly traceHistory: TraceSample[] = [];
  private traceSampleAccum = 0;
  private tarDropAccum = 0;
  private lastEmitTime = 0;

  private targetingActive = false;
  private roadBlockerHooks: {
    onOpenTarget: (mode: 'road_blocker' | 'tar_bomb') => void;
    onCloseTarget: () => void;
  } | null = null;

  private gasLevel = 1.0;
  private gasIdleRemaining = 0;
  private isAccelerating = false;
  private gasDepleted = false;

  private roleModelWantedSec = 0;
  private apexImmuneRemaining = 0;
  private scavengerCooldownRemaining = 0;
  private adrenalinePct = 0;
  private lastShield = 0;
  private lastMaxShield = 0;

  private readonly traceAnchorMesh: THREE.Mesh;
  private readonly tmpFwd = new THREE.Vector3();
  private readonly tmpPush = new THREE.Vector3();
  private readonly apexCooldownQueue: number[] = [];
  private mpSkillHook:
    | ((action: MpSkillAction, x: number, y: number, z: number, yaw: number, durationMs?: number) => void)
    | null = null;

  constructor(
    scene: THREE.Scene,
    private readonly bus: EventBus,
    private readonly sound: SoundEngine,
    private readonly fx: EffectsManager,
  ) {
    this.traceAnchorMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.35, 24),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.72,
      }),
    );
    this.traceAnchorMesh.rotation.x = -Math.PI / 2;
    this.traceAnchorMesh.position.y = 0.04;
    this.traceAnchorMesh.visible = false;
    scene.add(this.traceAnchorMesh);
  }

  setMultiplayerHook(
    hook:
      | ((action: MpSkillAction, x: number, y: number, z: number, yaw: number, durationMs?: number) => void)
      | null,
  ): void {
    this.mpSkillHook = hook;
  }

  applyAuthoritativeSync(
    charges: number,
    maxCharges: number,
    cooldownMsLeft: number,
    maxCooldownMs: number,
  ): void {
    this.charges = Math.max(0, Math.min(maxCharges, charges));
    this.maxCharges = Math.max(0, maxCharges);
    this.cooldownRemaining = Math.max(0, cooldownMsLeft / 1000);
    if (maxCooldownMs > 0) {
      this.maxCooldown = maxCooldownMs / 1000;
    }
    this.emitHudState(false);
  }

  setRoadBlockerHooks(
    hooks: {
      onOpenTarget: (mode: 'road_blocker' | 'tar_bomb') => void;
      onCloseTarget: () => void;
    } | null,
  ): void {
    this.roadBlockerHooks = hooks;
  }

  reset(skillId: SkillId): void {
    this.cancelRoadBlockerTargeting();
    this.skillId = skillId;
    const meta = SKILLS_CATALOG[skillId];
    const isPassive = isPassiveSkill(skillId);
    const baseCd = this.defaultCooldownFor(skillId);
    this.apexCooldownQueue.length = 0;
    if (skillId === 'godlike_drifter') {
      this.maxCharges = 2;
      this.charges = 2;
      this.maxCooldown = 0;
      this.cooldownRemaining = 0;
    } else if (skillId === 'guardian') {
      this.maxCharges = 0;
      this.charges = 0;
      this.maxCooldown = 0;
      this.cooldownRemaining = 0;
    } else {
      this.maxCharges = isPassive ? 0 : (meta.maxCharges ?? 1);
      this.charges = isPassive ? 0 : 1;
      this.maxCooldown = baseCd;
      this.cooldownRemaining = !isPassive && this.charges < this.maxCharges ? baseCd : 0;
    }
    this.activeRemaining = 0;
    this.maxActive = 0;
    this.disabledRemaining = 0;
    this.gasLevel = 1.0;
    this.gasIdleRemaining = 0;
    this.isAccelerating = false;
    this.gasDepleted = false;
    this.roleModelWantedSec = 0;
    this.apexImmuneRemaining = 0;
    this.scavengerCooldownRemaining = 0;
    this.adrenalinePct = 0;
    this.lastShield = 0;
    this.lastMaxShield = skillId === 'guardian' ? 25 : 0;
    this.traceHistory.length = 0;
    this.traceSampleAccum = 0;
    this.tarDropAccum = 0;
    this.traceAnchorMesh.visible = false;
    this.emitHudState(false);
  }

  onRespawn(player: SikeKarController): void {
    this.cancelRoadBlockerTargeting();
    this.apexCooldownQueue.length = 0;
    if (this.skillId === 'godlike_drifter') {
      this.charges = 2;
      this.cooldownRemaining = 0;
      this.maxCooldown = 0;
    }
    this.activeRemaining = 0;
    this.maxActive = 0;
    this.disabledRemaining = 0;
    this.roleModelWantedSec = 0;
    this.apexImmuneRemaining = 0;
    this.scavengerCooldownRemaining = 0;
    this.adrenalinePct = 0;
    this.lastShield = 0;
    this.lastMaxShield = this.skillId === 'guardian' ? 25 : 0;
    this.gasLevel = 1.0;
    this.gasIdleRemaining = 0;
    this.isAccelerating = false;
    this.gasDepleted = false;
    player.setAccelerateActive(false);
    player.setPassiveSuppressed(false);
    player.setBruteActive(false);
    player.setPoliceDisguiseActive(false);
    player.setTarCastSlowFactor(1.0);
    player.setApexDrifterActive(false, false);
    player.resetGuardianState();
    this.emitHudState(false);
  }

  private defaultCooldownFor(id: SkillId): number {
    switch (id) {
      case 'boom':
        return 18.0;
      case 'jump':
        return 9.0;
      case 'time_trace':
        return 15.0;
      case 'tar':
        return 18.0;
      case 'invisible':
        return 20.0;
      case 'road_blocker':
        return 25.0;
      case 'brute':
        return 18.0;
      case 'thingyan_splash':
        return 14.0;
      case 'police_disguise':
        return 24.0;
      case 'tar_bomb':
        return 18.0;
      case 'accelerate':
      case 'guardian':
      case 'godlike_drifter':
      case 'role_model':
      case 'flash':
      case 'street_smart':
      case 'adrenaline':
      case 'scavenger':
        return 0;
    }
  }

  isInvisible(): boolean {
    return this.skillId === 'invisible' && this.activeRemaining > 0;
  }

  isPoliceDisguised(): boolean {
    return this.skillId === 'police_disguise' && this.activeRemaining > 0;
  }

  isStreetSmartActive(): boolean {
    return this.skillId === 'street_smart' && this.disabledRemaining <= 0;
  }

  isScavengerActive(): boolean {
    return this.skillId === 'scavenger' && this.disabledRemaining <= 0;
  }

  canTriggerScavengerCrate(hasEquippedItem: boolean): boolean {
    return (
      this.skillId === 'scavenger' &&
      this.disabledRemaining <= 0 &&
      this.scavengerCooldownRemaining <= 0 &&
      !hasEquippedItem
    );
  }

  markScavengerCrateUsed(): void {
    this.scavengerCooldownRemaining = 10.0;
    this.emitHudState(false);
  }

  cancelActiveOnWreck(player: SikeKarController): void {
    this.cancelRoadBlockerTargeting();
    if (this.skillId === 'tar' && this.activeRemaining > 0) {
      this.finishTarActive();
      this.mpSkillHook?.('tar_stop', player.position.x, player.position.y, player.position.z, player.yaw);
    } else if (this.skillId === 'invisible' && this.activeRemaining > 0) {
      player.mesh.setStealthVisual(false);
    } else if (this.skillId === 'police_disguise' && this.activeRemaining > 0) {
      player.setPoliceDisguiseActive(false);
    }
    this.isAccelerating = false;
    player.setAccelerateActive(false);
    player.setPassiveSuppressed(false);
    player.setBruteActive(false);
    player.setPoliceDisguiseActive(false);
    player.setTarCastSlowFactor(1.0);
    player.setApexDrifterActive(false, false);
    this.activeRemaining = 0;
    this.maxActive = 0;
    this.disabledRemaining = 0;
    this.roleModelWantedSec = 0;
    this.apexImmuneRemaining = 0;
    this.scavengerCooldownRemaining = 0;
    this.adrenalinePct = 0;
    this.lastShield = 0;
    this.tarDropAccum = 0;
    this.traceHistory.length = 0;
    this.traceSampleAccum = 0;
    this.traceAnchorMesh.visible = false;
    this.emitHudState(false);
  }

  /** Silences and interrupts any active spell or passive perk for `seconds` (e.g. rival EMP). */
  disableFor(seconds: number, player: SikeKarController): void {
    if (seconds <= 0) return;
    this.cancelRoadBlockerTargeting();
    this.isAccelerating = false;
    this.apexImmuneRemaining = 0;
    player.setAccelerateActive(false);
    player.setPassiveSuppressed(true);
    player.setBruteActive(false);
    player.setTarCastSlowFactor(1.0);
    player.setApexDrifterActive(false, false);
    if (this.skillId === 'tar' && this.activeRemaining > 0) {
      this.finishTarActive();
      this.tarDropAccum = 0;
      this.mpSkillHook?.('tar_stop', player.position.x, player.position.y, player.position.z, player.yaw);
    } else if (this.skillId === 'invisible' && this.activeRemaining > 0) {
      player.mesh.setStealthVisual(false);
      this.activeRemaining = 0;
      this.maxActive = 0;
    } else if (this.skillId === 'police_disguise' && this.activeRemaining > 0) {
      player.setPoliceDisguiseActive(false);
      this.fx.spawnDisguisePuff(player.position);
      this.activeRemaining = 0;
      this.maxActive = 0;
    } else if (this.activeRemaining > 0) {
      if (this.skillId === 'boom') {
        player.boostTimer = 0;
        player.boostPower = 0;
        player.invulnTimer = Math.min(player.invulnTimer, player.spawnProtectTimer);
      }
      this.activeRemaining = 0;
      this.maxActive = 0;
    }
    this.disabledRemaining = Math.max(this.disabledRemaining, seconds);
    this.emitHudState(false);
  }

  setRoleModelWantedSec(sec: number): void {
    this.roleModelWantedSec = Math.max(0, sec);
  }

  onApexDriftExit(
    tier: ApexDriftTier,
    player: SikeKarController,
    onCameraTrauma: (amount: number) => void,
  ): void {
    if (
      this.skillId !== 'godlike_drifter' ||
      this.disabledRemaining > 0 ||
      player.wreckedLocked ||
      this.charges <= 0
    ) {
      return;
    }
    const duration = tier === 4 ? 8.0 : tier === 3 ? 5.0 : 3.0;
    const cd = tier === 4 ? 20.0 : tier === 3 ? 14.0 : 5.0;
    const grantsImmune = tier >= 3;
    const label = tier === 4 ? 'GOD-LIKE APEX' : tier === 3 ? 'MONSTER APEX' : 'SUPER APEX';

    this.charges = Math.max(0, this.charges - 1);
    if (this.cooldownRemaining <= 0) {
      this.maxCooldown = cd;
      this.cooldownRemaining = cd;
    } else {
      this.apexCooldownQueue.push(cd);
    }

    this.activeRemaining = Math.max(this.activeRemaining, duration);
    this.maxActive = Math.max(this.maxActive, this.activeRemaining);
    if (grantsImmune) {
      this.apexImmuneRemaining = Math.max(this.apexImmuneRemaining, duration);
    }
    player.setApexDrifterActive(true, this.apexImmuneRemaining > 0);
    this.sound.playBoost(true);
    this.fx.spawnBoostBurst(player.position, true);
    this.fx.spawnSkillVfx('godlike_drifter', player.position);
    this.fx.spawnOverheadSkillIcon('godlike_drifter', () => player.position);
    onCameraTrauma(tier === 4 ? 0.36 : tier === 3 ? 0.28 : 0.22);
    this.bus.emit('popup', {
      text: grantsImmune
        ? `${label}! ${duration}s IMMUNE + BOOST`
        : `${label}! ${duration}s SPEED + RAM`,
      tone: 'gold',
    });
    this.mpSkillHook?.(
      'apex_drifter',
      player.position.x,
      player.position.y,
      player.position.z,
      player.yaw,
      Math.round(duration * 1000),
    );
    this.emitHudState(false);
  }

  reduceCooldownByFraction(fraction = 0.4): void {
    if (this.skillId === 'accelerate') {
      if (this.gasLevel < 1 || this.gasIdleRemaining > 0) {
        this.gasLevel = Math.min(1, this.gasLevel + fraction);
        this.gasIdleRemaining = 0;
        this.sound.playPickup();
        this.emitHudState(false);
      }
      return;
    }
    if (isPassiveSkill(this.skillId)) return;
    if (this.charges >= this.maxCharges || this.cooldownRemaining <= 0) return;

    const baseCd = this.defaultCooldownFor(this.skillId);
    const refCd = this.maxCooldown > 0 ? this.maxCooldown : baseCd;
    let reduction = refCd * fraction;
    let gainedCharge = false;

    while (reduction > 0 && this.charges < this.maxCharges && this.cooldownRemaining > 0) {
      if (reduction >= this.cooldownRemaining) {
        reduction -= this.cooldownRemaining;
        this.charges += 1;
        gainedCharge = true;
        this.maxCooldown = baseCd;
        this.cooldownRemaining = this.charges < this.maxCharges ? baseCd : 0;
      } else {
        this.cooldownRemaining -= reduction;
        reduction = 0;
      }
    }

    if (gainedCharge || this.cooldownRemaining === 0) {
      this.sound.playPickup();
    }
    this.emitHudState(false);
  }

  tryActivate(
    player: SikeKarController,
    police: PoliceManager,
    world: TownWorld,
    nearestCopDist: number,
    onCameraTrauma: (amount: number) => void,
  ): void {
    if (isPassiveSkill(this.skillId)) return;
    if (this.disabledRemaining > 0) {
      this.bus.emit('popup', {
        text: `ABILITIES JAMMED (${this.disabledRemaining.toFixed(1)}s)`,
        tone: 'danger',
      });
      return;
    }

    const isBeingRammed = nearestCopDist < 6.0 || player.timeSincePoliceHit < 1.2;

    // Tar toggle deactivation while active
    if (this.skillId === 'tar' && this.activeRemaining > 0) {
      this.finishTarActive();
      player.setTarCastSlowFactor(1.0);
      this.mpSkillHook?.('tar_stop', player.position.x, player.position.y, player.position.z, player.yaw);
      this.bus.emit('popup', { text: 'TAR STOPPED — SHORT COOLDOWN', tone: 'gold' });
      this.emitHudState(isBeingRammed);
      return;
    }

    if ((this.skillId === 'road_blocker' || this.skillId === 'tar_bomb') && this.targetingActive) {
      this.cancelRoadBlockerTargeting();
      return;
    }

    // Guardian Active/Passive hybrid detonate (shield-gated > 10, no charge pool)
    if (this.skillId === 'guardian') {
      if (player.guardianShield <= 10) {
        this.bus.emit('popup', { text: 'NEED >10 SHIELD TO DETONATE', tone: 'danger' });
        return;
      }
      const spent = player.consumeGuardianShield();
      const fullBlast = spent >= player.guardianMaxShield;
      this.lastShield = 0;
      this.sound.playExplosionBoom();
      this.fx.spawnSkillVfx('guardian', player.position);
      this.fx.spawnOverheadSkillIcon('guardian', () => player.position);
      onCameraTrauma(fullBlast ? 0.48 : 0.3);
      if (this.mpSkillHook) {
        this.mpSkillHook(
          'guardian_detonate',
          player.position.x,
          player.position.y,
          player.position.z,
          player.yaw,
        );
      } else {
        police.applyGuardianDetonate(player.position, spent, fullBlast, onCameraTrauma);
      }
      this.bus.emit('popup', {
        text: fullBlast ? `FULL SHIELD BLAST! (${spent} DMG)` : `SHIELD DETONATE! (${spent} DMG)`,
        tone: 'gold',
      });
      this.emitHudState(isBeingRammed);
      return;
    }

    if (this.charges <= 0 || this.activeRemaining > 0) return;

    switch (this.skillId) {
      case 'boom': {
        this.charges = Math.max(0, this.charges - 1);
        if (this.cooldownRemaining <= 0) {
          this.maxCooldown = 18.0;
          this.cooldownRemaining = 18.0;
        }
        this.maxActive = 2.0;
        this.activeRemaining = 2.0;

        player.boostTimer = 2.0;
        player.boostPower = 13.5;
        player.speed = Math.max(player.speed, 31.0);
        player.invulnTimer = Math.max(player.invulnTimer, 2.0);

        this.sound.playExplosionBoom();
        this.fx.spawnBoostBurst(player.position, true);
        this.fx.spawnSkillVfx('boom', player.position);
        this.fx.spawnOverheadSkillIcon('boom', () => player.position);
        onCameraTrauma(0.45);
        if (this.mpSkillHook) {
          this.mpSkillHook('boom', player.position.x, player.position.y, player.position.z, player.yaw);
        } else {
          this.blastNearbyCops(player, police, onCameraTrauma);
        }
        this.bus.emit('popup', {
          text: isBeingRammed ? 'BOOM SHOCKWAVE!' : 'BOOM BOOST!',
          tone: 'gold',
        });
        break;
      }

      case 'jump': {
        if (player.isAirborne) return;
        this.charges = Math.max(0, this.charges - 1);
        this.maxActive = 0;
        this.activeRemaining = 0;
        player.launchJump(12.2, 12.5);
        this.sound.playJump();
        this.fx.spawnBoostBurst(player.position, false);
        this.fx.spawnSkillVfx('jump', player.position);
        this.fx.spawnOverheadSkillIcon('jump', () => player.position);
        this.mpSkillHook?.('jump', player.position.x, player.position.y, player.position.z, player.yaw);

        if (isBeingRammed) {
          police.bustedProgress = 0;
          this.bus.emit('bustedChanged', { progress: 0 });
          if (this.cooldownRemaining <= 0) {
            this.maxCooldown = 18.0;
            this.cooldownRemaining = 18.0;
          } else {
            this.cooldownRemaining = Math.min(18.0, this.cooldownRemaining + 9.0);
            this.maxCooldown = Math.max(this.maxCooldown, this.cooldownRemaining);
          }
          this.bus.emit('popup', { text: 'ESCAPE JUMP! (+9s CD)', tone: 'danger' });
        } else {
          if (this.cooldownRemaining <= 0) {
            this.maxCooldown = 9.0;
            this.cooldownRemaining = 9.0;
          }
          this.bus.emit('popup', { text: 'JUMP!', tone: 'gold' });
        }
        break;
      }

      case 'time_trace': {
        if (this.traceHistory.length === 0) return;
        this.charges = 0;
        const target = this.traceHistory[0];
        this.fx.spawnImpactBurst(player.position, 14);
        this.fx.spawnSkillVfx('time_trace', player.position);

        player.position.set(target.x, target.y, target.z);
        player.verticalVel = 0;
        player.isAirborne = false;
        player.yaw = target.yaw;
        player.moveYaw = target.moveYaw;
        player.speed = target.speed;
        player.health = Math.max(player.health, target.health);
        player.invulnTimer = 0.9;
        player.syncTransform();
        player.emitHealthChanged();

        police.bustedProgress = 0;
        this.bus.emit('bustedChanged', { progress: 0 });
        this.mpSkillHook?.('time_trace', player.position.x, player.position.y, player.position.z, player.yaw);

        this.traceHistory.length = 0;
        this.traceAnchorMesh.visible = false;
        this.maxCooldown = 15.0;
        this.cooldownRemaining = 15.0;
        this.sound.playTimeWarp();
        this.fx.spawnBoostBurst(player.position, false);
        this.fx.spawnSkillVfx('time_trace', player.position);
        this.fx.spawnOverheadSkillIcon('time_trace', () => player.position);
        onCameraTrauma(0.28);
        this.bus.emit('popup', { text: 'TIME TRACE! REWOUND 3S', tone: 'heal' });
        break;
      }

      case 'tar': {
        this.charges = 0;
        this.maxActive = 10.0;
        this.activeRemaining = 10.0;
        this.tarDropAccum = 0;
        // Drop first puddle right behind rear wheel immediately (ground level only)
        forwardFromYaw(player.yaw, this.tmpFwd);
        const dropX = player.position.x - this.tmpFwd.x * 2.2;
        const dropZ = player.position.z - this.tmpFwd.z * 2.2;
        if (player.position.y < 0.5) {
          world.spawnTarPuddle(dropX, dropZ, 0.65);
        }
        this.mpSkillHook?.('tar_start', player.position.x, player.position.y, player.position.z, player.yaw);
        if (player.position.y < 0.5) {
          this.mpSkillHook?.('tar_drop', dropX, player.position.y, dropZ, player.yaw);
        }
        this.sound.playImpact(0.35);
        this.fx.spawnSkillVfx('tar', player.position);
        this.fx.spawnOverheadSkillIcon('tar', () => player.position);
        this.bus.emit('popup', { text: 'SPILLING TAR! PRESS AGAIN TO STOP', tone: 'gold' });
        break;
      }

      case 'invisible': {
        this.charges = 0;
        this.maxCooldown = 20.0;
        this.cooldownRemaining = 20.0;
        this.maxActive = 5.5;
        this.activeRemaining = 5.5;
        player.mesh.setStealthVisual(true);
        police.bustedProgress = 0;
        this.bus.emit('bustedChanged', { progress: 0 });
        this.mpSkillHook?.('invisible', player.position.x, player.position.y, player.position.z, player.yaw);
        this.sound.playStealth();
        this.fx.spawnSkillVfx('invisible', player.position);
        this.fx.spawnOverheadSkillIcon('invisible', () => player.position);
        this.bus.emit('popup', { text: 'INVISIBLE! POLICE LOST SIGHT', tone: 'heal' });
        break;
      }

      case 'road_blocker': {
        this.targetingActive = true;
        this.roadBlockerHooks?.onOpenTarget('road_blocker');
        break;
      }

      case 'tar_bomb': {
        this.targetingActive = true;
        this.roadBlockerHooks?.onOpenTarget('tar_bomb');
        break;
      }

      case 'thingyan_splash': {
        this.charges = 0;
        this.maxCooldown = 14.0;
        this.cooldownRemaining = 14.0;
        const reach = 14.0;
        const halfAngleRad = (38 * Math.PI) / 180;
        const cleared =
          player.position.y < 1.5
            ? world.clearTarInCone(
                player.position.x,
                player.position.z,
                player.yaw,
                reach,
                halfAngleRad,
              )
            : 0;
        this.sound.playWaterSplash();
        this.fx.spawnWaterCone(player.position, player.yaw, reach, halfAngleRad);
        this.fx.spawnSkillVfx('thingyan_splash', player.position);
        this.fx.spawnOverheadSkillIcon('thingyan_splash', () => player.position);
        if (this.mpSkillHook) {
          this.mpSkillHook(
            'thingyan_splash',
            player.position.x,
            player.position.y,
            player.position.z,
            player.yaw,
          );
          this.bus.emit('popup', {
            text: cleared > 0 ? `THINGYAN SPLASH! CLEARED ${cleared} TAR` : 'THINGYAN SPLASH!',
            tone: 'gold',
          });
        } else {
          const blinded = police.applyThingyanSplash(
            player.position,
            player.yaw,
            reach,
            halfAngleRad,
            3.5,
          );
          this.bus.emit('popup', {
            text:
              blinded > 0
                ? `SPLASHED ${blinded} COP${blinded > 1 ? 'S' : ''}!`
                : cleared > 0
                  ? `CLEARED ${cleared} TAR!`
                  : 'THINGYAN SPLASH!',
            tone: 'gold',
          });
        }
        break;
      }

      case 'police_disguise': {
        this.charges = 0;
        this.maxCooldown = 24.0;
        this.cooldownRemaining = 24.0;
        this.maxActive = 5.0;
        this.activeRemaining = 5.0;
        player.setPoliceDisguiseActive(true);
        police.bustedProgress = 0;
        this.bus.emit('bustedChanged', { progress: 0 });
        this.sound.playDisguisePuff();
        this.fx.spawnDisguisePuff(player.position);
        this.fx.spawnSkillVfx('police_disguise', player.position);
        this.fx.spawnOverheadSkillIcon('police_disguise', () => player.position);
        this.mpSkillHook?.(
          'police_disguise',
          player.position.x,
          player.position.y,
          player.position.z,
          player.yaw,
          5000,
        );
        this.bus.emit('popup', { text: 'POLICE DISGUISE! 5s UNDERCOVER', tone: 'gold' });
        break;
      }

      case 'brute': {
        this.charges = 0;
        this.maxCooldown = 18.0;
        this.cooldownRemaining = 18.0;
        this.maxActive = 6.0;
        this.activeRemaining = 6.0;
        player.setBruteActive(true);
        this.sound.playBoost(true);
        this.sound.playImpact(0.7);
        this.fx.spawnSkillVfx('brute', player.position);
        this.fx.spawnOverheadSkillIcon('brute', () => player.position);
        onCameraTrauma(0.32);
        this.mpSkillHook?.('brute', player.position.x, player.position.y, player.position.z, player.yaw, 6000);
        this.bus.emit('popup', { text: 'JUGGERNAUT! 6s HEAVY RAM', tone: 'gold' });
        break;
      }

      case 'accelerate':
      case 'godlike_drifter':
      case 'role_model':
      case 'flash':
      case 'street_smart':
      case 'adrenaline':
      case 'scavenger': {
        // Passive spells trigger automatically by driving state or condition
        break;
      }
    }

    this.emitHudState(isBeingRammed);
  }

  confirmRoadBlocker(
    x: number,
    z: number,
    spanAxis: RoadBlockerSpanAxis,
    world: TownWorld,
    player: SikeKarController,
    onCameraTrauma: (amount: number) => void,
  ): boolean {
    if (
      this.skillId !== 'road_blocker' ||
      !this.targetingActive ||
      this.disabledRemaining > 0 ||
      this.charges <= 0
    ) {
      this.cancelRoadBlockerTargeting();
      return false;
    }

    this.targetingActive = false;
    this.charges = Math.max(0, this.charges - 1);
    if (this.cooldownRemaining <= 0) {
      this.maxCooldown = 25.0;
      this.cooldownRemaining = 25.0;
    }
    world.spawnRoadBlocker(x, z, spanAxis, ROAD_BLOCKER_DURATION_SEC);
    this.mpSkillHook?.('road_blocker', x, 0, z, spanAxis === 'x' ? 0 : Math.PI * 0.5);
    this.sound.playImpact(0.75);
    this.fx.spawnSkillVfx('road_blocker', new THREE.Vector3(x, 0, z));
    this.fx.spawnOverheadSkillIcon('road_blocker', () => player.position);
    onCameraTrauma(0.22);
    this.bus.emit('popup', { text: 'ROAD BLOCKER DEPLOYED! (5s)', tone: 'gold' });
    this.emitHudState(false);
    return true;
  }

  confirmTarBomb(
    x: number,
    z: number,
    world: TownWorld,
    player: SikeKarController,
    onCameraTrauma: (amount: number) => void,
  ): boolean {
    if (
      this.skillId !== 'tar_bomb' ||
      !this.targetingActive ||
      this.disabledRemaining > 0 ||
      this.charges <= 0
    ) {
      this.cancelRoadBlockerTargeting();
      return false;
    }

    this.targetingActive = false;
    this.charges = 0;
    this.maxCooldown = 18.0;
    this.cooldownRemaining = 18.0;
    if (this.mpSkillHook) {
      this.mpSkillHook('tar_bomb', x, 0, z, 0);
    } else {
      world.spawnTarBombTelegraph(x, z, 1.2, 10.0, 10.0, 0);
    }
    this.sound.playTarBombDrop();
    this.fx.spawnSkillVfx('tar_bomb', new THREE.Vector3(x, 0, z));
    this.fx.spawnOverheadSkillIcon('tar_bomb', () => player.position);
    onCameraTrauma(0.2);
    this.bus.emit('popup', { text: 'TAR-BOMB INCOMING! (1.2s)', tone: 'gold' });
    this.emitHudState(false);
    return true;
  }

  cancelRoadBlockerTargeting(): void {
    if (!this.targetingActive) return;
    this.targetingActive = false;
    this.roadBlockerHooks?.onCloseTarget();
    this.emitHudState(false);
  }

  updateAccelerate(
    dt: number,
    driftHeld: boolean,
    _steer: number,
    brake: number,
    player: SikeKarController,
    dedicatedAccelHeld = false,
  ): void {
    if (this.skillId !== 'accelerate') {
      if (this.isAccelerating) {
        this.isAccelerating = false;
      }
      player.setAccelerateActive(false);
      return;
    }

    const prevActive = this.isAccelerating;
    const wantsAccel = dedicatedAccelHeld || driftHeld;
    if (!wantsAccel || this.gasLevel >= 0.15) {
      this.gasDepleted = false;
    }
    const canBoost =
      wantsAccel &&
      !this.gasDepleted &&
      brake <= 0.05 &&
      this.disabledRemaining <= 0 &&
      !player.wreckedLocked &&
      this.gasLevel > 0.001;

    if (canBoost) {
      if (!prevActive) {
        this.sound.playBoost(false);
        this.fx.spawnSkillVfx('accelerate', player.position);
      }
      this.isAccelerating = true;
      this.gasLevel = Math.max(0, this.gasLevel - dt / ACCELERATE_DRAIN_SEC);
      this.gasIdleRemaining = ACCELERATE_IDLE_DELAY_SEC;
      if (this.gasLevel <= 0.001) {
        this.gasLevel = 0;
        this.gasDepleted = true;
        this.isAccelerating = false;
        this.bus.emit('popup', { text: 'GAS EMPTY! RECOVERING IN 2.5s', tone: 'danger' });
      }
    } else {
      this.isAccelerating = false;
      if (this.gasLevel < 1) {
        if (this.gasIdleRemaining > 0) {
          this.gasIdleRemaining = Math.max(0, this.gasIdleRemaining - dt);
        } else {
          this.gasLevel = Math.min(1, this.gasLevel + dt / ACCELERATE_RECHARGE_SEC);
        }
      }
    }

    player.setAccelerateActive(this.isAccelerating);
    if (prevActive !== this.isAccelerating) {
      this.emitHudState(false);
    }
  }

  private finishTarActive(): void {
    const usedFraction =
      this.maxActive > 0 ? THREE.MathUtils.clamp((this.maxActive - this.activeRemaining) / this.maxActive, 0, 1) : 1;
    const scaledCd = 3.5 + usedFraction * 14.5;
    this.activeRemaining = 0;
    this.maxActive = 0;
    this.maxCooldown = scaledCd;
    this.cooldownRemaining = scaledCd;
  }

  private blastNearbyCops(
    player: SikeKarController,
    police: PoliceManager,
    onCameraTrauma: (amount: number) => void,
  ): void {
    for (const cop of police.units) {
      if (cop.destroyed || cop.stunTimer > 2.5) continue;
      if (Math.abs(cop.pos.y - player.position.y) > 2.0) continue;
      const dx = cop.pos.x - player.position.x;
      const dz = cop.pos.z - player.position.z;
      const distSq = dx * dx + dz * dz;
      if (distSq < 6.8 * 6.8 && distSq > 1e-5) {
        const d = Math.sqrt(distSq);
        this.tmpPush.set(dx / d, 0, dz / d);
        cop.pos.x += this.tmpPush.x * 1.4;
        cop.pos.z += this.tmpPush.z * 1.4;
        cop.vel.copy(this.tmpPush).multiplyScalar(25);
        cop.speed = 25;
        cop.yaw = Math.atan2(-this.tmpPush.x, -this.tmpPush.z);
        cop.stunTimer = 3.2;
        police.damageCop(cop, 45, onCameraTrauma);
        this.fx.spawnImpactBurst(cop.pos, 16);
        onCameraTrauma(0.35);
      }
    }
  }

  update(
    dt: number,
    player: SikeKarController,
    _police: PoliceManager,
    world: TownWorld,
    nearestCopDist: number,
    _onCameraTrauma: (amount: number) => void,
  ): void {
    const isBeingRammed = nearestCopDist < 6.0 || player.timeSincePoliceHit < 1.2;

    if (this.disabledRemaining > 0) {
      this.disabledRemaining = Math.max(0, this.disabledRemaining - dt);
      if (this.disabledRemaining === 0) {
        player.setPassiveSuppressed(false);
      }
    }

    if (this.scavengerCooldownRemaining > 0) {
      this.scavengerCooldownRemaining = Math.max(0, this.scavengerCooldownRemaining - dt);
    }
    this.adrenalinePct = player.getAdrenalineTier().bonusPct;

    if (this.apexImmuneRemaining > 0) {
      this.apexImmuneRemaining = Math.max(0, this.apexImmuneRemaining - dt);
    }

    // 1. Active skill & timed passive behaviors
    if (this.activeRemaining > 0) {
      this.activeRemaining = Math.max(0, this.activeRemaining - dt);

      if (this.skillId === 'tar') {
        const usedFrac =
          this.maxActive > 0
            ? THREE.MathUtils.clamp((this.maxActive - this.activeRemaining) / this.maxActive, 0, 1)
            : 1;
        player.setTarCastSlowFactor(1.0 - 0.3 * usedFrac);
        this.tarDropAccum += dt;
        if (this.tarDropAccum >= 0.22 && Math.abs(player.speed) > 1.5 && player.position.y < 0.5) {
          this.tarDropAccum = 0;
          forwardFromYaw(player.yaw, this.tmpFwd);
          const dropX = player.position.x - this.tmpFwd.x * 2.2;
          const dropZ = player.position.z - this.tmpFwd.z * 2.2;
          world.spawnTarPuddle(dropX, dropZ, 0.65);
          this.mpSkillHook?.('tar_drop', dropX, player.position.y, dropZ, player.yaw);
        }
        if (this.activeRemaining === 0) {
          this.finishTarActive();
          player.setTarCastSlowFactor(1.0);
          this.mpSkillHook?.('tar_stop', player.position.x, player.position.y, player.position.z, player.yaw);
          this.bus.emit('popup', { text: 'TAR DEPLETED', tone: 'gold' });
        }
      } else if (this.skillId === 'invisible' && this.activeRemaining === 0) {
        player.mesh.setStealthVisual(false);
        this.bus.emit('popup', { text: 'VISIBLE — COPS ALERTED!', tone: 'danger' });
      } else if (this.skillId === 'brute' && this.activeRemaining === 0) {
        player.setBruteActive(false);
      } else if (this.skillId === 'police_disguise' && this.activeRemaining === 0) {
        player.setPoliceDisguiseActive(false);
        this.sound.playDisguisePuff();
        this.fx.spawnDisguisePuff(player.position);
        this.bus.emit('popup', { text: 'DISGUISE ENDED!', tone: 'danger' });
      } else if (this.skillId === 'godlike_drifter') {
        if (this.activeRemaining === 0) {
          this.apexImmuneRemaining = 0;
          player.setApexDrifterActive(false, false);
        } else {
          player.setApexDrifterActive(true, this.apexImmuneRemaining > 0);
        }
      }
    } else if (this.skillId === 'tar' && player.tarCastSlowFactor < 1.0) {
      player.setTarCastSlowFactor(1.0);
    }

    if (this.skillId === 'guardian') {
      const prevShield = player.guardianShield;
      player.stepGuardianShield(dt);
      if (prevShield < player.guardianMaxShield && player.guardianShield >= player.guardianMaxShield) {
        this.fx.spawnSkillVfx('guardian', player.position);
        this.fx.spawnOverheadSkillIcon('guardian', () => player.position);
        this.sound.playPickup();
      }
    }
    this.lastShield = player.guardianShield;
    this.lastMaxShield = this.skillId === 'guardian' ? player.guardianMaxShield : 0;

    // 2. Sequential charge cooldown tick (Tar waits until active spilling ends before cooling down)
    if (!(this.skillId === 'tar' && this.activeRemaining > 0)) {
      if (this.charges < this.maxCharges && this.cooldownRemaining > 0) {
        this.cooldownRemaining -= dt;
        while (this.cooldownRemaining <= 0 && this.charges < this.maxCharges) {
          const overflow = -this.cooldownRemaining;
          this.charges += 1;
          if (this.skillId === 'godlike_drifter') {
            if (this.charges < this.maxCharges) {
              const nextCd = this.apexCooldownQueue.shift() ?? 5.0;
              this.maxCooldown = nextCd;
              this.cooldownRemaining = Math.max(0, nextCd - overflow);
            } else {
              this.cooldownRemaining = 0;
              this.maxCooldown = 0;
              this.apexCooldownQueue.length = 0;
            }
          } else {
            const baseCd = this.defaultCooldownFor(this.skillId);
            this.maxCooldown = baseCd;
            if (this.charges < this.maxCharges) {
              this.cooldownRemaining = Math.max(0, baseCd - overflow);
            } else {
              this.cooldownRemaining = 0;
            }
          }
        }
      }
    }

    // 3. Time Trace 3-second history sampling
    if (this.skillId === 'time_trace' && !player.wreckedLocked) {
      this.traceSampleAccum += dt;
      if (this.traceSampleAccum >= 0.05) {
        this.traceSampleAccum = 0;
        this.traceHistory.push({
          x: player.position.x,
          y: player.position.y,
          z: player.position.z,
          yaw: player.yaw,
          moveYaw: player.moveYaw,
          speed: player.speed,
          health: player.health,
        });
        if (this.traceHistory.length > 60) {
          this.traceHistory.shift();
        }
      }
      if (this.charges > 0 && this.traceHistory.length > 0) {
        const oldest = this.traceHistory[0];
        this.traceAnchorMesh.position.set(oldest.x, oldest.y + 0.05, oldest.z);
        this.traceAnchorMesh.visible = true;
      } else {
        this.traceAnchorMesh.visible = false;
      }
    } else {
      this.traceAnchorMesh.visible = false;
    }

    // Throttle UI emissions smoothly (~15 Hz) or when state changes
    this.lastEmitTime += dt;
    if (this.lastEmitTime >= 0.066) {
      this.lastEmitTime = 0;
      this.emitHudState(isBeingRammed);
    }
  }

  getHudState(isBeingRammed: boolean): SkillHudState {
    const meta = SKILLS_CATALOG[this.skillId];
    const isPassive = isPassiveSkill(this.skillId);
    let highlight: SkillHighlight = 'none';
    let passiveStatusText = '';
    let passiveAlert = false;

    const guardianDetonateReady =
      this.skillId === 'guardian' && this.disabledRemaining <= 0 && this.lastShield > 10;

    if (isPassive) {
      switch (this.skillId) {
        case 'accelerate': {
          if (this.isAccelerating) {
            passiveStatusText = 'NITRO';
            highlight = 'active_toggle';
          } else if (this.gasLevel <= 0.005) {
            passiveStatusText = 'EMPTY';
            passiveAlert = true;
          } else if (this.gasLevel < 0.995) {
            passiveStatusText = `${Math.round(this.gasLevel * 100)}%`;
          } else {
            passiveStatusText = 'NITRO';
          }
          break;
        }
        case 'godlike_drifter': {
          if (this.activeRemaining > 0) {
            passiveStatusText = `APEX ${this.activeRemaining.toFixed(1)}s`;
            highlight = 'active_toggle';
          } else if (this.charges <= 0 && this.cooldownRemaining > 0) {
            passiveStatusText = `CD ${Math.ceil(this.cooldownRemaining)}s`;
          } else {
            passiveStatusText = `×${this.charges} READY`;
          }
          break;
        }
        case 'role_model': {
          if (this.roleModelWantedSec > 0.05) {
            passiveStatusText = `WANTED ${Math.ceil(this.roleModelWantedSec)}s`;
            passiveAlert = true;
          } else {
            passiveStatusText = 'SAFE';
          }
          break;
        }
        case 'flash':
          passiveStatusText = 'BLITZ';
          break;
        case 'street_smart':
          passiveStatusText = '×2 / FAST';
          break;
        case 'adrenaline':
          if (this.adrenalinePct > 0) {
            passiveStatusText = `+${this.adrenalinePct}% SPD`;
            highlight = 'active_toggle';
          } else {
            passiveStatusText = 'READY';
          }
          break;
        case 'scavenger':
          if (this.scavengerCooldownRemaining > 0.05) {
            passiveStatusText = `CD ${Math.ceil(this.scavengerCooldownRemaining)}s`;
          } else {
            passiveStatusText = 'LOOT RDY';
          }
          break;
      }
    }

    let badgeText = isPassive ? passiveStatusText : 'READY [E]';

    if (this.disabledRemaining > 0) {
      badgeText = `JAM ${this.disabledRemaining.toFixed(1)}s`;
      highlight = 'none';
    } else if (isPassive) {
      badgeText = passiveStatusText;
    } else if (this.skillId === 'guardian') {
      if (this.lastShield >= 25) {
        badgeText = 'FULL BLAST [E]';
        highlight = 'rammed_boost';
      } else if (this.lastShield > 10) {
        badgeText = 'DETONATE [E]';
        highlight = 'active_toggle';
      } else {
        badgeText = `SHD ${Math.floor(this.lastShield)}/25`;
      }
    } else if (this.targetingActive) {
      highlight = 'active_toggle';
      badgeText = 'AIM MAP';
    } else if (this.skillId === 'tar' && this.activeRemaining > 0) {
      highlight = 'active_toggle';
      badgeText = `STOP (${this.activeRemaining.toFixed(1)}s)`;
    } else if (this.activeRemaining > 0) {
      if (this.skillId === 'brute') highlight = 'active_toggle';
      badgeText = `${this.activeRemaining.toFixed(1)}s`;
    } else if (this.charges <= 0 && this.cooldownRemaining > 0) {
      badgeText = `${Math.ceil(this.cooldownRemaining)}s`;
    } else if (isBeingRammed && this.skillId === 'boom') {
      highlight = 'rammed_boost';
      badgeText = 'SHOCKWAVE!';
    } else if (isBeingRammed && this.skillId === 'jump') {
      highlight = 'rammed_penalty';
      badgeText = 'ESCAPE · +9s CD!';
    }

    return {
      skillId: this.skillId,
      kind: meta.kind,
      icon: meta.icon,
      name: meta.name,
      charges: this.charges,
      maxCharges: this.maxCharges,
      cooldownRemaining: this.cooldownRemaining,
      maxCooldown: this.maxCooldown,
      activeRemaining: this.activeRemaining,
      maxActive: this.maxActive,
      disabledRemaining: this.disabledRemaining,
      highlight,
      badgeText,
      gasLevel: this.gasLevel,
      gasIdleRemaining: this.gasIdleRemaining,
      isAccelerating: this.isAccelerating,
      targetingActive: this.targetingActive,
      isPassive,
      passiveStatusText,
      passiveAlert,
      shield: this.lastShield,
      maxShield: this.lastMaxShield,
      guardianDetonateReady,
    };
  }

  private emitHudState(isBeingRammed: boolean): void {
    this.bus.emit('skillChanged', this.getHudState(isBeingRammed));
  }
}
