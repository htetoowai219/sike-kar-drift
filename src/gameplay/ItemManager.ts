import * as THREE from 'three';
import {
  EventBus,
  GameMode,
  ITEMS_CATALOG,
  ItemHudState,
  ItemId,
  POLICE_RADIUS,
  SIKE_KAR_RADIUS,
  forwardFromYaw,
} from '../types';
import {
  ITEM_CRATE_SPOTS,
  MP_SCAVENGER_TOLL_PASS_MS,
  MP_TOLL_PASS_MS,
  SharedCrateSlot,
  rollMpItemId,
} from '../shared/protocol';
import { TownWorld } from '../world/TownWorld';
import { SikeKarController } from '../physics/SikeKarController';
import { PoliceManager } from '../entities/PoliceManager';
import { EffectsManager } from '../fx/EffectsManager';
import { SoundEngine } from '../audio/SoundEngine';

interface RoadItemCrate {
  crateId: number;
  group: THREE.Group;
  coinGroup: THREE.Group;
  rimMesh: THREE.Mesh;
  frontFace: THREE.Mesh;
  backFace: THREE.Mesh;
  ringMesh: THREE.Mesh;
  spinPhase: number;
  pos: THREE.Vector3;
  itemId: ItemId;
  active: boolean;
  respawnTimer: number;
}

interface CachedCoinMaterials {
  rimMat: THREE.MeshStandardMaterial;
  faceMat: THREE.MeshBasicMaterial;
  ringMat: THREE.MeshBasicMaterial;
}

interface ActiveSpikeStrip {
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  life: number;
}

interface ActiveBarrel {
  group: THREE.Group;
  cylinder: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  vy: number;
  hopCooldown: number;
  radius: number;
  life: number;
}

interface ActivePulseRing {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
}

const SOLO_ACTIVE_CRATE_COUNT = 5;
const SOLO_ITEM_WINDUP_SEC = 1.0;

