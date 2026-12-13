/**
 * Pure-math town geometry shared verbatim between TownWorld (Three.js client)
 * and server-side PoliceRoomSim (20Hz authoritative simulation).
 * Zero runtime dependencies (no Three.js).
 */

export interface TownBox2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface TownAABB extends TownBox2D {
  height: number;
  kind?: 'building' | 'pagoda' | 'boundary' | 'wall';
}

export interface TownRoadNode {
  id: number;
  x: number;
  z: number;
  neighbors: number[];
}

export interface TownVec3 {
  x: number;
  y: number;
  z: number;
}

export interface TownCollisionResult {
  collided: boolean;
  impactSpeed: number;
  normalX: number;
  normalZ: number;
}

export const TOWN_WORLD_HALF_SIZE = 216;
export const TOWN_SIKE_KAR_RADIUS = 1.12;
export const TOWN_POLICE_RADIUS = 1.68;
export const PAGODA_COLLISION_RADIUS = 14.2;
export const AVENUE_COORDS = [-144, -96, -48, 0, 48, 96, 144] as const;
export const AVENUE_HALF_WIDTH = 7.0;

export type RoadBlockerSpanAxis = 'x' | 'z';

export interface RoadBlockerPlacement {
  x: number;
  z: number;
  spanAxis: RoadBlockerSpanAxis;
  aabb: TownAABB;
}

export const ROAD_BLOCKER_HALF_SPAN = 7.2;
export const ROAD_BLOCKER_HALF_THICKNESS = 1.2;
export const ROAD_BLOCKER_HEIGHT = 12.0;
export const ROAD_BLOCKER_DURATION_SEC = 5.0;
export const ROAD_BLOCKER_MAX_ACTIVE = 12;

export interface TollGateSpec {
  x: number;
  z: number;
  spanAxis: 'x' | 'z';
  phase: number;
}

export const TOLL_GATE_SPECS: readonly TollGateSpec[] = [
  { x: 0, z: -72, spanAxis: 'x', phase: 0 },
  { x: 0, z: 72, spanAxis: 'x', phase: 4.5 },
  { x: -72, z: 0, spanAxis: 'z', phase: 2.2 },
  { x: 72, z: 0, spanAxis: 'z', phase: 7.0 },
  { x: -48, z: -72, spanAxis: 'x', phase: 5.5 },
  { x: 48, z: 72, spanAxis: 'x', phase: 1.2 },
  { x: -96, z: -48, spanAxis: 'x', phase: 8.4 },
  { x: 96, z: 48, spanAxis: 'x', phase: 3.7 },
  { x: -120, z: -96, spanAxis: 'z', phase: 6.1 },
  { x: 120, z: 96, spanAxis: 'z', phase: 9.8 },
  { x: 0, z: -120, spanAxis: 'x', phase: 10.5 },
  { x: 0, z: 120, spanAxis: 'x', phase: 2.9 },
] as const;

export const TOLL_PASS_RADIUS = 24.0;
export const TOLL_GATE_CYCLE_SEC = 13.0;

/** Builds a jump-proof solid wall AABB centered at `(x, z)` spanning an avenue lane. */
export function buildRoadBlockerAABB(
  x: number,
  z: number,
  spanAxis: RoadBlockerSpanAxis,
): TownAABB {
  const halfX = spanAxis === 'x' ? ROAD_BLOCKER_HALF_SPAN : ROAD_BLOCKER_HALF_THICKNESS;
  const halfZ = spanAxis === 'z' ? ROAD_BLOCKER_HALF_SPAN : ROAD_BLOCKER_HALF_THICKNESS;
  return {
    minX: x - halfX,
    maxX: x + halfX,
    minZ: z - halfZ,
    maxZ: z + halfZ,
    height: ROAD_BLOCKER_HEIGHT,
    kind: 'wall',
  };
}

/**
 * Snaps arbitrary world `(wx, wz)` coordinates to the nearest valid avenue lane for Road Blocker,
 * excluding out-of-bounds areas, the central Pagoda plaza, and static landmark structures.
 */
