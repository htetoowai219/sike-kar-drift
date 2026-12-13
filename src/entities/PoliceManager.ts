import * as THREE from 'three';
import {
  EventBus,
  POLICE_RADIUS,
  forwardFromYaw,
  normalizeAngle,
} from '../types';
import { TownWorld } from '../world/TownWorld';
import { SikeKarController } from '../physics/SikeKarController';
import { EffectsManager } from '../fx/EffectsManager';
import { SoundEngine } from '../audio/SoundEngine';
import type { PoliceUnitSnapshot } from '../shared/protocol';
import { createPoliceCarMesh, disposePoliceCarMesh } from './PoliceCarMesh';

export { createPoliceCarMesh };

export interface PoliceUnit {
  mesh: THREE.Group;
  wheels: THREE.Mesh[];
  redBeacon: THREE.Mesh;
  blueBeacon: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  speed: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  respawnTimer: number;
  stunTimer: number;
  blindTimer: number;
  stuckTimer: number;
  reverseTimer: number;
  smokeAccum: number;
  flankSign: number;
  tarExposure: number;
  crateSlowTimer: number;
  oilSlickCooldownTimer: number;
  patrolGoalNodeId: number;
  patrolStallTimer: number;
  isChasing: boolean;
  alertTimer: number;
}

const POLICE_DETECT_RADIUS = 42;
const POLICE_CHASE_PERSIST_SEC = 10.0;
const PATROL_ARRIVAL_RADIUS = 12.0;
const PATROL_MIN_GOAL_DIST = 110.0;
const PATROL_STALL_SEC = 4.0;

export class PoliceManager {
  readonly units: PoliceUnit[] = [];
  heatLevel = 1;
  copsJuked = 0;
  copsDestroyed = 0;
  bustedProgress = 0;

