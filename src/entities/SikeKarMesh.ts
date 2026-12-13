import * as THREE from 'three';
import { createPoliceCarMesh } from './PoliceCarMesh';

function createLongyiTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1b4d3e';
  ctx.fillRect(0, 0, 128, 128);

  // Classic Burmese checkered paso / longyi weave
  ctx.fillStyle = '#2e7d5b';
  for (let i = 0; i < 128; i += 16) {
    ctx.fillRect(i, 0, 6, 128);
    ctx.fillRect(0, i, 128, 6);
  }
  ctx.fillStyle = '#d4a23a';
  for (let i = 8; i < 128; i += 32) {
    ctx.fillRect(i, 0, 2, 128);
    ctx.fillRect(0, i, 128, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLicensePlateTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f2e8cf';
  ctx.fillRect(0, 0, 128, 64);
  ctx.strokeStyle = '#1a1a1a';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 120, 56);
  ctx.fillStyle = '#b32821';
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SK-047', 64, 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildTubeBetween(
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
  mat: THREE.Material,
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(radius, radius, len, 10);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function buildSpokedWheel(
  radius: number,
  tireTube: number,
  tireMat: THREE.Material,
  chromeMat: THREE.Material,
): THREE.Group {
  const wheel = new THREE.Group();

  // Tire (lies in YZ plane, spins around X axis)
  const tireGeo = new THREE.TorusGeometry(radius - tireTube, tireTube, 12, 28);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.rotation.y = Math.PI / 2;
  tire.castShadow = true;
  wheel.add(tire);

  // Inner metallic rim
  const rimGeo = new THREE.TorusGeometry(radius - tireTube * 1.9, tireTube * 0.45, 8, 28);
  const rim = new THREE.Mesh(rimGeo, chromeMat);
  rim.rotation.y = Math.PI / 2;
  wheel.add(rim);

  // Hub
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.09, 10), chromeMat);
  hub.rotation.z = Math.PI / 2;
  wheel.add(hub);

  // 16 Radial wire spokes
  const spokeCount = 16;
  const spokeLen = (radius - tireTube * 2) * 2;
  const spokeGeo = new THREE.CylinderGeometry(0.006, 0.006, spokeLen, 4);
  for (let i = 0; i < spokeCount / 2; i++) {
    const spoke = new THREE.Mesh(spokeGeo, chromeMat);
    spoke.rotation.x = (i / (spokeCount / 2)) * Math.PI;
    wheel.add(spoke);
  }

  return wheel;
}

export class SikeKarMesh {
  readonly root = new THREE.Group();
  readonly tiltPivot = new THREE.Group();

  private frontForkPivot = new THREE.Group();
  private frontWheel: THREE.Group;
  private isInvisible = false;
  private isRespawning = false;
  private isSpawnProtected = false;
  private isPoliceDisguised = false;
  private isTollPassActive = false;
  private pulseClock = 0;
  private appliedOpacityFactor = 1;
  private disguiseGroup: THREE.Group;
  private disguiseWheels: THREE.Mesh[];
  private disguiseRedBeacon: THREE.Mesh;
  private disguiseBlueBeacon: THREE.Mesh;
  private tollPassRing: THREE.Mesh;
  private rearWheel: THREE.Group;
  private sideWheel: THREE.Group;
  private crankGroup = new THREE.Group();
  private pedalLeftPivot = new THREE.Group();
  private pedalRightPivot = new THREE.Group();

  private driverUpperBody = new THREE.Group();
  private driverLeftLeg = new THREE.Group();
  private driverRightLeg = new THREE.Group();
  private passengerRoot = new THREE.Group();
  private passengerUpperBody = new THREE.Group();
  private bellDome!: THREE.Mesh;
  private frameMat: THREE.MeshStandardMaterial;
  private sidecarMat: THREE.MeshStandardMaterial;

  private wheelAngle = 0;
  private crankAngle = 0;
  private bellRingTimer = 0;
  private currentScale = 1.0;
  private targetScale = 1.0;

  readonly wheelRadius = 0.42;