export function snapWorldPointToRoadBlocker(
  wx: number,
  wz: number,
  maxSnapDist = 20,
  preferredAxis?: RoadBlockerSpanAxis,
): RoadBlockerPlacement | null {
  if (
    !Number.isFinite(wx) ||
    !Number.isFinite(wz) ||
    Math.abs(wx) > TOWN_WORLD_HALF_SIZE ||
    Math.abs(wz) > TOWN_WORLD_HALF_SIZE
  ) {
    return null;
  }

  let bestAx: number = AVENUE_COORDS[0];
  let bestDx = Infinity;
  for (const ax of AVENUE_COORDS) {
    const d = Math.abs(wx - ax);
    if (d < bestDx) {
      bestDx = d;
      bestAx = ax;
    }
  }

  let bestAz: number = AVENUE_COORDS[0];
  let bestDz = Infinity;
  for (const az of AVENUE_COORDS) {
    const d = Math.abs(wz - az);
    if (d < bestDz) {
      bestDz = d;
      bestAz = az;
    }
  }

  if (Math.min(bestDx, bestDz) > maxSnapDist) {
    return null;
  }

  let x: number;
  let z: number;
  let spanAxis: RoadBlockerSpanAxis;
  const useX =
    Math.abs(bestDx - bestDz) < 1e-4 && preferredAxis
      ? preferredAxis === 'x'
      : bestDx <= bestDz;
  if (useX) {
    x = bestAx;
    z = Math.max(-196, Math.min(196, wz));
    spanAxis = 'x';
  } else {
    z = bestAz;
    x = Math.max(-196, Math.min(196, wx));
    spanAxis = 'z';
  }

  // Reject central Pagoda plaza and static road-end landmarks
  if (Math.hypot(x, z) < 19.2) return null;
  if (Math.abs(x) < 15 && z < -152 && z > -176) return null;
  if (Math.abs(z) < 6 && x < -150 && x > -166) return null;

  const rx = Math.round(x * 100) / 100;
  const rz = Math.round(z * 100) / 100;
  return {
    x: rx,
    z: rz,
    spanAxis,
    aabb: buildRoadBlockerAABB(rx, rz, spanAxis),
  };
}

/**
 * Snaps an arbitrary world `(wx, wz)` point onto the nearest drivable avenue centerline,
 * avoiding the central Golden Pagoda plaza and static landmark structures.
 */
export function snapWorldPointToRoad(wx: number, wz: number): { x: number; z: number } {
  const safeX = Number.isFinite(wx) ? Math.max(-196, Math.min(196, wx)) : 0;
  const safeZ = Number.isFinite(wz) ? Math.max(-196, Math.min(196, wz)) : 48;

  let bestAx: number = AVENUE_COORDS[0];
  let bestDx = Infinity;
  for (const ax of AVENUE_COORDS) {
    const d = Math.abs(safeX - ax);
    if (d < bestDx) {
      bestDx = d;
      bestAx = ax;
    }
  }

  let bestAz: number = AVENUE_COORDS[0];
  let bestDz = Infinity;
  for (const az of AVENUE_COORDS) {
    const d = Math.abs(safeZ - az);
    if (d < bestDz) {
      bestDz = d;
      bestAz = az;
    }
  }

  let x: number;
  let z: number;
  if (bestDx <= bestDz) {
    x = bestAx;
    z = Math.max(-196, Math.min(196, safeZ));
  } else {
    z = bestAz;
    x = Math.max(-196, Math.min(196, safeX));
  }

  // Keep clear of central Golden Pagoda monument (r = 14.2) by snapping to roundabout ring
  if (Math.hypot(x, z) < 20.0) {
    if (Math.abs(safeX) >= Math.abs(safeZ)) {
      x = safeX >= 0 ? 22 : -22;
      z = 0;
    } else {
      x = 0;
      z = safeZ >= 0 ? 22 : -22;
    }
  }

  // Keep clear of Police Station HQ at (0, -165) and Heritage Obelisk at (-158, 0)
  if (Math.abs(x) < 15 && z < -152 && z > -176) {
    z = -144;
  }
  if (Math.abs(z) < 6 && x < -150 && x > -166) {
    x = -144;
  }

  return {
    x: Math.round(x * 100) / 100,
    z: Math.round(z * 100) / 100,
  };
}

