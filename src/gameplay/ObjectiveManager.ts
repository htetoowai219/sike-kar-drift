import * as THREE from 'three';
import { EventBus, FareHudState, RadarObjectiveMarker } from '../types';
import {
  DroppedPickupSlot,
  FARE_SPOTS,
  FareLandmark,
  PickupChannelState,
  SharedPickupSlot,
} from '../shared/protocol';
import { TownWorld } from '../world/TownWorld';
import { SikeKarController } from '../physics/SikeKarController';
import { SoundEngine } from '../audio/SoundEngine';

interface MpPickupEntry {
  slotId: 0 | 1;
  spotIndex: number;
  active: boolean;
}

interface MpDroppedEntry {
  data: DroppedPickupSlot;
  group: THREE.Group;
}

interface SoloPassengerEntry {
  dropoffSpot: FareLandmark;
  dropoffGroup: THREE.Group;
}

export type MpPickupChannelTarget =
  | { kind: 'slot'; slotId: 0 | 1 }
  | { kind: 'dropped'; droppedId: number };

const SOLO_PICKUP_CHANNEL_SEC = 2.0;

export class ObjectiveManager {
  private readonly pickupGroups: [THREE.Group, THREE.Group];
  private readonly dropoffGroups: [THREE.Group, THREE.Group];
  private readonly overheadArrow = new THREE.Group();
  private readonly arrowMat: THREE.MeshStandardMaterial;

  hasPassenger = false;
  faresCompleted = 0;
  requiredFares = 0;

  private pickupPos = new THREE.Vector3();
  private soloPassengers: SoloPassengerEntry[] = [];
  private soloPickupActive = false;
  private streetSmartSolo = false;
  private spawnCooldown = 0;
  private elapsed = 0;
  private active = false;
  private spawningEnabled = true;
  private canInteract = false;
  private interactAction: 'none' | 'pickup' | 'dropoff' = 'none';

  // Solo 2.0s pickup channel state
  private soloChannelActive = false;
  private soloChannelTimer = 0;
  private channelEmitAccum = 0;

