import * as THREE from 'three';
import { ITEMS_CATALOG, ItemId, SKILLS_CATALOG, SkillId } from '../types';

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  startScale: number;
}

interface SkillRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
  riseSpeed: number;
  startOpacity: number;
}

interface OverheadSkillIcon {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  getAnchor: () => THREE.Vector3 | null;
  life: number;
  maxLife: number;
}

interface ItemArmingTelegraph {
  ownerKey: string;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  sprite: THREE.Sprite;
  spriteMat: THREE.SpriteMaterial;
  getAnchor: () => THREE.Vector3 | null;
  life: number;
  maxLife: number;
}

const OVERHEAD_ICON_DURATION_SEC = 1.35;
const MAX_OVERHEAD_ICONS = 16;

export class EffectsManager {
  private readonly particles: Particle[] = [];
  private readonly skillRings: SkillRing[] = [];
  private readonly overheadIcons: OverheadSkillIcon[] = [];
  private readonly armingTelegraphs = new Map<string, ItemArmingTelegraph>();
  private readonly skillIconTextures = new Map<SkillId, THREE.CanvasTexture>();
  private readonly itemIconTextures = new Map<ItemId, THREE.Texture>();
  private readonly itemTextureLoader = new THREE.TextureLoader();
  private readonly coloredMatCache = new Map<number, THREE.MeshBasicMaterial>();
  private readonly skidMarks: THREE.Mesh[] = [];
  private skidCursor = 0;
  private readonly maxSkids = 220;

  // Real-time wall-clock hit-stop (never relies on scaled dt)
  private hitStopUntil = 0;
  private hitStopScale = 1;

  private readonly sparkMatYellow = new THREE.MeshBasicMaterial({ color: 0xffdf4d });
  private readonly sparkMatOrange = new THREE.MeshBasicMaterial({ color: 0xff6a1a });
  private readonly dustMat = new THREE.MeshBasicMaterial({
    color: 0xd6c8b0,
    transparent: true,
    opacity: 0.55,
  });
  private readonly smokeMat = new THREE.MeshBasicMaterial({
    color: 0x3a3a3d,
    transparent: true,
    opacity: 0.65,
  });
  private readonly skidMat = new THREE.MeshBasicMaterial({
    color: 0x161618,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });

  private readonly boxGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
  private readonly puffGeo = new THREE.SphereGeometry(0.24, 6, 5);
  private readonly skidGeo = new THREE.PlaneGeometry(0.18, 0.55);
  private readonly skillRingGeo = new THREE.RingGeometry(0.75, 1.05, 28);

  constructor(private readonly scene: THREE.Scene) {
    for (let i = 0; i < this.maxSkids; i++) {
      const m = new THREE.Mesh(this.skidGeo, this.skidMat);
      m.rotation.x = -Math.PI / 2;
      m.visible = false;
      this.scene.add(m);
      this.skidMarks.push(m);
    }
  }

  triggerHitStop(durationMs: number, slowScale = 0.08): void {
    this.hitStopScale = slowScale;
    this.hitStopUntil = Math.max(this.hitStopUntil, performance.now() + durationMs);
  }

  getTimeScale(): number {
    if (this.hitStopUntil === 0) return 1;
    if (performance.now() >= this.hitStopUntil) {
      this.hitStopUntil = 0;
      this.hitStopScale = 1;
      return 1;
    }
    return this.hitStopScale;
  }

  reset(): void {
    this.hitStopUntil = 0;
    this.hitStopScale = 1;
    for (const s of this.skidMarks) s.visible = false;
    for (const p of this.particles) {
      this.scene.remove(p.mesh);
    }
    this.particles.length = 0;
    for (const r of this.skillRings) {
      this.scene.remove(r.mesh);
      r.mat.dispose();
    }
    this.skillRings.length = 0;
    for (const icon of this.overheadIcons) {
      this.scene.remove(icon.sprite);
      icon.mat.dispose();
    }
    this.overheadIcons.length = 0;
    for (const key of Array.from(this.armingTelegraphs.keys())) {
      this.cancelItemArming(key);
    }
  }