export const POLICE_STATION_SPAWN: Readonly<TownVec3> = { x: 0, y: 0, z: -140 };

export const TOWN_MAIN_AVENUE_SPAWNS: readonly TownVec3[] = [
  { x: -48, y: 0, z: 48 },
  { x: 22, y: 0, z: 0 },
  { x: 48, y: 0, z: 48 },
  { x: -48, y: 0, z: -48 },
  { x: 48, y: 0, z: -48 },
  { x: 0, y: 0, z: -48 },
  { x: -96, y: 0, z: 0 },
  { x: 96, y: 0, z: 0 },
  { x: -144, y: 0, z: -48 },
  { x: 144, y: 0, z: 48 },
];

export const TOWN_BLOCK_SPANS: readonly [number, number][] = [
  [-210, -151],
  [-137, -103],
  [-89, -55],
  [-41, -7],
  [7, 41],
  [55, 89],
  [103, 137],
  [151, 210],
];

export function normalizeTownAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function forwardFromYaw2D(yaw: number): { x: number; z: number } {
  return { x: -Math.sin(yaw), z: -Math.cos(yaw) };
}

function shophouseCollider(x0: number, x1: number, z0: number, z1: number): TownAABB | null {
  const w = x1 - x0;
  const d = z1 - z0;
  if (w < 4 || d < 4) return null;
  const cx = (x0 + x1) * 0.5;
  const cz = (z0 + z1) * 0.5;
  const bw = w - 2.2;
  const bd = d - 2.2;
  const bh = 7.5 + ((Math.abs(Math.round(cx + cz)) * 7) % 6);
  return {
    minX: cx - bw * 0.5,
    maxX: cx + bw * 0.5,
    minZ: cz - bd * 0.5,
    maxZ: cz + bd * 0.5,
    height: bh,
    kind: 'building',
  };
}

/**
 * Generates the exact static AABB colliders matching TownWorld.buildCityBlocks()
 * + TownWorld.buildSpecialDistricts().
 */
export function generateTownColliders(): TownAABB[] {
  const colliders: TownAABB[] = [];
  const pushCluster = (x0: number, x1: number, z0: number, z1: number) => {
    const box = shophouseCollider(x0, x1, z0, z1);
    if (box) colliders.push(box);
  };

  for (let ix = 0; ix < TOWN_BLOCK_SPANS.length; ix++) {
    for (let iz = 0; iz < TOWN_BLOCK_SPANS.length; iz++) {
      const [x0, x1] = TOWN_BLOCK_SPANS[ix];
      const [z0, z1] = TOWN_BLOCK_SPANS[iz];
      const cx = (x0 + x1) * 0.5;
      const cz = (z0 + z1) * 0.5;

      // Central roundabout plaza
      if (Math.hypot(cx, cz) < 36) {
        const outerX = cx > 0 ? 31 : -31;
        const outerZ = cz > 0 ? 31 : -31;
        pushCluster(outerX - 9, outerX + 9, outerZ - 9, outerZ + 9);
        continue;
      }

      // Carve out Open Drift Field (96, 96)
      if (ix >= 5 && ix <= 6 && iz >= 5 && iz <= 6) continue;
      // Carve out Banyan Park at (120, -72)
      if (ix === 6 && iz === 2) continue;
      // Carve out Police Station HQ compound slot
      if ((ix === 3 || ix === 4) && iz === 0) continue;

      const isInnerOrMid = ix >= 1 && ix <= 6 && iz >= 1 && iz <= 6;
      if (isInnerOrMid && (ix + iz) % 2 === 0) {
        const alleyWidth = 5.2;
        const splitAlongX = ix % 2 === 1;
        if (splitAlongX) {
          const alleyZ = cz;
          pushCluster(x0, x1, z0, alleyZ - alleyWidth * 0.5);
          pushCluster(x0, x1, alleyZ + alleyWidth * 0.5, z1);
        } else {
          const alleyX = cx;
          pushCluster(x0, alleyX - alleyWidth * 0.5, z0, z1);
          pushCluster(alleyX + alleyWidth * 0.5, x1, z0, z1);
        }
      } else {
        pushCluster(x0, x1, z0, z1);
      }
    }
  }

  // Special Districts static colliders:
  // 1. Police Station HQ at (0, -165)
  colliders.push({ minX: -14, maxX: 14, minZ: -173, maxZ: -157, height: 10, kind: 'building' });
  // 2. Grand Tea Shop Pavilion at (-108, -38)
  colliders.push({ minX: -112, maxX: -104, minZ: -43, maxZ: -33, height: 4, kind: 'building' });
  // 3. Repair Shop Garage booth at (-108, 84)
  colliders.push({ minX: -111.5, maxX: -104.5, minZ: 78.5, maxZ: 89.5, height: 4.5, kind: 'building' });
  // 4. Heritage Obelisk Monument at (-158, 0)
  colliders.push({ minX: -162.5, maxX: -153.5, minZ: -4.5, maxZ: 4.5, height: 13, kind: 'building' });

  return colliders;
}

