import * as THREE from 'three';
import { SoundEngine } from '../audio/SoundEngine';
import {
  LobbyPlayerState,
  PlayerPoseSample,
  PlayerRaceState,
  RemotePoseEntry,
  SpawnPoint,
  getColorOption,
} from '../shared/protocol';
import {
  RemoteNameplateData,
  RivalRadarMarker,
  SIKE_KAR_RADIUS,
  WORLD_HALF_SIZE,
  normalizeAngle,
} from '../types';
import { SikeKarMesh } from './SikeKarMesh';

const INTERPOLATION_DELAY_MS = 100;
const MAX_EXTRAPOLATE_MS = 150;
const MAX_BUFFER_SAMPLES = 24;
const BELL_AUDIBLE_RANGE = 95;
const NAMEPLATE_MAX_DIST = 165;

interface BufferedPose {
  recvMs: number;
  sample: PlayerPoseSample;
}

interface RemoteRival {
  id: string;
  name: string;
  colorId: string;
  colorCss: string;
  mesh: SikeKarMesh;
  samples: BufferedPose[];
  pos: THREE.Vector3;
  yaw: number;
  speed: number;
  invisible: boolean;
  respawning: boolean;
  protected: boolean;
  bruteActive: boolean;
  policeDisguiseActive: boolean;
  tollPassActive: boolean;
  hasPassenger: boolean;
  lastBellSeq: number;
}

export interface RivalColliderInfo {
  id: string;
  pos: THREE.Vector3;
  yaw: number;
  speed: number;
  radius: number;
  respawning: boolean;
  protected: boolean;
  invisible: boolean;
}

function lerpAngle(a: number, b: number, t: number): number {
  return a + normalizeAngle(b - a) * t;
}

export class RemotePlayerManager {
  readonly group = new THREE.Group();
  private readonly rivals = new Map<string, RemoteRival>();
  private readonly tempProj = new THREE.Vector3();

  syncRoomMembers(
    players: LobbyPlayerState[],
    localPlayerId: string | null,
    spawns?: Record<string, SpawnPoint>,
  ): void {
    const activeIds = new Set<string>();
    const now = performance.now();

    for (const player of players) {
      if (player.id === localPlayerId) continue;
      activeIds.add(player.id);

      const color = getColorOption(player.colorId);
      let rival = this.rivals.get(player.id);

      if (!rival) {
        const mesh = new SikeKarMesh(color.frameHex);
        const spawn = spawns?.[player.id];
        const initX = spawn?.x ?? 0;
        const initY = spawn?.y ?? 0;
        const initZ = spawn?.z ?? 38;
        const initYaw = spawn?.yaw ?? 0;

        mesh.root.position.set(initX, initY, initZ);
        mesh.root.rotation.y = initYaw;
        this.group.add(mesh.root);

        rival = {
          id: player.id,
          name: player.name,
          colorId: color.id,
          colorCss: color.cssHex,
          mesh,
          samples: [
            {
              recvMs: now - INTERPOLATION_DELAY_MS,
              sample: {
                t: now,
                x: initX,
                y: initY,
                z: initZ,
                yaw: initYaw,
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
              },
            },
          ],
          pos: new THREE.Vector3(initX, initY, initZ),
          yaw: initYaw,
          speed: 0,
          invisible: false,
          respawning: false,
          protected: false,
          bruteActive: false,
          policeDisguiseActive: false,
          tollPassActive: false,
          hasPassenger: false,
          lastBellSeq: 0,
        };
        this.rivals.set(player.id, rival);
      } else {
        rival.name = player.name;
        if (rival.colorId !== color.id) {
          rival.colorId = color.id;
          rival.colorCss = color.cssHex;
          rival.mesh.setAccentColor(color.frameHex);
        }
      }
    }

    for (const id of [...this.rivals.keys()]) {
      if (!activeIds.has(id)) {
        this.removePlayer(id);
      }
    }
  }

  removePlayer(playerId: string): void {
    const rival = this.rivals.get(playerId);
    if (!rival) return;
    this.group.remove(rival.mesh.root);
    this.disposeMesh(rival.mesh);
    this.rivals.delete(playerId);
  }

  clear(): void {
    for (const id of [...this.rivals.keys()]) {
      this.removePlayer(id);
    }
  }

  getRivalPose(playerId: string): { x: number; y: number; z: number; yaw: number } | null {
    const rival = this.rivals.get(playerId);
    if (!rival) return null;
    return { x: rival.pos.x, y: rival.pos.y, z: rival.pos.z, yaw: rival.yaw };
  }