  // Multiplayer shared pickups, dropped passengers, channels & personal drop-off state
  private multiplayerMode = false;
  private mpPickups: [MpPickupEntry, MpPickupEntry] = [
    { slotId: 0, spotIndex: 0, active: false },
    { slotId: 1, spotIndex: 1, active: false },
  ];
  private readonly mpDroppedPickups = new Map<number, MpDroppedEntry>();
  private mpPickupChannels: PickupChannelState[] = [];
  private mpLocalPlayerId: string | null = null;
  private mpChannelProgress = 0;
  private mpChannelContested = false;
  private mpAssignedDropoff: FareLandmark | null = null;
  private mpChannelSentKey: string | null = null;
  private mpDropoffSent = false;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly bus: EventBus,
    private readonly sound: SoundEngine,
  ) {
    this.pickupGroups = [this.createPickupMeshGroup(0xf5b942), this.createPickupMeshGroup(0xf5b942)];
    for (const g of this.pickupGroups) {
      g.visible = false;
      scene.add(g);
    }

    // Jade Dropoff Zones (up to 2 simultaneous for Solo Street Smart)
    this.dropoffGroups = [this.createDropoffMeshGroup(), this.createDropoffMeshGroup()];
    for (const dg of this.dropoffGroups) {
      dg.visible = false;
      scene.add(dg);
    }

    // Floating directional guide arrow above Sike-Kar
    this.arrowMat = new THREE.MeshStandardMaterial({
      color: 0xf5b942,
      emissive: 0x8a5a00,
      emissiveIntensity: 0.55,
    });
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.7), this.arrowMat);
    shaft.position.z = 0.2;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.55, 8), this.arrowMat);
    cone.rotation.x = -Math.PI / 2;
    cone.position.z = -0.38;
    this.overheadArrow.add(shaft, cone);
    this.overheadArrow.visible = false;
    scene.add(this.overheadArrow);
  }

  private createDropoffMeshGroup(): THREE.Group {
    const group = new THREE.Group();
    const dRing = new THREE.Mesh(
      new THREE.RingGeometry(5.2, 6.3, 32),
      new THREE.MeshBasicMaterial({ color: 0x34d399, side: THREE.DoubleSide }),
    );
    dRing.rotation.x = -Math.PI / 2;
    dRing.position.y = 0.04;
    const dBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(5.6, 5.6, 22, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    dBeam.position.y = 11;
    group.add(dRing, dBeam);
    return group;
  }

  private createPickupMeshGroup(colorHex = 0xf5b942): THREE.Group {
    const group = new THREE.Group();
    const pRing = new THREE.Mesh(
      new THREE.RingGeometry(4.2, 5.1, 32),
      new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide }),
    );
    pRing.rotation.x = -Math.PI / 2;
    pRing.position.y = 0.04;
    const pBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(4.5, 4.5, 16, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    pBeam.position.y = 8;

    const npc = new THREE.Group();
    const shirt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.22, 0.85, 10),
      new THREE.MeshStandardMaterial({ color: colorHex === 0xf5b942 ? 0xe5a93b : 0xf97316 }),
    );
    shirt.position.y = 0.85;
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.2, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xc68b59 }),
    );
    head.position.y = 1.48;
    const arm = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.65, 0.14),
      new THREE.MeshStandardMaterial({ color: colorHex === 0xf5b942 ? 0xe5a93b : 0xf97316 }),
    );
    arm.position.set(0.32, 1.38, 0);
    arm.rotation.z = -0.35;
    npc.add(shirt, head, arm);
    group.add(pRing, pBeam, npc);
    return group;
  }

  private disposeGroup(group: THREE.Group): void {
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          for (const m of obj.material) m.dispose();
        } else {
          obj.material.dispose();
        }
      }
    });
  }

  private clearDroppedPickups(): void {
    for (const entry of this.mpDroppedPickups.values()) {
      this.scene.remove(entry.group);
      this.disposeGroup(entry.group);
    }
    this.mpDroppedPickups.clear();
  }

  reset(requiredFares: number, player: SikeKarController, streetSmartSolo = false): void {
    this.multiplayerMode = false;
    this.streetSmartSolo = streetSmartSolo;
    this.requiredFares = requiredFares;
    this.faresCompleted = 0;
    this.hasPassenger = false;
    this.soloPassengers = [];
    this.soloPickupActive = false;
    this.spawnCooldown = 0;
    this.active = false;
    this.spawningEnabled = true;
    this.canInteract = false;
    this.interactAction = 'none';
    this.soloChannelActive = false;
    this.soloChannelTimer = 0;
    this.channelEmitAccum = 0;
    this.mpAssignedDropoff = null;
    this.mpChannelSentKey = null;
    this.mpPickupChannels = [];
    this.mpChannelProgress = 0;
    this.mpChannelContested = false;
    this.mpDropoffSent = false;
    this.clearDroppedPickups();
    player.setHasPassenger(false);
    this.pickupGroups[0].visible = false;
    this.pickupGroups[1].visible = false;
    this.dropoffGroups[0].visible = false;
    this.dropoffGroups[1].visible = false;
    this.overheadArrow.visible = false;
    this.spawnNewPickup(player.position);
    this.emitHud();
  }

  resetMultiplayer(
    requiredFares: number,
    pickups: SharedPickupSlot[],
    player: SikeKarController,
    droppedPickups: DroppedPickupSlot[] = [],
    pickupChannels: PickupChannelState[] = [],
    localPlayerId: string | null = null,
  ): void {
    this.multiplayerMode = true;
    this.streetSmartSolo = false;
    this.requiredFares = requiredFares;
    this.faresCompleted = 0;
    this.hasPassenger = false;
    this.soloPassengers = [];
    this.soloPickupActive = false;
    this.spawnCooldown = 0;
    this.active = true;
    this.spawningEnabled = true;
    this.canInteract = false;
    this.interactAction = 'none';
    this.soloChannelActive = false;
    this.soloChannelTimer = 0;
    this.mpAssignedDropoff = null;
    this.mpChannelSentKey = null;
    this.mpChannelProgress = 0;
    this.mpChannelContested = false;
    this.mpDropoffSent = false;
    this.mpLocalPlayerId = localPlayerId;
    this.clearDroppedPickups();
    player.setHasPassenger(false);
    this.dropoffGroups[0].visible = false;
    this.dropoffGroups[1].visible = false;
    this.overheadArrow.visible = false;
    this.syncSharedPickups(pickups, droppedPickups, pickupChannels, localPlayerId);
    this.emitHud();
  }

  syncSharedPickups(
    pickups: SharedPickupSlot[],
    droppedPickups: DroppedPickupSlot[] = [],
    pickupChannels: PickupChannelState[] = [],
    localPlayerId?: string | null,
  ): void {
    if (localPlayerId !== undefined) {
      this.mpLocalPlayerId = localPlayerId;
    }
    for (const entry of pickups) {
      const slot = this.mpPickups[entry.slotId];
      if (!slot) continue;
      if (slot.active !== entry.active || slot.spotIndex !== entry.spotIndex) {
        if (this.mpChannelSentKey === `slot:${entry.slotId}`) {
          this.mpChannelSentKey = null;
        }
      }
      slot.spotIndex = entry.spotIndex;
      slot.active = entry.active;
      const group = this.pickupGroups[entry.slotId];
      const landmark = FARE_SPOTS[entry.spotIndex];
      if (entry.active && landmark) {
        group.position.set(landmark.x, 0, landmark.z);
        group.visible = true;
      } else {
        group.visible = false;
      }
    }

    const seenDropped = new Set<number>();
    for (const d of droppedPickups) {
      seenDropped.add(d.droppedId);
      const existing = this.mpDroppedPickups.get(d.droppedId);
      if (existing) {
        existing.data = d;
        existing.group.position.set(d.x, 0, d.z);
        existing.group.visible = true;
      } else {
        const group = this.createPickupMeshGroup(0xf97316);
        group.position.set(d.x, 0, d.z);
        group.visible = true;
        this.scene.add(group);
        this.mpDroppedPickups.set(d.droppedId, { data: d, group });
      }
    }
    for (const [id, entry] of this.mpDroppedPickups.entries()) {
      if (!seenDropped.has(id)) {
        this.scene.remove(entry.group);
        this.disposeGroup(entry.group);
        this.mpDroppedPickups.delete(id);
        if (this.mpChannelSentKey === `dropped:${id}`) {
          this.mpChannelSentKey = null;
        }
      }
    }

    this.mpPickupChannels = pickupChannels;
    this.emitHud();
  }

  setMpFaresCompleted(faresDone: number): void {
    this.faresCompleted = Math.max(0, faresDone);
    this.emitHud();
  }

  setAssignedDropoff(dropoffSpotIndex: number, player: SikeKarController): void {
    const landmark = FARE_SPOTS[dropoffSpotIndex] ?? FARE_SPOTS[0];
    this.hasPassenger = true;
    this.mpAssignedDropoff = landmark;
    this.mpChannelSentKey = null;
    this.mpChannelProgress = 0;
    this.mpChannelContested = false;
    this.mpDropoffSent = false;
    this.canInteract = false;
    this.interactAction = 'none';
    player.setHasPassenger(true);
    this.dropoffGroups[0].position.set(landmark.x, 0, landmark.z);
    this.dropoffGroups[0].visible = true;
    this.arrowMat.color.setHex(0x34d399);
    this.arrowMat.emissive.setHex(0x0d7a54);
    this.sound.playFarePickup();
    this.bus.emit('popup', {
      text: `PASSENGER ABOARD! → ${landmark.name.toUpperCase()}`,
      tone: 'gold',
    });
    this.emitHud();
  }

  onMpFareDelivered(
    faresDone: number,
    bonusScore: number,
    player: SikeKarController,
  ): void {
    this.hasPassenger = false;
    this.faresCompleted = faresDone;
    this.mpAssignedDropoff = null;
    this.mpDropoffSent = false;
    this.canInteract = false;
    this.interactAction = 'none';
    this.dropoffGroups[0].visible = false;
    player.setHasPassenger(false);
    this.sound.playFareDelivered();
    this.bus.emit('floatingText', {
      worldPos: player.position.clone().add(new THREE.Vector3(0, 2.2, 0)),
      text: `+${bonusScore} FARE!`,
      kind: 'score',
    });
    this.bus.emit('popup', {
      text: `FARE DELIVERED! +${bonusScore} · -25% CD`,
      tone: 'heal',
    });
    this.emitHud();
  }

  dropMpPassengerOnWreck(player: SikeKarController): void {
    const dropped = this.hasPassenger;
    this.hasPassenger = false;
    this.mpAssignedDropoff = null;
    this.mpChannelSentKey = null;
    this.mpChannelProgress = 0;
    this.mpChannelContested = false;
    this.mpDropoffSent = false;
    this.canInteract = false;
    this.interactAction = 'none';
    this.dropoffGroups[0].visible = false;
    this.overheadArrow.visible = false;
    player.setHasPassenger(false);
    if (dropped) {
      this.emitHud();
    }
  }

  dropSoloPassengerOnWreck(player: SikeKarController): void {
    const dropped = this.hasPassenger;
    const wasChanneling = this.soloChannelActive;
    this.hasPassenger = false;
    this.soloPassengers = [];
    this.soloChannelActive = false;
    this.soloChannelTimer = 0;
    this.canInteract = false;
    this.interactAction = 'none';
    this.dropoffGroups[0].visible = false;
    this.dropoffGroups[1].visible = false;
    this.overheadArrow.visible = false;
    if (dropped) {
      this.active = false;
      this.soloPickupActive = false;
      this.pickupGroups[0].visible = false;
      this.pickupGroups[1].visible = false;
    }
    player.setHasPassenger(false);
    if (!this.multiplayerMode && !this.soloPickupActive && this.spawningEnabled) {
      this.spawnCooldown = 1.0;
    }
    if (dropped || wasChanneling) {
      this.emitHud();
    }
  }

  setSpawningEnabled(enabled: boolean): void {
    if (this.spawningEnabled === enabled) return;
    this.spawningEnabled = enabled;
    if (!enabled) {
      this.soloPickupActive = false;
      this.soloChannelActive = false;
      this.soloChannelTimer = 0;
      this.pickupGroups[0].visible = false;
      this.pickupGroups[1].visible = false;
      if (!this.hasPassenger) {
        this.active = false;
        this.overheadArrow.visible = false;
        this.canInteract = false;
        this.interactAction = 'none';
      }
      this.emitHud();
    }
  }

  isQuotaMet(): boolean {
    return this.faresCompleted >= this.requiredFares;
  }

  private getMaxSoloPassengers(): number {
    return this.streetSmartSolo ? 2 : 1;
  }

  private getNearestSoloDropoff(px: number, pz: number): SoloPassengerEntry | null {
    let best: SoloPassengerEntry | null = null;
    let bestDist = Infinity;
    for (const entry of this.soloPassengers) {
      const d = Math.hypot(entry.dropoffSpot.x - px, entry.dropoffSpot.z - pz);
      if (d < bestDist) {
        bestDist = d;
        best = entry;
      }
    }
    return best;
  }

  getActiveTargetPos(playerPos?: THREE.Vector3): { x: number; z: number; isDropoff: boolean } | null {
    if (!this.active && !this.soloPickupActive && this.soloPassengers.length === 0) return null;
    if (this.multiplayerMode) {
      if (this.hasPassenger && this.mpAssignedDropoff) {
        return { x: this.mpAssignedDropoff.x, z: this.mpAssignedDropoff.z, isDropoff: true };
      }
      return null;
    }
    if (this.soloPassengers.length > 0) {
      const nearest = playerPos
        ? this.getNearestSoloDropoff(playerPos.x, playerPos.z)
        : this.soloPassengers[0];
      if (nearest) {
        return { x: nearest.dropoffSpot.x, z: nearest.dropoffSpot.z, isDropoff: true };
      }
    }
    if (this.soloPickupActive) {
      return { x: this.pickupPos.x, z: this.pickupPos.z, isDropoff: false };
    }
    return null;
  }

  getActiveRadarTargets(): RadarObjectiveMarker[] {
    if (this.multiplayerMode) {
      if (this.hasPassenger && this.mpAssignedDropoff) {
        return [{ x: this.mpAssignedDropoff.x, z: this.mpAssignedDropoff.z, isDropoff: true }];
      }
      const list: RadarObjectiveMarker[] = [];
      for (const slot of this.mpPickups) {
        if (!slot.active) continue;
        const spot = FARE_SPOTS[slot.spotIndex];
        if (spot) list.push({ x: spot.x, z: spot.z, isDropoff: false });
      }
      for (const entry of this.mpDroppedPickups.values()) {
        list.push({
          x: entry.data.x,
          z: entry.data.z,
          isDropoff: false,
          isDropped: true,
        });
      }
      return list;
    }
    const list: RadarObjectiveMarker[] = [];
    for (const p of this.soloPassengers) {
      list.push({ x: p.dropoffSpot.x, z: p.dropoffSpot.z, isDropoff: true });
    }
    if (this.soloPickupActive && this.soloPassengers.length < this.getMaxSoloPassengers()) {
      list.push({ x: this.pickupPos.x, z: this.pickupPos.z, isDropoff: false });
    }
    return list;
  }

  private spawnNewPickup(playerPos: THREE.Vector3): void {
    const usedDropoffs = new Set(this.soloPassengers.map((p) => p.dropoffSpot.index));
    const candidates = FARE_SPOTS.filter(
      (s) =>
        !usedDropoffs.has(s.index) &&
        Math.hypot(s.x - playerPos.x, s.z - playerPos.z) > 65,
    );
    const fallback = FARE_SPOTS.filter((s) => !usedDropoffs.has(s.index));
    const pick =
      candidates[Math.floor(Math.random() * candidates.length)] ??
      fallback[Math.floor(Math.random() * fallback.length)] ??
      FARE_SPOTS[0];
    this.pickupPos.set(pick.x, 0, pick.z);
    this.pickupGroups[0].position.copy(this.pickupPos);
    this.pickupGroups[0].visible = true;
    this.pickupGroups[1].visible = false;
    this.soloPickupActive = true;
    this.active = true;
    this.canInteract = false;
    this.interactAction = 'none';
    if (this.soloPassengers.length === 0) {
      this.arrowMat.color.setHex(0xf5b942);
      this.arrowMat.emissive.setHex(0x8a5a00);
    }
  }

  private addSoloDropoff(): FareLandmark {
    const usedDropoffs = new Set(this.soloPassengers.map((p) => p.dropoffSpot.index));
    const candidates = FARE_SPOTS.filter(
      (s) =>
        !usedDropoffs.has(s.index) &&
        Math.hypot(s.x - this.pickupPos.x, s.z - this.pickupPos.z) > 110,
    );
    const fallback = FARE_SPOTS.filter(
      (s) =>
        !usedDropoffs.has(s.index) &&
        Math.hypot(s.x - this.pickupPos.x, s.z - this.pickupPos.z) > 10,
    );
    const spot =
      candidates[Math.floor(Math.random() * candidates.length)] ??
      fallback[Math.floor(Math.random() * fallback.length)] ??
      FARE_SPOTS[1];
    const group =
      this.dropoffGroups.find((g) => !this.soloPassengers.some((p) => p.dropoffGroup === g)) ??
      this.dropoffGroups[0];
    group.position.set(spot.x, 0, spot.z);
    group.visible = true;
    this.soloPassengers.push({ dropoffSpot: spot, dropoffGroup: group });
    this.arrowMat.color.setHex(0x34d399);
    this.arrowMat.emissive.setHex(0x0d7a54);
    return spot;
  }

  updateMultiplayer(
    dt: number,
    player: SikeKarController,
    interactPressed: boolean,
    isRespawning: boolean,
    callbacks: {
      onStartPickupChannel: (target: MpPickupChannelTarget) => void;
      onCompleteDropoff: () => void;
    },
    streetSmartActive = false,
  ): void {
    this.elapsed += dt;

    for (const slot of this.mpPickups) {
      if (!slot.active) continue;
      const npc = this.pickupGroups[slot.slotId].children[2];
      if (npc) npc.rotation.y = this.elapsed * 1.8;
    }
    for (const entry of this.mpDroppedPickups.values()) {
      const npc = entry.group.children[2];
      if (npc) npc.rotation.y = this.elapsed * 2.1;
    }

    if (isRespawning) {
      this.overheadArrow.visible = false;
      if (
        this.canInteract ||
        this.interactAction !== 'none' ||
        this.mpChannelProgress > 0 ||
        this.mpChannelContested
      ) {
        this.canInteract = false;
        this.interactAction = 'none';
        this.mpChannelProgress = 0;
        this.mpChannelContested = false;
        this.mpChannelSentKey = null;
        this.emitHud();
      }
      return;
    }

    let arrowTarget: { x: number; z: number; isDropoff: boolean } | null = null;
    if (this.hasPassenger && this.mpAssignedDropoff) {
      arrowTarget = {
        x: this.mpAssignedDropoff.x,
        z: this.mpAssignedDropoff.z,
        isDropoff: true,
      };
    } else {
      let bestDist = Infinity;
      for (const slot of this.mpPickups) {
        if (!slot.active) continue;
        const spot = FARE_SPOTS[slot.spotIndex];
        if (!spot) continue;
        const d = Math.hypot(spot.x - player.position.x, spot.z - player.position.z);
        if (d < bestDist) {
          bestDist = d;
          arrowTarget = { x: spot.x, z: spot.z, isDropoff: false };
        }
      }
      for (const entry of this.mpDroppedPickups.values()) {
        const d = Math.hypot(entry.data.x - player.position.x, entry.data.z - player.position.z);
        if (d < bestDist) {
          bestDist = d;
          arrowTarget = { x: entry.data.x, z: entry.data.z, isDropoff: false };
        }
      }
    }

    if (arrowTarget) {
      this.overheadArrow.visible = true;
      this.overheadArrow.position.set(
        player.position.x,
        player.position.y + 2.55 + Math.sin(this.elapsed * 4) * 0.08,
        player.position.z,
      );
      this.overheadArrow.rotation.y = Math.atan2(
        -(arrowTarget.x - player.position.x),
        -(arrowTarget.z - player.position.z),
      );
      if (arrowTarget.isDropoff) {
        this.arrowMat.color.setHex(0x34d399);
        this.arrowMat.emissive.setHex(0x0d7a54);
      } else {
        this.arrowMat.color.setHex(0xf5b942);
        this.arrowMat.emissive.setHex(0x8a5a00);
      }
    } else {
      this.overheadArrow.visible = false;
    }

    const prevCanInteract = this.canInteract;
    const prevAction = this.interactAction;
    const prevProgress = this.mpChannelProgress;
    const prevContested = this.mpChannelContested;

    if (!this.hasPassenger) {
      const pickupRadius = streetSmartActive ? 7.5 : 5.5;
      let nearbyTarget: MpPickupChannelTarget | null = null;
      let bestDist = Infinity;
      for (const slot of this.mpPickups) {
        if (!slot.active) continue;
        const spot = FARE_SPOTS[slot.spotIndex];
        if (!spot) continue;
        const dist = Math.hypot(player.position.x - spot.x, player.position.z - spot.z);
        if (dist <= pickupRadius && player.position.y < 1.2 && dist < bestDist) {
          bestDist = dist;
          nearbyTarget = { kind: 'slot', slotId: slot.slotId };
        }
      }
      for (const entry of this.mpDroppedPickups.values()) {
        const dist = Math.hypot(
          player.position.x - entry.data.x,
          player.position.z - entry.data.z,
        );
        if (dist <= pickupRadius && player.position.y < 1.2 && dist < bestDist) {
          bestDist = dist;
          nearbyTarget = { kind: 'dropped', droppedId: entry.data.droppedId };
        }
      }

      if (nearbyTarget === null) {
        this.mpChannelSentKey = null;
        this.mpChannelProgress = 0;
        this.mpChannelContested = false;
      } else {
        const targetId =
          nearbyTarget.kind === 'slot' ? nearbyTarget.slotId : nearbyTarget.droppedId;
        const ch = this.mpPickupChannels.find(
          (c) => c.targetKind === nearbyTarget.kind && c.targetId === targetId,
        );
        if (ch?.contested) {
          this.mpChannelContested = true;
          this.mpChannelProgress = 0;
          this.mpChannelSentKey = null;
        } else if (ch && this.mpLocalPlayerId && ch.playerId === this.mpLocalPlayerId) {
          this.mpChannelContested = false;
          this.mpChannelProgress = Math.max(0, Math.min(1, ch.progress));
        } else {
          this.mpChannelContested = false;
          this.mpChannelProgress = 0;
        }
      }

      this.canInteract = nearbyTarget !== null;
      this.interactAction = nearbyTarget !== null ? 'pickup' : 'none';

      if (nearbyTarget !== null && interactPressed && !this.mpChannelContested) {
        const key =
          nearbyTarget.kind === 'slot'
            ? `slot:${nearbyTarget.slotId}`
            : `dropped:${nearbyTarget.droppedId}`;
        if (this.mpChannelSentKey !== key || this.mpChannelProgress === 0) {
          this.mpChannelSentKey = key;
          callbacks.onStartPickupChannel(nearbyTarget);
        }
      }
    } else if (this.mpAssignedDropoff) {
      this.mpChannelProgress = 0;
      this.mpChannelContested = false;
      const dist = Math.hypot(
        player.position.x - this.mpAssignedDropoff.x,
        player.position.z - this.mpAssignedDropoff.z,
      );
      const inZone = dist < 7.0 && player.position.y < 1.2;
      if (!inZone) {
        this.mpDropoffSent = false;
      }
      this.canInteract = inZone;
      this.interactAction = inZone ? 'dropoff' : 'none';

      if (inZone && interactPressed && !this.mpDropoffSent) {
        this.mpDropoffSent = true;
        callbacks.onCompleteDropoff();
      }
    }

    if (
      prevCanInteract !== this.canInteract ||
      prevAction !== this.interactAction ||
      Math.abs(prevProgress - this.mpChannelProgress) > 0.01 ||
      prevContested !== this.mpChannelContested
    ) {
      this.emitHud();
    }
  }

  update(
    dt: number,
    player: SikeKarController,
    _world: TownWorld,
    interactPressed: boolean,
    onDeliveredBonus: () => void,
    respawning = false,
  ): void {
    this.elapsed += dt;

    if (respawning) {
      this.overheadArrow.visible = false;
      if (this.canInteract || this.interactAction !== 'none' || this.soloChannelActive) {
        this.canInteract = false;
        this.interactAction = 'none';
        this.soloChannelActive = false;
        this.soloChannelTimer = 0;
        this.emitHud();
      }
      return;
    }

    const maxPassengers = this.getMaxSoloPassengers();
    if (!this.soloPickupActive && this.soloPassengers.length < maxPassengers) {
      if (this.spawningEnabled) {
        this.spawnCooldown -= dt;
        if (this.spawnCooldown <= 0) {
          this.spawnNewPickup(player.position);
          this.emitHud();
        }
      }
    }

    if (this.soloPickupActive) {
      const npc = this.pickupGroups[0].children[2];
      if (npc) npc.rotation.y = this.elapsed * 1.8;
    }

    // Update overhead arrow pointing toward nearest Dropoff (or active Pickup)
    const target = this.getActiveTargetPos(player.position);
    if (target) {
      this.overheadArrow.visible = true;
      this.overheadArrow.position.set(
        player.position.x,
        player.position.y + 2.55 + Math.sin(this.elapsed * 4) * 0.08,
        player.position.z,
      );
      const yawToTarget = Math.atan2(-(target.x - player.position.x), -(target.z - player.position.z));
      this.overheadArrow.rotation.y = yawToTarget;
      if (target.isDropoff) {
        this.arrowMat.color.setHex(0x34d399);
        this.arrowMat.emissive.setHex(0x0d7a54);
      } else {
        this.arrowMat.color.setHex(0xf5b942);
        this.arrowMat.emissive.setHex(0x8a5a00);
      }
    } else {
      this.overheadArrow.visible = false;
    }

    const prevCanInteract = this.canInteract;
    const prevAction = this.interactAction;

    // Check if inside any active dropoff zone first
    let matchedDropoff: SoloPassengerEntry | null = null;
    let bestDropDist = Infinity;
    if (player.position.y < 1.2) {
      for (const entry of this.soloPassengers) {
        const dist = Math.hypot(
          player.position.x - entry.dropoffSpot.x,
          player.position.z - entry.dropoffSpot.z,
        );
        if (dist < 7.0 && dist < bestDropDist) {
          bestDropDist = dist;
          matchedDropoff = entry;
        }
      }
    }

    if (matchedDropoff) {
      this.soloChannelActive = false;
      this.soloChannelTimer = 0;
      this.canInteract = true;
      this.interactAction = 'dropoff';

      if (interactPressed) {
        const idx = this.soloPassengers.indexOf(matchedDropoff);
        if (idx >= 0) this.soloPassengers.splice(idx, 1);
        matchedDropoff.dropoffGroup.visible = false;
        this.faresCompleted += 1;
        this.hasPassenger = this.soloPassengers.length > 0;
        this.canInteract = false;
        this.interactAction = 'none';
        player.setHasPassenger(this.hasPassenger);

        if (!this.soloPickupActive && this.spawningEnabled) {
          if (this.soloPassengers.length > 0) {
            this.spawnNewPickup(player.position);
          } else {
            this.active = false;
            this.spawnCooldown = 2.2;
          }
        }
        if (this.soloPassengers.length === 0 && !this.soloPickupActive) {
          this.overheadArrow.visible = false;
        }

        this.sound.playFareDelivered();
        this.bus.emit('scoreChanged', { score: 0, delta: 500 });
        this.bus.emit('floatingText', {
          worldPos: player.position.clone().add(new THREE.Vector3(0, 2.2, 0)),
          text: '+500 FARE!',
          kind: 'score',
        });
        this.bus.emit('popup', { text: 'FARE DELIVERED! +500 · -25% CD', tone: 'heal' });
        onDeliveredBonus();
        this.emitHud();
        return;
      }
    } else if (this.soloPickupActive && this.soloPassengers.length < maxPassengers) {
      const dist = Math.hypot(
        player.position.x - this.pickupPos.x,
        player.position.z - this.pickupPos.z,
      );
      const inZone = dist < 6.0 && player.position.y < 1.2 && !player.wreckedLocked;
      this.canInteract = inZone;
      this.interactAction = inZone ? 'pickup' : 'none';

      if (!inZone) {
        if (this.soloChannelActive) {
          this.soloChannelActive = false;
          this.soloChannelTimer = 0;
          this.emitHud();
        }
      } else {
        if (interactPressed && !this.soloChannelActive) {
          this.soloChannelActive = true;
          this.soloChannelTimer = 0;
          this.channelEmitAccum = 0;
          this.emitHud();
        }
        if (this.soloChannelActive) {
          this.soloChannelTimer += dt;
          if (this.soloChannelTimer >= SOLO_PICKUP_CHANNEL_SEC) {
            this.soloChannelActive = false;
            this.soloChannelTimer = 0;
            this.hasPassenger = true;
            this.canInteract = false;
            this.interactAction = 'none';
            player.setHasPassenger(true);
            const dropoff = this.addSoloDropoff();
            if (this.soloPassengers.length < maxPassengers && this.spawningEnabled) {
              this.spawnNewPickup(player.position);
            } else {
              this.soloPickupActive = false;
              this.pickupGroups[0].visible = false;
            }
            this.sound.playFarePickup();
            this.bus.emit('popup', {
              text:
                this.soloPassengers.length > 1
                  ? `2ND PASSENGER ABOARD! → ${dropoff.name.toUpperCase()}`
                  : `PASSENGER ABOARD! → ${dropoff.name.toUpperCase()}`,
              tone: 'gold',
            });
            this.emitHud();
            return;
          }
          this.channelEmitAccum += dt;
          if (this.channelEmitAccum >= 0.05) {
            this.channelEmitAccum = 0;
            this.emitHud();
          }
        }
      }
    } else {
      this.soloChannelActive = false;
      this.soloChannelTimer = 0;
      this.canInteract = false;
      this.interactAction = 'none';
    }

    if (prevCanInteract !== this.canInteract || prevAction !== this.interactAction) {
      this.emitHud();
    }
  }

  private emitHud(): void {
    const activePickups =
      this.mpPickups.filter((s) => s.active).length + this.mpDroppedPickups.size;
    const channelProgress = this.multiplayerMode
      ? this.mpChannelProgress
      : this.soloChannelActive
        ? Math.min(1, this.soloChannelTimer / SOLO_PICKUP_CHANNEL_SEC)
        : 0;
    const maxPassengers = this.multiplayerMode ? 1 : this.getMaxSoloPassengers();
    const passengersAboard = this.multiplayerMode
      ? this.hasPassenger
        ? 1
        : 0
      : this.soloPassengers.length;
    let soloDest = 'Pickup Waiting';
    if (!this.multiplayerMode && this.soloPassengers.length > 0) {
      soloDest =
        this.soloPassengers.length === 1
          ? this.soloPassengers[0].dropoffSpot.name
          : `${this.soloPassengers[0].dropoffSpot.name} & ${this.soloPassengers[1].dropoffSpot.name}`;
    }
    const hud: FareHudState = {
      hasPassenger: this.hasPassenger,
      passengersAboard,
      maxPassengers,
      pickupProgress: this.canInteract ? 1 : 0,
      channelProgress,
      channelContested: this.multiplayerMode && this.mpChannelContested,
      destinationName: this.multiplayerMode
        ? this.hasPassenger && this.mpAssignedDropoff
          ? this.mpAssignedDropoff.name
          : `Contested Pickups (${activePickups})`
        : soloDest,
      faresDone: this.faresCompleted,
      faresRequired: this.requiredFares,
      canInteract: this.canInteract,
      interactAction: this.interactAction,
    };
    this.bus.emit('fareChanged', hud);
  }
}