export function generateTownRoadNodes(): TownRoadNode[] {
  const nodes: TownRoadNode[] = [];
  const indexMap = new Map<string, number>();

  const addNode = (x: number, z: number): number => {
    const key = `${x},${z}`;
    const existing = indexMap.get(key);
    if (existing !== undefined) return existing;
    const id = nodes.length;
    nodes.push({ id, x, z, neighbors: [] });
    indexMap.set(key, id);
    return id;
  };

  const connect = (a: number, b: number): void => {
    if (!nodes[a].neighbors.includes(b)) nodes[a].neighbors.push(b);
    if (!nodes[b].neighbors.includes(a)) nodes[b].neighbors.push(a);
  };

  for (const x of AVENUE_COORDS) {
    for (const z of AVENUE_COORDS) {
      if (x === 0 && z === 0) continue;
      addNode(x, z);
    }
  }

  const rN = addNode(0, -22);
  const rE = addNode(22, 0);
  const rS = addNode(0, 22);
  const rW = addNode(-22, 0);
  const rNE = addNode(16, -16);
  const rSE = addNode(16, 16);
  const rSW = addNode(-16, 16);
  const rNW = addNode(-16, -16);

  connect(rN, rNE);
  connect(rNE, rE);
  connect(rE, rSE);
  connect(rSE, rS);
  connect(rS, rSW);
  connect(rSW, rW);
  connect(rW, rNW);
  connect(rNW, rN);

  for (let i = 0; i < AVENUE_COORDS.length; i++) {
    for (let j = 0; j < AVENUE_COORDS.length; j++) {
      const x = AVENUE_COORDS[i];
      const z = AVENUE_COORDS[j];
      if (x === 0 && z === 0) continue;
      const id = indexMap.get(`${x},${z}`)!;

      if (i + 1 < AVENUE_COORDS.length) {
        const nx = AVENUE_COORDS[i + 1];
        if (!(nx === 0 && z === 0)) {
          connect(id, indexMap.get(`${nx},${z}`)!);
        }
      }
      if (j + 1 < AVENUE_COORDS.length) {
        const nz = AVENUE_COORDS[j + 1];
        if (!(x === 0 && nz === 0)) {
          connect(id, indexMap.get(`${x},${nz}`)!);
        }
      }
    }
  }

  connect(indexMap.get('0,-48')!, rN);
  connect(indexMap.get('48,0')!, rE);
  connect(indexMap.get('0,48')!, rS);
  connect(indexMap.get('-48,0')!, rW);

  return nodes;
}

export function flyoverSurfaceAtZ(z: number): number {
  const az = Math.abs(z);
  if (az <= 16) return 4.6;
  if (az <= 44) return 4.6 * ((44 - az) / 28);
  return 0;
}

export function getTownSurfaceHeight(x: number, z: number, currentY: number): number {
  if (x >= -52.6 && x <= -43.4 && Math.abs(z) <= 44) {
    const bridgeY = flyoverSurfaceAtZ(z);
    if (currentY >= bridgeY - 1.35) {
      return bridgeY;
    }
  }
  return 0;
}