  syncRaceStates(players: PlayerRaceState[]): void {
    for (const p of players) {
      const rival = this.rivals.get(p.id);
      if (!rival) continue;
      if (rival.hasPassenger !== p.hasPassenger) {
        rival.hasPassenger = p.hasPassenger;
        rival.mesh.setHasPassenger(p.hasPassenger);
      }
    }
  }

  pushWorldState(
    poses: RemotePoseEntry[],
    localPlayerId: string | null,
    localPos: THREE.Vector3,
    sound: SoundEngine,
  ): void {
    const recvMs = performance.now();

    for (const entry of poses) {
      if (entry.id === localPlayerId) continue;
      const rival = this.rivals.get(entry.id);
      if (!rival) continue;

      rival.samples.push({ recvMs, sample: entry });
      if (rival.samples.length > MAX_BUFFER_SAMPLES) {
        rival.samples.shift();
      }

      if (entry.bellSeq > rival.lastBellSeq) {
        rival.lastBellSeq = entry.bellSeq;
        rival.mesh.triggerBellAnimation();
        const dist = Math.hypot(entry.x - localPos.x, entry.z - localPos.z);
        if (dist <= BELL_AUDIBLE_RANGE) {
          const attenuation = Math.max(0.08, 1 - dist / BELL_AUDIBLE_RANGE) * 0.72;
          sound.playBell(attenuation);
        }
      }
    }
  }

  update(dt: number): void {
    const renderMs = performance.now() - INTERPOLATION_DELAY_MS;

    for (const rival of this.rivals.values()) {
      const buf = rival.samples;
      if (buf.length === 0) continue;

      while (buf.length >= 2 && buf[1].recvMs <= renderMs) {
        buf.shift();
      }

      let x = rival.pos.x;
      let y = rival.pos.y;
      let z = rival.pos.z;
      let yaw = rival.yaw;
      let rollAngle = 0;
      let pitchAngle = 0;
      let speed = 0;
      let steerVisual = 0;
      let invisible = rival.invisible;
      let respawning = rival.respawning;
      let spawnProtected = rival.protected;
      let bruteActive = rival.bruteActive;
      let policeDisguiseActive = rival.policeDisguiseActive;
      let tollPassActive = rival.tollPassActive;

      if (buf.length >= 2 && buf[0].recvMs <= renderMs && renderMs <= buf[1].recvMs) {
        const a = buf[0];
        const b = buf[1];
        const span = Math.max(1, b.recvMs - a.recvMs);
        const alpha = THREE.MathUtils.clamp((renderMs - a.recvMs) / span, 0, 1);

        x = THREE.MathUtils.lerp(a.sample.x, b.sample.x, alpha);
        y = THREE.MathUtils.lerp(a.sample.y, b.sample.y, alpha);
        z = THREE.MathUtils.lerp(a.sample.z, b.sample.z, alpha);
        yaw = lerpAngle(a.sample.yaw, b.sample.yaw, alpha);
        rollAngle = THREE.MathUtils.lerp(a.sample.rollAngle, b.sample.rollAngle, alpha);
        pitchAngle = THREE.MathUtils.lerp(a.sample.pitchAngle, b.sample.pitchAngle, alpha);
        speed = THREE.MathUtils.lerp(a.sample.speed, b.sample.speed, alpha);
        steerVisual = THREE.MathUtils.lerp(a.sample.steerVisual, b.sample.steerVisual, alpha);
        invisible = b.sample.invisible;
        respawning = b.sample.respawning;
        spawnProtected = b.sample.protected;
        bruteActive = Boolean(b.sample.bruteActive);
        policeDisguiseActive = Boolean(b.sample.policeDisguiseActive);
        tollPassActive = Boolean(b.sample.tollPassActive);
      } else {
        const latest = buf[buf.length - 1];
        const s = latest.sample;
        const aheadMs = Math.max(0, Math.min(MAX_EXTRAPOLATE_MS, renderMs - latest.recvMs));
        const extraSec = aheadMs / 1000;

        x = THREE.MathUtils.clamp(
          s.x + -Math.sin(s.yaw) * s.speed * extraSec,
          -WORLD_HALF_SIZE,
          WORLD_HALF_SIZE,
        );
        z = THREE.MathUtils.clamp(
          s.z + -Math.cos(s.yaw) * s.speed * extraSec,
          -WORLD_HALF_SIZE,
          WORLD_HALF_SIZE,
        );
        y = s.y;
        yaw = s.yaw;
        rollAngle = s.rollAngle;
        pitchAngle = s.pitchAngle;
        speed = s.speed;
        steerVisual = s.steerVisual;
        invisible = s.invisible;
        respawning = s.respawning;
        spawnProtected = s.protected;
        bruteActive = Boolean(s.bruteActive);
        policeDisguiseActive = Boolean(s.policeDisguiseActive);
        tollPassActive = Boolean(s.tollPassActive);
      }

      rival.pos.set(x, y, z);
      rival.yaw = yaw;
      rival.speed = speed;

      if (invisible !== rival.invisible) {
        rival.invisible = invisible;
        rival.mesh.root.visible = !invisible;
        rival.mesh.setStealthVisual(false);
      }
      rival.respawning = respawning;
      rival.protected = spawnProtected;
      rival.bruteActive = bruteActive && !respawning;
      rival.policeDisguiseActive = policeDisguiseActive && !respawning && !invisible;
      rival.tollPassActive = tollPassActive && !respawning;
      rival.mesh.setRespawnState(respawning, spawnProtected);
      rival.mesh.setScaleTarget(rival.bruteActive ? 1.45 : 1.0);
      rival.mesh.setPoliceDisguise(rival.policeDisguiseActive);
      rival.mesh.setTollPassVisual(rival.tollPassActive && !invisible);

      rival.mesh.root.position.copy(rival.pos);
      rival.mesh.root.rotation.y = rival.yaw;
      rival.mesh.updateVisuals(dt, speed, steerVisual, rollAngle, pitchAngle, steerVisual * speed * 0.14);
    }
  }