export class ItemManager {
  private readonly crates: RoadItemCrate[] = [];
  private readonly soloRespawnTimers: number[] = [];
  private readonly spikes: ActiveSpikeStrip[] = [];
  private readonly barrels: ActiveBarrel[] = [];
  private readonly pulseRings: ActivePulseRing[] = [];
  private readonly textureLoader = new THREE.TextureLoader();
  private readonly coinMaterials = new Map<ItemId, CachedCoinMaterials>();
  private readonly coinRimGeo: THREE.CylinderGeometry;
  private readonly coinFaceGeo = new THREE.CircleGeometry(0.58, 24);
  private readonly groundRingGeo = new THREE.RingGeometry(0.8, 1.08, 24);
  private readonly spikeBarGeo = new THREE.BoxGeometry(3.4, 0.14, 0.55);
  private readonly spikeBarMat = new THREE.MeshStandardMaterial({ color: 0xe5a93b, metalness: 0.6 });
  private readonly spikeConeGeo = new THREE.ConeGeometry(0.11, 0.34, 4);
  private readonly spikeSteelMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.9 });
  private readonly barrelBodyGeo = new THREE.CylinderGeometry(0.55, 0.55, 1.35, 14);
  private readonly barrelBodyMat = new THREE.MeshStandardMaterial({ color: 0xd93829, roughness: 0.45 });
  private readonly barrelHoopGeo = new THREE.CylinderGeometry(0.575, 0.575, 0.11, 14);
  private readonly barrelHoopMat = new THREE.MeshStandardMaterial({
    color: 0x262626,
    metalness: 0.75,
    roughness: 0.35,
  });
  private readonly barrelStripeGeo = new THREE.BoxGeometry(1.14, 0.48, 0.18);
  private readonly barrelStripeMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 });
  private readonly jammerRingGeo = new THREE.RingGeometry(0.8, 2.2, 36);

  private equippedItem: ItemId | null = null;
  private ammo = 0;
  private armingItem: ItemId | null = null;
  private armingRemaining = 0;
  private armingMax = SOLO_ITEM_WINDUP_SEC;
  private armingEmitAccum = 0;
  private tollPassRemaining = 0;
  private tollPassMax = 10.0;
  private tollPassEmitAccum = 0;
  private soloItemDamageMult = 1.0;
  private soloScavengerActive = false;
  private elapsed = 0;
  private multiplayerMode = false;
  private readonly mpClaimSentIds = new Set<number>();
  private mpPendingUse = false;

  private readonly tmpFwd = new THREE.Vector3();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly bus: EventBus,
    private readonly fx: EffectsManager,
    private readonly sound: SoundEngine,
  ) {
    this.coinRimGeo = new THREE.CylinderGeometry(0.68, 0.68, 0.14, 24);
    this.coinRimGeo.rotateX(Math.PI / 2);
    this.buildItemCrates();
  }

  private getOrCreateCoinMaterials(itemId: ItemId): CachedCoinMaterials {
    const existing = this.coinMaterials.get(itemId);
    if (existing) return existing;

    const col = this.colorForItem(itemId);
    const tex = this.textureLoader.load(ITEMS_CATALOG[itemId].icon);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;

    const cached: CachedCoinMaterials = {
      rimMat: new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 0.42,
        metalness: 0.55,
        roughness: 0.28,
      }),
      faceMat: new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        alphaTest: 0.08,
      }),
      ringMat: new THREE.MeshBasicMaterial({
        color: col,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.62,
      }),
    };
    this.coinMaterials.set(itemId, cached);
    return cached;
  }

  private colorForItem(id: ItemId): number {
    switch (id) {
      case 'spikes':
        return 0xe5a93b;
      case 'barrel':
        return 0xd93829;
      case 'jammer':
        return 0x38bdf8;
      case 'rocket':
        return 0xff6b2b;
      case 'oil_slick':
        return 0xa855f7;
      case 'toll_pass':
        return 0x22c55e;
    }
  }

  private rollRandomItemId(): ItemId {
    return rollMpItemId();
  }

  private buildItemCrates(): void {
    for (let i = 0; i < ITEM_CRATE_SPOTS.length; i++) {
      const [cx, cz] = ITEM_CRATE_SPOTS[i];
      const itemId: ItemId = i === 0 ? 'spikes' : i === 1 ? 'barrel' : i === 2 ? 'jammer' : this.rollRandomItemId();
      const mats = this.getOrCreateCoinMaterials(itemId);

      const g = new THREE.Group();
      g.position.set(cx, 0, cz);

      const coinGroup = new THREE.Group();
      coinGroup.position.y = 1.08;

      const rimMesh = new THREE.Mesh(this.coinRimGeo, mats.rimMat);
      const frontFace = new THREE.Mesh(this.coinFaceGeo, mats.faceMat);
      frontFace.position.z = 0.075;
      const backFace = new THREE.Mesh(this.coinFaceGeo, mats.faceMat);
      backFace.position.z = -0.075;
      backFace.rotation.y = Math.PI;
      coinGroup.add(rimMesh, frontFace, backFace);

      const ringMesh = new THREE.Mesh(this.groundRingGeo, mats.ringMat);
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.y = 0.04;

      g.add(coinGroup, ringMesh);
      const initialActive = i < SOLO_ACTIVE_CRATE_COUNT;
      g.visible = initialActive;
      this.scene.add(g);

      this.crates.push({
        crateId: i,
        group: g,
        coinGroup,
        rimMesh,
        frontFace,
        backFace,
        ringMesh,
        spinPhase: i * 0.7,
        pos: new THREE.Vector3(cx, 0, cz),
        itemId,
        active: initialActive,
        respawnTimer: 0,
      });
    }
  }

  private clearActiveEffects(): void {
    for (const s of this.spikes) this.scene.remove(s.mesh);
    this.spikes.length = 0;
    for (const b of this.barrels) this.scene.remove(b.group);
    this.barrels.length = 0;
    for (const p of this.pulseRings) {
      this.scene.remove(p.mesh);
      (p.mesh.material as THREE.Material).dispose();
    }
    this.pulseRings.length = 0;
  }

  getActiveCrateMarkers(): { x: number; z: number; itemId: ItemId }[] {
    const out: { x: number; z: number; itemId: ItemId }[] = [];
    for (const c of this.crates) {
      if (!c.active) continue;
      out.push({ x: c.pos.x, z: c.pos.z, itemId: c.itemId });
    }
    return out;
  }

  private applyCrateVisual(crate: RoadItemCrate, itemId: ItemId): void {
    crate.itemId = itemId;
    const mats = this.getOrCreateCoinMaterials(itemId);
    crate.rimMesh.material = mats.rimMat;
    crate.frontFace.material = mats.faceMat;
    crate.backFace.material = mats.faceMat;
    crate.ringMesh.material = mats.ringMat;
  }

  reset(_mode: GameMode): void {
    this.multiplayerMode = false;
    this.equippedItem = null;
    this.ammo = 0;
    this.armingItem = null;
    this.armingRemaining = 0;
    this.armingMax = SOLO_ITEM_WINDUP_SEC;
    this.armingEmitAccum = 0;
    this.tollPassRemaining = 0;
    this.tollPassMax = 10.0;
    this.tollPassEmitAccum = 0;
    this.soloItemDamageMult = 1.0;
    this.soloScavengerActive = false;
    this.soloRespawnTimers.length = 0;
    this.mpClaimSentIds.clear();
    this.mpPendingUse = false;
    this.fx.cancelItemArming('local');
    this.clearActiveEffects();

    const indices = this.crates.map((_, idx) => idx);
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    const activeSet = new Set(indices.slice(0, SOLO_ACTIVE_CRATE_COUNT));
    const guaranteed: ItemId[] = ['spikes', 'barrel', 'jammer'];
    let gIdx = 0;

    for (let i = 0; i < this.crates.length; i++) {
      const c = this.crates[i];
      const [cx, cz] = ITEM_CRATE_SPOTS[i];
      c.pos.set(cx, 0, cz);
      c.group.position.copy(c.pos);
      const enabledInSolo = activeSet.has(i);
      const itemId: ItemId =
        enabledInSolo && gIdx < guaranteed.length ? guaranteed[gIdx++] : this.rollRandomItemId();
      this.applyCrateVisual(c, itemId);
      c.active = enabledInSolo;
      c.respawnTimer = 0;
      c.group.visible = enabledInSolo;
    }
    this.emitHud();
  }

  resetMultiplayer(crates: SharedCrateSlot[]): void {
    this.multiplayerMode = true;
    this.equippedItem = null;
    this.ammo = 0;
    this.armingItem = null;
    this.armingRemaining = 0;
    this.armingMax = SOLO_ITEM_WINDUP_SEC;
    this.armingEmitAccum = 0;
    this.tollPassRemaining = 0;
    this.tollPassMax = 10.0;
    this.tollPassEmitAccum = 0;
    this.soloItemDamageMult = 1.0;
    this.soloScavengerActive = false;
    this.soloRespawnTimers.length = 0;
    this.mpClaimSentIds.clear();
    this.mpPendingUse = false;
    this.clearActiveEffects();
    this.syncSharedCrates(crates);
    this.emitHud();
  }

  syncSharedCrates(crates: SharedCrateSlot[]): void {
    for (const entry of crates) {
      const c = this.crates[entry.crateId];
      if (!c) continue;
      if (c.active !== entry.active) {
        this.mpClaimSentIds.delete(entry.crateId);
      }
      c.pos.set(entry.x, 0, entry.z);
      c.group.position.copy(c.pos);
      this.applyCrateVisual(c, entry.itemId);
      c.active = entry.active;
      c.group.visible = entry.active;
    }
  }

  setMpInventory(itemId: ItemId | null, ammo: number, announce: boolean): void {
    this.equippedItem = ammo > 0 ? itemId : null;
    this.ammo = Math.max(0, ammo);
    this.mpPendingUse = false;
    if (announce && this.equippedItem) {
      this.sound.playPickup();
      this.bus.emit('popup', {
        text: `${ITEMS_CATALOG[this.equippedItem].name.toUpperCase()} ×${this.ammo}`,
        tone: 'gold',
      });
    }
    this.emitHud();
  }

  clearMpPendingUse(): void {
    this.mpPendingUse = false;
    this.mpClaimSentIds.clear();
  }

  hasEquippedItem(): boolean {
    return this.equippedItem !== null && this.ammo > 0;
  }

  isTollPassActive(): boolean {
    return this.tollPassRemaining > 0;
  }

  grantScavengerItem(fromPos: THREE.Vector3): ItemId | null {
    if (this.hasEquippedItem()) return null;
    const itemId = this.rollRandomItemId();
    this.equippedItem = itemId;
    this.ammo = ITEMS_CATALOG[itemId].maxAmmo;
    this.sound.playPickup();
    this.bus.emit('floatingText', {
      worldPos: fromPos.clone().add(new THREE.Vector3(0, 1.8, 0)),
      text: `SCAVENGER: ${ITEMS_CATALOG[itemId].name.toUpperCase()}`,
      kind: 'score',
    });
    this.bus.emit('popup', {
      text: `CRATE LOOT: ${ITEMS_CATALOG[itemId].name.toUpperCase()} READY`,
      tone: 'gold',
    });
    this.emitHud();
    return itemId;
  }

  cancelLocalArming(ownerKey = 'local'): void {
    this.fx.cancelItemArming(ownerKey);
    if (this.armingItem !== null || this.mpPendingUse) {
      this.armingItem = null;
      this.armingRemaining = 0;
      this.armingEmitAccum = 0;
      this.mpPendingUse = false;
      this.emitHud();
    }
  }

  onMpItemArming(
    playerId: string,
    isLocal: boolean,
    itemId: ItemId,
    durationMs: number,
    nearLocal: boolean,
    getAnchor: () => THREE.Vector3 | null,
  ): void {
    const durSec = Math.max(0.15, durationMs / 1000);
    this.fx.startItemArming(playerId, itemId, durSec, getAnchor);
    if (isLocal || nearLocal) {
      this.sound.playItemArming(durSec);
    }
    if (isLocal) {
      this.armingItem = itemId;
      this.armingMax = durSec;
      this.armingRemaining = durSec;
      this.armingEmitAccum = 0;
      this.mpPendingUse = false;
      this.emitHud();
    }
  }

  onMpItemArmCancelled(playerId: string, isLocal: boolean): void {
    this.fx.cancelItemArming(playerId);
    if (isLocal) {
      this.armingItem = null;
      this.armingRemaining = 0;
      this.armingEmitAccum = 0;
      this.mpPendingUse = false;
      this.emitHud();
    }
  }

  setCratesVisible(visible: boolean): void {
    for (const c of this.crates) {
      c.group.visible = visible && c.active;
    }
  }

  tryUseEquippedItemMp(
    player: SikeKarController,
    _world: TownWorld,
    onSendUseItem: (x: number, y: number, z: number, yaw: number) => void,
  ): void {
    if (!this.equippedItem || this.ammo <= 0 || this.mpPendingUse || this.armingItem !== null) {
      return;
    }
    if (player.wreckedLocked) return;

    this.mpPendingUse = true;
    onSendUseItem(player.position.x, player.position.y, player.position.z, player.yaw);
  }

  spawnRemoteItemFx(
    itemId: ItemId,
    x: number,
    y: number,
    z: number,
    yaw: number,
    world: TownWorld,
    player: SikeKarController,
    onCameraTrauma: (amount: number) => void,
    isLocalOrigin: boolean,
    scavengerActive = false,
  ): void {
    const nearLocal =
      isLocalOrigin || Math.hypot(x - player.position.x, z - player.position.z) <= 28;
    this.spawnItemDeployment(
      itemId,
      x,
      y,
      z,
      yaw,
      world,
      null,
      isLocalOrigin ? player : null,
      onCameraTrauma,
      isLocalOrigin,
      nearLocal,
      scavengerActive,
    );
  }

  private spawnItemDeployment(
    item: ItemId,
    originX: number,
    originY: number,
    originZ: number,
    originYaw: number,
    world: TownWorld,
    police: PoliceManager | null,
    localPlayer: SikeKarController | null,
    onCameraTrauma: (amount: number) => void,
    announcePopup: boolean,
    triggerTrauma: boolean,
    scavengerActive = false,
  ): void {
    forwardFromYaw(originYaw, this.tmpFwd);
    const dmgScale = scavengerActive ? 1.2 : 1.0;

    switch (item) {
      case 'spikes': {
        const g = new THREE.Group();
        const sx = originX - this.tmpFwd.x * 2.1;
        const sz = originZ - this.tmpFwd.z * 2.1;
        const spikeGroundY = world.getSurfaceHeight(sx, sz, originY);
        g.position.set(sx, spikeGroundY + 0.06, sz);
        g.rotation.y = originYaw;

        const bar = new THREE.Mesh(this.spikeBarGeo, this.spikeBarMat);
        g.add(bar);
        for (let k = -1.4; k <= 1.4; k += 0.46) {
          const sp = new THREE.Mesh(this.spikeConeGeo, this.spikeSteelMat);
          sp.position.set(k, 0.18, 0);
          g.add(sp);
        }
        this.scene.add(g);
        this.spikes.push({ mesh: g, x: sx, y: spikeGroundY, z: sz, life: 20.0 });
        if (triggerTrauma) {
          this.sound.playItemThrow();
        }
        if (announcePopup) {
          this.bus.emit('popup', { text: 'SPIKES DEPLOYED!', tone: 'gold' });
        }
        break;
      }

      case 'barrel': {
        const radius = 0.55;
        const barrelGroup = new THREE.Group();
        const cylinder = new THREE.Mesh(this.barrelBodyGeo, this.barrelBodyMat);
        cylinder.rotation.z = Math.PI / 2;
        cylinder.castShadow = true;

        // Steel hoops & dark hazard ribs so rolling rotation is clearly readable
        for (const offset of [-0.42, 0.42]) {
          const hoop = new THREE.Mesh(this.barrelHoopGeo, this.barrelHoopMat);
          hoop.position.y = offset;
          cylinder.add(hoop);
        }
        const stripe = new THREE.Mesh(this.barrelStripeGeo, this.barrelStripeMat);
        cylinder.add(stripe);

        barrelGroup.add(cylinder);

        const bx = originX - this.tmpFwd.x * 2.0;
        const bz = originZ - this.tmpFwd.z * 2.0;
        const bGroundY = world.getSurfaceHeight(bx, bz, originY);
        const pos = new THREE.Vector3(bx, bGroundY + 0.85, bz);
        const vel = this.tmpFwd.clone().multiplyScalar(-19.5);
        barrelGroup.position.copy(pos);
        barrelGroup.rotation.y = Math.atan2(vel.x, vel.z);
        this.scene.add(barrelGroup);

        this.barrels.push({
          group: barrelGroup,
          cylinder,
          pos,
          vel,
          vy: 2.6,
          hopCooldown: 0.28 + Math.random() * 0.3,
          radius,
          life: 4.5,
        });
        if (triggerTrauma) {
          this.sound.playItemThrow();
        }
        break;
      }

      case 'jammer': {
        const ring = new THREE.Mesh(
          this.jammerRingGeo,
          new THREE.MeshBasicMaterial({
            color: 0x38bdf8,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.85,
          }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(originX, originY + 0.15, originZ);
        this.scene.add(ring);
        this.pulseRings.push({ mesh: ring, life: 0.45, maxLife: 0.45 });

        if (triggerTrauma) {
          this.sound.playEmpJammer();
          onCameraTrauma(0.32);
        }

        if (police) {
          let hits = 0;
          for (const cop of police.units) {
            if (cop.destroyed) continue;
            if (Math.hypot(cop.pos.x - originX, cop.pos.z - originZ) <= 24.0) {
              cop.stunTimer = Math.max(cop.stunTimer, 4.5);
              cop.speed *= 0.2;
              police.damageCop(cop, 35 * dmgScale, onCameraTrauma);
              hits += 1;
            }
          }
          if (announcePopup) {
            this.bus.emit('popup', {
              text: hits > 0 ? `JAMMER HIT ${hits} COPS!` : 'EMP JAMMER FIRED!',
              tone: 'gold',
            });
          }
        } else if (announcePopup) {
          this.bus.emit('popup', { text: 'EMP JAMMER FIRED!', tone: 'gold' });
        }
        break;
      }

      case 'rocket': {
        if (localPlayer) {
          localPlayer.activateRocket(5.0);
          this.fx.spawnBoostBurst(localPlayer.position, true);
          this.sound.playBoost(true);
          if (triggerTrauma) {
            onCameraTrauma(0.28);
          }
          if (announcePopup) {
            this.bus.emit('popup', { text: 'ROCKET BOOST! NO BRAKES!', tone: 'gold' });
          }
        } else {
          this.fx.spawnBoostBurst(new THREE.Vector3(originX, originY + 0.5, originZ), true);
          if (triggerTrauma) {
            this.sound.playBoost(true);
          }
        }
        break;
      }

      case 'oil_slick': {
        // In MP, server broadcasts oil_slick_spawned so all clients spawn with identical radius/owner grace;
        // in Solo, spawn directly here.
        if (!this.multiplayerMode) {
          const sx = originX - this.tmpFwd.x * 2.2;
          const sz = originZ - this.tmpFwd.z * 2.2;
          const radius = scavengerActive ? 4.0 : 2.8;
          world.spawnOilSlick(sx, sz, radius, 16.0, 1.0, true, originY);
        }
        if (triggerTrauma) {
          this.sound.playItemThrow();
        }
        if (announcePopup) {
          this.bus.emit('popup', { text: 'OIL SLICK DROPPED!', tone: 'gold' });
        }
        break;
      }

      case 'toll_pass': {
        const durSec =
          (scavengerActive ? MP_SCAVENGER_TOLL_PASS_MS : MP_TOLL_PASS_MS) / 1000;
        if (localPlayer) {
          this.tollPassMax = durSec;
          this.tollPassRemaining = durSec;
          localPlayer.setTollPassActive(true);
          this.sound.playTollPass();
          this.fx.spawnSkillVfx('street_smart', localPlayer.position);
          if (announcePopup) {
            this.bus.emit('popup', {
              text: `TOLL PASS ACTIVE! (${Math.round(durSec)}s)`,
              tone: 'heal',
            });
          }
          this.emitHud();
        } else if (triggerTrauma) {
          this.sound.playTollPass();
        }
        break;
      }
    }
  }

  tryUseEquippedItem(
    player: SikeKarController,
    _police: PoliceManager,
    _world: TownWorld,
    _onCameraTrauma: (amount: number) => void,
  ): void {
    if (!this.equippedItem || this.ammo <= 0 || this.armingItem !== null || player.wreckedLocked) {
      return;
    }

    this.armingItem = this.equippedItem;
    this.armingMax = SOLO_ITEM_WINDUP_SEC;
    this.armingRemaining = SOLO_ITEM_WINDUP_SEC;
    this.armingEmitAccum = 0;
    this.sound.playItemArming(SOLO_ITEM_WINDUP_SEC);
    this.fx.startItemArming('local', this.armingItem, SOLO_ITEM_WINDUP_SEC, () => player.position);
    this.emitHud();
  }

  updateMultiplayer(
    dt: number,
    player: SikeKarController,
    police: PoliceManager,
    world: TownWorld,
    onCameraTrauma: (amount: number) => void,
    isRespawning: boolean,
    onClaimCrate: (crateId: number) => void,
  ): void {
    this.elapsed += dt;

    if (isRespawning && this.tollPassRemaining > 0) {
      this.tollPassRemaining = 0;
      player.setTollPassActive(false);
      this.emitHud();
    } else if (this.tollPassRemaining > 0) {
      this.tollPassRemaining = Math.max(0, this.tollPassRemaining - dt);
      player.setTollPassActive(this.tollPassRemaining > 0 && !player.wreckedLocked);
      this.tollPassEmitAccum += dt;
      if (this.tollPassEmitAccum >= 0.1 || this.tollPassRemaining <= 0) {
        this.tollPassEmitAccum = 0;
        this.emitHud();
      }
    } else {
      player.setTollPassActive(false);
    }

    if (this.armingItem !== null) {
      const prevRemaining = this.armingRemaining;
      this.armingRemaining = Math.max(0, this.armingRemaining - dt);
      this.armingEmitAccum += dt;
      if (
        (this.armingRemaining > 0 && this.armingEmitAccum >= 0.05) ||
        (prevRemaining > 0 && this.armingRemaining <= 0)
      ) {
        this.armingEmitAccum = 0;
        this.emitHud();
      }
    }

    const holdingItem = this.equippedItem !== null && this.ammo > 0;
    for (const c of this.crates) {
      if (!c.active) continue;
      c.coinGroup.rotation.y = this.elapsed * 1.15 + c.spinPhase;
      c.coinGroup.position.y = 1.08 + Math.sin(this.elapsed * 2.6 + c.spinPhase) * 0.14;
      if (isRespawning || holdingItem) continue;

      const inRange =
        Math.abs(player.position.y - c.pos.y) < 1.8 &&
        Math.hypot(player.position.x - c.pos.x, player.position.z - c.pos.z) <
          SIKE_KAR_RADIUS + 1.2;
      if (!inRange) {
        this.mpClaimSentIds.delete(c.crateId);
      } else if (!this.mpClaimSentIds.has(c.crateId)) {
        this.mpClaimSentIds.add(c.crateId);
        onClaimCrate(c.crateId);
      }
    }

    this.stepActiveEffects(dt, police, world, onCameraTrauma);
  }

  update(
    dt: number,
    player: SikeKarController,
    police: PoliceManager,
    world: TownWorld,
    onCameraTrauma: (amount: number) => void,
  ): void {
    this.elapsed += dt;
    this.soloScavengerActive =
      player.passiveSkill === 'scavenger' && !player.passiveSuppressed;
    this.soloItemDamageMult = this.soloScavengerActive ? 1.2 : 1.0;

    if (player.wreckedLocked && this.tollPassRemaining > 0) {
      this.tollPassRemaining = 0;
      player.setTollPassActive(false);
      this.emitHud();
    } else if (this.tollPassRemaining > 0) {
      this.tollPassRemaining = Math.max(0, this.tollPassRemaining - dt);
      player.setTollPassActive(this.tollPassRemaining > 0 && !player.wreckedLocked);
      this.tollPassEmitAccum += dt;
      if (this.tollPassEmitAccum >= 0.1 || this.tollPassRemaining <= 0) {
        this.tollPassEmitAccum = 0;
        this.emitHud();
      }
    } else {
      player.setTollPassActive(false);
    }

    // 0. Solo mobile 1.0s item windup
    if (this.armingItem !== null) {
      if (player.wreckedLocked) {
        this.cancelLocalArming('local');
      } else {
        this.armingRemaining -= dt;
        if (this.armingRemaining <= 0) {
          const itemToFire = this.armingItem;
          this.armingItem = null;
          this.armingRemaining = 0;
          this.armingEmitAccum = 0;
          this.fx.cancelItemArming('local');
          this.ammo = Math.max(0, this.ammo - 1);
          if (this.ammo <= 0) {
            this.equippedItem = null;
            this.ammo = 0;
          }
          this.spawnItemDeployment(
            itemToFire,
            player.position.x,
            player.position.y,
            player.position.z,
            player.yaw,
            world,
            police,
            player,
            onCameraTrauma,
            true,
            true,
            this.soloScavengerActive,
          );
          this.emitHud();
        } else {
          this.armingEmitAccum += dt;
          if (this.armingEmitAccum >= 0.05) {
            this.armingEmitAccum = 0;
            this.emitHud();
          }
        }
      }
    }

    // 1. Update & pickup Road Item Crates (capped at SOLO_ACTIVE_CRATE_COUNT = 5, no overwrite)
    const holdingItem = this.equippedItem !== null && this.ammo > 0;
    for (const c of this.crates) {
      if (!c.active) continue;
      c.coinGroup.rotation.y = this.elapsed * 1.15 + c.spinPhase;
      c.coinGroup.position.y = 1.08 + Math.sin(this.elapsed * 2.6 + c.spinPhase) * 0.14;
      if (holdingItem || player.wreckedLocked) continue;

      if (
        Math.abs(player.position.y - c.pos.y) < 1.8 &&
        Math.hypot(player.position.x - c.pos.x, player.position.z - c.pos.z) <
          SIKE_KAR_RADIUS + 1.2
      ) {
        this.equippedItem = c.itemId;
        this.ammo = ITEMS_CATALOG[c.itemId].maxAmmo;
        c.active = false;
        c.group.visible = false;
        this.soloRespawnTimers.push(18.0);
        this.sound.playPickup();
        this.bus.emit('popup', {
          text: `${ITEMS_CATALOG[c.itemId].name.toUpperCase()} READY`,
          tone: 'gold',
        });
        this.emitHud();
        break;
      }
    }

    // Respawn consumed crates at a random currently inactive spot after 18s
    for (let i = this.soloRespawnTimers.length - 1; i >= 0; i--) {
      this.soloRespawnTimers[i] -= dt;
      if (this.soloRespawnTimers[i] <= 0) {
        this.soloRespawnTimers.splice(i, 1);
        const inactive = this.crates.filter((c) => !c.active);
        if (inactive.length > 0) {
          const picked = inactive[Math.floor(Math.random() * inactive.length)];
          this.applyCrateVisual(picked, this.rollRandomItemId());
          picked.active = true;
          picked.group.visible = true;
        }
      }
    }

    this.stepActiveEffects(dt, police, world, onCameraTrauma);
  }

  private stepActiveEffects(
    dt: number,
    police: PoliceManager,
    world: TownWorld,
    onCameraTrauma: (amount: number) => void,
  ): void {
    // 2. Active Spike Strips
    for (let i = this.spikes.length - 1; i >= 0; i--) {
      const s = this.spikes[i];
      s.life -= dt;
      let triggered = false;
      for (const cop of police.units) {
        if (cop.destroyed || Math.abs(cop.pos.y - s.y) >= 1.6) continue;
        if (Math.hypot(cop.pos.x - s.x, cop.pos.z - s.z) < POLICE_RADIUS + 1.5) {
          if (!this.multiplayerMode) {
            police.damageCop(cop, 100 * this.soloItemDamageMult, onCameraTrauma);
          }
          triggered = true;
          break;
        }
      }
      if (triggered || s.life <= 0) {
        this.scene.remove(s.mesh);
        this.spikes.splice(i, 1);
      }
    }

    // 3. Active Rolling Barrels (horizontal rolling + gravity bounce + small road hops)
    for (let i = this.barrels.length - 1; i >= 0; i--) {
      const b = this.barrels[i];
      b.life -= dt;
      b.pos.x += b.vel.x * dt;
      b.pos.z += b.vel.z * dt;
      world.resolveCircleCollision(b.pos, b.vel, 0.65);

      const groundY = world.getSurfaceHeight(b.pos.x, b.pos.z, b.pos.y);
      const minCenterY = groundY + b.radius;
      b.vy -= 22 * dt;
      b.pos.y += b.vy * dt;
      if (b.pos.y <= minCenterY) {
        b.pos.y = minCenterY;
        if (b.vy < -2.2) {
          b.vy = -b.vy * 0.42;
        } else {
          b.vy = 0;
          b.hopCooldown -= dt;
          if (b.hopCooldown <= 0) {
            b.vy = 2.4 + Math.random() * 1.8;
            b.hopCooldown = 0.35 + Math.random() * 0.45;
          }
        }
      }

      const horizSpeed = Math.hypot(b.vel.x, b.vel.z);
      b.group.position.copy(b.pos);
      if (horizSpeed > 0.1) {
        b.group.rotation.y = Math.atan2(b.vel.x, b.vel.z);
      }
      b.cylinder.rotation.x += (horizSpeed / b.radius) * dt;

      let hitCop = false;
      for (const cop of police.units) {
        if (cop.destroyed || Math.abs(cop.pos.y - b.pos.y) >= 2.2) continue;
        if (Math.hypot(cop.pos.x - b.pos.x, cop.pos.z - b.pos.z) < POLICE_RADIUS + 0.95) {
          if (!this.multiplayerMode) {
            cop.stunTimer = Math.max(cop.stunTimer, 1.8);
            cop.speed *= 0.25;
            police.damageCop(cop, 60 * this.soloItemDamageMult, onCameraTrauma);
          }
          this.fx.spawnImpactBurst(b.pos, 16);
          hitCop = true;
          break;
        }
      }
      if (hitCop || b.life <= 0) {
        this.scene.remove(b.group);
        this.barrels.splice(i, 1);
      }
    }

    // 4. Jammer EMP expanding rings
    for (let i = this.pulseRings.length - 1; i >= 0; i--) {
      const r = this.pulseRings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        (r.mesh.material as THREE.Material).dispose();
        this.pulseRings.splice(i, 1);
      } else {
        const prog = 1 - r.life / r.maxLife;
        r.mesh.scale.setScalar(1 + prog * 14);
        (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - prog) * 0.85;
      }
    }
  }

  private emitHud(): void {
    const meta = this.equippedItem ? ITEMS_CATALOG[this.equippedItem] : null;
    const state: ItemHudState = {
      itemId: this.equippedItem,
      icon: meta ? meta.icon : '/assets/items/spikes.webp',
      name: meta ? meta.name : 'Empty',
      ammo: this.ammo,
      maxAmmo: meta ? meta.maxAmmo : 0,
      armingRemaining: this.armingItem !== null ? Math.max(0, this.armingRemaining) : 0,
      armingMax: this.armingItem !== null ? this.armingMax : SOLO_ITEM_WINDUP_SEC,
      tollPassRemaining: this.tollPassRemaining,
      tollPassMax: this.tollPassMax,
    };
    this.bus.emit('itemChanged', state);
  }
}
