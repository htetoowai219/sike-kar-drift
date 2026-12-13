import * as THREE from 'three';

export interface PoliceCarMeshParts {
  mesh: THREE.Group;
  wheels: THREE.Mesh[];
  redBeacon: THREE.Mesh;
  blueBeacon: THREE.Mesh;
}

export function createPoliceCarMesh(): PoliceCarMeshParts {
  const group = new THREE.Group();

  const navyMat = new THREE.MeshStandardMaterial({ color: 0x162947, roughness: 0.4, metalness: 0.3 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.45 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x1f2d3d, roughness: 0.15, metalness: 0.5 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1d, roughness: 0.85 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd0d6de, roughness: 0.25, metalness: 0.85 });

  const lower = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.72, 4.25), navyMat);
  lower.position.y = 0.62;
  lower.castShadow = true;
  lower.receiveShadow = true;
  group.add(lower);

  const doors = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.56, 1.85), whiteMat);
  doors.position.set(0, 0.64, 0.05);
  group.add(doors);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.64, 2.05), whiteMat);
  cabin.position.set(0, 1.26, 0.2);
  cabin.castShadow = true;
  group.add(cabin);

  const glass = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.48, 1.82), glassMat);
  glass.position.set(0, 1.26, 0.2);
  group.add(glass);

  const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.36, 0.2), chromeMat);
  bumper.position.set(0, 0.5, -2.18);
  group.add(bumper);

  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff4c2 });
  const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.08), headMat);
  hlL.position.set(-0.68, 0.68, -2.12);
  const hlR = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.08), headMat);
  hlR.position.set(0.68, 0.68, -2.12);
  group.add(hlL, hlR);

  const barBase = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.1, 0.28), chromeMat);
  barBase.position.set(0, 1.63, 0.15);
  group.add(barBase);

  const redBeacon = new THREE.Mesh(
    new THREE.BoxGeometry(0.45, 0.16, 0.26),
    new THREE.MeshStandardMaterial({
      color: 0xff2b3a,
      emissive: 0xff2b3a,
      emissiveIntensity: 2.0,
    }),
  );
  redBeacon.position.set(-0.3, 1.68, 0.15);
  group.add(redBeacon);

  const blueBeacon = new THREE.Mesh(
    new THREE.BoxGeometry(0.45, 0.16, 0.26),
    new THREE.MeshStandardMaterial({
      color: 0x2b7fff,
      emissive: 0x2b7fff,
      emissiveIntensity: 0.2,
    }),
  );
  blueBeacon.position.set(0.3, 1.68, 0.15);
  group.add(blueBeacon);

  const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.24, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelCoords: [number, number][] = [
    [-0.98, -1.28],
    [0.98, -1.28],
    [-0.98, 1.28],
    [0.98, 1.28],
  ];
  const wheels: THREE.Mesh[] = [];
  for (const [wx, wz] of wheelCoords) {
    const w = new THREE.Mesh(wheelGeo, tireMat);
    w.position.set(wx, 0.36, wz);
    w.castShadow = true;
    group.add(w);
    wheels.push(w);
  }

  return { mesh: group, wheels, redBeacon, blueBeacon };
}

export function disposePoliceCarMesh(group: THREE.Group): void {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      geos.add(obj.geometry);
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) mats.add(m);
      } else {
        mats.add(obj.material);
      }
    }
  });
  for (const g of geos) g.dispose();
  for (const m of mats) m.dispose();
}