  private colorForItem(itemId: ItemId): number {
    switch (itemId) {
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

  private getItemIconTexture(itemId: ItemId): THREE.Texture {
    const existing = this.itemIconTextures.get(itemId);
    if (existing) return existing;
    const tex = this.itemTextureLoader.load(ITEMS_CATALOG[itemId].icon);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.itemIconTextures.set(itemId, tex);
    return tex;
  }

  startItemArming(
    ownerKey: string,
    itemId: ItemId,
    durationSec: number,
    getAnchor: () => THREE.Vector3 | null,
  ): void {
    this.cancelItemArming(ownerKey);
    const col = this.colorForItem(itemId);
    const ringMat = new THREE.MeshBasicMaterial({
      color: col,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(this.skillRingGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;

    const spriteMat = new THREE.SpriteMaterial({
      map: this.getItemIconTexture(itemId),
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.scale.setScalar(1.05);

    const anchor = getAnchor();
    if (anchor) {
      ring.position.set(anchor.x, anchor.y + 0.14, anchor.z);
      sprite.position.set(anchor.x, anchor.y + 2.35, anchor.z);
    }
    this.scene.add(ring, sprite);

    const maxLife = Math.max(0.15, durationSec);
    this.armingTelegraphs.set(ownerKey, {
      ownerKey,
      ring,
      ringMat,
      sprite,
      spriteMat,
      getAnchor,
      life: maxLife,
      maxLife,
    });
  }

  cancelItemArming(ownerKey: string): void {
    const entry = this.armingTelegraphs.get(ownerKey);
    if (!entry) return;
    this.scene.remove(entry.ring, entry.sprite);
    entry.ringMat.dispose();
    entry.spriteMat.dispose();
    this.armingTelegraphs.delete(ownerKey);
  }

  addSkidMarks(wheelPositions: THREE.Vector3[], yaw: number, intensity: number): void {
    if (intensity < 0.15) return;
    // Place marks under wheel 0 (rear bike) and wheel 1 (outer sidecar)
    for (let idx = 0; idx < 2; idx++) {
      const p = wheelPositions[idx];
      const mark = this.skidMarks[this.skidCursor];
      this.skidCursor = (this.skidCursor + 1) % this.maxSkids;
      mark.position.set(p.x, 0.025, p.z);
      mark.rotation.set(-Math.PI / 2, 0, yaw);
      mark.visible = true;
    }
  }

  spawnDriftSparks(pos: THREE.Vector3, superTier: boolean): void {
    const count = superTier ? 3 : 2;
    const mat = superTier ? this.sparkMatOrange : this.sparkMatYellow;
    for (let i = 0; i < count; i++) {
      this.spawnParticle(
        pos.x + (Math.random() - 0.5) * 0.3,
        0.15,
        pos.z + (Math.random() - 0.5) * 0.3,
        (Math.random() - 0.5) * 5.5,
        1.8 + Math.random() * 3.5,
        (Math.random() - 0.5) * 5.5,
        0.28 + Math.random() * 0.15,
        9,
        1.1,
        this.boxGeo,
        mat,
      );
    }
  }

  spawnBoostBurst(pos: THREE.Vector3, superTier: boolean): void {
    const mat = superTier ? this.sparkMatOrange : this.sparkMatYellow;
    for (let i = 0; i < 16; i++) {
      this.spawnParticle(
        pos.x + (Math.random() - 0.5) * 0.8,
        0.4 + Math.random() * 0.4,
        pos.z + (Math.random() - 0.5) * 0.8,
        (Math.random() - 0.5) * 8,
        2 + Math.random() * 4,
        (Math.random() - 0.5) * 8,
        0.45,
        6,
        1.3,
        this.boxGeo,
        mat,
      );
    }
  }

  spawnImpactBurst(pos: THREE.Vector3, count = 12): void {
    for (let i = 0; i < count; i++) {
      this.spawnParticle(
        pos.x,
        0.6,
        pos.z,
        (Math.random() - 0.5) * 10,
        2.5 + Math.random() * 5.5,
        (Math.random() - 0.5) * 10,
        0.45 + Math.random() * 0.25,
        14,
        1.2,
        this.boxGeo,
        i % 2 === 0 ? this.sparkMatOrange : this.dustMat,
      );
    }
  }

  spawnSmoke(pos: THREE.Vector3): void {
    this.spawnParticle(
      pos.x + (Math.random() - 0.5) * 0.7,
      1.0,
      pos.z + (Math.random() - 0.5) * 0.7,
      (Math.random() - 0.5) * 1.4,
      2.2 + Math.random() * 1.8,
      (Math.random() - 0.5) * 1.4,
      0.85,
      -0.8,
      1.3,
      this.puffGeo,
      this.smokeMat,
    );
  }

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxLife: number,
    gravity: number,
    startScale: number,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
  ): void {
    if (this.particles.length >= 160) {
      const oldest = this.particles.shift()!;
      this.scene.remove(oldest.mesh);
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(startScale);
    this.scene.add(mesh);
    this.particles.push({
      mesh,
      vel: new THREE.Vector3(vx, vy, vz),
      life: maxLife,
      maxLife,
      gravity,
      startScale,
    });
  }

  private getColoredMat(colorHex: number): THREE.MeshBasicMaterial {
    let mat = this.coloredMatCache.get(colorHex);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({ color: colorHex });
      this.coloredMatCache.set(colorHex, mat);
    }
    return mat;
  }

  private spawnSkillRing(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    startScale: number,
    endScale: number,
    maxLife: number,
    riseSpeed = 0,
    startOpacity = 0.85,
  ): void {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: startOpacity,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.skillRingGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(startScale);
    this.scene.add(mesh);
    this.skillRings.push({
      mesh,
      mat,
      life: maxLife,
      maxLife,
      startScale,
      endScale,
      riseSpeed,
      startOpacity,
    });
  }

  private spawnColoredBurst(
    pos: THREE.Vector3,
    count: number,
    colorHex: number,
    horizSpeed: number,
    upSpeed: number,
    gravity: number,
    startScale: number,
    maxLife: number,
  ): void {
    const mat = this.getColoredMat(colorHex);
    for (let i = 0; i < count; i++) {
      const ang = (i / Math.max(1, count)) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
      const spd = horizSpeed * (0.55 + Math.random() * 0.65);
      this.spawnParticle(
        pos.x + (Math.random() - 0.5) * 0.55,
        pos.y + 0.45 + Math.random() * 0.35,
        pos.z + (Math.random() - 0.5) * 0.55,
        Math.cos(ang) * spd,
        upSpeed * (0.65 + Math.random() * 0.65),
        Math.sin(ang) * spd,
        maxLife * (0.8 + Math.random() * 0.4),
        gravity,
        startScale,
        this.boxGeo,
        mat,
      );
    }
  }

  spawnSkillVfx(skillId: SkillId, pos: THREE.Vector3): void {
    const ringY = Math.max(0.08, pos.y + 0.14);
    switch (skillId) {
      case 'boom':
        this.spawnSkillRing(pos.x, ringY, pos.z, 0xff5a1f, 0.9, 6.8, 0.45, 0, 0.9);
        this.spawnSkillRing(pos.x, ringY + 0.15, pos.z, 0xffdf4d, 0.6, 4.4, 0.34, 1.2, 0.85);
        this.spawnColoredBurst(pos, 18, 0xff6a1a, 10.5, 4.5, 11, 1.35, 0.45);
        break;
      case 'jump':
        this.spawnSkillRing(pos.x, ringY, pos.z, 0x7dd3fc, 0.85, 3.3, 0.38, 5.2, 0.82);
        this.spawnColoredBurst(pos, 12, 0xfef08a, 5.5, 6.2, 12, 1.0, 0.38);
        break;
      case 'time_trace':
        this.spawnSkillRing(pos.x, ringY, pos.z, 0x38bdf8, 3.0, 0.45, 0.36, 0.4, 0.88);
        this.spawnSkillRing(pos.x, ringY + 0.12, pos.z, 0xa78bfa, 0.7, 3.6, 0.42, 1.0, 0.75);
        this.spawnColoredBurst(pos, 14, 0x38bdf8, 7.2, 3.8, 7, 1.15, 0.45);
        break;
      case 'tar':
        this.spawnSkillRing(pos.x, ringY, pos.z, 0xd97706, 0.8, 3.0, 0.38, 0, 0.8);
        this.spawnColoredBurst(pos, 10, 0x26211e, 5.0, 3.0, 13, 1.25, 0.42);
        break;
      case 'invisible':
        this.spawnSkillRing(pos.x, ringY, pos.z, 0x2dd4bf, 1.0, 3.3, 0.46, 2.8, 0.68);
        this.spawnColoredBurst(pos, 10, 0x99f6e4, 4.2, 3.4, 3, 1.05, 0.48);
        break;
      case 'road_blocker':
        this.spawnSkillRing(pos.x, ringY, pos.z, 0xe5a93b, 1.2, 4.8, 0.46, 0, 0.9);
        this.spawnSkillRing(pos.x, ringY + 0.1, pos.z, 0xd93829, 0.8, 3.2, 0.35, 0.8, 0.82);
        this.spawnColoredBurst(pos, 16, 0xf59e0b, 8.0, 4.2, 12, 1.25, 0.46);
        break;
      case 'accelerate':
        this.spawnSkillRing(pos.x, ringY, pos.z, 0xf97316, 0.65, 2.1, 0.25, 0.6, 0.62);
        this.spawnColoredBurst(pos, 8, 0xfb923c, 5.2, 2.5, 9, 0.95, 0.3);
        break;
      case 'godlike_drifter':
        this.spawnSkillRing(pos.x, ringY, pos.z, 0xfbbf24, 1.0, 4.8, 0.48, 1.4, 0.9);
        this.spawnSkillRing(pos.x, ringY + 0.14, pos.z, 0xef4444, 0.75, 3.5, 0.38, 2.0, 0.82);
        this.spawnColoredBurst(pos, 16, 0xfbbf24, 9.0, 4.4, 9, 1.3, 0.48);
        break;
      case 'guardian':
        this.spawnSkillRing(pos.x, ringY, pos.z, 0x38bdf8, 1.0, 8.5, 0.5, 0.4, 0.92);
        this.spawnSkillRing(pos.x, ringY + 0.14, pos.z, 0xfbbf24, 0.8, 6.2, 0.42, 1.6, 0.88);
        this.spawnColoredBurst(pos, 18, 0x7dd3fc, 9.5, 4.6, 7, 1.25, 0.48);
        break;
      case 'role_model':
        this.spawnSkillRing(pos.x, ringY, pos.z, 0xef4444, 1.0, 4.2, 0.44, 1.0, 0.88);
        this.spawnSkillRing(pos.x, ringY + 0.12, pos.z, 0x3b82f6, 0.7, 3.1, 0.34, 1.6, 0.82);
        this.spawnColoredBurst(pos, 8, 0xef4444, 6.8, 4.0, 9, 1.1, 0.4);
        this.spawnColoredBurst(pos, 8, 0x3b82f6, 6.8, 4.0, 9, 1.1, 0.4);
        break;
      case 'brute':
        this.spawnSkillRing(pos.x, ringY, pos.z, 0xf97316, 1.1, 5.4, 0.48, 0.3, 0.92);
        this.spawnSkillRing(pos.x, ringY + 0.14, pos.z, 0xdc2626, 0.85, 3.8, 0.38, 1.2, 0.86);
        this.spawnColoredBurst(pos, 18, 0xf97316, 8.8, 4.4, 11, 1.35, 0.46);
        break;
      case 'flash':
        this.spawnSkillRing(pos.x, ringY, pos.z, 0x38bdf8, 0.9, 3.2, 0.4, 1.2, 0.75);
        this.spawnColoredBurst(pos, 10, 0x38bdf8, 6.0, 3.5, 9, 1.1, 0.4);
        break;
      case 'thingyan_splash':
        this.spawnSkillRing(pos.x, ringY, pos.z, 0x22d3ee, 0.9, 5.2, 0.44, 0.4, 0.9);
        this.spawnColoredBurst(pos, 16, 0x67e8f9, 8.5, 4.6, 12, 1.25, 0.44);
        break;
      case 'police_disguise':
        this.spawnSkillRing(pos.x, ringY, pos.z, 0x3b82f6, 0.9, 4.2, 0.45, 0.8, 0.88);
        this.spawnSkillRing(pos.x, ringY + 0.14, pos.z, 0xef4444, 0.7, 3.3, 0.36, 1.4, 0.82);
        this.spawnDisguisePuff(pos);
        break;
      case 'tar_bomb':
        this.spawnSkillRing(pos.x, ringY, pos.z, 0xf59e0b, 1.2, 6.2, 0.52, 0, 0.92);
        this.spawnSkillRing(pos.x, ringY + 0.1, pos.z, 0x7c3aed, 0.9, 4.6, 0.42, 0.8, 0.85);
        this.spawnColoredBurst(pos, 16, 0x7c3aed, 9.0, 4.4, 12, 1.3, 0.46);
        break;
      case 'street_smart':
        this.spawnSkillRing(pos.x, ringY, pos.z, 0x34d399, 0.8, 3.2, 0.4, 1.0, 0.8);
        this.spawnColoredBurst(pos, 10, 0xf59e0b, 5.8, 3.2, 9, 1.05, 0.4);
        break;
      case 'adrenaline':
        this.spawnSkillRing(pos.x, ringY, pos.z, 0xef4444, 0.9, 3.6, 0.4, 1.2, 0.85);
        this.spawnColoredBurst(pos, 12, 0xfacc15, 7.2, 3.8, 10, 1.15, 0.42);
        break;
      case 'scavenger':
        this.spawnSkillRing(pos.x, ringY, pos.z, 0xf59e0b, 0.8, 3.4, 0.42, 1.1, 0.88);
        this.spawnColoredBurst(pos, 12, 0xfef08a, 6.4, 4.2, 11, 1.15, 0.42);
        break;
    }
  }

  spawnWaterCone(
    pos: THREE.Vector3,
    yaw: number,
    reach = 14.0,
    halfAngleRad = (38 * Math.PI) / 180,
  ): void {
    const cyanMat = this.getColoredMat(0x22d3ee);
    const foamMat = this.getColoredMat(0xe0f2fe);
    const count = 34;
    for (let i = 0; i < count; i++) {
      const angOffset = (Math.random() * 2 - 1) * halfAngleRad;
      const sprayYaw = yaw + angOffset;
      const spd = (0.55 + Math.random() * 0.65) * reach * 1.9;
      const vx = -Math.sin(sprayYaw) * spd;
      const vz = -Math.cos(sprayYaw) * spd;
      this.spawnParticle(
        pos.x + vx * 0.04,
        pos.y + 0.65 + Math.random() * 0.35,
        pos.z + vz * 0.04,
        vx,
        1.8 + Math.random() * 3.6,
        vz,
        0.38 + Math.random() * 0.22,
        11,
        1.45,
        this.boxGeo,
        i % 3 === 0 ? foamMat : cyanMat,
      );
    }
  }

  spawnDisguisePuff(pos: THREE.Vector3): void {
    for (let i = 0; i < 10; i++) {
      this.spawnParticle(
        pos.x + (Math.random() - 0.5) * 1.4,
        pos.y + 0.7 + Math.random() * 0.7,
        pos.z + (Math.random() - 0.5) * 1.4,
        (Math.random() - 0.5) * 3.2,
        1.6 + Math.random() * 2.4,
        (Math.random() - 0.5) * 3.2,
        0.65 + Math.random() * 0.25,
        -0.4,
        1.9,
        this.puffGeo,
        this.dustMat,
      );
    }
    this.spawnColoredBurst(pos, 10, 0x93c5fd, 5.2, 3.0, 6, 1.15, 0.42);
  }

  private getOrCreateSkillIconTexture(skillId: SkillId): THREE.CanvasTexture {
    const existing = this.skillIconTextures.get(skillId);
    if (existing) return existing;

    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.skillIconTextures.set(skillId, tex);

    const meta = SKILLS_CATALOG[skillId];
    const borderColor =
      skillId === 'role_model' ? '#ef4444' : meta.kind === 'passive' ? '#38bdf8' : '#e5a93b';

    const drawFrame = (iconImg?: HTMLImageElement) => {
      ctx.clearRect(0, 0, size, size);
      const pad = 10;
      const cut = 18;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pad + cut, pad);
      ctx.lineTo(size - pad - cut, pad);
      ctx.lineTo(size - pad, pad + cut);
      ctx.lineTo(size - pad, size - pad - cut);
      ctx.lineTo(size - pad - cut, size - pad);
      ctx.lineTo(pad + cut, size - pad);
      ctx.lineTo(pad, size - pad - cut);
      ctx.lineTo(pad, pad + cut);
      ctx.closePath();

      ctx.shadowColor = borderColor;
      ctx.shadowBlur = 12;
      ctx.fillStyle = 'rgba(18, 15, 13, 0.92)';
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 6;
      ctx.strokeStyle = borderColor;
      ctx.stroke();

      ctx.clip();
      if (iconImg) {
        ctx.drawImage(iconImg, 20, 20, size - 40, size - 40);
      } else {
        ctx.fillStyle = borderColor;
        ctx.font = 'bold 34px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(meta.name.slice(0, 2).toUpperCase(), size / 2, size / 2);
      }
      ctx.restore();
      tex.needsUpdate = true;
    };

    drawFrame();
    const img = new Image();
    img.onload = () => drawFrame(img);
    img.src = meta.icon;

    return tex;
  }

  spawnOverheadSkillIcon(skillId: SkillId, getAnchor: () => THREE.Vector3 | null): void {
    const initial = getAnchor();
    if (!initial) return;

    if (this.overheadIcons.length >= MAX_OVERHEAD_ICONS) {
      const oldest = this.overheadIcons.shift()!;
      this.scene.remove(oldest.sprite);
      oldest.mat.dispose();
    }

    const tex = this.getOrCreateSkillIconTexture(skillId);
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      opacity: 1,
      depthTest: true,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(initial.x, initial.y + 2.45, initial.z);
    sprite.scale.setScalar(0.5);
    this.scene.add(sprite);

    this.overheadIcons.push({
      sprite,
      mat,
      getAnchor,
      life: OVERHEAD_ICON_DURATION_SEC,
      maxLife: OVERHEAD_ICON_DURATION_SEC,
    });
  }

  update(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.mesh.position.y < 0.08) {
        p.mesh.position.y = 0.08;
        p.vel.y *= -0.35;
      }
      const ratio = p.life / p.maxLife;
      p.mesh.scale.setScalar(p.startScale * ratio);
    }

    for (let i = this.skillRings.length - 1; i >= 0; i--) {
      const r = this.skillRings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        r.mat.dispose();
        this.skillRings.splice(i, 1);
        continue;
      }
      const t = 1 - r.life / r.maxLife;
      const eased = 1 - Math.pow(1 - t, 2);
      const scale = THREE.MathUtils.lerp(r.startScale, r.endScale, eased);
      r.mesh.scale.setScalar(scale);
      r.mesh.position.y += r.riseSpeed * dt;
      r.mat.opacity = r.startOpacity * (1 - t);
    }

    for (let i = this.overheadIcons.length - 1; i >= 0; i--) {
      const icon = this.overheadIcons[i];
      icon.life -= dt;
      const anchor = icon.getAnchor();
      if (icon.life <= 0 || !anchor) {
        this.scene.remove(icon.sprite);
        icon.mat.dispose();
        this.overheadIcons.splice(i, 1);
        continue;
      }
      const t = 1 - icon.life / icon.maxLife;
      let scale = 1.28;
      if (t < 0.16) {
        const k = t / 0.16;
        scale = THREE.MathUtils.lerp(0.45, 1.52, 1 - Math.pow(1 - k, 2));
      } else if (t < 0.32) {
        const k = (t - 0.16) / 0.16;
        scale = THREE.MathUtils.lerp(1.52, 1.28, k);
      }
      const opacity = t > 0.65 ? Math.max(0, 1 - (t - 0.65) / 0.35) : 1;
      icon.sprite.position.set(anchor.x, anchor.y + 2.45 + t * 0.72, anchor.z);
      icon.sprite.scale.setScalar(scale);
      icon.mat.opacity = opacity;
    }

    for (const [key, arm] of this.armingTelegraphs.entries()) {
      arm.life -= dt;
      const anchor = arm.getAnchor();
      if (arm.life <= 0 || !anchor) {
        this.cancelItemArming(key);
        continue;
      }
      const prog = 1 - arm.life / arm.maxLife;
      const pulse = 1 + Math.sin(prog * Math.PI * 10) * 0.16;
      const ringScale = THREE.MathUtils.lerp(1.9, 0.85, prog) * pulse;
      arm.ring.position.set(anchor.x, anchor.y + 0.14, anchor.z);
      arm.ring.scale.setScalar(ringScale);
      arm.ringMat.opacity = 0.45 + prog * 0.5;
      arm.sprite.position.set(anchor.x, anchor.y + 2.35 + Math.sin(prog * Math.PI * 6) * 0.12, anchor.z);
      arm.sprite.scale.setScalar(THREE.MathUtils.lerp(0.95, 1.38, prog) * pulse);
    }
  }
}