  constructor(accentHex = 0x1e6b4a) {
    this.root.add(this.tiltPivot);

    // Materials matching vibrant Burmese Sike-Kar palette + reference silhouette
    const frameGreenMat = new THREE.MeshStandardMaterial({
      color: 0x1e6b4a,
      roughness: 0.42,
      metalness: 0.45,
    });
    const sidecarRedMat = new THREE.MeshStandardMaterial({
      color: 0xc9352b,
      roughness: 0.48,
      metalness: 0.2,
    });
    this.frameMat = frameGreenMat;
    this.sidecarMat = sidecarRedMat;
    this.setAccentColor(accentHex);
    const cushionCreamMat = new THREE.MeshStandardMaterial({
      color: 0xe6c78b,
      roughness: 0.72,
      metalness: 0.05,
    });
    const cushionTrimMat = new THREE.MeshStandardMaterial({
      color: 0x70261e,
      roughness: 0.65,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xd4d8de,
      roughness: 0.24,
      metalness: 0.85,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xf0b840,
      roughness: 0.25,
      metalness: 0.88,
    });
    const tireMat = new THREE.MeshStandardMaterial({
      color: 0x1f1f22,
      roughness: 0.85,
    });
    const woodMat = new THREE.MeshStandardMaterial({
      color: 0x8f5d32,
      roughness: 0.75,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xc68b59,
      roughness: 0.68,
    });
    const driverShirtMat = new THREE.MeshStandardMaterial({
      color: 0xf4efe6,
      roughness: 0.75,
    });
    const longyiMat = new THREE.MeshStandardMaterial({
      map: createLongyiTexture(),
      roughness: 0.8,
    });
    const passengerShirtMat = new THREE.MeshStandardMaterial({
      color: 0x3b6ea5,
      roughness: 0.72,
    });
    const passengerLongyiMat = new THREE.MeshStandardMaterial({
      color: 0x7c2d48,
      roughness: 0.78,
    });

    const bikeX = -0.46;
    const r = this.wheelRadius;

    // 1. Rear & Outer Sidecar Wheels
    this.rearWheel = buildSpokedWheel(r, 0.036, tireMat, chromeMat);
    this.rearWheel.position.set(bikeX, r, 0.84);
    this.tiltPivot.add(this.rearWheel);

    this.sideWheel = buildSpokedWheel(r, 0.038, tireMat, chromeMat);
    this.sideWheel.position.set(0.98, r, 0.16);
    this.tiltPivot.add(this.sideWheel);

    // 2. Steerable Front Fork Assembly at (-0.46, 0, -0.94)
    this.frontForkPivot.position.set(bikeX, 0, -0.94);
    this.tiltPivot.add(this.frontForkPivot);

    this.frontWheel = buildSpokedWheel(r, 0.036, tireMat, chromeMat);
    this.frontWheel.position.set(0, r, 0);
    this.frontForkPivot.add(this.frontWheel);

    // Front Fork blades & steer tube
    const forkTop = new THREE.Vector3(0, 0.96, 0.11);
    const axleL = new THREE.Vector3(-0.06, r, 0);
    const axleR = new THREE.Vector3(0.06, r, 0);
    const forkCrown = new THREE.Vector3(0, 0.65, 0.04);
    this.frontForkPivot.add(buildTubeBetween(axleL, forkCrown, 0.018, frameGreenMat));
    this.frontForkPivot.add(buildTubeBetween(axleR, forkCrown, 0.018, frameGreenMat));
    this.frontForkPivot.add(buildTubeBetween(forkCrown, forkTop, 0.022, frameGreenMat));

    // Curved front fender
    const fenderGeo = new THREE.TorusGeometry(r + 0.04, 0.026, 8, 18, Math.PI * 0.75);
    const frontFender = new THREE.Mesh(fenderGeo, frameGreenMat);
    frontFender.rotation.y = Math.PI / 2;
    frontFender.rotation.z = Math.PI * 0.18;
    frontFender.position.set(0, r, 0);
    this.frontForkPivot.add(frontFender);

    // Rectangular Front License Plate (from reference)
    const plate = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.11, 0.018),
      new THREE.MeshStandardMaterial({ map: createLicensePlateTexture(), roughness: 0.4 }),
    );
    plate.position.set(0, 0.76, -0.11);
    plate.castShadow = true;
    this.frontForkPivot.add(plate);

    // Vintage Headlamp (from reference)
    const lampBody = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.05, 0.11, 14), chromeMat);
    lampBody.rotation.x = Math.PI / 2;
    lampBody.position.set(0, 0.96, -0.06);
    this.frontForkPivot.add(lampBody);

    const lampLens = new THREE.Mesh(
      new THREE.CircleGeometry(0.06, 14),
      new THREE.MeshStandardMaterial({
        color: 0xfff3c4,
        emissive: 0xffd770,
        emissiveIntensity: 1.4,
      }),
    );
    lampLens.rotation.y = Math.PI;
    lampLens.position.set(0, 0.96, -0.116);
    this.frontForkPivot.add(lampLens);

    // Swept-back Handlebars
    const stemTop = new THREE.Vector3(0, 1.07, 0.08);
    this.frontForkPivot.add(buildTubeBetween(forkTop, stemTop, 0.018, chromeMat));
    const barL = new THREE.Vector3(-0.28, 1.08, 0.18);
    const barR = new THREE.Vector3(0.28, 1.08, 0.18);
    const midL = new THREE.Vector3(-0.14, 1.11, 0.05);
    const midR = new THREE.Vector3(0.14, 1.11, 0.05);
    this.frontForkPivot.add(buildTubeBetween(stemTop, midL, 0.015, chromeMat));
    this.frontForkPivot.add(buildTubeBetween(stemTop, midR, 0.015, chromeMat));
    this.frontForkPivot.add(buildTubeBetween(midL, barL, 0.015, chromeMat));
    this.frontForkPivot.add(buildTubeBetween(midR, barR, 0.015, chromeMat));

    // Grips
    const gripGeo = new THREE.CylinderGeometry(0.021, 0.021, 0.12, 8);
    const gripL = new THREE.Mesh(gripGeo, tireMat);
    gripL.position.copy(barL);
    gripL.rotation.x = Math.PI / 2.2;
    gripL.rotation.z = -0.35;
    this.frontForkPivot.add(gripL);

    const gripR = new THREE.Mesh(gripGeo, tireMat);
    gripR.position.copy(barR);
    gripR.rotation.x = Math.PI / 2.2;
    gripR.rotation.z = 0.35;
    this.frontForkPivot.add(gripR);

    // Brass Sike-Kar Bell on right handlebar
    this.bellDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.036, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
      brassMat,
    );
    this.bellDome.position.set(0.16, 1.14, 0.07);
    this.frontForkPivot.add(this.bellDome);

    // 3. Bicycle Diamond Frame + Head Tube Gusset Block
    const pHeadTop = new THREE.Vector3(bikeX, 0.94, -0.78);
    const pHeadBot = new THREE.Vector3(bikeX, 0.68, -0.82);
    const pSeatTop = new THREE.Vector3(bikeX, 0.88, 0.18);
    const pBB = new THREE.Vector3(bikeX, 0.33, 0.06);
    const pRearAxleL = new THREE.Vector3(bikeX - 0.05, r, 0.84);
    const pRearAxleR = new THREE.Vector3(bikeX + 0.05, r, 0.84);

    this.tiltPivot.add(buildTubeBetween(pHeadBot, pHeadTop, 0.025, frameGreenMat));
    this.tiltPivot.add(buildTubeBetween(pHeadTop, pSeatTop, 0.022, frameGreenMat));
    this.tiltPivot.add(buildTubeBetween(pHeadBot, pBB, 0.024, frameGreenMat));
    this.tiltPivot.add(buildTubeBetween(pBB, pSeatTop, 0.022, frameGreenMat));
    this.tiltPivot.add(buildTubeBetween(pBB, pRearAxleL, 0.016, frameGreenMat));
    this.tiltPivot.add(buildTubeBetween(pBB, pRearAxleR, 0.016, frameGreenMat));
    this.tiltPivot.add(buildTubeBetween(pSeatTop, pRearAxleL, 0.015, frameGreenMat));
    this.tiltPivot.add(buildTubeBetween(pSeatTop, pRearAxleR, 0.015, frameGreenMat));

    // Vertical rectangular head-tube mounting gusset block (distinctive reference feature)
    const gusset = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.34, 0.14), frameGreenMat);
    gusset.position.set(bikeX + 0.06, 0.78, -0.72);
    gusset.castShadow = true;
    this.tiltPivot.add(gusset);

    // Rear fender & Rear Luggage Rack (from reference)
    const rearFender = new THREE.Mesh(fenderGeo, frameGreenMat);
    rearFender.rotation.y = Math.PI / 2;
    rearFender.rotation.z = Math.PI * 0.25;
    rearFender.position.set(bikeX, r, 0.84);
    this.tiltPivot.add(rearFender);

    const rack = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.025, 0.42), frameGreenMat);
    rack.position.set(bikeX, 0.91, 0.8);
    rack.castShadow = true;
    this.tiltPivot.add(rack);
    this.tiltPivot.add(
      buildTubeBetween(
        new THREE.Vector3(bikeX - 0.1, 0.9, 0.94),
        pRearAxleL,
        0.012,
        frameGreenMat,
      ),
    );
    this.tiltPivot.add(
      buildTubeBetween(
        new THREE.Vector3(bikeX + 0.1, 0.9, 0.94),
        pRearAxleR,
        0.012,
        frameGreenMat,
      ),
    );

    // Saddle
    const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 0.24), cushionTrimMat);
    saddle.position.set(bikeX, 0.98, 0.2);
    saddle.castShadow = true;
    this.tiltPivot.add(saddle);
    this.tiltPivot.add(
      buildTubeBetween(pSeatTop, new THREE.Vector3(bikeX, 0.96, 0.2), 0.016, chromeMat),
    );

    // Chainring & Cranks
    this.crankGroup.position.copy(pBB);
    this.tiltPivot.add(this.crankGroup);

    const chainring = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.014, 16), chromeMat);
    chainring.rotation.z = Math.PI / 2;
    chainring.position.x = 0.04;
    this.crankGroup.add(chainring);

    const crankArmGeo = new THREE.BoxGeometry(0.02, 0.17, 0.025);
    const armL = new THREE.Mesh(crankArmGeo, chromeMat);
    armL.position.set(-0.06, -0.075, 0);
    this.crankGroup.add(armL);

    const armR = new THREE.Mesh(crankArmGeo, chromeMat);
    armR.position.set(0.06, 0.075, 0);
    this.crankGroup.add(armR);

    this.pedalLeftPivot.position.set(-0.1, -0.15, 0);
    this.pedalLeftPivot.add(new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.024, 0.06), tireMat));
    this.crankGroup.add(this.pedalLeftPivot);

    this.pedalRightPivot.position.set(0.1, 0.15, 0);
    this.pedalRightPivot.add(new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.024, 0.06), tireMat));
    this.crankGroup.add(this.pedalRightPivot);

    // 4. Sidecar Passenger Box (Right side, x = +0.36, facing -Z)
    const seatCenterX = 0.36;
    const seatBase = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.24, 0.68), sidecarRedMat);
    seatBase.position.set(seatCenterX, 0.48, 0.12);
    seatBase.castShadow = true;
    seatBase.receiveShadow = true;
    this.tiltPivot.add(seatBase);

    // Cushioned seat pad
    const seatCushion = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.1, 0.56), cushionCreamMat);
    seatCushion.position.set(seatCenterX, 0.64, 0.12);
    seatCushion.castShadow = true;
    this.tiltPivot.add(seatCushion);

    // Tall padded backrest
    const backRest = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.44, 0.12), cushionCreamMat);
    backRest.position.set(seatCenterX, 0.85, 0.4);
    backRest.rotation.x = -0.12;
    backRest.castShadow = true;
    this.tiltPivot.add(backRest);

    const backPanel = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.46, 0.06), sidecarRedMat);
    backPanel.position.set(seatCenterX, 0.85, 0.45);
    backPanel.rotation.x = -0.12;
    backPanel.castShadow = true;
    this.tiltPivot.add(backPanel);

    // Sidecar curved side panels / armrests
    const armSideGeo = new THREE.BoxGeometry(0.07, 0.26, 0.68);
    const sideWallL = new THREE.Mesh(armSideGeo, sidecarRedMat);
    sideWallL.position.set(seatCenterX - 0.36, 0.72, 0.11);
    sideWallL.castShadow = true;
    this.tiltPivot.add(sideWallL);

    const sideWallR = new THREE.Mesh(armSideGeo, sidecarRedMat);
    sideWallR.position.set(seatCenterX + 0.36, 0.72, 0.11);
    sideWallR.castShadow = true;
    this.tiltPivot.add(sideWallR);

    // Gold decorative stripe along sidecar exterior
    const goldTrim = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.05, 0.66), brassMat);
    goldTrim.position.set(seatCenterX + 0.395, 0.52, 0.12);
    this.tiltPivot.add(goldTrim);

    // Suspended Front Footrest Platform + Twin Diagonal Struts (exact reference silhouette!)
    const footrest = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.04, 0.22), woodMat);
    footrest.position.set(seatCenterX, 0.22, -0.78);
    footrest.castShadow = true;
    this.tiltPivot.add(footrest);

    const strutTopL = new THREE.Vector3(seatCenterX - 0.34, 0.62, -0.2);
    const strutTopR = new THREE.Vector3(seatCenterX + 0.34, 0.62, -0.2);
    const strutBotL = new THREE.Vector3(seatCenterX - 0.36, 0.22, -0.82);
    const strutBotR = new THREE.Vector3(seatCenterX + 0.36, 0.22, -0.82);
    this.tiltPivot.add(buildTubeBetween(strutTopL, strutBotL, 0.015, chromeMat));
    this.tiltPivot.add(buildTubeBetween(strutTopR, strutBotR, 0.015, chromeMat));
    // Secondary parallel support rod per reference
    this.tiltPivot.add(
      buildTubeBetween(
        new THREE.Vector3(seatCenterX - 0.34, 0.54, -0.22),
        new THREE.Vector3(seatCenterX - 0.36, 0.22, -0.72),
        0.012,
        chromeMat,
      ),
    );
    this.tiltPivot.add(
      buildTubeBetween(
        new THREE.Vector3(seatCenterX + 0.34, 0.54, -0.22),
        new THREE.Vector3(seatCenterX + 0.36, 0.22, -0.72),
        0.012,
        chromeMat,
      ),
    );

    // Chassis cross-bars connecting Bicycle <-> Sidecar <-> Outer 3rd Wheel
    this.tiltPivot.add(
      buildTubeBetween(
        new THREE.Vector3(bikeX + 0.06, 0.66, -0.7),
        new THREE.Vector3(seatCenterX - 0.34, 0.54, -0.22),
        0.022,
        frameGreenMat,
      ),
    );
    this.tiltPivot.add(
      buildTubeBetween(
        new THREE.Vector3(bikeX + 0.04, 0.42, 0.16),
        new THREE.Vector3(0.98, r, 0.16),
        0.024,
        frameGreenMat,
      ),
    );
    this.tiltPivot.add(
      buildTubeBetween(
        new THREE.Vector3(bikeX + 0.04, 0.42, 0.8),
        new THREE.Vector3(seatCenterX + 0.35, 0.42, 0.42),
        0.02,
        frameGreenMat,
      ),
    );

    // Outer 3rd wheel fender & U-stay bracket
    const sideFender = new THREE.Mesh(fenderGeo, sidecarRedMat);
    sideFender.rotation.y = Math.PI / 2;
    sideFender.rotation.z = Math.PI * 0.22;
    sideFender.position.set(0.98, r, 0.16);
    this.tiltPivot.add(sideFender);

    this.tiltPivot.add(
      buildTubeBetween(
        new THREE.Vector3(1.06, r, 0.16),
        new THREE.Vector3(1.06, 0.86, 0.44),
        0.015,
        chromeMat,
      ),
    );
    this.tiltPivot.add(
      buildTubeBetween(
        new THREE.Vector3(1.06, 0.86, 0.44),
        new THREE.Vector3(seatCenterX + 0.36, 0.86, 0.44),
        0.015,
        chromeMat,
      ),
    );

    // 5. Animated Burmese Sike-Kar Sayar (Driver on left bicycle)
    const driverGroup = new THREE.Group();
    driverGroup.position.set(bikeX, 0.98, 0.2);
    this.tiltPivot.add(driverGroup);

    // Hips / Longyi base
    const driverHips = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.24, 10), longyiMat);
    driverHips.position.y = 0.06;
    driverHips.castShadow = true;
    driverGroup.add(driverHips);

    // Legs (animated with pedaling)
    const buildLeg = (xOff: number): THREE.Group => {
      const leg = new THREE.Group();
      leg.position.set(xOff, 0.02, 0);
      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.36, 8), longyiMat);
      thigh.position.set(0, -0.16, -0.07);
      thigh.rotation.x = 0.45;
      leg.add(thigh);
      const calf = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 0.34, 8), skinMat);
      calf.position.set(0, -0.44, -0.14);
      leg.add(calf);
      return leg;
    };
    this.driverLeftLeg = buildLeg(-0.09);
    this.driverRightLeg = buildLeg(0.09);
    driverGroup.add(this.driverLeftLeg, this.driverRightLeg);

    // Upper body leaning toward handlebars
    this.driverUpperBody.position.set(0, 0.16, 0);
    this.driverUpperBody.rotation.x = 0.26;
    driverGroup.add(this.driverUpperBody);

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.44, 10), driverShirtMat);
    torso.position.y = 0.2;
    torso.castShadow = true;
    this.driverUpperBody.add(torso);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), skinMat);
    head.position.y = 0.52;
    head.castShadow = true;
    this.driverUpperBody.add(head);

    // Traditional straw bamboo conical hat (Khamauk)
    const hat = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.13, 16),
      new THREE.MeshStandardMaterial({ color: 0xdec078, roughness: 0.85 }),
    );
    hat.position.y = 0.62;
    hat.castShadow = true;
    this.driverUpperBody.add(hat);

    // Arms reaching forward to handlebars
    this.driverUpperBody.add(
      buildTubeBetween(
        new THREE.Vector3(-0.14, 0.34, -0.02),
        new THREE.Vector3(-0.22, 0.02, -0.52),
        0.038,
        skinMat,
      ),
    );
    this.driverUpperBody.add(
      buildTubeBetween(
        new THREE.Vector3(0.14, 0.34, -0.02),
        new THREE.Vector3(0.22, 0.02, -0.52),
        0.038,
        skinMat,
      ),
    );

    // 6. Animated Passenger seated in the right-side Sidecar (visible only when carrying a fare)
    this.passengerRoot.position.set(seatCenterX, 0.68, 0.14);
    this.passengerRoot.visible = false;
    this.tiltPivot.add(this.passengerRoot);

    const pLap = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.34), passengerLongyiMat);
    pLap.position.set(0, 0.06, -0.14);
    pLap.castShadow = true;
    this.passengerRoot.add(pLap);

    // Passenger lower legs resting toward footrest
    const pCalves = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.36, 0.12), passengerLongyiMat);
    pCalves.position.set(0, -0.18, -0.44);
    pCalves.rotation.x = 0.65;
    this.passengerRoot.add(pCalves);

    this.passengerUpperBody.position.set(0, 0.12, 0.04);
    this.passengerRoot.add(this.passengerUpperBody);

    const pTorso = new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.13, 0.42, 10),
      passengerShirtMat,
    );
    pTorso.position.y = 0.2;
    pTorso.castShadow = true;
    this.passengerUpperBody.add(pTorso);

    const pHead = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), skinMat);
    pHead.position.y = 0.51;
    pHead.castShadow = true;
    this.passengerUpperBody.add(pHead);

    // Dark hair cap
    const pHair = new THREE.Mesh(
      new THREE.SphereGeometry(0.12, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
      tireMat,
    );
    pHair.position.y = 0.52;
    this.passengerUpperBody.add(pHair);

    // Passenger arms gripping armrests
    this.passengerUpperBody.add(
      buildTubeBetween(
        new THREE.Vector3(-0.15, 0.32, -0.02),
        new THREE.Vector3(-0.28, 0.06, -0.18),
        0.036,
        skinMat,
      ),
    );
    this.passengerUpperBody.add(
      buildTubeBetween(
        new THREE.Vector3(0.15, 0.32, -0.02),
        new THREE.Vector3(0.28, 0.06, -0.18),
        0.036,
        skinMat,
      ),
    );

    // 7. Toggleable Police Cruiser Disguise Mesh + Toll Pass VIP Ring
    const copParts = createPoliceCarMesh();
    this.disguiseGroup = copParts.mesh;
    this.disguiseWheels = copParts.wheels;
    this.disguiseRedBeacon = copParts.redBeacon;
    this.disguiseBlueBeacon = copParts.blueBeacon;
    this.disguiseGroup.visible = false;
    this.root.add(this.disguiseGroup);

    this.tollPassRing = new THREE.Mesh(
      new THREE.RingGeometry(1.38, 1.62, 28),
      new THREE.MeshBasicMaterial({
        color: 0x22c55e,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.tollPassRing.rotation.x = -Math.PI / 2;
    this.tollPassRing.position.y = 0.08;
    this.tollPassRing.visible = false;
    this.root.add(this.tollPassRing);
  }

  setAccentColor(hex: number): void {
    if (hex === 0x1e6b4a) {
      this.frameMat.color.setHex(0x1e6b4a);
      this.sidecarMat.color.setHex(0xc9352b);
    } else {
      this.sidecarMat.color.setHex(hex);
      this.frameMat.color.setHex(hex).multiplyScalar(0.75);
    }
  }

  triggerBellAnimation(): void {
    this.bellRingTimer = 0.35;
  }

  setHasPassenger(hasPassenger: boolean): void {
    this.passengerRoot.visible = hasPassenger;
  }

  setScaleTarget(scale: number): void {
    this.targetScale = Math.max(0.5, scale);
  }

  setPoliceDisguise(active: boolean): void {
    if (this.isPoliceDisguised === active) return;
    this.isPoliceDisguised = active;
    this.tiltPivot.visible = !active;
    this.disguiseGroup.visible = active;
  }

  setTollPassVisual(active: boolean): void {
    if (this.isTollPassActive === active) return;
    this.isTollPassActive = active;
    this.tollPassRing.visible = active;
  }

  setStealthVisual(invisible: boolean): void {
    this.isInvisible = invisible;
    this.refreshOpacityFactor();
  }

  setRespawnState(respawning: boolean, spawnProtected: boolean): void {
    if (this.isRespawning === respawning && this.isSpawnProtected === spawnProtected) return;
    this.isRespawning = respawning;
    this.isSpawnProtected = spawnProtected;
    this.refreshOpacityFactor();
  }

  private refreshOpacityFactor(): void {
    let target = 1;
    if (this.isInvisible) {
      target = 0.25;
    } else if (this.isRespawning) {
      target = 0.22;
    } else if (this.isSpawnProtected) {
      target = Math.sin(this.pulseClock * 16) >= 0 ? 0.92 : 0.4;
    }

    if (Math.abs(target - this.appliedOpacityFactor) < 0.02) return;
    this.appliedOpacityFactor = target;

    this.root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (mat.userData.__origTransparent === undefined) {
          mat.userData.__origTransparent = mat.transparent;
          mat.userData.__origOpacity = mat.opacity;
        }
        const origOpacity =
          typeof mat.userData.__origOpacity === 'number' ? mat.userData.__origOpacity : 1;
        const origTransparent = Boolean(mat.userData.__origTransparent);
        const wasTransparent = mat.transparent;
        if (target < 0.99) {
          mat.transparent = true;
          mat.opacity = origOpacity * target;
        } else {
          mat.transparent = origTransparent;
          mat.opacity = origOpacity;
        }
        if (wasTransparent !== mat.transparent) {
          mat.needsUpdate = true;
        }
      }
    });
  }

  updateVisuals(
    dt: number,
    forwardSpeed: number,
    steerVisual: number,
    rollAngle: number,
    pitchAngle: number,
    lateralG: number,
  ): void {
    this.pulseClock += dt;
    if (Math.abs(this.currentScale - this.targetScale) > 0.002) {
      this.currentScale = THREE.MathUtils.lerp(
        this.currentScale,
        this.targetScale,
        Math.min(1, dt * 10),
      );
      this.root.scale.setScalar(this.currentScale);
    } else if (this.currentScale !== this.targetScale) {
      this.currentScale = this.targetScale;
      this.root.scale.setScalar(this.currentScale);
    }
    if (this.isSpawnProtected && !this.isInvisible && !this.isRespawning) {
      this.refreshOpacityFactor();
    }
    // Roll & pitch applied only to child tiltPivot (never collision root)
    this.tiltPivot.rotation.z = this.isRespawning ? -0.36 : -rollAngle; // positive rollAngle = lean right (+X) -> negative Z rotation
    this.tiltPivot.rotation.x = this.isRespawning ? 0.08 : pitchAngle;

    // Spin all 3 spoked wheels according to ground speed
    const dAngle = (forwardSpeed / this.wheelRadius) * dt;
    this.wheelAngle -= dAngle;
    this.frontWheel.rotation.x = this.wheelAngle;
    this.rearWheel.rotation.x = this.wheelAngle;
    this.sideWheel.rotation.x = this.wheelAngle;

    // Steer front fork
    this.frontForkPivot.rotation.y = THREE.MathUtils.lerp(
      this.frontForkPivot.rotation.y,
      steerVisual * 0.45,
      Math.min(1, dt * 14),
    );

    // Pedal crank & driver legs
    this.crankAngle -= dAngle * 0.72;
    this.crankGroup.rotation.x = this.crankAngle;
    this.pedalLeftPivot.rotation.x = -this.crankAngle;
    this.pedalRightPivot.rotation.x = -this.crankAngle;

    this.driverLeftLeg.rotation.x = Math.sin(this.crankAngle) * 0.35;
    this.driverRightLeg.rotation.x = -Math.sin(this.crankAngle) * 0.35;

    // Driver leans with steering, passenger sways outward under lateral G-force
    this.driverUpperBody.rotation.z = THREE.MathUtils.lerp(
      this.driverUpperBody.rotation.z,
      steerVisual * 0.16,
      Math.min(1, dt * 8),
    );
    const passengerSway = THREE.MathUtils.clamp(-rollAngle * 1.15 - lateralG * 0.02, -0.32, 0.32);
    this.passengerUpperBody.rotation.z = THREE.MathUtils.lerp(
      this.passengerUpperBody.rotation.z,
      passengerSway,
      Math.min(1, dt * 7),
    );

    // Bell vibration
    if (this.bellRingTimer > 0) {
      this.bellRingTimer = Math.max(0, this.bellRingTimer - dt);
      this.bellDome.position.y = 1.14 + Math.sin(this.bellRingTimer * 70) * 0.008;
    } else {
      this.bellDome.position.y = 1.14;
    }

    if (this.isPoliceDisguised) {
      this.disguiseGroup.rotation.z = this.isRespawning ? -0.18 : -rollAngle * 0.55;
      this.disguiseGroup.rotation.x = this.isRespawning ? 0.05 : pitchAngle * 0.65;
      for (const w of this.disguiseWheels) {
        w.rotation.x -= (forwardSpeed / 0.36) * dt;
      }
      const redBright = Math.floor(this.pulseClock * 7) % 2 === 0;
      (this.disguiseRedBeacon.material as THREE.MeshStandardMaterial).emissiveIntensity = redBright
        ? 2.4
        : 0.15;
      (this.disguiseBlueBeacon.material as THREE.MeshStandardMaterial).emissiveIntensity = redBright
        ? 0.15
        : 2.4;
    }

    if (this.isTollPassActive) {
      const s = 1 + Math.sin(this.pulseClock * 7.5) * 0.08;
      this.tollPassRing.scale.set(s, s, 1);
    }
  }
}