  private heatTimer = 0;
  private sirenFlashTimer = 0;
  private pursuitStarted = false;
  private readonly tmpFwd = new THREE.Vector3();
  private readonly mpTargets = new Map<number, { x: number; y: number; z: number; yaw: number; speed: number }>();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly world: TownWorld,
    private readonly bus: EventBus,
    private readonly fx: EffectsManager,
    private readonly sound: SoundEngine,
  ) {}

  reset(): void {
    for (const u of this.units) {
      this.scene.remove(u.mesh);
      disposePoliceCarMesh(u.mesh);
    }
    this.units.length = 0;
    this.heatLevel = 1;
    this.heatTimer = 0;
    this.copsJuked = 0;
    this.copsDestroyed = 0;
    this.bustedProgress = 0;
    this.pursuitStarted = false;
    this.mpTargets.clear();
    this.bus.emit('heatChanged', { heat: 1 });
    this.bus.emit('bustedChanged', { progress: 0 });
  }

  onPlayerRespawn(): void {
    this.bustedProgress = 0;
    this.bus.emit('bustedChanged', { progress: 0 });
    const claimed = this.getClaimedPatrolIds();
    for (const u of this.units) {
      if (u.destroyed) continue;
      u.isChasing = false;
      u.alertTimer = 0;
      const goal = this.pickWholeMapPatrolNode(u.pos, claimed);
      u.patrolGoalNodeId = goal;
      claimed.add(goal);
    }
  }

  syncMultiplayerState(
    dt: number,
    snapshots: PoliceUnitSnapshot[],
    heatLevel: number,
    localPlayerPos: THREE.Vector3,
    bustedProgress: number,
  ): { nearestDist: number; nearestActiveDist: number } {
    this.heatLevel = heatLevel;
    this.bustedProgress = bustedProgress;
    this.sirenFlashTimer += dt;
    const redBright = Math.floor(this.sirenFlashTimer * 7) % 2 === 0;

    while (this.units.length < snapshots.length) {
      const k = this.units.length;
      const snap = snapshots[k];
      this.spawnUnit(new THREE.Vector3(snap.x, snap.y, snap.z), k);
    }

    let nearestDist = Infinity;
    let nearestActiveDist = Infinity;

    for (let i = 0; i < snapshots.length; i++) {
      const snap = snapshots[i];
      const cop = this.units[i];
      if (!cop) continue;

      const wasDestroyed = cop.destroyed;
      cop.hp = snap.hp;
      cop.maxHp = snap.maxHp;
      cop.destroyed = snap.destroyed;
      cop.isChasing = snap.isChasing;
      cop.stunTimer = snap.stunned ? 1.0 : 0;
      cop.speed = snap.speed;

      this.mpTargets.set(snap.id, {
        x: snap.x,
        y: snap.y,
        z: snap.z,
        yaw: snap.yaw,
        speed: snap.speed,
      });

      const target = this.mpTargets.get(snap.id)!;
      const jumpDist = Math.hypot(target.x - cop.pos.x, target.z - cop.pos.z);
      if (wasDestroyed && !cop.destroyed) {
        cop.pos.set(target.x, target.y, target.z);
        cop.yaw = target.yaw;
      } else if (jumpDist > 14) {
        cop.pos.set(target.x, target.y, target.z);
        cop.yaw = target.yaw;
      } else {
        const blend = Math.min(1, dt * 15);
        cop.pos.x = THREE.MathUtils.lerp(cop.pos.x, target.x, blend);
        cop.pos.y = THREE.MathUtils.lerp(cop.pos.y, target.y, blend);
        cop.pos.z = THREE.MathUtils.lerp(cop.pos.z, target.z, blend);
        const yawDiff = normalizeAngle(target.yaw - cop.yaw);
        cop.yaw = normalizeAngle(cop.yaw + yawDiff * blend);
      }

      cop.mesh.visible = !cop.destroyed;
      cop.mesh.position.copy(cop.pos);
      cop.mesh.rotation.y = cop.yaw;

      const highIntensity = cop.isChasing ? 2.4 : 0.45;
      const lowIntensity = cop.isChasing ? 0.15 : 0.08;
      (cop.redBeacon.material as THREE.MeshStandardMaterial).emissiveIntensity = redBright
        ? highIntensity
        : lowIntensity;
      (cop.blueBeacon.material as THREE.MeshStandardMaterial).emissiveIntensity = redBright
        ? lowIntensity
        : highIntensity;

      if (!cop.destroyed) {
        for (const w of cop.wheels) {
          w.rotation.x -= (cop.speed / 0.36) * dt;
        }
        if (cop.stunTimer > 0) {
          cop.smokeAccum += dt;
          if (cop.smokeAccum >= 0.08) {
            cop.smokeAccum = 0;
            this.fx.spawnSmoke(cop.pos);
          }
        }
        const dist = cop.pos.distanceTo(localPlayerPos);
        if (cop.isChasing && dist < nearestDist) nearestDist = dist;
        if (Math.abs(localPlayerPos.y - cop.pos.y) < 1.6 && (cop.isChasing || dist < 15) && dist < nearestActiveDist) {
          nearestActiveDist = dist;
        }
      }
    }

    for (let i = snapshots.length; i < this.units.length; i++) {
      this.units[i].mesh.visible = false;
      this.units[i].destroyed = true;
    }

    return { nearestDist, nearestActiveDist };
  }

  private getClaimedPatrolIds(excludeCop?: PoliceUnit): Set<number> {
    const claimed = new Set<number>();
    for (const u of this.units) {
      if (u !== excludeCop && !u.destroyed) {
        claimed.add(u.patrolGoalNodeId);
      }
    }
    return claimed;
  }

  private pickWholeMapPatrolNode(excludePos: THREE.Vector3, claimedIds: Set<number>): number {
    const nodes = this.world.roadNodes;
    if (nodes.length === 0) return 0;

    const minDistSq = PATROL_MIN_GOAL_DIST * PATROL_MIN_GOAL_DIST;
    const distPool: number[] = [];
    const fallbackPool: number[] = [];

    for (const node of nodes) {
      if (claimedIds.has(node.id)) continue;
      fallbackPool.push(node.id);
      const dx = node.x - excludePos.x;
      const dz = node.z - excludePos.z;
      if (dx * dx + dz * dz >= minDistSq) {
        distPool.push(node.id);
      }
    }

    const pool =
      distPool.length > 0 ? distPool : fallbackPool.length > 0 ? fallbackPool : nodes.map((n) => n.id);
    return pool[Math.floor(Math.random() * pool.length)];
  }

  private targetPatrolCountForHeat(heat: number): number {
    switch (heat) {
      case 1:
        return 2;
      case 2:
        return 3;
      case 3:
        return 4;
      case 4:
        return 5;
      default:
        return 7;
    }
  }

  private spawnUnit(pos: THREE.Vector3, idxOffset: number): void {
    const { mesh, wheels, redBeacon, blueBeacon } = createPoliceCarMesh();
    mesh.position.copy(pos);
    this.scene.add(mesh);

    const patrolGoalNodeId = this.pickWholeMapPatrolNode(pos, this.getClaimedPatrolIds());
    this.units.push({
      mesh,
      wheels,
      redBeacon,
      blueBeacon,
      pos: pos.clone(),
      vel: new THREE.Vector3(),
      yaw: Math.PI, // facing South out of Police HQ
      speed: 0,
      hp: 100,
      maxHp: 100,
      destroyed: false,
      respawnTimer: 0,
      stunTimer: 0,
      blindTimer: 0,
      stuckTimer: 0,
      reverseTimer: 0,
      smokeAccum: 0,
      flankSign: idxOffset % 2 === 0 ? 1 : -1,
      tarExposure: 0,
      crateSlowTimer: 0,
      oilSlickCooldownTimer: 0,
      patrolGoalNodeId,
      patrolStallTimer: 0,
      isChasing: false,
      alertTimer: 0,
    });
  }

  private syncHeatCount(): void {
    if (!this.pursuitStarted) return;
    const needed = this.targetPatrolCountForHeat(this.heatLevel);
    for (let k = this.units.length; k < needed; k++) {
      // Spawn staggered right out of Police Station HQ (0, 0, -140)
      const offsetX = ((k % 3) - 1) * 4.5;
      const offsetZ = Math.floor(k / 3) * 5.5;
      this.spawnUnit(
        new THREE.Vector3(
          this.world.policeStationSpawn.x + offsetX,
          0,
          this.world.policeStationSpawn.z + offsetZ,
        ),
        k,
      );
    }
  }

  damageCop(cop: PoliceUnit, amount: number, onCameraTrauma?: (a: number) => void): boolean {
    if (cop.destroyed) return false;
    cop.hp = Math.max(0, cop.hp - amount);
    cop.isChasing = true;
    cop.alertTimer = POLICE_CHASE_PERSIST_SEC;
    this.bus.emit('floatingText', {
      worldPos: cop.pos.clone().add(new THREE.Vector3(0, 2.0, 0)),
      text: `-${Math.round(amount)}`,
      kind: 'hit_cop',
    });

    if (cop.hp <= 0) {
      cop.destroyed = true;
      cop.mesh.visible = false;
      cop.respawnTimer = 12.0;
      this.copsDestroyed += 1;
      this.copsJuked += 1;
      this.sound.playExplosionBoom();
      this.fx.spawnImpactBurst(cop.pos, 24);
      this.fx.triggerHitStop(75, 0.08);
      onCameraTrauma?.(0.42);
      this.bus.emit('scoreChanged', { score: 0, delta: 400 });
      this.bus.emit('popup', { text: 'COP WRECKED! +400', tone: 'gold' });
      return true;
    }
    return false;
  }

  update(
    dt: number,
    player: SikeKarController,
    heatIntervalSec: number,
    pursuitActive: boolean,
    playerInvisible: boolean,
    onCameraTrauma: (amount: number) => void,
  ): { nearestDist: number; nearestActiveDist: number; busted: boolean } {
    if (pursuitActive && !this.pursuitStarted) {
      this.pursuitStarted = true;
      this.syncHeatCount();
    }

    if (this.pursuitStarted) {
      this.heatTimer += dt;
      if (this.heatTimer >= heatIntervalSec && this.heatLevel < 5) {
        this.heatTimer = 0;
        this.heatLevel += 1;
        this.syncHeatCount();
        this.bus.emit('heatChanged', { heat: this.heatLevel });
        this.bus.emit('popup', { text: `HEAT LEVEL ${this.heatLevel}!`, tone: 'danger' });
      }
    }

    this.sirenFlashTimer += dt;
    const redBright = Math.floor(this.sirenFlashTimer * 7) % 2 === 0;

    let nearestDist = Infinity;
    let nearestActiveDist = Infinity;
    let copCatchingClose = false;

    const maxCopSpeed = 20.5 + this.heatLevel * 0.95;

    for (let i = 0; i < this.units.length; i++) {
      const cop = this.units[i];

      // Destroyed cops respawn at Police Station HQ after cooldown
      if (cop.destroyed) {
        cop.respawnTimer -= dt;
        if (cop.respawnTimer <= 0) {
          cop.destroyed = false;
          cop.hp = cop.maxHp;
          cop.stunTimer = 0;
          cop.blindTimer = 0;
          cop.tarExposure = 0;
          cop.speed = 0;
          cop.isChasing = false;
          cop.alertTimer = 0;
          cop.pos.set(
            this.world.policeStationSpawn.x + (Math.random() - 0.5) * 6,
            0,
            this.world.policeStationSpawn.z,
          );
          cop.yaw = Math.PI;
          cop.patrolGoalNodeId = this.pickWholeMapPatrolNode(cop.pos, this.getClaimedPatrolIds(cop));
          cop.patrolStallTimer = 0;
          cop.mesh.position.copy(cop.pos);
          cop.mesh.rotation.y = cop.yaw;
          cop.mesh.visible = true;
        }
        continue;
      }

      if (cop.crateSlowTimer > 0) cop.crateSlowTimer = Math.max(0, cop.crateSlowTimer - dt);
      if (cop.blindTimer > 0) cop.blindTimer = Math.max(0, cop.blindTimer - dt);

      const distToPlayer = cop.pos.distanceTo(player.position);
      const sameElevation = Math.abs(player.position.y - cop.pos.y) < 1.6;
      const playerIgnored = playerInvisible || player.policeDisguiseActive;

      // Detection circle & 10s out-of-circle chase persistence
      const inDetectCircle =
        !playerIgnored && cop.blindTimer <= 0 && sameElevation && distToPlayer <= POLICE_DETECT_RADIUS;
      if (inDetectCircle) {
        cop.isChasing = true;
        cop.alertTimer = POLICE_CHASE_PERSIST_SEC;
      } else if (cop.isChasing) {
        if (playerIgnored || cop.blindTimer > 0) {
          cop.isChasing = false;
          cop.alertTimer = 0;
          cop.patrolGoalNodeId = this.pickWholeMapPatrolNode(cop.pos, this.getClaimedPatrolIds(cop));
          cop.patrolStallTimer = 0;
        } else {
          cop.alertTimer -= dt;
          if (cop.alertTimer <= 0) {
            cop.isChasing = false;
            cop.alertTimer = 0;
            cop.patrolGoalNodeId = this.pickWholeMapPatrolNode(cop.pos, this.getClaimedPatrolIds(cop));
            cop.patrolStallTimer = 0;
          }
        }
      }

      if (cop.isChasing && distToPlayer < nearestDist) nearestDist = distToPlayer;

      const highIntensity = cop.isChasing ? 2.4 : 0.45;
      const lowIntensity = cop.isChasing ? 0.15 : 0.08;
      (cop.redBeacon.material as THREE.MeshStandardMaterial).emissiveIntensity = redBright
        ? highIntensity
        : lowIntensity;
      (cop.blueBeacon.material as THREE.MeshStandardMaterial).emissiveIntensity = redBright
        ? lowIntensity
        : highIntensity;

      if (cop.oilSlickCooldownTimer > 0) {
        cop.oilSlickCooldownTimer = Math.max(0, cop.oilSlickCooldownTimer - dt);
      }

      // Stunned / Juked cop spins out and emits smoke
      if (cop.stunTimer > 0) {
        cop.stunTimer = Math.max(0, cop.stunTimer - dt);
        cop.speed *= Math.max(0, 1 - 4.5 * dt);
        cop.yaw = normalizeAngle(cop.yaw + cop.flankSign * 3.5 * dt * (cop.stunTimer / 3.0));
        forwardFromYaw(cop.yaw, this.tmpFwd);
        cop.vel.copy(this.tmpFwd).multiplyScalar(cop.speed);
        cop.pos.x += cop.vel.x * dt;
        cop.pos.z += cop.vel.z * dt;
        this.world.resolveCircleCollision(cop.pos, cop.vel, POLICE_RADIUS);

        cop.smokeAccum += dt;
        if (cop.smokeAccum >= 0.08) {
          cop.smokeAccum = 0;
          this.fx.spawnSmoke(cop.pos);
        }
        cop.mesh.position.copy(cop.pos);
        cop.mesh.rotation.y = cop.yaw;
        continue;
      }

      // Surface elevation for cops driving across Flyover
      const copGroundY = this.world.getSurfaceHeight(cop.pos.x, cop.pos.z, cop.pos.y);
      cop.pos.y = THREE.MathUtils.lerp(cop.pos.y, copGroundY, Math.min(1, dt * 15));

      if (sameElevation && (cop.isChasing || distToPlayer < 15) && distToPlayer < nearestActiveDist) {
        nearestActiveDist = distToPlayer;
      }
      if (!playerInvisible && !player.policeDisguiseActive && cop.blindTimer <= 0 && sameElevation && distToPlayer < 5.5) {
        copCatchingClose = true;
      }

      // Oil Slick spinout check for cops (1.5s, with 3.0s re-trigger cooldown)
      if (
        cop.oilSlickCooldownTimer <= 0 &&
        this.world.checkOilSlickOverlap(cop.pos.x, cop.pos.z, cop.pos.y, false)
      ) {
        this.applyOilSlickSpinout(cop, 1.5);
        continue;
      }

      // Tar slowdown on police car (20% up to 80%)
      let tarFactor = 1.0;
      if (cop.pos.y < 0.65 && this.world.isPointInTar(cop.pos.x, cop.pos.z, false)) {
        cop.tarExposure = Math.min(3.0, cop.tarExposure + dt);
        tarFactor = 1 - (0.2 + 0.6 * (cop.tarExposure / 3.0));
      } else {
        cop.tarExposure = Math.max(0, cop.tarExposure - dt * 1.8);
      }

      // Target selection: Patrol units roam map-wide road nodes until chasing the player
      let targetX = player.position.x;
      let targetZ = player.position.z;

      if (!cop.isChasing) {
        let goalNode = this.world.roadNodes[cop.patrolGoalNodeId] ?? this.world.roadNodes[0];
        const distToGoal = Math.hypot(goalNode.x - cop.pos.x, goalNode.z - cop.pos.z);

        if (cop.speed < 3.5 || cop.reverseTimer > 0) {
          cop.patrolStallTimer += dt;
        } else {
          cop.patrolStallTimer = Math.max(0, cop.patrolStallTimer - dt * 0.5);
        }

        if (distToGoal < PATROL_ARRIVAL_RADIUS || cop.patrolStallTimer >= PATROL_STALL_SEC) {
          cop.patrolGoalNodeId = this.pickWholeMapPatrolNode(cop.pos, this.getClaimedPatrolIds(cop));
          cop.patrolStallTimer = 0;
          goalNode = this.world.roadNodes[cop.patrolGoalNodeId] ?? goalNode;
        }

        const wp = this.world.getNextRoadWaypoint(cop.pos.x, cop.pos.z, goalNode.x, goalNode.z);
        targetX = wp.x;
        targetZ = wp.z;
      } else {
        const los = this.world.hasLineOfSight(
          cop.pos.x,
          cop.pos.z,
          player.position.x,
          player.position.z,
          1.2,
        );

        if (los) {
          const lead = Math.min(0.9, distToPlayer / 28);
          targetX += player.velocity.x * lead + cop.flankSign * 1.4;
          targetZ += player.velocity.z * lead;
        } else {
          const wp = this.world.getNextRoadWaypoint(
            cop.pos.x,
            cop.pos.z,
            player.position.x,
            player.position.z,
          );
          targetX = wp.x;
          targetZ = wp.z;
        }
      }

      // Repulsion from nearby cops
      for (let j = 0; j < this.units.length; j++) {
        if (i === j || this.units[j].destroyed) continue;
        const other = this.units[j];
        const dx = cop.pos.x - other.pos.x;
        const dz = cop.pos.z - other.pos.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < 64 && dSq > 0.01) {
          const d = Math.sqrt(dSq);
          targetX += (dx / d) * 3.8;
          targetZ += (dz / d) * 3.8;
        }
      }

      const desiredYaw = Math.atan2(-(targetX - cop.pos.x), -(targetZ - cop.pos.z));
      const yawErr = normalizeAngle(desiredYaw - cop.yaw);

      if (cop.reverseTimer > 0) {
        cop.reverseTimer -= dt;
        cop.speed = THREE.MathUtils.lerp(cop.speed, -7.5, dt * 6);
        cop.yaw = normalizeAngle(cop.yaw - Math.sign(yawErr || 1) * 2.2 * dt);
      } else if (cop.blindTimer > 0) {
        const swerve = Math.sin(this.sirenFlashTimer * 5.2 + i * 1.9) * 2.1;
        cop.yaw = normalizeAngle(cop.yaw + swerve * dt);
        const targetSpd = maxCopSpeed * 0.58 * tarFactor;
        cop.speed = THREE.MathUtils.lerp(cop.speed, targetSpd, dt * 3.0);
      } else {
        const turnRate = 2.65;
        const steer = THREE.MathUtils.clamp(yawErr * 2.2, -1, 1);
        cop.yaw = normalizeAngle(cop.yaw + steer * turnRate * dt);

        const cornerSpeedFactor = Math.abs(yawErr) > 0.75 ? 0.78 : 1.0;
        const crateFactor = cop.crateSlowTimer > 0 ? 0.55 : 1.0;
        const patrolFactor = cop.isChasing ? 1.0 : 0.68;
        const targetSpd = maxCopSpeed * cornerSpeedFactor * tarFactor * crateFactor * patrolFactor;
        cop.speed = THREE.MathUtils.lerp(cop.speed, targetSpd, dt * (tarFactor < 1 ? 5.5 : 2.4));

        if (cop.speed < 1.5 && (!cop.isChasing || distToPlayer > 5)) {
          cop.stuckTimer += dt;
          if (cop.stuckTimer > 1.35) {
            cop.stuckTimer = 0;
            cop.reverseTimer = 0.85;
          }
        } else {
          cop.stuckTimer = Math.max(0, cop.stuckTimer - dt);
        }
      }

      forwardFromYaw(cop.yaw, this.tmpFwd);
      cop.vel.copy(this.tmpFwd).multiplyScalar(cop.speed);
      cop.pos.x += cop.vel.x * dt;
      cop.pos.z += cop.vel.z * dt;

      const col = this.world.resolveCircleCollision(cop.pos, cop.vel, POLICE_RADIUS);
      this.world.enforceFlyoverGuardrails(cop.pos, cop.vel, POLICE_RADIUS);
      if (col.collided) {
        cop.speed = Math.hypot(cop.vel.x, cop.vel.z);
        if (col.impactSpeed > 9.0 && distToPlayer < 34) {
          this.triggerCopJuke(cop, onCameraTrauma);
        }
      }

      if (cop.pos.y < 1.5) {
        const gateCol = this.world.checkTollGateCollision(cop.pos, cop.vel, 0, POLICE_RADIUS);
        if (gateCol.collided) {
          cop.speed = Math.hypot(cop.vel.x, cop.vel.z) * 0.45;
          if (gateCol.impactSpeed > 8.0 && distToPlayer < 36) {
            this.triggerCopJuke(cop, onCameraTrauma);
          }
        }

        if (
          this.world.checkCrateCollisions(cop.pos, 0, POLICE_RADIUS, (cratePos) => {
            this.fx.spawnImpactBurst(cratePos, 8);
          })
        ) {
          cop.speed *= 0.55;
          cop.crateSlowTimer = 0.7;
        }
      }

      for (const w of cop.wheels) {
        w.rotation.x -= (cop.speed / 0.36) * dt;
      }

      cop.mesh.position.copy(cop.pos);
      cop.mesh.rotation.y = cop.yaw;
    }

    // Cop-vs-Cop collisions
    for (let i = 0; i < this.units.length; i++) {
      const a = this.units[i];
      if (a.destroyed) continue;
      for (let j = i + 1; j < this.units.length; j++) {
        const b = this.units[j];
        if (b.destroyed || Math.abs(a.pos.y - b.pos.y) > 1.6) continue;
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const minDist = POLICE_RADIUS * 2;
        const dSq = dx * dx + dz * dz;
        if (dSq < minDist * minDist && dSq > 1e-5) {
          const d = Math.sqrt(dSq);
          const nx = dx / d;
          const nz = dz / d;
          const overlap = (minDist - d) * 0.5;
          a.pos.x -= nx * overlap;
          a.pos.z -= nz * overlap;
          b.pos.x += nx * overlap;
          b.pos.z += nz * overlap;

          const relVx = b.vel.x - a.vel.x;
          const relVz = b.vel.z - a.vel.z;
          const closing = -(relVx * nx + relVz * nz);
          if (closing > 10 && a.pos.distanceTo(player.position) < 34) {
            if (a.stunTimer <= 0) this.triggerCopJuke(a, onCameraTrauma);
            if (b.stunTimer <= 0) this.triggerCopJuke(b, onCameraTrauma);
          }
        }
      }
    }

    // Cop-vs-Player ramming collision
    const hitDist = player.getCollisionRadius() + POLICE_RADIUS;
    const bruteActive = player.bruteActive && !player.passiveSuppressed;
    if (!playerInvisible && !player.policeDisguiseActive) {
      for (const cop of this.units) {
        if (cop.destroyed || cop.stunTimer > 0 || cop.blindTimer > 0) continue;
        if (Math.abs(player.position.y - cop.pos.y) >= 1.6) continue;

        const dx = player.position.x - cop.pos.x;
        const dz = player.position.z - cop.pos.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < hitDist * hitDist && dSq > 1e-5) {
          const d = Math.sqrt(dSq);
          const nx = dx / d;
          const nz = dz / d;
          const overlap = hitDist - d;
          const playerPush = bruteActive ? 0.2 : 0.7;
          const copPush = bruteActive ? 0.8 : 0.3;
          player.position.x += nx * overlap * playerPush;
          player.position.z += nz * overlap * playerPush;
          cop.pos.x -= nx * overlap * copPush;
          cop.pos.z -= nz * overlap * copPush;

          const relVx = player.velocity.x - cop.vel.x;
          const relVz = player.velocity.z - cop.vel.z;
          const impact = Math.max(0, -(relVx * nx + relVz * nz));

          if (bruteActive) {
            player.speed = Math.max(4, player.speed * 0.9);
            player.velocity.x += nx * 1.5;
            player.velocity.z += nz * 1.5;
            cop.speed = 18;
            cop.yaw = Math.atan2(nx, nz);
            cop.stunTimer = Math.max(cop.stunTimer, 1.4);
            if (impact >= 4.5 || Math.abs(player.speed) >= 7.0) {
              this.damageCop(cop, 35, onCameraTrauma);
              this.sound.playImpact(0.9);
              this.fx.spawnImpactBurst(cop.pos, 16);
              onCameraTrauma(0.32);
            }
          } else {
            player.speed = Math.max(3, player.speed * 0.6);
            player.velocity.x += nx * 7.5;
            player.velocity.z += nz * 7.5;
            cop.speed *= 0.45;
          }
          player.timeSincePoliceHit = 0;

          const dmg = THREE.MathUtils.clamp(8 + impact * 0.55, 8, 18);
          if (player.applyDamage(dmg, false, true, false, 'cop')) {
            this.sound.playImpact(0.85);
            this.fx.spawnImpactBurst(player.position, 14);
            this.fx.triggerHitStop(70, 0.08);
            onCameraTrauma(bruteActive ? 0.24 : 0.55);
            this.bus.emit('popup', { text: bruteActive ? 'BRUTE CLASH!' : 'RAMMED!', tone: bruteActive ? 'gold' : 'danger' });
          }
        }
      }
    }

    const prevBusted = this.bustedProgress;
    if (!playerInvisible && !player.policeDisguiseActive && copCatchingClose && Math.abs(player.speed) < 4.2) {
      this.bustedProgress = Math.min(100, this.bustedProgress + 38 * dt);
    } else {
      this.bustedProgress = Math.max(0, this.bustedProgress - 48 * dt);
    }
    if (Math.abs(this.bustedProgress - prevBusted) > 0.25 || this.bustedProgress === 0) {
      this.bus.emit('bustedChanged', { progress: this.bustedProgress });
    }

    return { nearestDist, nearestActiveDist, busted: this.bustedProgress >= 100 };
  }

  applyThingyanSplash(
    origin: THREE.Vector3,
    yaw: number,
    reach = 14.0,
    halfAngleRad = (38 * Math.PI) / 180,
    blindSec = 3.5,
  ): number {
    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    let blindedCount = 0;
    for (const cop of this.units) {
      if (cop.destroyed) continue;
      if (Math.abs(cop.pos.y - origin.y) > 2.2) continue;
      const dx = cop.pos.x - origin.x;
      const dz = cop.pos.z - origin.z;
      const dist = Math.hypot(dx, dz);
      if (dist > reach + 1.2) continue;
      if (dist > 1.2) {
        const dot = (dx * fwdX + dz * fwdZ) / dist;
        const ang = Math.acos(THREE.MathUtils.clamp(dot, -1, 1));
        if (ang > halfAngleRad + 0.16) continue;
      }
      cop.blindTimer = Math.max(cop.blindTimer, blindSec);
      cop.isChasing = false;
      cop.alertTimer = 0;
      cop.patrolGoalNodeId = this.pickWholeMapPatrolNode(cop.pos, this.getClaimedPatrolIds(cop));
      cop.patrolStallTimer = 0;
      blindedCount += 1;
      this.fx.spawnImpactBurst(cop.pos, 10);
      this.bus.emit('floatingText', {
        worldPos: cop.pos.clone().add(new THREE.Vector3(0, 2.0, 0)),
        text: 'BLINDED!',
        kind: 'hit_cop',
      });
    }
    return blindedCount;
  }

  applyOilSlickSpinout(cop: PoliceUnit, spinSec = 1.5): void {
    if (cop.destroyed || cop.stunTimer > 0 || cop.oilSlickCooldownTimer > 0) return;
    cop.stunTimer = Math.max(cop.stunTimer, spinSec);
    cop.oilSlickCooldownTimer = Math.max(cop.oilSlickCooldownTimer, spinSec + 1.5);
    cop.isChasing = false;
    cop.alertTimer = 0;
    this.fx.spawnImpactBurst(cop.pos, 12);
    this.bus.emit('floatingText', {
      worldPos: cop.pos.clone().add(new THREE.Vector3(0, 2.0, 0)),
      text: 'SPINOUT!',
      kind: 'hit_cop',
    });
  }

  applyGuardianDetonate(
    origin: THREE.Vector3,
    damage: number,
    fullBlast: boolean,
    onCameraTrauma: (amount: number) => void,
  ): void {
    const radius = 8.5;
    const pushSpeed = fullBlast ? 28 : 14;
    const stunSec = fullBlast ? 2.5 : 1.2;
    for (const cop of this.units) {
      if (cop.destroyed) continue;
      if (Math.abs(cop.pos.y - origin.y) > 2.2) continue;
      const dx = cop.pos.x - origin.x;
      const dz = cop.pos.z - origin.z;
      const dSq = dx * dx + dz * dz;
      if (dSq > radius * radius || dSq <= 1e-5) continue;
      const d = Math.sqrt(dSq);
      const nx = dx / d;
      const nz = dz / d;
      cop.pos.x += nx * (fullBlast ? 1.5 : 0.8);
      cop.pos.z += nz * (fullBlast ? 1.5 : 0.8);
      cop.vel.set(nx * pushSpeed, 0, nz * pushSpeed);
      cop.speed = pushSpeed;
      cop.yaw = Math.atan2(-nx, -nz);
      cop.stunTimer = Math.max(cop.stunTimer, stunSec);
      this.damageCop(cop, damage, onCameraTrauma);
      this.fx.spawnImpactBurst(cop.pos, fullBlast ? 16 : 10);
    }
  }

  private triggerCopJuke(cop: PoliceUnit, onCameraTrauma: (amount: number) => void): void {
    cop.stunTimer = 3.0;
    this.copsJuked += 1;
    this.sound.playImpact(0.95);
    this.sound.playJuke();
    this.fx.spawnImpactBurst(cop.pos, 18);
    this.fx.triggerHitStop(65, 0.08);
    onCameraTrauma(0.35);
    this.bus.emit('scoreChanged', { score: 0, delta: 300 });
    this.bus.emit('popup', { text: 'COP JUKED! +300', tone: 'gold' });
  }
}