  getRivalColliders(): RivalColliderInfo[] {
    const out: RivalColliderInfo[] = [];
    for (const rival of this.rivals.values()) {
      out.push({
        id: rival.id,
        pos: rival.pos,
        yaw: rival.yaw,
        speed: rival.speed,
        radius: SIKE_KAR_RADIUS * (rival.bruteActive ? 1.45 : 1.0),
        respawning: rival.respawning,
        protected: rival.protected,
        invisible: rival.invisible,
      });
    }
    return out;
  }

  getRivalCount(): number {
    return this.rivals.size;
  }

  getRivalPosition(id: string): THREE.Vector3 | null {
    const rival = this.rivals.get(id);
    if (!rival || rival.invisible) return null;
    return rival.pos;
  }

  isRivalVisible(id: string): boolean {
    const rival = this.rivals.get(id);
    return Boolean(rival && !rival.invisible);
  }

  getRadarMarkers(): RivalRadarMarker[] {
    const out: RivalRadarMarker[] = [];
    for (const rival of this.rivals.values()) {
      if (rival.invisible) continue;
      out.push({
        id: rival.id,
        x: rival.pos.x,
        z: rival.pos.z,
        yaw: rival.yaw,
        colorCss: rival.colorCss,
        disguisedAsPolice: rival.policeDisguiseActive,
      });
    }
    return out;
  }

  getTollPassHolders(): { x: number; z: number }[] {
    const out: { x: number; z: number }[] = [];
    for (const rival of this.rivals.values()) {
      if (!rival.tollPassActive || rival.respawning) continue;
      out.push({ x: rival.pos.x, z: rival.pos.z });
    }
    return out;
  }

  getProjectedNameplates(
    camera: THREE.PerspectiveCamera,
    viewWidth: number,
    viewHeight: number,
    localPos: THREE.Vector3,
  ): RemoteNameplateData[] {
    const plates: RemoteNameplateData[] = [];
    for (const rival of this.rivals.values()) {
      if (rival.invisible || rival.policeDisguiseActive) continue;
      const dist = Math.hypot(rival.pos.x - localPos.x, rival.pos.z - localPos.z);
      if (dist > NAMEPLATE_MAX_DIST) continue;

      this.tempProj.set(rival.pos.x, rival.pos.y + 2.35, rival.pos.z).project(camera);
      if (this.tempProj.z < -1 || this.tempProj.z > 1) continue;

      const x = (this.tempProj.x * 0.5 + 0.5) * viewWidth;
      const y = (-this.tempProj.y * 0.5 + 0.5) * viewHeight;
      if (x < -80 || x > viewWidth + 80 || y < -40 || y > viewHeight + 40) continue;

      plates.push({
        id: rival.id,
        name: rival.name,
        colorCss: rival.colorCss,
        x,
        y,
        distance: dist,
      });
    }
    return plates;
  }

  private disposeMesh(mesh: SikeKarMesh): void {
    mesh.root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (mat && typeof mat === 'object' && 'map' in mat && mat.map) {
          (mat.map as THREE.Texture).dispose();
        }
        mat.dispose();
      }
    });
  }
}