export function enforceTownFlyoverGuardrails(
  pos: TownVec3,
  vel: TownVec3,
  radius: number,
): void {
  if (pos.x >= -53.5 && pos.x <= -42.5 && Math.abs(pos.z) <= 43) {
    const bridgeY = flyoverSurfaceAtZ(pos.z);
    if (pos.y > 0.7 && pos.y < bridgeY + 1.0 && Math.abs(pos.y - bridgeY) < 1.5) {
      const minX = -52.2 + radius;
      const maxX = -43.8 - radius;
      if (pos.x < minX) {
        pos.x = minX;
        if (vel.x < 0) vel.x *= -0.2;
      } else if (pos.x > maxX) {
        pos.x = maxX;
        if (vel.x > 0) vel.x *= -0.2;
      }
    }
  }
}

export function resolveTownCircleCollision(
  colliders: readonly TownBox2D[],
  pos: TownVec3,
  vel: TownVec3,
  radius: number,
  extraColliders?: readonly TownBox2D[],
): TownCollisionResult {
  let collided = false;
  let maxImpact = 0;
  let outNX = 0;
  let outNZ = 0;

  const limit = TOWN_WORLD_HALF_SIZE - radius;
  if (pos.x < -limit) {
    pos.x = -limit;
    if (vel.x < 0) {
      maxImpact = Math.max(maxImpact, -vel.x);
      vel.x *= -0.25;
    }
    collided = true;
    outNX = 1;
  } else if (pos.x > limit) {
    pos.x = limit;
    if (vel.x > 0) {
      maxImpact = Math.max(maxImpact, vel.x);
      vel.x *= -0.25;
    }
    collided = true;
    outNX = -1;
  }
  if (pos.z < -limit) {
    pos.z = -limit;
    if (vel.z < 0) {
      maxImpact = Math.max(maxImpact, -vel.z);
      vel.z *= -0.25;
    }
    collided = true;
    outNZ = 1;
  } else if (pos.z > limit) {
    pos.z = limit;
    if (vel.z > 0) {
      maxImpact = Math.max(maxImpact, vel.z);
      vel.z *= -0.25;
    }
    collided = true;
    outNZ = -1;
  }

  const pagMinDist = PAGODA_COLLISION_RADIUS + radius;
  const pdSq = pos.x * pos.x + pos.z * pos.z;
  if (pdSq < pagMinDist * pagMinDist && pdSq > 1e-6) {
    const dist = Math.sqrt(pdSq);
    const nx = pos.x / dist;
    const nz = pos.z / dist;
    pos.x = nx * pagMinDist;
    pos.z = nz * pagMinDist;
    const vn = vel.x * nx + vel.z * nz;
    if (vn < 0) {
      maxImpact = Math.max(maxImpact, -vn);
      vel.x -= nx * vn * 1.15;
      vel.z -= nz * vn * 1.15;
    }
    collided = true;
    outNX = nx;
    outNZ = nz;
  }

  const resolveBox = (box: TownBox2D) => {
    const closestX = Math.max(box.minX, Math.min(pos.x, box.maxX));
    const closestZ = Math.max(box.minZ, Math.min(pos.z, box.maxZ));
    const dx = pos.x - closestX;
    const dz = pos.z - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq < radius * radius) {
      let nx = 0;
      let nz = 0;
      let overlap = 0;

      if (distSq > 1e-6) {
        const dist = Math.sqrt(distSq);
        nx = dx / dist;
        nz = dz / dist;
        overlap = radius - dist;
      } else {
        const dl = Math.abs(pos.x - box.minX);
        const dr = Math.abs(box.maxX - pos.x);
        const dt = Math.abs(pos.z - box.minZ);
        const db = Math.abs(box.maxZ - pos.z);
        const m = Math.min(dl, dr, dt, db);
        if (m === dl) {
          nx = -1;
          overlap = dl + radius;
        } else if (m === dr) {
          nx = 1;
          overlap = dr + radius;
        } else if (m === dt) {
          nz = -1;
          overlap = dt + radius;
        } else {
          nz = 1;
          overlap = db + radius;
        }
      }

      pos.x += nx * overlap;
      pos.z += nz * overlap;

      const vn = vel.x * nx + vel.z * nz;
      if (vn < 0) {
        maxImpact = Math.max(maxImpact, -vn);
        vel.x -= nx * vn * 1.12;
        vel.z -= nz * vn * 1.12;
      }
      collided = true;
      outNX = nx;
      outNZ = nz;
    }
  };

  for (const box of colliders) {
    resolveBox(box);
  }
  if (extraColliders) {
    for (const box of extraColliders) {
      resolveBox(box);
    }
  }

  return { collided, impactSpeed: maxImpact, normalX: outNX, normalZ: outNZ };
}

