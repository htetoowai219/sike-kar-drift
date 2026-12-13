import * as THREE from 'three';
import { AABB, RoadNode, WORLD_HALF_SIZE, normalizeAngle } from '../types';
import {
  AVENUE_COORDS as SHARED_AVENUE_COORDS,
  AVENUE_HALF_WIDTH as SHARED_AVENUE_HALF_WIDTH,
  ROAD_BLOCKER_DURATION_SEC,
  ROAD_BLOCKER_HALF_SPAN,
  ROAD_BLOCKER_HALF_THICKNESS,
  ROAD_BLOCKER_MAX_ACTIVE,
  RoadBlockerSpanAxis,
  TOLL_GATE_CYCLE_SEC,
  TOLL_GATE_SPECS,
  TOLL_PASS_RADIUS,
  TOWN_BLOCK_SPANS,
  TownAABB,
  buildRoadBlockerAABB,
  enforceTownFlyoverGuardrails,
  findNearestTownRoadNode,
  generateTownRoadNodes,
  getNextTownRoadWaypoint,
  getTownSurfaceHeight,
  hasTownLineOfSight,
  resolveTownCircleCollision,
} from '../shared/townGeometry';

export interface KnockableProp {
  mesh: THREE.Object3D;
  homePos: THREE.Vector3;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  radius: number;
  knocked: boolean;
  resetTimer: number;
}

export interface TeaPickup {
  group: THREE.Group;
  pos: THREE.Vector3;
  active: boolean;
  respawnTimer: number;
}

export interface AlleyMarker {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}

export interface BreakableCrate {
  group: THREE.Group;
  pos: THREE.Vector3;
  radius: number;
  broken: boolean;
  respawnTimer: number;
}

export interface TollGate {
  group: THREE.Group;
  armPivot: THREE.Group;
  beaconMat: THREE.MeshStandardMaterial;
  x: number;
  z: number;
  /** 'x' = barrier spans along X (blocks N/S road); 'z' = barrier spans along Z (blocks E/W road) */
  spanAxis: 'x' | 'z';
  halfSpan: number;
  phaseOffset: number;
  armAngle: number;
  isClosed: boolean;
  passOverrideOpen: boolean;
  overrideBlend: number;
}

export interface JumpRamp {
  group: THREE.Group;
  x: number;
  z: number;
  /** World yaw of the ramp's upward launch direction (-sin(yaw), -cos(yaw)) */
  launchYaw: number;
  halfWidth: number;
  halfLength: number;
}

export interface TarPuddle {
  mesh: THREE.Mesh;
  x: number;
  z: number;
  radius: number;
  baseScale: number;
  life: number;
  maxLife: number;
  ownerGraceTimer: number;
}

export interface TarBombTelegraph {
  group: THREE.Group;
  ring: THREE.Mesh;
  inner: THREE.Mesh;
  x: number;
  z: number;
  radius: number;
  delayLeft: number;
  maxDelay: number;
  durationSec: number;
  ownerGraceSec: number;
}

export interface OilSlickPuddle {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  radius: number;
  baseScale: number;
  life: number;
  maxLife: number;
  ownerGraceTimer: number;
  isOwner: boolean;
}

export interface RoadBlockerMarker {
  x: number;
  z: number;
  spanAxis: RoadBlockerSpanAxis;
  life: number;
  maxLife: number;
}

interface ActiveRoadBlocker extends RoadBlockerMarker {
  group: THREE.Group;
  aabb: TownAABB;
  beaconMats: THREE.MeshStandardMaterial[];
  pylonGeo?: THREE.BoxGeometry;
}

export type LandmarkKind =
  | 'pagoda'
  | 'police_station'
  | 'tea_shop'
  | 'drift_field'
  | 'repair_shop'
  | 'supermarket'
  | 'monument'
  | 'park';

export interface LandmarkZone {
  kind: LandmarkKind;
  name: string;
  x: number;
  z: number;
  radius: number;
  color: string;
}

export interface CollisionResult {
  collided: boolean;
  impactSpeed: number;
  normalX: number;
  normalZ: number;
}

export const AVENUE_COORDS = [...SHARED_AVENUE_COORDS];
const AVENUE_HALF_WIDTH = SHARED_AVENUE_HALF_WIDTH;

function createHazardStripeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#11100f';
  for (let x = -64; x < 320; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 24, 0);
    ctx.lineTo(x - 16, 64);
    ctx.lineTo(x - 40, 64);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(3, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createAsphaltTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#313338';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 1800; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const v = 42 + Math.floor(Math.random() * 24);
    ctx.fillStyle = `rgb(${v},${v},${v + 3})`;
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(64, 64);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFacadeTexture(baseHex: string, shutterHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 128, 128);

  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillRect(0, 42, 128, 4);
  ctx.fillRect(0, 86, 128, 4);

  for (let row = 0; row < 2; row++) {
    const wy = 12 + row * 44;
    for (let col = 0; col < 3; col++) {
      const wx = 14 + col * 38;
      ctx.fillStyle = '#242933';
      ctx.fillRect(wx, wy, 20, 26);
      ctx.fillStyle = shutterHex;
      ctx.fillRect(wx - 4, wy, 5, 26);
      ctx.fillRect(wx + 19, wy, 5, 26);
    }
  }

  ctx.fillStyle = 'rgba(20, 14, 10, 0.25)';
  ctx.fillRect(10, 94, 108, 34);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createOilSlickTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(12, 14, 24, 0.96)');
  grad.addColorStop(0.55, 'rgba(32, 16, 48, 0.92)');
  grad.addColorStop(0.78, 'rgba(24, 96, 118, 0.85)');
  grad.addColorStop(0.92, 'rgba(162, 54, 184, 0.72)');
  grad.addColorStop(1, 'rgba(12, 12, 18, 0.0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(64, 64, 62, 0, Math.PI * 2);
  ctx.fill();

  // Iridescent swirl highlights
  ctx.strokeStyle = 'rgba(72, 236, 212, 0.45)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(58, 60, 28, 0.3, 2.4);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(232, 121, 249, 0.42)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(70, 68, 22, 3.1, 5.4);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class TownWorld {
  readonly group = new THREE.Group();
  readonly colliders: AABB[] = [];
  readonly props: KnockableProp[] = [];
  readonly pickups: TeaPickup[] = [];
  readonly roadNodes: RoadNode[] = [];
  readonly alleyLines: AlleyMarker[] = [];

  readonly crates: BreakableCrate[] = [];
  readonly tollGates: TollGate[] = [];
  readonly ramps: JumpRamp[] = [];
  readonly tarPuddles: TarPuddle[] = [];
  readonly tarBombTelegraphs: TarBombTelegraph[] = [];
  readonly oilSlicks: OilSlickPuddle[] = [];
  readonly landmarks: LandmarkZone[] = [];

  readonly policeStationSpawn = new THREE.Vector3(0, 0, -140);
  readonly teaShopPickupPos = new THREE.Vector3(-96, 0, -38);
  readonly repairShopPos = new THREE.Vector3(-96, 0, 84);
  readonly repairShopRadius = 5.8;

  readonly extractionPos = new THREE.Vector3(0, 0, -22);
  private extractionGroup!: THREE.Group;
  private extractionActive = false;
  private teaShopBeacon!: THREE.Mesh;

  private pickupPositions: THREE.Vector3[] = [
    new THREE.Vector3(-48, 0, -48),
    new THREE.Vector3(48, 0, -48),
    new THREE.Vector3(-48, 0, 48),
    new THREE.Vector3(48, 0, 48),
    new THREE.Vector3(0, 0, -96),
    new THREE.Vector3(96, 0, 0),
    new THREE.Vector3(-96, 0, 0),
    new THREE.Vector3(0, 0, 96),
    new THREE.Vector3(-144, 0, -96),
    new THREE.Vector3(144, 0, -96),
    new THREE.Vector3(-144, 0, 96),
    new THREE.Vector3(144, 0, 96),
    new THREE.Vector3(0, 0, -144),
    new THREE.Vector3(0, 0, 144),
  ];

  private sharedPropMatWood = new THREE.MeshStandardMaterial({ color: 0x9b6636, roughness: 0.78 });
  private sharedPropMatRed = new THREE.MeshStandardMaterial({ color: 0xd93829, roughness: 0.5 });
  private sharedPropMatBlue = new THREE.MeshStandardMaterial({ color: 0x2c6fb8, roughness: 0.5 });
  private sharedPropMatBamboo = new THREE.MeshStandardMaterial({ color: 0xd6b46b, roughness: 0.85 });
  private sharedTarMat = new THREE.MeshStandardMaterial({
    color: 0x101014,
    roughness: 0.18,
    metalness: 0.35,
  });
  private sharedTarZoneMat = new THREE.MeshStandardMaterial({
    color: 0x1d112b,
    emissive: 0x12061e,
    emissiveIntensity: 0.35,
    roughness: 0.16,
    metalness: 0.38,
  });
  private sharedOilMat = new THREE.MeshBasicMaterial({
    map: createOilSlickTexture(),
    transparent: true,
    depthWrite: false,
  });
  private tarGeo = new THREE.CylinderGeometry(2.65, 2.75, 0.05, 16);
  private oilGeo = new THREE.CircleGeometry(2.8, 24);
  private readonly roadBlockers: ActiveRoadBlocker[] = [];
  private readonly roadBlockerAABBs: TownAABB[] = [];
  private readonly hazardStripeTex = createHazardStripeTexture();
  private readonly blockerBaseMat = new THREE.MeshStandardMaterial({
    color: 0x2c2825,
    roughness: 0.72,
    metalness: 0.25,
  });
  private readonly blockerStripeMat = new THREE.MeshStandardMaterial({
    map: this.hazardStripeTex,
    roughness: 0.45,
    metalness: 0.12,
  });
  private readonly blockerWallMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xb91c1c,
    emissiveIntensity: 0.75,
    transparent: true,
    opacity: 0.38,
    roughness: 0.25,
  });
  private readonly blockerBaseGeo = new THREE.BoxGeometry(
    ROAD_BLOCKER_HALF_SPAN * 2,
    1.6,
    ROAD_BLOCKER_HALF_THICKNESS * 2,
  );
  private readonly blockerChevronGeo = new THREE.BoxGeometry(
    ROAD_BLOCKER_HALF_SPAN * 2 - 0.35,
    1.25,
    0.48,
  );
  private readonly blockerUpperGeo = new THREE.BoxGeometry(
    ROAD_BLOCKER_HALF_SPAN * 2 - 0.5,
    3.1,
    0.18,
  );
  private readonly blockerPostGeo = new THREE.CylinderGeometry(0.24, 0.3, 6.0, 10);
  private readonly blockerBeaconGeo = new THREE.SphereGeometry(0.42, 12, 10);

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    this.buildGroundAndRoads();
    this.buildGoldenPagoda();
    this.buildCityBlocks();
    this.buildSpecialDistricts();
    this.buildFlyover();
    this.buildOuterPerimeter();
    this.buildRoadGraph();
    this.buildKnockableProps();
    this.buildBreakableCrates();
    this.buildTollGates();
    this.buildRamps();
    this.buildPickups();
    this.buildExtractionZone();
  }

  private buildGroundAndRoads(): void {
    const groundGeo = new THREE.PlaneGeometry(490, 490);
    const groundMat = new THREE.MeshStandardMaterial({
      map: createAsphaltTexture(),
      roughness: 0.92,
      metalness: 0.04,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.group.add(ground);

    const lineMat = new THREE.MeshStandardMaterial({
      color: 0xf2c96b,
      roughness: 0.6,
    });
    const dashGeo = new THREE.PlaneGeometry(0.32, 4.2);

    for (const coord of AVENUE_COORDS) {
      for (let t = -204; t <= 204; t += 10) {
        if (Math.hypot(coord, t) >= 31) {
          const dashZ = new THREE.Mesh(dashGeo, lineMat);
          dashZ.rotation.x = -Math.PI / 2;
          dashZ.position.set(coord, 0.015, t);
          dashZ.receiveShadow = true;
          this.group.add(dashZ);
        }

        if (Math.hypot(t, coord) >= 31) {
          const dashX = new THREE.Mesh(dashGeo, lineMat);
          dashX.rotation.x = -Math.PI / 2;
          dashX.rotation.z = Math.PI / 2;
          dashX.position.set(t, 0.015, coord);
          dashX.receiveShadow = true;
          this.group.add(dashX);
        }
      }
    }

    const ringLine = new THREE.Mesh(
      new THREE.RingGeometry(21.8, 22.25, 48),
      new THREE.MeshStandardMaterial({ color: 0xf5d478, roughness: 0.7, side: THREE.DoubleSide }),
    );
    ringLine.rotation.x = -Math.PI / 2;
    ringLine.position.y = 0.018;
    this.group.add(ringLine);
  }

  private buildGoldenPagoda(): void {
    const pagoda = new THREE.Group();
    this.group.add(pagoda);

    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xdccbb2, roughness: 0.75 });
    const lawnMat = new THREE.MeshStandardMaterial({ color: 0x3f7a44, roughness: 0.9 });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xf7c53b,
      roughness: 0.22,
      metalness: 0.85,
      emissive: 0x3b2400,
      emissiveIntensity: 0.25,
    });

    const curb = new THREE.Mesh(new THREE.CylinderGeometry(14.3, 14.6, 0.42, 32), stoneMat);
    curb.position.y = 0.21;
    curb.receiveShadow = true;
    curb.castShadow = true;
    pagoda.add(curb);

    const lawn = new THREE.Mesh(new THREE.CylinderGeometry(13.6, 13.6, 0.45, 32), lawnMat);
    lawn.position.y = 0.23;
    lawn.receiveShadow = true;
    pagoda.add(lawn);

    const base1 = new THREE.Mesh(new THREE.CylinderGeometry(9.2, 10.2, 1.8, 8), stoneMat);
    base1.position.y = 1.2;
    base1.castShadow = true;
    base1.receiveShadow = true;
    pagoda.add(base1);

    const base2 = new THREE.Mesh(new THREE.CylinderGeometry(7.0, 8.0, 1.8, 8), goldMat);
    base2.position.y = 3.0;
    base2.castShadow = true;
    pagoda.add(base2);

    const base3 = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 6.2, 1.6, 16), goldMat);
    base3.position.y = 4.6;
    base3.castShadow = true;
    pagoda.add(base3);

    const bell = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 4.9, 6.5, 24), goldMat);
    bell.position.y = 8.6;
    bell.castShadow = true;
    pagoda.add(bell);

    const spire = new THREE.Mesh(new THREE.ConeGeometry(2.5, 9.2, 24), goldMat);
    spire.position.y = 16.4;
    spire.castShadow = true;
    pagoda.add(spire);

    const hti = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.2, 1.4, 12), goldMat);
    hti.position.y = 21.4;
    pagoda.add(hti);

    const pagodaGlow = new THREE.PointLight(0xffcf6b, 40, 42, 1.5);
    pagodaGlow.position.set(0, 10, 0);
    pagoda.add(pagodaGlow);
  }

  private buildCityBlocks(): void {
    const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0x9b9284, roughness: 0.88 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x733a2e, roughness: 0.78 });
    const awningMatRed = new THREE.MeshStandardMaterial({ color: 0xc23c30, roughness: 0.65 });
    const awningMatTeal = new THREE.MeshStandardMaterial({ color: 0x26756b, roughness: 0.65 });

    const palette = [
      { wall: '#e8c488', shutter: '#2f5d50' },
      { wall: '#d98a6c', shutter: '#264653' },
      { wall: '#b8d8c0', shutter: '#6e342b' },
      { wall: '#ebd9c5', shutter: '#2b4f78' },
      { wall: '#9fc5d6', shutter: '#853c2e' },
    ];
    const facadeMats = palette.map(
      (p) =>
        new THREE.MeshStandardMaterial({
          map: createFacadeTexture(p.wall, p.shutter),
          roughness: 0.78,
        }),
    );

    const spans = TOWN_BLOCK_SPANS;

    let colorIdx = 0;

    for (let ix = 0; ix < spans.length; ix++) {
      for (let iz = 0; iz < spans.length; iz++) {
        const [x0, x1] = spans[ix];
        const [z0, z1] = spans[iz];
        const cx = (x0 + x1) * 0.5;
        const cz = (z0 + z1) * 0.5;

        // Carve out central roundabout plaza
        if (Math.hypot(cx, cz) < 36) {
          const outerX = cx > 0 ? 31 : -31;
          const outerZ = cz > 0 ? 31 : -31;
          this.addShophouseCluster(
            outerX - 9,
            outerX + 9,
            outerZ - 9,
            outerZ + 9,
            facadeMats[colorIdx++ % facadeMats.length],
            sidewalkMat,
            roofMat,
            colorIdx % 2 === 0 ? awningMatRed : awningMatTeal,
          );
          continue;
        }

        // Carve out Open Drift Field (96, 96): ix in [5, 6] && iz in [5, 6]
        if (ix >= 5 && ix <= 6 && iz >= 5 && iz <= 6) {
          continue;
        }

        // Carve out Banyan Park at (120, -72): ix === 6 && iz === 2
        if (ix === 6 && iz === 2) {
          continue;
        }

        // Carve out Police Station HQ compound slot at (-24, -175) / (24, -175): ix in [3,4], iz === 0
        if ((ix === 3 || ix === 4) && iz === 0) {
          continue;
        }

        // Split selected inner & mid city blocks with Narrow Sike-Kar Shortcut Alleys (width = 5.2m)
        const isInnerOrMid = ix >= 1 && ix <= 6 && iz >= 1 && iz <= 6;
        if (isInnerOrMid && (ix + iz) % 2 === 0) {
          const alleyWidth = 5.2;
          const splitAlongX = ix % 2 === 1;
          if (splitAlongX) {
            const alleyZ = cz;
            this.alleyLines.push({ x1: x0, z1: alleyZ, x2: x1, z2: alleyZ });
            this.addAlleyArch(x0 + 1.5, alleyZ, true);
            this.addAlleyArch(x1 - 1.5, alleyZ, true);

            this.addShophouseCluster(
              x0,
              x1,
              z0,
              alleyZ - alleyWidth * 0.5,
              facadeMats[colorIdx++ % facadeMats.length],
              sidewalkMat,
              roofMat,
              awningMatRed,
            );
            this.addShophouseCluster(
              x0,
              x1,
              alleyZ + alleyWidth * 0.5,
              z1,
              facadeMats[colorIdx++ % facadeMats.length],
              sidewalkMat,
              roofMat,
              awningMatTeal,
            );
          } else {
            const alleyX = cx;
            this.alleyLines.push({ x1: alleyX, z1: z0, x2: alleyX, z2: z1 });
            this.addAlleyArch(alleyX, z0 + 1.5, false);
            this.addAlleyArch(alleyX, z1 - 1.5, false);

            this.addShophouseCluster(
              x0,
              alleyX - alleyWidth * 0.5,
              z0,
              z1,
              facadeMats[colorIdx++ % facadeMats.length],
              sidewalkMat,
              roofMat,
              awningMatTeal,
            );
            this.addShophouseCluster(
              alleyX + alleyWidth * 0.5,
              x1,
              z0,
              z1,
              facadeMats[colorIdx++ % facadeMats.length],
              sidewalkMat,
              roofMat,
              awningMatRed,
            );
          }
        } else {
          this.addShophouseCluster(
            x0,
            x1,
            z0,
            z1,
            facadeMats[colorIdx++ % facadeMats.length],
            sidewalkMat,
            roofMat,
            colorIdx % 2 === 0 ? awningMatRed : awningMatTeal,
          );
        }

        if ((ix + iz) % 2 === 1) {
          this.addPalmTree(x0 - 1.6, z0 - 1.6);
        } else {
          this.addTeaShopCorner(x1 + 1.8, z1 + 1.8);
        }
      }
    }
  }

  private buildSpecialDistricts(): void {
    this.landmarks.push(
      { kind: 'pagoda', name: 'Golden Pagoda', x: 0, z: 0, radius: 14, color: '#e5a93b' },
      { kind: 'police_station', name: 'Police HQ', x: 0, z: -158, radius: 12, color: '#3888ff' },
      { kind: 'tea_shop', name: 'Grand Tea Shop', x: -96, z: -38, radius: 7, color: '#34d399' },
      { kind: 'drift_field', name: 'Open Drift Field', x: 96, z: 96, radius: 36, color: '#f59e0b' },
      { kind: 'repair_shop', name: 'Repair Garage', x: -96, z: 84, radius: 6, color: '#22c55e' },
      { kind: 'supermarket', name: 'Market Plaza', x: 96, z: -96, radius: 8, color: '#fb7185' },
      { kind: 'monument', name: 'Heritage Monument', x: -144, z: 0, radius: 7, color: '#facc15' },
      { kind: 'park', name: 'Banyan Park', x: 120, z: -72, radius: 16, color: '#4ade80' },
    );

    // 1. Police Station HQ at (0, -165) facing South onto (0, -144)
    const hq = new THREE.Group();
    hq.position.set(0, 0, -165);
    const navyMat = new THREE.MeshStandardMaterial({ color: 0x1a2e4d, roughness: 0.5 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf0f2f5, roughness: 0.6 });
    const mainBldg = new THREE.Mesh(new THREE.BoxGeometry(28, 10, 16), whiteMat);
    mainBldg.position.y = 5;
    mainBldg.castShadow = true;
    mainBldg.receiveShadow = true;
    const trim = new THREE.Mesh(new THREE.BoxGeometry(28.6, 2.2, 16.6), navyMat);
    trim.position.y = 8.8;
    const garage = new THREE.Mesh(new THREE.BoxGeometry(12, 4.2, 1.2), navyMat);
    garage.position.set(0, 2.1, 8.1);
    const redOrb = new THREE.Mesh(
      new THREE.SphereGeometry(0.8, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xff3b4a }),
    );
    redOrb.position.set(-10, 11.2, 6);
    const blueOrb = new THREE.Mesh(
      new THREE.SphereGeometry(0.8, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0x3888ff }),
    );
    blueOrb.position.set(10, 11.2, 6);
    hq.add(mainBldg, trim, garage, redOrb, blueOrb);
    this.group.add(hq);
    this.colliders.push({ minX: -14, maxX: 14, minZ: -173, maxZ: -157, height: 10, kind: 'building' });

    // 2. Grand Tea Shop Pavilion near (-108, -38) + Spawn Pad ring at (-96, -38)
    const teaPav = new THREE.Group();
    teaPav.position.set(-108, 0, -38);
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x7c4a24, roughness: 0.75 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xc8372d, roughness: 0.6 });
    const pavDeck = new THREE.Mesh(new THREE.BoxGeometry(8, 0.3, 10), woodMat);
    pavDeck.position.y = 0.15;
    const pavRoof = new THREE.Mesh(new THREE.ConeGeometry(6.8, 2.8, 4), roofMat);
    pavRoof.position.y = 4.6;
    pavRoof.rotation.y = Math.PI / 4;
    pavRoof.castShadow = true;
    teaPav.add(pavDeck, pavRoof);
    for (const [px, pz] of [[-3, -4], [3, -4], [-3, 4], [3, 4]]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 3.4, 8), woodMat);
      post.position.set(px, 1.7, pz);
      teaPav.add(post);
    }
    this.group.add(teaPav);
    this.colliders.push({ minX: -112, maxX: -104, minZ: -43, maxZ: -33, height: 4, kind: 'building' });

    const teaRing = new THREE.Mesh(
      new THREE.RingGeometry(2.6, 3.2, 24),
      new THREE.MeshBasicMaterial({ color: 0x34d399, side: THREE.DoubleSide }),
    );
    teaRing.rotation.x = -Math.PI / 2;
    teaRing.position.set(this.teaShopPickupPos.x, 0.03, this.teaShopPickupPos.z);
    this.group.add(teaRing);
    this.teaShopBeacon = teaRing;

    // 3. Open Drift Field Arena at (96, 96)
    const driftRingMat = new THREE.MeshBasicMaterial({
      color: 0xe5a93b,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.75,
    });
    for (const r of [14, 28]) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.35, r + 0.35, 48), driftRingMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(96, 0.02, 96);
      this.group.add(ring);
    }
    const flagMat = new THREE.MeshStandardMaterial({
      color: 0xe5a93b,
      emissive: 0x5c3a00,
      emissiveIntensity: 0.35,
    });
    for (const [fx, fz] of [[56, 56], [136, 56], [56, 136], [136, 136]]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 5, 8), woodMat);
      pole.position.set(fx, 2.5, fz);
      const banner = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.9, 0.12), flagMat);
      banner.position.set(fx + 0.9, 4.4, fz);
      this.group.add(pole, banner);
    }

    // 4. Repair Shop Garage at (-96, 84) with emerald floor bay
    const bayMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
    });
    const bayPad = new THREE.Mesh(new THREE.CircleGeometry(this.repairShopRadius, 28), bayMat);
    bayPad.rotation.x = -Math.PI / 2;
    bayPad.position.set(this.repairShopPos.x, 0.03, this.repairShopPos.z);
    this.group.add(bayPad);

    const garageBooth = new THREE.Group();
    garageBooth.position.set(-108, 0, 84);
    const gWall = new THREE.Mesh(
      new THREE.BoxGeometry(7, 4.5, 11),
      new THREE.MeshStandardMaterial({ color: 0x2a6f56, roughness: 0.6 }),
    );
    gWall.position.y = 2.25;
    gWall.castShadow = true;
    const gSign = new THREE.Mesh(
      new THREE.BoxGeometry(1.2, 1.4, 7),
      new THREE.MeshBasicMaterial({ color: 0xffe07d }),
    );
    gSign.position.set(3.6, 3.8, 0);
    garageBooth.add(gWall, gSign);
    this.group.add(garageBooth);
    this.colliders.push({ minX: -111.5, maxX: -104.5, minZ: 78.5, maxZ: 89.5, height: 4.5, kind: 'building' });

    // 5. Supermarket Plaza marker at (96, -96)
    const mktSign = new THREE.Mesh(
      new THREE.BoxGeometry(8, 2.4, 1.2),
      new THREE.MeshBasicMaterial({ color: 0xfb7185 }),
    );
    mktSign.position.set(108, 6, -104);
    this.group.add(mktSign);

    // 6. Heritage Obelisk Monument at (-158, 0)
    const mon = new THREE.Group();
    mon.position.set(-158, 0, 0);
    const monBase = new THREE.Mesh(
      new THREE.CylinderGeometry(4.2, 4.8, 1.2, 8),
      new THREE.MeshStandardMaterial({ color: 0xdccbb2 }),
    );
    monBase.position.y = 0.6;
    const obelisk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.6, 1.5, 13, 4),
      new THREE.MeshStandardMaterial({ color: 0xe5a93b, metalness: 0.6, roughness: 0.3 }),
    );
    obelisk.position.y = 7.2;
    obelisk.castShadow = true;
    mon.add(monBase, obelisk);
    this.group.add(mon);
    this.colliders.push({ minX: -162.5, maxX: -153.5, minZ: -4.5, maxZ: 4.5, height: 13, kind: 'building' });

    // 7. Banyan Park at (120, -72)
    const parkLawn = new THREE.Mesh(
      new THREE.BoxGeometry(34, 0.18, 34),
      new THREE.MeshStandardMaterial({ color: 0x3b7d42, roughness: 0.92 }),
    );
    parkLawn.position.set(120, 0.09, -72);
    parkLawn.receiveShadow = true;
    this.group.add(parkLawn);
    for (const [tx, tz] of [[111, -63], [129, -63], [111, -81], [129, -81], [120, -72]]) {
      this.addPalmTree(tx, tz);
    }
  }

  private buildFlyover(): void {
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x555963, roughness: 0.78 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0xe5a93b, roughness: 0.5 });
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x8f887d, roughness: 0.85 });

    const deckWidth = 9.2;
    const deckHeight = 4.6;

    const topDeck = new THREE.Mesh(new THREE.BoxGeometry(deckWidth, 0.5, 32), deckMat);
    topDeck.position.set(-48, deckHeight - 0.25, 0);
    topDeck.castShadow = true;
    topDeck.receiveShadow = true;
    this.group.add(topDeck);

    for (const rx of [-48 - deckWidth * 0.5 + 0.25, -48 + deckWidth * 0.5 - 0.25]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.9, 32), railMat);
      rail.position.set(rx, deckHeight + 0.45, 0);
      rail.castShadow = true;
      this.group.add(rail);
    }

    for (const px of [-52.2, -43.8]) {
      for (const pz of [-9.5, 9.5]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.1, deckHeight, 1.1), pillarMat);
        pillar.position.set(px, deckHeight * 0.5, pz);
        pillar.castShadow = true;
        this.group.add(pillar);
      }
    }

    const rampLen = 28.38;
    const slopeAngle = Math.atan2(deckHeight, 28);

    const northRamp = new THREE.Mesh(new THREE.BoxGeometry(deckWidth, 0.45, rampLen), deckMat);
    northRamp.position.set(-48, deckHeight * 0.5 - 0.2, -30);
    northRamp.rotation.x = -slopeAngle;
    northRamp.castShadow = true;
    northRamp.receiveShadow = true;
    this.group.add(northRamp);

    const southRamp = new THREE.Mesh(new THREE.BoxGeometry(deckWidth, 0.45, rampLen), deckMat);
    southRamp.position.set(-48, deckHeight * 0.5 - 0.2, 30);
    southRamp.rotation.x = slopeAngle;
    southRamp.castShadow = true;
    southRamp.receiveShadow = true;
    this.group.add(southRamp);
  }

  getSurfaceHeight(x: number, z: number, currentY: number): number {
    return getTownSurfaceHeight(x, z, currentY);
  }

  enforceFlyoverGuardrails(pos: THREE.Vector3, vel: THREE.Vector3, radius: number): void {
    enforceTownFlyoverGuardrails(pos, vel, radius);
  }

  private addShophouseCluster(
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    wallMat: THREE.Material,
    sidewalkMat: THREE.Material,
    roofMat: THREE.Material,
    awningMat: THREE.Material,
  ): void {
    const w = x1 - x0;
    const d = z1 - z0;
    if (w < 4 || d < 4) return;
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;

    const pad = new THREE.Mesh(new THREE.BoxGeometry(w, 0.22, d), sidewalkMat);
    pad.position.set(cx, 0.11, cz);
    pad.receiveShadow = true;
    this.group.add(pad);

    const bw = w - 2.2;
    const bd = d - 2.2;
    const bh = 7.5 + ((Math.abs(Math.round(cx + cz)) * 7) % 6);
    const bldg = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), wallMat);
    bldg.position.set(cx, 0.22 + bh * 0.5, cz);
    bldg.castShadow = true;
    bldg.receiveShadow = true;
    this.group.add(bldg);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.5, 0.55, bd + 0.5), roofMat);
    roof.position.set(cx, 0.22 + bh + 0.27, cz);
    roof.castShadow = true;
    this.group.add(roof);

    const awning = new THREE.Mesh(new THREE.BoxGeometry(bw + 1.1, 0.18, bd + 1.1), awningMat);
    awning.position.set(cx, 3.1, cz);
    awning.castShadow = true;
    this.group.add(awning);

    this.colliders.push({
      minX: cx - bw * 0.5,
      maxX: cx + bw * 0.5,
      minZ: cz - bd * 0.5,
      maxZ: cz + bd * 0.5,
      height: bh,
      kind: 'building',
    });
  }

  private addAlleyArch(x: number, z: number, facesX: boolean): void {
    const arch = new THREE.Group();
    arch.position.set(x, 0, z);
    if (facesX) {
      arch.rotation.y = Math.PI / 2;
    }

    const postMat = new THREE.MeshStandardMaterial({ color: 0x6e3b1e, roughness: 0.7 });
    const bannerMat = new THREE.MeshStandardMaterial({
      color: 0xf5b942,
      emissive: 0x704200,
      emissiveIntensity: 0.4,
    });
    const lanternMat = new THREE.MeshStandardMaterial({
      color: 0xff4938,
      emissive: 0xff4938,
      emissiveIntensity: 0.9,
    });

    const postGeo = new THREE.CylinderGeometry(0.11, 0.13, 3.8, 8);
    const postL = new THREE.Mesh(postGeo, postMat);
    postL.position.set(-2.35, 1.9, 0);
    const postR = new THREE.Mesh(postGeo, postMat);
    postR.position.set(2.35, 1.9, 0);
    const cross = new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.32, 0.26), bannerMat);
    cross.position.set(0, 3.7, 0);
    arch.add(postL, postR, cross);

    for (let lx = -1.6; lx <= 1.6; lx += 0.8) {
      const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), lanternMat);
      lantern.position.set(lx, 3.35, 0);
      arch.add(lantern);
    }

    this.group.add(arch);
  }

  private addPalmTree(x: number, z: number): void {
    const tree = new THREE.Group();
    tree.position.set(x, 0, z);
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.28, 5.2, 8),
      this.sharedPropMatWood,
    );
    trunk.position.y = 2.6;
    trunk.castShadow = true;
    tree.add(trunk);

    const leafMat = new THREE.MeshStandardMaterial({ color: 0x3a8b48, roughness: 0.7 });
    for (let i = 0; i < 6; i++) {
      const frond = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.08, 2.2), leafMat);
      const ang = (i / 6) * Math.PI * 2;
      frond.position.set(Math.sin(ang) * 0.9, 5.1, Math.cos(ang) * 0.9);
      frond.rotation.y = ang;
      frond.rotation.x = 0.35;
      frond.castShadow = true;
      tree.add(frond);
    }
    this.group.add(tree);
  }

  private addTeaShopCorner(x: number, z: number): void {
    const parasol = new THREE.Group();
    parasol.position.set(x, 0, z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.4, 6), this.sharedPropMatWood);
    pole.position.y = 1.2;
    const canopy = new THREE.Mesh(
      new THREE.ConeGeometry(1.4, 0.55, 8),
      Math.abs(Math.round(x)) % 2 === 0 ? this.sharedPropMatRed : this.sharedPropMatBlue,
    );
    canopy.position.y = 2.45;
    canopy.castShadow = true;
    parasol.add(pole, canopy);
    this.group.add(parasol);
  }

  private buildOuterPerimeter(): void {
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x6b5c4d, roughness: 0.88 });
    const h = 4.5;
    const s = WORLD_HALF_SIZE + 2;
    const walls: [number, number, number, number][] = [
      [0, -s, s * 2 + 4, 4],
      [0, s, s * 2 + 4, 4],
      [-s, 0, 4, s * 2 + 4],
      [s, 0, 4, s * 2 + 4],
    ];
    for (const [cx, cz, w, d] of walls) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
      mesh.position.set(cx, h * 0.5, cz);
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  private buildRoadGraph(): void {
    this.roadNodes.length = 0;
    this.roadNodes.push(...generateTownRoadNodes());
  }

  private buildKnockableProps(): void {
    const stoolGeo = new THREE.CylinderGeometry(0.24, 0.28, 0.42, 8);
    const crateGeo = new THREE.BoxGeometry(0.65, 0.55, 0.65);
    const basketGeo = new THREE.CylinderGeometry(0.34, 0.24, 0.46, 10);

    for (const ax of AVENUE_COORDS) {
      for (const az of AVENUE_COORDS) {
        if (ax === 0 && az === 0) continue;
        for (let k = 0; k < 2; k++) {
          const sideX = k === 0 ? -7.4 : 7.4;
          const sideZ = k === 0 ? 8.2 : -8.2;
          const px = ax + sideX;
          const pz = az + sideZ;
          if (Math.abs(px) > WORLD_HALF_SIZE - 8 || Math.abs(pz) > WORLD_HALF_SIZE - 8) continue;

          const variant = (Math.abs(ax + az) + k) % 3;
          let mesh: THREE.Mesh;
          if (variant === 0) {
            mesh = new THREE.Mesh(
              stoolGeo,
              k === 0 ? this.sharedPropMatRed : this.sharedPropMatBlue,
            );
            mesh.position.set(px, 0.21, pz);
          } else if (variant === 1) {
            mesh = new THREE.Mesh(crateGeo, this.sharedPropMatWood);
            mesh.position.set(px, 0.275, pz);
          } else {
            mesh = new THREE.Mesh(basketGeo, this.sharedPropMatBamboo);
            mesh.position.set(px, 0.23, pz);
          }
          mesh.castShadow = true;
          this.group.add(mesh);

          this.props.push({
            mesh,
            homePos: mesh.position.clone(),
            pos: mesh.position.clone(),
            vel: new THREE.Vector3(),
            angVel: new THREE.Vector3(),
            radius: 0.45,
            knocked: false,
            resetTimer: 0,
          });
        }
      }
    }
  }

  private buildBreakableCrates(): void {
    const crateSpots: [number, number][] = [
      [-48, -24],
      [48, -24],
      [-48, 24],
      [48, 24],
      [-24, -48],
      [24, -48],
      [-24, 48],
      [24, 48],
      [-96, -24],
      [96, -24],
      [-96, 72],
      [96, 72],
      [-72, -96],
      [72, -96],
      [-72, 96],
      [72, 96],
      [-144, -48],
      [144, 48],
      [-48, -144],
      [48, 144],
      [-120, 0],
      [120, 0],
    ];

    const boxMat = new THREE.MeshStandardMaterial({ color: 0xa86f38, roughness: 0.8 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf5b942, roughness: 0.5 });

    for (const [cx, cz] of crateSpots) {
      const g = new THREE.Group();
      g.position.set(cx, 0, cz);

      const box1 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.05, 1.4), boxMat);
      box1.position.y = 0.525;
      box1.castShadow = true;
      box1.receiveShadow = true;

      const band = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.2, 1.44), stripeMat);
      band.position.y = 0.65;

      const topBox = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.65, 0.8), boxMat);
      topBox.position.set(0.1, 1.35, -0.05);
      topBox.rotation.y = 0.35;
      topBox.castShadow = true;

      g.add(box1, band, topBox);
      this.group.add(g);

      this.crates.push({
        group: g,
        pos: new THREE.Vector3(cx, 0, cz),
        radius: 1.25,
        broken: false,
        respawnTimer: 0,
      });
    }
  }

  private buildTollGates(): void {
    // Toll gates placed across mid-avenue segments; staggered phases so routes stay dynamic
    const boothMat = new THREE.MeshStandardMaterial({ color: 0x3b4858, roughness: 0.65 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f4f6, roughness: 0.45 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xd9352b, roughness: 0.45 });

    for (const spec of TOLL_GATE_SPECS) {
      const g = new THREE.Group();
      g.position.set(spec.x, 0, spec.z);
      if (spec.spanAxis === 'z') {
        g.rotation.y = Math.PI / 2;
      }

      // Booth post at local (-6.6, 0, 0) outside lane
      const booth = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.2, 1.1), boothMat);
      booth.position.set(-6.4, 1.1, 0);
      booth.castShadow = true;
      g.add(booth);

      const beaconMat = new THREE.MeshStandardMaterial({
        color: 0x22c55e,
        emissive: 0x22c55e,
        emissiveIntensity: 1.5,
      });
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), beaconMat);
      beacon.position.set(-6.4, 2.45, 0);
      g.add(beacon);

      // Pivoting striped gate arm spanning from x = -5.8 to x = +5.8
      const armPivot = new THREE.Group();
      armPivot.position.set(-5.8, 1.1, 0);
      g.add(armPivot);

      const segLen = 1.45;
      for (let s = 0; s < 8; s++) {
        const seg = new THREE.Mesh(
          new THREE.BoxGeometry(segLen, 0.22, 0.18),
          s % 2 === 0 ? redMat : whiteMat,
        );
        seg.position.set(segLen * (s + 0.5), 0, 0);
        seg.castShadow = true;
        armPivot.add(seg);
      }

      this.group.add(g);
      this.tollGates.push({
        group: g,
        armPivot,
        beaconMat,
        x: spec.x,
        z: spec.z,
        spanAxis: spec.spanAxis,
        halfSpan: 6.2,
        phaseOffset: spec.phase,
        armAngle: 1.38,
        isClosed: false,
        passOverrideOpen: false,
        overrideBlend: 0,
      });
    }
  }

  private buildRamps(): void {
    // Street plank ramps placed along avenues (several right in front of toll gates!)
    const rampSpecs: { x: number; z: number; launchYaw: number }[] = [
      { x: -3.2, z: -60, launchYaw: 0 }, // launches North (-Z) toward gate at (0, -72)
      { x: 3.2, z: 60, launchYaw: Math.PI }, // launches South (+Z) toward gate at (0, 72)
      { x: -60, z: 3.2, launchYaw: Math.PI * 0.5 }, // launches West (-X)
      { x: 60, z: -3.2, launchYaw: -Math.PI * 0.5 }, // launches East (+X)
      { x: -48, z: -8, launchYaw: 0 },
      { x: 48, z: 8, launchYaw: Math.PI },
      { x: -96, z: -34, launchYaw: 0 },
      { x: 96, z: 34, launchYaw: Math.PI },
      { x: -16, z: -96, launchYaw: -Math.PI * 0.5 },
      { x: 16, z: 96, launchYaw: Math.PI * 0.5 },
      // Drift Field opposing stunt ramps
      { x: 76, z: 96, launchYaw: -Math.PI * 0.5 },
      { x: 116, z: 96, launchYaw: Math.PI * 0.5 },
    ];

    const plankMat = new THREE.MeshStandardMaterial({ color: 0xb67b3e, roughness: 0.75 });
    const chevronMat = new THREE.MeshStandardMaterial({
      color: 0xf5b942,
      emissive: 0x5c3a00,
      emissiveIntensity: 0.35,
    });

    for (const spec of rampSpecs) {
      const g = new THREE.Group();
      g.position.set(spec.x, 0, spec.z);
      g.rotation.y = spec.launchYaw;

      // Ramp wedge rising toward local -Z
      const deck = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.22, 5.2), plankMat);
      deck.position.set(0, 0.52, 0);
      deck.rotation.x = 0.22; // tilts upward toward -Z
      deck.castShadow = true;
      deck.receiveShadow = true;
      g.add(deck);

      const stripe = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.06, 1.0), chevronMat);
      stripe.position.set(0, 0.85, -1.3);
      stripe.rotation.x = 0.22;
      g.add(stripe);

      const support = new THREE.Mesh(new THREE.BoxGeometry(3.9, 1.05, 0.45), plankMat);
      support.position.set(0, 0.525, -2.35);
      support.castShadow = true;
      g.add(support);

      this.group.add(g);
      this.ramps.push({
        group: g,
        x: spec.x,
        z: spec.z,
        launchYaw: spec.launchYaw,
        halfWidth: 2.2,
        halfLength: 2.7,
      });
    }
  }

  private buildPickups(): void {
    const cupMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x10b981,
      emissiveIntensity: 0.9,
      roughness: 0.25,
    });
    const saucerMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.45,
    });
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });

    for (let i = 0; i < 10; i++) {
      const p = i === 0 ? this.teaShopPickupPos : this.pickupPositions[(i - 1) % this.pickupPositions.length];
      const group = new THREE.Group();
      group.position.set(p.x, 0, p.z);

      const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.5, 0.1, 14), saucerMat);
      saucer.position.y = 0.85;
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.3, 0.55, 14), cupMat);
      cup.position.y = 1.15;
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 4.5, 12), beamMat);
      beam.position.y = 2.25;

      group.add(saucer, cup, beam);
      this.group.add(group);

      this.pickups.push({
        group,
        pos: p.clone(),
        active: true,
        respawnTimer: 0,
      });
    }
  }

  private buildExtractionZone(): void {
    this.extractionGroup = new THREE.Group();
    this.extractionGroup.position.copy(this.extractionPos);
    this.extractionGroup.visible = false;

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffe07d,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(5.6, 6.7, 36), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;

    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xf5b942,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(6.1, 6.1, 36, 28, 1, true), beamMat);
    beam.position.y = 18;

    const light = new THREE.PointLight(0xffe07d, 55, 32, 1.4);
    light.position.y = 4.5;

    this.extractionGroup.add(ring, beam, light);
    this.group.add(this.extractionGroup);
  }

  setExtractionActive(active: boolean): void {
    this.extractionActive = active;
    this.extractionGroup.visible = active;
  }

  isExtractionActive(): boolean {
    return this.extractionActive;
  }

  isInsideExtractionZone(pos: THREE.Vector3): boolean {
    if (!this.extractionActive) return false;
    return Math.hypot(pos.x - this.extractionPos.x, pos.z - this.extractionPos.z) < 6.8;
  }

  private disposeRoadBlocker(rb: ActiveRoadBlocker): void {
    this.group.remove(rb.group);
    for (const mat of rb.beaconMats) {
      mat.dispose();
    }
    rb.pylonGeo?.dispose();
  }

  resetDynamicState(): void {
    // Clear road blockers
    for (const rb of this.roadBlockers) {
      this.disposeRoadBlocker(rb);
    }
    this.roadBlockers.length = 0;
    this.roadBlockerAABBs.length = 0;

    // Clear tar puddles
    for (const p of this.tarPuddles) {
      this.group.remove(p.mesh);
    }
    this.tarPuddles.length = 0;

    // Clear tar bomb telegraphs
    for (const tb of this.tarBombTelegraphs) {
      this.disposeTarBombTelegraph(tb);
    }
    this.tarBombTelegraphs.length = 0;

    // Clear oil slicks
    for (const oil of this.oilSlicks) {
      this.group.remove(oil.mesh);
    }
    this.oilSlicks.length = 0;

    for (const gate of this.tollGates) {
      gate.passOverrideOpen = false;
      gate.overrideBlend = 0;
    }

    // Restore crates
    for (const c of this.crates) {
      c.broken = false;
      c.respawnTimer = 0;
      c.group.visible = true;
    }

    // Restore knocked props
    for (const prop of this.props) {
      prop.knocked = false;
      prop.resetTimer = 0;
      prop.pos.copy(prop.homePos);
      prop.vel.set(0, 0, 0);
      prop.angVel.set(0, 0, 0);
      prop.mesh.position.copy(prop.homePos);
      prop.mesh.rotation.set(0, 0, 0);
    }

    // Reset pickups
    for (let i = 0; i < this.pickups.length; i++) {
      const pk = this.pickups[i];
      const p =
        i === 0
          ? this.teaShopPickupPos
          : this.pickupPositions[(i - 1) % this.pickupPositions.length];
      pk.pos.copy(p);
      pk.group.position.set(p.x, 0, p.z);
      pk.active = true;
      pk.respawnTimer = 0;
      pk.group.visible = true;
    }

    this.setExtractionActive(false);
  }

  spawnTarPuddle(x: number, z: number, ownerGraceSec = 0.65): void {
    if (this.tarPuddles.length >= 65) {
      const oldest = this.tarPuddles.shift()!;
      this.group.remove(oldest.mesh);
    }
    const mesh = new THREE.Mesh(this.tarGeo, this.sharedTarMat);
    mesh.position.set(x, 0.025, z);
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.tarPuddles.push({
      mesh,
      x,
      z,
      radius: 2.65,
      baseScale: 1,
      life: 14.0,
      maxLife: 14.0,
      ownerGraceTimer: ownerGraceSec,
    });
  }

  spawnTarBombTelegraph(
    x: number,
    z: number,
    delaySec = 1.2,
    radius = 10.0,
    durationSec = 10.0,
    ownerGraceSec = 0,
  ): void {
    const grp = new THREE.Group();
    grp.position.set(x, 0.05, z);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(0.5, radius - 0.55), radius, 36),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    grp.add(ring);

    const inner = new THREE.Mesh(
      new THREE.CircleGeometry(radius * 0.96, 36),
      new THREE.MeshBasicMaterial({
        color: 0x7c3aed,
        transparent: true,
        opacity: 0.25,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    inner.rotation.x = -Math.PI / 2;
    inner.position.y = -0.005;
    grp.add(inner);

    this.group.add(grp);
    this.tarBombTelegraphs.push({
      group: grp,
      ring,
      inner,
      x,
      z,
      radius,
      delayLeft: delaySec,
      maxDelay: delaySec,
      durationSec,
      ownerGraceSec,
    });
  }

  spawnTarZone(
    x: number,
    z: number,
    radius = 10.0,
    durationSec = 10.0,
    ownerGraceSec = 0,
  ): void {
    const baseScale = radius / 2.65;
    const mesh = new THREE.Mesh(this.tarGeo, this.sharedTarZoneMat);
    mesh.position.set(x, 0.03, z);
    mesh.scale.set(baseScale, 1, baseScale);
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.tarPuddles.push({
      mesh,
      x,
      z,
      radius,
      baseScale,
      life: durationSec,
      maxLife: durationSec,
      ownerGraceTimer: ownerGraceSec,
    });
  }

  clearTarInCone(
    originX: number,
    originZ: number,
    yaw: number,
    reach = 14.0,
    halfAngleRad = (38 * Math.PI) / 180,
  ): number {
    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    const tanHalf = Math.tan(halfAngleRad);
    let cleared = 0;

    for (let i = this.tarPuddles.length - 1; i >= 0; i--) {
      const p = this.tarPuddles[i];
      const dx = p.x - originX;
      const dz = p.z - originZ;
      const proj = dx * fwdX + dz * fwdZ;
      const clampedProj = Math.max(0, Math.min(reach, proj));
      const cx = originX + fwdX * clampedProj;
      const cz = originZ + fwdZ * clampedProj;
      const dPerp = Math.hypot(p.x - cx, p.z - cz);
      const coneHalfWidth = clampedProj * tanHalf + 0.8;
      const hit =
        proj >= -p.radius * 0.45 &&
        proj <= reach + p.radius * 0.7 &&
        dPerp <= coneHalfWidth + p.radius * 0.65;
      if (hit) {
        this.group.remove(p.mesh);
        this.tarPuddles.splice(i, 1);
        cleared += 1;
      }
    }
    return cleared;
  }

  private disposeTarBombTelegraph(tb: TarBombTelegraph): void {
    this.group.remove(tb.group);
    tb.ring.geometry.dispose();
    (tb.ring.material as THREE.Material).dispose();
    tb.inner.geometry.dispose();
    (tb.inner.material as THREE.Material).dispose();
  }

  spawnOilSlick(
    x: number,
    z: number,
    radius = 2.8,
    durationSec = 16.0,
    ownerGraceSec = 1.0,
    isOwner = true,
    y = 0,
  ): void {
    const surfaceY = this.getSurfaceHeight(x, z, y);
    const baseScale = radius / 2.8;
    const mesh = new THREE.Mesh(this.oilGeo, this.sharedOilMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, surfaceY + 0.032, z);
    mesh.scale.set(baseScale, baseScale, 1);
    this.group.add(mesh);
    this.oilSlicks.push({
      mesh,
      x,
      y: surfaceY,
      z,
      radius,
      baseScale,
      life: durationSec,
      maxLife: durationSec,
      ownerGraceTimer: ownerGraceSec,
      isOwner,
    });
  }

  checkOilSlickOverlap(
    x: number,
    z: number,
    y: number,
    forOwnerCheck: boolean,
  ): OilSlickPuddle | null {
    for (const slick of this.oilSlicks) {
      if (forOwnerCheck && slick.isOwner && slick.ownerGraceTimer > 0) continue;
      if (Math.abs(y - slick.y) >= 1.2) continue;
      const dx = x - slick.x;
      const dz = z - slick.z;
      const hitR = slick.radius + 0.45;
      if (dx * dx + dz * dz <= hitR * hitR) {
        return slick;
      }
    }
    return null;
  }

  /** Spawns a jump-proof 3D road barricade spanning the target avenue lane. */
  spawnRoadBlocker(
    x: number,
    z: number,
    spanAxis: RoadBlockerSpanAxis,
    durationSec = ROAD_BLOCKER_DURATION_SEC,
  ): void {
    if (this.roadBlockers.length >= ROAD_BLOCKER_MAX_ACTIVE) {
      const oldest = this.roadBlockers.shift()!;
      this.roadBlockerAABBs.shift();
      this.disposeRoadBlocker(oldest);
    }

    const surfaceY = this.getSurfaceHeight(x, z, 6.0);
    const width = ROAD_BLOCKER_HALF_SPAN * 2;
    const depth = ROAD_BLOCKER_HALF_THICKNESS * 2;
    const grp = new THREE.Group();
    grp.position.set(x, 0, z);
    grp.rotation.y = spanAxis === 'x' ? 0 : Math.PI * 0.5;

    // Base reinforced concrete & steel Jersey block
    const base = new THREE.Mesh(this.blockerBaseGeo, this.blockerBaseMat);
    base.position.y = surfaceY + 0.8;
    base.castShadow = true;
    base.receiveShadow = true;
    grp.add(base);

    // If placed over the flyover, visually ground pylons below as well
    let pylonGeo: THREE.BoxGeometry | undefined;
    if (surfaceY > 0.2) {
      pylonGeo = new THREE.BoxGeometry(0.9, surfaceY, depth * 0.75);
      for (const px of [-width * 0.35, 0, width * 0.35]) {
        const pylon = new THREE.Mesh(pylonGeo, this.blockerBaseMat);
        pylon.position.set(px, surfaceY * 0.5, 0);
        grp.add(pylon);
      }
    }

    // Chevron hazard beam above concrete base
    const chevron = new THREE.Mesh(this.blockerChevronGeo, this.blockerStripeMat);
    chevron.position.y = surfaceY + 2.25;
    chevron.castShadow = true;
    grp.add(chevron);

    // Tall translucent energy/laser fence making jump-proof height obvious
    const upperField = new THREE.Mesh(this.blockerUpperGeo, this.blockerWallMat);
    upperField.position.y = surfaceY + 4.4;
    grp.add(upperField);

    // Flanking steel stanchions + flashing emergency beacons
    const beaconMats: THREE.MeshStandardMaterial[] = [];
    const halfPostX = ROAD_BLOCKER_HALF_SPAN - 0.38;
    for (const sx of [-halfPostX, halfPostX]) {
      const post = new THREE.Mesh(this.blockerPostGeo, this.blockerBaseMat);
      post.position.set(sx, surfaceY + 3.0, 0);
      post.castShadow = true;
      grp.add(post);

      const beaconMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xef4444,
        emissiveIntensity: 1.4,
        roughness: 0.2,
      });
      beaconMats.push(beaconMat);
      const beacon = new THREE.Mesh(this.blockerBeaconGeo, beaconMat);
      beacon.position.set(sx, surfaceY + 6.15, 0);
      grp.add(beacon);
    }

    this.group.add(grp);
    const aabb = buildRoadBlockerAABB(x, z, spanAxis);
    this.roadBlockers.push({
      group: grp,
      x,
      z,
      spanAxis,
      life: durationSec,
      maxLife: durationSec,
      aabb,
      beaconMats,
      pylonGeo,
    });
    this.roadBlockerAABBs.push(aabb);
  }

  getActiveRoadBlockers(): readonly RoadBlockerMarker[] {
    return this.roadBlockers;
  }

  isPointInTar(x: number, z: number, forPlayer = false): boolean {
    for (const p of this.tarPuddles) {
      if (forPlayer && p.ownerGraceTimer > 0) continue;
      const dx = x - p.x;
      const dz = z - p.z;
      if (dx * dx + dz * dz < p.radius * p.radius) return true;
    }
    return false;
  }

  checkCrateCollisions(
    pos: THREE.Vector3,
    yHeight: number,
    radius: number,
    onShatter?: (cratePos: THREE.Vector3, crateIndex: number) => void,
  ): boolean {
    if (yHeight > 0.75) return false;
    let hit = false;
    for (let i = 0; i < this.crates.length; i++) {
      const c = this.crates[i];
      if (c.broken) continue;
      const dx = pos.x - c.pos.x;
      const dz = pos.z - c.pos.z;
      const minD = radius + c.radius;
      if (dx * dx + dz * dz < minD * minD) {
        c.broken = true;
        c.respawnTimer = 20.0;
        c.group.visible = false;
        hit = true;
        onShatter?.(c.pos, i);
      }
    }
    return hit;
  }

  checkTollGateCollision(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    yHeight: number,
    radius: number,
  ): CollisionResult {
    if (yHeight >= 1.25) {
      return { collided: false, impactSpeed: 0, normalX: 0, normalZ: 0 };
    }

    for (const gate of this.tollGates) {
      if (!gate.isClosed) continue;
      const halfX = gate.spanAxis === 'x' ? gate.halfSpan : 0.45;
      const halfZ = gate.spanAxis === 'z' ? gate.halfSpan : 0.45;
      const minX = gate.x - halfX;
      const maxX = gate.x + halfX;
      const minZ = gate.z - halfZ;
      const maxZ = gate.z + halfZ;

      const closestX = Math.max(minX, Math.min(pos.x, maxX));
      const closestZ = Math.max(minZ, Math.min(pos.z, maxZ));
      const dx = pos.x - closestX;
      const dz = pos.z - closestZ;
      const dSq = dx * dx + dz * dz;

      if (dSq < radius * radius) {
        let nx = 0;
        let nz = 0;
        let overlap = 0;
        if (dSq > 1e-5) {
          const d = Math.sqrt(dSq);
          nx = dx / d;
          nz = dz / d;
          overlap = radius - d;
        } else {
          if (gate.spanAxis === 'x') {
            nz = pos.z >= gate.z ? 1 : -1;
            overlap = radius + 0.45;
          } else {
            nx = pos.x >= gate.x ? 1 : -1;
            overlap = radius + 0.45;
          }
        }
        pos.x += nx * overlap;
        pos.z += nz * overlap;
        const vn = vel.x * nx + vel.z * nz;
        let impact = 0;
        if (vn < 0) {
          impact = -vn;
          vel.x -= nx * vn * 1.25;
          vel.z -= nz * vn * 1.25;
        }
        return { collided: true, impactSpeed: impact, normalX: nx, normalZ: nz };
      }
    }
    return { collided: false, impactSpeed: 0, normalX: 0, normalZ: 0 };
  }

  checkRampLaunch(pos: THREE.Vector3, speed: number, moveYaw: number): number {
    if (speed < 8.5) return 0;
    for (const r of this.ramps) {
      const dx = pos.x - r.x;
      const dz = pos.z - r.z;
      if (Math.abs(dx) > 3.8 && Math.abs(dz) > 3.8) continue;

      // Transform into ramp local space (local -Z is launch forward)
      const cos = Math.cos(-r.launchYaw);
      const sin = Math.sin(-r.launchYaw);
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;

      if (Math.abs(lx) < r.halfWidth && lz > -r.halfLength && lz < -0.2) {
        const yawDiff = Math.abs(normalizeAngle(moveYaw - r.launchYaw));
        if (yawDiff < 1.15) {
          return Math.min(12.5, 6.8 + speed * 0.24);
        }
      }
    }
    return 0;
  }

  update(
    dt: number,
    elapsedTime: number,
    playerPos: THREE.Vector3,
    tollPassHolders: readonly { x: number; z: number }[] = [],
  ): void {
    // Animate tea pickups
    for (let idx = 0; idx < this.pickups.length; idx++) {
      const pk = this.pickups[idx];
      if (pk.active) {
        pk.group.rotation.y = elapsedTime * 2.1;
        pk.group.children[0].position.y = 0.85 + Math.sin(elapsedTime * 3.5) * 0.14;
        pk.group.children[1].position.y = 1.15 + Math.sin(elapsedTime * 3.5) * 0.14;
      } else {
        pk.respawnTimer -= dt;
        if (pk.respawnTimer <= 0) {
          if (idx === 0) {
            pk.pos.copy(this.teaShopPickupPos);
            pk.group.position.copy(this.teaShopPickupPos);
          } else {
            const candidates = this.pickupPositions.filter(
              (cand) => cand.distanceToSquared(playerPos) > 25 * 25,
            );
            const chosen =
              candidates[Math.floor(Math.random() * candidates.length)] ?? this.pickupPositions[0];
            pk.pos.copy(chosen);
            pk.group.position.set(chosen.x, 0, chosen.z);
          }
          pk.active = true;
          pk.group.visible = true;
        }
      }
    }
    if (this.teaShopBeacon) {
      const s = 1 + Math.sin(elapsedTime * 4) * 0.08;
      this.teaShopBeacon.scale.set(s, s, 1);
    }

    // Update periodic Toll Gate arms (13s cycle) + Toll Pass 24m proximity override
    const cycle = TOLL_GATE_CYCLE_SEC;
    const passRadiusSq = TOLL_PASS_RADIUS * TOLL_PASS_RADIUS;
    for (const gate of this.tollGates) {
      const t = (elapsedTime + gate.phaseOffset) % cycle;
      let normalAngle = 0;
      let normalClosed = false;
      let normalColor = 0x22c55e;
      let normalEmissive = 0x22c55e;

      if (t < 5.5) {
        normalAngle = 1.38;
        normalClosed = false;
      } else if (t < 7.0) {
        const frac = (t - 5.5) / 1.5;
        normalAngle = THREE.MathUtils.lerp(1.38, 0.0, frac);
        normalClosed = frac > 0.65;
        const flash = Math.floor(elapsedTime * 8) % 2 === 0;
        normalColor = 0xf59e0b;
        normalEmissive = flash ? 0xf59e0b : 0x221100;
      } else if (t < 12.0) {
        normalAngle = 0;
        normalClosed = true;
        normalColor = 0xef4444;
        normalEmissive = 0xef4444;
      } else {
        const frac = (t - 12.0) / 1.0;
        normalAngle = THREE.MathUtils.lerp(0.0, 1.38, frac);
        normalClosed = frac < 0.35;
      }

      let holderNear = false;
      for (const h of tollPassHolders) {
        const dx = h.x - gate.x;
        const dz = h.z - gate.z;
        if (dx * dx + dz * dz <= passRadiusSq) {
          holderNear = true;
          break;
        }
      }

      gate.passOverrideOpen = holderNear;
      if (holderNear) {
        gate.overrideBlend = Math.min(1, gate.overrideBlend + dt / 0.22);
      } else if (gate.overrideBlend > 0) {
        gate.overrideBlend = Math.max(0, gate.overrideBlend - dt / 0.85);
      }

      if (gate.overrideBlend > 0.001) {
        gate.armAngle = THREE.MathUtils.lerp(normalAngle, 1.38, gate.overrideBlend);
        gate.isClosed = gate.armAngle < 0.55;
        gate.beaconMat.color.setHex(0x22c55e);
        gate.beaconMat.emissive.setHex(0x22c55e);
      } else {
        gate.armAngle = normalAngle;
        gate.isClosed = normalClosed;
        gate.beaconMat.color.setHex(normalColor);
        gate.beaconMat.emissive.setHex(normalEmissive);
      }
      gate.armPivot.rotation.z = gate.armAngle;
    }

    // Respawn broken crates when player is away
    for (const c of this.crates) {
      if (!c.broken) continue;
      c.respawnTimer -= dt;
      if (c.respawnTimer <= 0 && c.pos.distanceToSquared(playerPos) > 28 * 28) {
        c.broken = false;
        c.group.visible = true;
      }
    }

    // Fade & expire Tar puddles
    for (let i = this.tarPuddles.length - 1; i >= 0; i--) {
      const p = this.tarPuddles[i];
      p.life -= dt;
      if (p.ownerGraceTimer > 0) p.ownerGraceTimer = Math.max(0, p.ownerGraceTimer - dt);
      if (p.life <= 0) {
        this.group.remove(p.mesh);
        this.tarPuddles.splice(i, 1);
      } else if (p.life < 1.5) {
        const s = p.baseScale * (p.life / 1.5);
        p.mesh.scale.set(s, 1, s);
      }
    }

    // Update Tar-Bomb warning telegraphs -> detonate into 10m tar zone
    for (let i = this.tarBombTelegraphs.length - 1; i >= 0; i--) {
      const tb = this.tarBombTelegraphs[i];
      tb.delayLeft -= dt;
      const frac = 1 - Math.max(0, tb.delayLeft) / Math.max(0.01, tb.maxDelay);
      const pulse = 0.85 + Math.sin(elapsedTime * 22) * 0.12;
      tb.ring.scale.set(pulse, pulse, 1);
      tb.inner.scale.setScalar(0.2 + 0.8 * frac);
      (tb.inner.material as THREE.MeshBasicMaterial).opacity = 0.18 + 0.35 * frac;
      if (tb.delayLeft <= 0) {
        this.disposeTarBombTelegraph(tb);
        this.tarBombTelegraphs.splice(i, 1);
        this.spawnTarZone(tb.x, tb.z, tb.radius, tb.durationSec, tb.ownerGraceSec);
      }
    }

    // Fade & expire Oil Slicks
    for (let i = this.oilSlicks.length - 1; i >= 0; i--) {
      const oil = this.oilSlicks[i];
      oil.life -= dt;
      if (oil.ownerGraceTimer > 0) oil.ownerGraceTimer = Math.max(0, oil.ownerGraceTimer - dt);
      if (oil.life <= 0) {
        this.group.remove(oil.mesh);
        this.oilSlicks.splice(i, 1);
      } else if (oil.life < 1.2) {
        const s = oil.baseScale * (oil.life / 1.2);
        oil.mesh.scale.set(s, s, 1);
      }
    }

    // Flash & expire Road Blockers
    for (let i = this.roadBlockers.length - 1; i >= 0; i--) {
      const rb = this.roadBlockers[i];
      rb.life -= dt;
      if (rb.life <= 0) {
        this.disposeRoadBlocker(rb);
        this.roadBlockers.splice(i, 1);
        this.roadBlockerAABBs.splice(i, 1);
        continue;
      }
      const flashHz = rb.life < 1.25 ? 14 : 6;
      const flashOn = Math.floor(elapsedTime * flashHz) % 2 === 0;
      for (const mat of rb.beaconMats) {
        mat.color.setHex(flashOn ? 0xef4444 : 0xf59e0b);
        mat.emissive.setHex(flashOn ? 0xef4444 : 0xf59e0b);
        mat.emissiveIntensity = flashOn ? 1.8 : 0.45;
      }
      if (rb.life < 0.25) {
        rb.group.scale.y = Math.max(0.05, rb.life / 0.25);
      }
    }

    // Extraction Zone pulse
    if (this.extractionActive) {
      this.extractionGroup.rotation.y = elapsedTime * 1.4;
      const pulse = 1 + Math.sin(elapsedTime * 5) * 0.08;
      this.extractionGroup.scale.set(pulse, 1, pulse);
    }

    // Update knocked props physics
    for (const prop of this.props) {
      if (!prop.knocked) continue;
      prop.resetTimer -= dt;
      prop.pos.addScaledVector(prop.vel, dt);
      prop.vel.y -= 18 * dt;
      prop.vel.x *= Math.max(0, 1 - 2.4 * dt);
      prop.vel.z *= Math.max(0, 1 - 2.4 * dt);

      if (prop.pos.y < prop.homePos.y) {
        prop.pos.y = prop.homePos.y;
        prop.vel.y = Math.abs(prop.vel.y) * 0.35;
        if (prop.vel.y < 0.4) prop.vel.y = 0;
      }

      prop.mesh.position.copy(prop.pos);
      prop.mesh.rotation.x += prop.angVel.x * dt;
      prop.mesh.rotation.y += prop.angVel.y * dt;
      prop.mesh.rotation.z += prop.angVel.z * dt;
      prop.angVel.multiplyScalar(Math.max(0, 1 - 2.0 * dt));

      if (prop.resetTimer <= 0 && prop.pos.distanceToSquared(playerPos) > 35 * 35) {
        prop.knocked = false;
        prop.pos.copy(prop.homePos);
        prop.vel.set(0, 0, 0);
        prop.angVel.set(0, 0, 0);
        prop.mesh.position.copy(prop.homePos);
        prop.mesh.rotation.set(0, 0, 0);
      }
    }
  }

  resolveCircleCollision(pos: THREE.Vector3, vel: THREE.Vector3, radius: number): CollisionResult {
    return resolveTownCircleCollision(this.colliders, pos, vel, radius, this.roadBlockerAABBs);
  }

  hasLineOfSight(ax: number, az: number, bx: number, bz: number, pad = 0.8): boolean {
    return hasTownLineOfSight(this.colliders, ax, az, bx, bz, pad, this.roadBlockerAABBs);
  }

  findNearestRoadNode(x: number, z: number): RoadNode {
    return findNearestTownRoadNode(this.roadNodes, x, z);
  }

  getNextRoadWaypoint(fromX: number, fromZ: number, toX: number, toZ: number): RoadNode {
    return getNextTownRoadWaypoint(this.roadNodes, fromX, fromZ, toX, toZ);
  }

  /** Ordered road-graph polyline from (fromX, fromZ) to (toX, toZ) for minimap navigation */
  getRoadPathPoints(
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number,
  ): { x: number; z: number }[] {
    const start = this.findNearestRoadNode(fromX, fromZ);
    const goal = this.findNearestRoadNode(toX, toZ);
    const pts: { x: number; z: number }[] = [{ x: fromX, z: fromZ }];

    if (start.id !== goal.id) {
      const visited = new Set<number>([start.id]);
      const parent = new Map<number, number>();
      const queue: number[] = [start.id];
      while (queue.length > 0) {
        const curr = queue.shift()!;
        if (curr === goal.id) break;
        for (const next of this.roadNodes[curr].neighbors) {
          if (!visited.has(next)) {
            visited.add(next);
            parent.set(next, curr);
            queue.push(next);
          }
        }
      }

      if (parent.has(goal.id)) {
        const chain: number[] = [goal.id];
        let cur = goal.id;
        while (parent.get(cur) !== undefined) {
          cur = parent.get(cur)!;
          chain.push(cur);
          if (cur === start.id) break;
        }
        chain.reverse();
        for (const id of chain) {
          pts.push({ x: this.roadNodes[id].x, z: this.roadNodes[id].z });
        }
      }
    }

    pts.push({ x: toX, z: toZ });
    return pts;
  }

  getMainAvenueSpawnPoints(): THREE.Vector3[] {
    return [
      new THREE.Vector3(-48, 0, 48),
      new THREE.Vector3(22, 0, 0),
      new THREE.Vector3(48, 0, 48),
      new THREE.Vector3(-48, 0, -48),
      new THREE.Vector3(48, 0, -48),
      new THREE.Vector3(0, 0, -48),
      new THREE.Vector3(-96, 0, 0),
      new THREE.Vector3(96, 0, 0),
      new THREE.Vector3(-144, 0, -48),
      new THREE.Vector3(144, 0, 48),
    ];
  }

  static get avenueHalfWidth(): number {
    return AVENUE_HALF_WIDTH;
  }
}