export function hasTownLineOfSight(
  colliders: readonly TownBox2D[],
  ax: number,
  az: number,
  bx: number,
  bz: number,
  pad = 0.8,
  extraColliders?: readonly TownBox2D[],
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-4) return true;

  const tPag = Math.max(0, Math.min(1, (-ax * dx - az * dz) / lenSq));
  const px = ax + dx * tPag;
  const pz = az + dz * tPag;
  if (px * px + pz * pz < (PAGODA_COLLISION_RADIUS + pad) ** 2) {
    return false;
  }

  const blocksSegment = (b: TownBox2D): boolean => {
    const minX = b.minX - pad;
    const maxX = b.maxX + pad;
    const minZ = b.minZ - pad;
    const maxZ = b.maxZ + pad;

    let tMin = 0;
    let tMax = 1;

    if (Math.abs(dx) < 1e-6) {
      if (ax < minX || ax > maxX) return false;
    } else {
      const inv = 1 / dx;
      let t1 = (minX - ax) * inv;
      let t2 = (maxX - ax) * inv;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return false;
    }

    if (Math.abs(dz) < 1e-6) {
      if (az < minZ || az > maxZ) return false;
    } else {
      const inv = 1 / dz;
      let t1 = (minZ - az) * inv;
      let t2 = (maxZ - az) * inv;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return false;
    }

    return true;
  };

  for (const b of colliders) {
    if (blocksSegment(b)) return false;
  }
  if (extraColliders) {
    for (const b of extraColliders) {
      if (blocksSegment(b)) return false;
    }
  }
  return true;
}

export function findNearestTownRoadNode(
  roadNodes: readonly TownRoadNode[],
  x: number,
  z: number,
): TownRoadNode {
  let best = roadNodes[0];
  let bestDist = Infinity;
  for (const node of roadNodes) {
    const d = (node.x - x) ** 2 + (node.z - z) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = node;
    }
  }
  return best;
}

export function getNextTownRoadWaypoint(
  roadNodes: readonly TownRoadNode[],
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
): TownRoadNode {
  const start = findNearestTownRoadNode(roadNodes, fromX, fromZ);
  const goal = findNearestTownRoadNode(roadNodes, toX, toZ);
  if (start.id === goal.id) return goal;

  const visited = new Set<number>([start.id]);
  const parent = new Map<number, number>();
  const queue: number[] = [start.id];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr === goal.id) break;
    for (const next of roadNodes[curr].neighbors) {
      if (!visited.has(next)) {
        visited.add(next);
        parent.set(next, curr);
        queue.push(next);
      }
    }
  }

  if (!parent.has(goal.id)) return start;
  let step = goal.id;
  while (parent.get(step) !== undefined && parent.get(step) !== start.id) {
    step = parent.get(step)!;
  }

  const nextNode = roadNodes[step];
  const dxToStart = start.x - fromX;
  const dzToStart = start.z - fromZ;
  const distStartSq = dxToStart * dxToStart + dzToStart * dzToStart;
  if (distStartSq < 100) return nextNode;

  const segX = nextNode.x - start.x;
  const segZ = nextNode.z - start.z;
  const segLen = Math.hypot(segX, segZ);
  if (segLen > 1e-4) {
    const dirX = segX / segLen;
    const dirZ = segZ / segLen;
    const relX = fromX - start.x;
    const relZ = fromZ - start.z;
    const along = relX * dirX + relZ * dirZ;
    const perp = Math.abs(relX * dirZ - relZ * dirX);
    if (along > 0 && along < segLen && perp <= 10) {
      return nextNode;
    }
  }

  return start;
}
