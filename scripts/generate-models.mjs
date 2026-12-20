import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// Node.js FileReader shim required by Three.js GLTFExporter binary export.
if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class FileReaderShim {
    result = null;
    onload = null;
    onloadend = null;
    onerror = null;

    readAsArrayBuffer(blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          this.result = buf;
          const evt = { target: this };
          this.onload?.(evt);
          this.onloadend?.(evt);
        })
        .catch((err) => {
          const evt = { target: this, error: err };
          this.onerror?.(evt);
          this.onloadend?.(evt);
        });
    }

    readAsDataURL(blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          const b64 = Buffer.from(buf).toString('base64');
          this.result = `data:${blob.type || 'application/octet-stream'};base64,${b64}`;
          const evt = { target: this };
          this.onload?.(evt);
          this.onloadend?.(evt);
        })
        .catch((err) => {
          const evt = { target: this, error: err };
          this.onerror?.(evt);
          this.onloadend?.(evt);
        });
    }
  };
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUTPUT_DIR = path.resolve(__dirname, '../public/assets/models');

const INVADER_TARGET_RADIUS = 1.10;
const INVADER_MAX_ALLOWED_RADIUS = 1.12;

function createSeededRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function makeMaterial(name, color, metalness = 0.8, roughness = 0.32, emissive = 0x000000, emissiveIntensity = 0) {
  return new THREE.MeshStandardMaterial({
    name,
    color,
    metalness,
    roughness,
    emissive,
    emissiveIntensity,
  });
}

function bakeExtrudeCentered(shapePoints, extrudeOptions) {
  const shape = new THREE.Shape();
  shape.moveTo(shapePoints[0][0], shapePoints[0][1]);
  for (let i = 1; i < shapePoints.length; i++) {
    shape.lineTo(shapePoints[i][0], shapePoints[i][1]);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, extrudeOptions);
  geo.center();
  // Normalize UVs into a predictable [0, 1.5] density range so PBR detail scales cleanly.
  const uv = geo.getAttribute('uv');
  if (uv) {
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * 0.85 + 0.5, uv.getY(i) * 0.85 + 0.5);
    }
    uv.needsUpdate = true;
  }
  geo.computeVertexNormals();
  return geo;
}

function addSymmetryPair(parent, geo, mat, name, x, y, z, rx = 0, ry = 0, rz = 0) {
  const left = new THREE.Mesh(geo, mat);
  left.name = name;
  left.position.set(-x, y, z);
  left.rotation.set(rx, -ry, -rz);
  parent.add(left);

  const right = new THREE.Mesh(geo, mat);
  right.name = name;
  right.position.set(x, y, z);
  right.rotation.set(rx, ry, rz);
  parent.add(right);
}

/**
 * Centers an invader group around (0,0,0) and uniformly scales its meshes
 * so the farthest vertex from the origin lies at targetRadius (< 0.85).
 */
function normalizeInvaderGroup(group, targetRadius) {
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  const center = box.getCenter(new THREE.Vector3());

  for (const child of group.children) {
    child.position.sub(center);
  }
  group.updateMatrixWorld(true);

  const v = new THREE.Vector3();
  let maxDistSq = 0;
  group.traverse((obj) => {
    if (!obj.isMesh) return;
    const pos = obj.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
      const dSq = v.lengthSq();
      if (dSq > maxDistSq) {
        maxDistSq = dSq;
      }
    }
  });

  const maxDist = Math.sqrt(maxDistSq) || 1;
  const scale = targetRadius / maxDist;
  for (const child of group.children) {
    child.position.multiplyScalar(scale);
    child.scale.multiplyScalar(scale);
  }
  group.updateMatrixWorld(true);
}

// ---------------------------------------------------------------------------
// 1. Invader Commander (Row 0 / 40 pts — Armored Dreadnought Crest)
// ---------------------------------------------------------------------------
function buildCommander() {
  const group = new THREE.Group();
  group.name = 'invader_commander';

  const primaryMat = makeMaterial('hull_primary', 0xa855f7, 0.84, 0.28, 0x3b0764, 0.25);
  const accentMat = makeMaterial('hull_accent', 0x334155, 0.88, 0.36);
  const visorMat = makeMaterial('emissive_visor', 0xfef08a, 0.2, 0.2, 0xfef08a, 1.4);
  const thrusterMat = makeMaterial('emissive_thruster', 0xc084fc, 0.2, 0.2, 0xa855f7, 1.5);

  // Main hexagonal armored core
  const coreGeo = bakeExtrudeCentered(
    [
      [-0.55, -0.26],
      [0.55, -0.26],
      [0.72, 0.04],
      [0.44, 0.32],
      [-0.44, 0.32],
      [-0.72, 0.04],
    ],
    { depth: 0.72, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 2 },
  );
  const core = new THREE.Mesh(coreGeo, primaryMat);
  core.name = 'hull_primary';
  group.add(core);

  // High armored dorsal command crest
  const crestGeo = bakeExtrudeCentered(
    [
      [-0.36, -0.1],
      [0.36, -0.1],
      [0.24, 0.34],
      [0.0, 0.44],
      [-0.24, 0.34],
    ],
    { depth: 0.56, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 1 },
  );
  const crest = new THREE.Mesh(crestGeo, primaryMat);
  crest.name = 'hull_primary';
  crest.position.set(0, 0.42, -0.04);
  group.add(crest);

  // Twin armored shoulder wing pods
  const sponsonGeo = new THREE.BoxGeometry(0.36, 0.42, 0.86);
  addSymmetryPair(group, sponsonGeo, primaryMat, 'hull_primary', 0.84, 0.02, -0.04, 0, 0, -0.18);

  // Forward armored mandibles / prow cannons
  const mandibleGeo = new THREE.BoxGeometry(0.16, 0.18, 0.52);
  addSymmetryPair(group, mandibleGeo, accentMat, 'hull_accent', 0.52, -0.14, 0.46, 0.06, 0, 0);

  // Twin glowing cannon muzzle collars (+Z)
  const muzzleGeo = new THREE.CylinderGeometry(0.055, 0.075, 0.08, 10);
  muzzleGeo.rotateX(Math.PI / 2);
  addSymmetryPair(group, muzzleGeo, visorMat, 'emissive_visor', 0.52, -0.14, 0.72);

  // Forward armored chest plate
  const chestGeo = new THREE.BoxGeometry(0.84, 0.12, 0.18);
  const chest = new THREE.Mesh(chestGeo, accentMat);
  chest.name = 'hull_accent';
  chest.position.set(0, -0.06, 0.39);
  chest.rotation.x = 0.28;
  group.add(chest);

  // Ventral armored keel
  const keelGeo = new THREE.BoxGeometry(0.74, 0.16, 0.66);
  const keel = new THREE.Mesh(keelGeo, accentMat);
  keel.name = 'hull_accent';
  keel.position.set(0, -0.34, 0);
  group.add(keel);

  // Glowing tactical command visor (+Z front)
  const visorGeo = new THREE.BoxGeometry(0.68, 0.11, 0.1);
  const visor = new THREE.Mesh(visorGeo, visorMat);
  visor.name = 'emissive_visor';
  visor.position.set(0, 0.09, 0.41);
  group.add(visor);

  const crestBeaconGeo = new THREE.BoxGeometry(0.18, 0.12, 0.1);
  const crestBeacon = new THREE.Mesh(crestBeaconGeo, visorMat);
  crestBeacon.name = 'emissive_visor';
  crestBeacon.position.set(0, 0.52, 0.25);
  group.add(crestBeacon);

  // Rear ion thrusters (-Z)
  const thrusterGeo = new THREE.CylinderGeometry(0.12, 0.16, 0.18, 12);
  thrusterGeo.rotateX(Math.PI / 2);
  addSymmetryPair(group, thrusterGeo, thrusterMat, 'emissive_thruster', 0.34, -0.02, -0.45);

  normalizeInvaderGroup(group, INVADER_TARGET_RADIUS);
  return group;
}

// ---------------------------------------------------------------------------
// 2. Invader Heavy (Row 1 / 30 pts — Twin-Hull Heavy Cruiser)
// ---------------------------------------------------------------------------
function buildHeavy() {
  const group = new THREE.Group();
  group.name = 'invader_heavy';

  const primaryMat = makeMaterial('hull_primary', 0x3b82f6, 0.82, 0.3, 0x1e3a8a, 0.25);
  const accentMat = makeMaterial('hull_accent', 0x1e293b, 0.86, 0.38);
  const visorMat = makeMaterial('emissive_visor', 0x93c5fd, 0.2, 0.2, 0x60a5fa, 1.4);
  const thrusterMat = makeMaterial('emissive_thruster', 0x60a5fa, 0.2, 0.2, 0x3b82f6, 1.5);

  // Twin parallel armored catamaran hulls
  const hullGeo = bakeExtrudeCentered(
    [
      [-0.22, -0.28],
      [0.22, -0.28],
      [0.28, 0.08],
      [0.14, 0.32],
      [-0.14, 0.32],
      [-0.28, 0.08],
    ],
    { depth: 0.92, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 1 },
  );
  addSymmetryPair(group, hullGeo, primaryMat, 'hull_primary', 0.56, 0, 0, 0, 0, 0.08);

  // Reinforced central bridge spine
  const bridgeGeo = new THREE.BoxGeometry(0.92, 0.26, 0.56);
  const bridge = new THREE.Mesh(bridgeGeo, primaryMat);
  bridge.name = 'hull_primary';
  bridge.position.set(0, 0.14, -0.04);
  group.add(bridge);

  // Dorsal armored reactor cowl
  const cowlGeo = new THREE.BoxGeometry(0.48, 0.18, 0.44);
  const cowl = new THREE.Mesh(cowlGeo, accentMat);
  cowl.name = 'hull_accent';
  cowl.position.set(0, 0.34, -0.08);
  group.add(cowl);

  // Forward heavy cannon barrels (+Z)
  const barrelGeo = new THREE.CylinderGeometry(0.065, 0.085, 0.46, 10);
  barrelGeo.rotateX(Math.PI / 2);
  addSymmetryPair(group, barrelGeo, accentMat, 'hull_accent', 0.56, -0.1, 0.58);

  // Glowing muzzle tips (+Z)
  const tipGeo = new THREE.CylinderGeometry(0.052, 0.068, 0.07, 10);
  tipGeo.rotateX(Math.PI / 2);
  addSymmetryPair(group, tipGeo, visorMat, 'emissive_visor', 0.56, -0.1, 0.82);

  // Twin forward armored nose plates
  const plateGeo = new THREE.BoxGeometry(0.32, 0.16, 0.14);
  addSymmetryPair(group, plateGeo, accentMat, 'hull_accent', 0.56, 0.2, 0.47, 0.24, 0, 0);

  // Side armored winglet fins
  const wingletGeo = new THREE.BoxGeometry(0.24, 0.12, 0.58);
  addSymmetryPair(group, wingletGeo, accentMat, 'hull_accent', 0.92, -0.04, -0.08, 0, 0, -0.35);

  // Twin prow optic visors (+Z)
  const opticGeo = new THREE.BoxGeometry(0.24, 0.1, 0.08);
  addSymmetryPair(group, opticGeo, visorMat, 'emissive_visor', 0.56, 0.1, 0.51);

  const bridgeEyeGeo = new THREE.BoxGeometry(0.42, 0.08, 0.08);
  const bridgeEye = new THREE.Mesh(bridgeEyeGeo, visorMat);
  bridgeEye.name = 'emissive_visor';
  bridgeEye.position.set(0, 0.16, 0.26);
  group.add(bridgeEye);

  // Rear thrusters (-Z)
  const thrusterGeo = new THREE.CylinderGeometry(0.11, 0.14, 0.14, 10);
  thrusterGeo.rotateX(Math.PI / 2);
  addSymmetryPair(group, thrusterGeo, thrusterMat, 'emissive_thruster', 0.56, 0.02, -0.52);

  normalizeInvaderGroup(group, INVADER_TARGET_RADIUS);
  return group;
}

// ---------------------------------------------------------------------------
// 3. Invader Striker (Row 2 / 20 pts — Swept-Wing Corvette)
// ---------------------------------------------------------------------------
function buildStriker() {
  const group = new THREE.Group();
  group.name = 'invader_striker';

  const primaryMat = makeMaterial('hull_primary', 0x22d3ee, 0.8, 0.28, 0x0e7490, 0.25);
  const accentMat = makeMaterial('hull_accent', 0x1e293b, 0.85, 0.35);
  const visorMat = makeMaterial('emissive_visor', 0xe0f2fe, 0.2, 0.2, 0x38f8ff, 1.45);
  const thrusterMat = makeMaterial('emissive_thruster', 0x67e8f9, 0.2, 0.2, 0x06b6d4, 1.5);

  // Sleek wedge core fuselage
  const bodyGeo = bakeExtrudeCentered(
    [
      [-0.36, -0.18],
      [0.36, -0.18],
      [0.24, 0.22],
      [0.0, 0.3],
      [-0.24, 0.22],
    ],
    { depth: 0.96, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 1 },
  );
  const body = new THREE.Mesh(bodyGeo, primaryMat);
  body.name = 'hull_primary';
  group.add(body);

  // Swept tactical wings
  const wingGeo = bakeExtrudeCentered(
    [
      [0.0, -0.06],
      [0.68, -0.24],
      [0.74, -0.08],
      [0.14, 0.14],
    ],
    { depth: 0.56, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1 },
  );
  const leftWing = new THREE.Mesh(wingGeo, primaryMat);
  leftWing.name = 'hull_primary';
  leftWing.position.set(-0.56, -0.04, 0.04);
  leftWing.scale.set(-1, 1, 1);
  // Flip back to preserve outward normal winding after negative scale by rotating instead:
  leftWing.scale.set(1, 1, 1);
  leftWing.rotation.set(0, Math.PI, 0);
  group.add(leftWing);

  const rightWing = new THREE.Mesh(wingGeo, primaryMat);
  rightWing.name = 'hull_primary';
  rightWing.position.set(0.56, -0.04, 0.04);
  group.add(rightWing);

  // Wingtip blaster pods & glowing forward tips
  const tipGeo = new THREE.BoxGeometry(0.12, 0.24, 0.64);
  addSymmetryPair(group, tipGeo, accentMat, 'hull_accent', 0.94, -0.12, 0.1);

  const blasterTipGeo = new THREE.CylinderGeometry(0.042, 0.056, 0.1, 8);
  blasterTipGeo.rotateX(Math.PI / 2);
  addSymmetryPair(group, blasterTipGeo, visorMat, 'emissive_visor', 0.94, -0.12, 0.44);

  // Swept forward nose armor fairing
  const noseFairingGeo = new THREE.BoxGeometry(0.46, 0.09, 0.26);
  const noseFairing = new THREE.Mesh(noseFairingGeo, accentMat);
  noseFairing.name = 'hull_accent';
  noseFairing.position.set(0, -0.08, 0.46);
  noseFairing.rotation.x = 0.22;
  group.add(noseFairing);

  // Dorsal stabilizer fin
  const finGeo = new THREE.BoxGeometry(0.1, 0.32, 0.52);
  const fin = new THREE.Mesh(finGeo, accentMat);
  fin.name = 'hull_accent';
  fin.position.set(0, 0.34, -0.16);
  fin.rotation.x = -0.25;
  group.add(fin);

  // Forward cockpit canopy visor (+Z)
  const visorGeo = new THREE.BoxGeometry(0.38, 0.1, 0.18);
  const visor = new THREE.Mesh(visorGeo, visorMat);
  visor.name = 'emissive_visor';
  visor.position.set(0, 0.12, 0.44);
  group.add(visor);

  // Central dual-core rear afterburner (-Z)
  const thrusterGeo = new THREE.CylinderGeometry(0.14, 0.18, 0.16, 12);
  thrusterGeo.rotateX(Math.PI / 2);
  const thruster = new THREE.Mesh(thrusterGeo, thrusterMat);
  thruster.name = 'emissive_thruster';
  thruster.position.set(0, 0, -0.52);
  group.add(thruster);

  normalizeInvaderGroup(group, INVADER_TARGET_RADIUS);
  return group;
}

// ---------------------------------------------------------------------------
// 4. Invader Scout (Row 3 / 10 pts — Agile Angular Interceptor)
// ---------------------------------------------------------------------------
function buildScout() {
  const group = new THREE.Group();
  group.name = 'invader_scout';

  const primaryMat = makeMaterial('hull_primary', 0xf472b6, 0.8, 0.28, 0x9d174d, 0.25);
  const accentMat = makeMaterial('hull_accent', 0x334155, 0.85, 0.36);
  const visorMat = makeMaterial('emissive_visor', 0xfdf2f8, 0.2, 0.2, 0xf472b6, 1.45);
  const thrusterMat = makeMaterial('emissive_thruster', 0xf9a8d4, 0.2, 0.2, 0xec4899, 1.5);

  // Diamond angular core
  const diamondGeo = bakeExtrudeCentered(
    [
      [0, -0.26],
      [0.44, 0.0],
      [0, 0.28],
      [-0.44, 0.0],
    ],
    { depth: 0.78, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 1 },
  );
  const diamond = new THREE.Mesh(diamondGeo, primaryMat);
  diamond.name = 'hull_primary';
  group.add(diamond);

  // Canted X-interceptor upper & lower winglets
  const wingGeo = new THREE.BoxGeometry(0.56, 0.08, 0.44);
  addSymmetryPair(group, wingGeo, primaryMat, 'hull_primary', 0.56, 0.14, -0.02, 0, 0.18, 0.36);
  addSymmetryPair(group, wingGeo, accentMat, 'hull_accent', 0.52, -0.14, -0.02, 0, 0.18, -0.36);

  // Forward nose sensor spike (+Z)
  const noseGeo = new THREE.ConeGeometry(0.14, 0.38, 6);
  noseGeo.rotateX(Math.PI / 2);
  const nose = new THREE.Mesh(noseGeo, accentMat);
  nose.name = 'hull_accent';
  nose.position.set(0, -0.04, 0.5);
  group.add(nose);

  // Twin wingtip strobe beacons (+Z)
  const strobeGeo = new THREE.CylinderGeometry(0.036, 0.048, 0.12, 8);
  strobeGeo.rotateX(Math.PI / 2);
  addSymmetryPair(group, strobeGeo, visorMat, 'emissive_visor', 0.78, 0.22, 0.16);

  // Intense cyclops sensor bar (+Z)
  const visorGeo = new THREE.BoxGeometry(0.42, 0.09, 0.12);
  const visor = new THREE.Mesh(visorGeo, visorMat);
  visor.name = 'emissive_visor';
  visor.position.set(0, 0.09, 0.36);
  group.add(visor);

  // Rear thruster (-Z)
  const thrusterGeo = new THREE.CylinderGeometry(0.12, 0.16, 0.16, 10);
  thrusterGeo.rotateX(Math.PI / 2);
  const thruster = new THREE.Mesh(thrusterGeo, thrusterMat);
  thruster.name = 'emissive_thruster';
  thruster.position.set(0, 0, -0.44);
  group.add(thruster);

  normalizeInvaderGroup(group, INVADER_TARGET_RADIUS);
  return group;
}

// ---------------------------------------------------------------------------
// 5. Barrier Asteroid (Normalized to [-1, 1] unit AABB with triplanar UVs)
// ---------------------------------------------------------------------------
function buildBarrierAsteroid() {
  const group = new THREE.Group();
  group.name = 'barrier_asteroid';

  const rng = createSeededRng(20261220);
  const baseGeo = new THREE.IcosahedronGeometry(1.0, 2);

  // Generate deterministic noise offsets per unique spatial vertex so seams remain welded.
  const posAttr = baseGeo.getAttribute('position');
  const offsetMap = new Map();
  const v = new THREE.Vector3();

  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i);
    const key = `${v.x.toFixed(4)}_${v.y.toFixed(4)}_${v.z.toFixed(4)}`;
    let displaced = offsetMap.get(key);
    if (!displaced) {
      const n1 = Math.sin(v.x * 4.3 + v.y * 3.1) * Math.cos(v.z * 5.2 - v.x * 2.1);
      const n2 = Math.cos(v.y * 7.4 - v.z * 6.3) * 0.5;
      const jitter = (rng() - 0.5) * 0.14;
      const radial = 0.88 + 0.16 * n1 + 0.08 * n2 + jitter;
      displaced = v.clone().multiplyScalar(radial);
      // Slight bunker flat base & slightly faceted top ridge for shield readability
      if (displaced.y < -0.55) {
        displaced.y = -0.55 + (displaced.y + 0.55) * 0.35;
      }
      offsetMap.set(key, displaced);
    }
    posAttr.setXYZ(i, displaced.x, displaced.y, displaced.z);
  }
  posAttr.needsUpdate = true;

  // Normalize vertex positions strictly into [-1, 1] on each axis so scale(halfW, halfH, halfD) matches AABB.
  baseGeo.computeBoundingBox();
  const bb = baseGeo.boundingBox;
  const center = bb.getCenter(new THREE.Vector3());
  const size = bb.getSize(new THREE.Vector3());
  const halfX = size.x * 0.5 || 1;
  const halfY = size.y * 0.5 || 1;
  const halfZ = size.z * 0.5 || 1;

  for (let i = 0; i < posAttr.count; i++) {
    const nx = (posAttr.getX(i) - center.x) / halfX;
    const ny = (posAttr.getY(i) - center.y) / halfY;
    const nz = (posAttr.getZ(i) - center.z) / halfZ;
    posAttr.setXYZ(i, nx, ny, nz);
  }
  posAttr.needsUpdate = true;
  baseGeo.computeVertexNormals();

  // Ensure non-indexed geometry so every triangle receives clean seamless triplanar UVs.
  let rockGeo = baseGeo;
  if (baseGeo.index) {
    rockGeo = baseGeo.toNonIndexed();
    baseGeo.dispose();
  }

  const rockPos = rockGeo.getAttribute('position');
  const smoothNorm = rockGeo.getAttribute('normal');
  const uvArr = new Float32Array(rockPos.count * 2);

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const faceNormal = new THREE.Vector3();
  const blendedNormal = new THREE.Vector3();

  for (let i = 0; i < rockPos.count; i += 3) {
    a.fromBufferAttribute(rockPos, i);
    b.fromBufferAttribute(rockPos, i + 1);
    c.fromBufferAttribute(rockPos, i + 2);

    ab.subVectors(b, a);
    ac.subVectors(c, a);
    faceNormal.crossVectors(ab, ac).normalize();

    const ax = Math.abs(faceNormal.x);
    const ay = Math.abs(faceNormal.y);
    const az = Math.abs(faceNormal.z);

    const pts = [a, b, c];
    for (let k = 0; k < 3; k++) {
      const p = pts[k];
      let u = 0;
      let vCoord = 0;
      if (ax >= ay && ax >= az) {
        u = p.z * 0.5 + 0.5;
        vCoord = p.y * 0.5 + 0.5;
      } else if (ay >= ax && ay >= az) {
        u = p.x * 0.5 + 0.5;
        vCoord = p.z * 0.5 + 0.5;
      } else {
        u = p.x * 0.5 + 0.5;
        vCoord = p.y * 0.5 + 0.5;
      }
      uvArr[(i + k) * 2] = u;
      uvArr[(i + k) * 2 + 1] = vCoord;

      // Blend 55% smooth normal + 45% face normal for rugged basalt facets.
      blendedNormal
        .fromBufferAttribute(smoothNorm, i + k)
        .multiplyScalar(0.55)
        .addScaledVector(faceNormal, 0.45)
        .normalize();
      smoothNorm.setXYZ(i + k, blendedNormal.x, blendedNormal.y, blendedNormal.z);
    }
  }
  smoothNorm.needsUpdate = true;
  rockGeo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));

  const rockMat = makeMaterial('rock_body', 0x78716c, 0.12, 0.9, 0x000000, 0);
  const mesh = new THREE.Mesh(rockGeo, rockMat);
  mesh.name = 'rock_body';
  group.add(mesh);

  return group;
}

// ---------------------------------------------------------------------------
// 6. Cockpit Frame (Curved Bubble Canopy, Outside |x| < 0.40 && |y| < 0.36)
// ---------------------------------------------------------------------------
function makeNormalizedUv(geo, scale = 1.0) {
  const uv = geo.getAttribute('uv');
  if (uv) {
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * scale, uv.getY(i) * scale);
    }
    uv.needsUpdate = true;
  }
  geo.computeVertexNormals();
  return geo;
}

function makeRoundedRectShape(width, height, radius) {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const r = Math.min(radius, hw, hh);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return shape;
}

function buildEllipticalTubeGeometry(points, tubularSegments, radialSegments, halfY, halfZ) {
  const curve = new THREE.CatmullRomCurve3(
    points.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
    false,
    'catmullrom',
    0.5,
  );
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const positions = [];
  const uvs = [];
  const indices = [];

  const pt = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const side = new THREE.Vector3();
  const localUp = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i++) {
    const u = i / tubularSegments;
    curve.getPointAt(u, pt);
    const tangent = frames.tangents[i];
    side.crossVectors(tangent, up);
    if (side.lengthSq() < 1e-6) {
      side.set(1, 0, 0);
    } else {
      side.normalize();
    }
    localUp.crossVectors(side, tangent).normalize();

    for (let j = 0; j <= radialSegments; j++) {
      const v = j / radialSegments;
      const theta = v * Math.PI * 2;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);

      const vx = pt.x + side.x * cos * halfZ + localUp.x * sin * halfY;
      const vy = pt.y + side.y * cos * halfZ + localUp.y * sin * halfY;
      const vz = pt.z + side.z * cos * halfZ + localUp.z * sin * halfY;
      positions.push(vx, vy, vz);
      uvs.push(u * 2.5, v);
    }
  }

  const stride = radialSegments + 1;
  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildCockpitFrame() {
  const group = new THREE.Group();
  group.name = 'cockpit_frame';

  const dashMat = makeMaterial('cockpit_dash', 0x111827, 0.25, 0.58);
  const strutMat = makeMaterial('cockpit_strut', 0x1e293b, 0.82, 0.30);
  const trimMat = makeMaterial('cockpit_trim', 0x38bdf8, 0.22, 0.22, 0x0ea5e9, 0.90);
  const screenMat = makeMaterial('cockpit_screen', 0x071a2b, 0.15, 0.20, 0x0ea5e9, 0.65);

  // 1. Continuous curved bubble canopy arch (A-pillars -> arched roof bow)
  const mainArchCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-1.08, -0.58, -0.66),
      new THREE.Vector3(-1.02, -0.18, -0.90),
      new THREE.Vector3(-0.92, 0.22, -0.96),
      new THREE.Vector3(-0.62, 0.46, -0.95),
      new THREE.Vector3(0, 0.515, -0.93),
      new THREE.Vector3(0.62, 0.46, -0.95),
      new THREE.Vector3(0.92, 0.22, -0.96),
      new THREE.Vector3(1.02, -0.18, -0.90),
      new THREE.Vector3(1.08, -0.58, -0.66),
    ],
    false,
    'catmullrom',
    0.5,
  );
  const mainArchGeo = makeNormalizedUv(new THREE.TubeGeometry(mainArchCurve, 56, 0.036, 14, false), 1.5);
  const mainArch = new THREE.Mesh(mainArchGeo, strutMat);
  mainArch.name = 'cockpit_strut';
  group.add(mainArch);

  // 2. Secondary outer structural canopy rib for depth
  const outerRibCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-1.14, -0.58, -0.62),
      new THREE.Vector3(-1.08, -0.17, -0.87),
      new THREE.Vector3(-0.97, 0.25, -0.94),
      new THREE.Vector3(-0.66, 0.505, -0.93),
      new THREE.Vector3(0, 0.562, -0.91),
      new THREE.Vector3(0.66, 0.505, -0.93),
      new THREE.Vector3(0.97, 0.25, -0.94),
      new THREE.Vector3(1.08, -0.17, -0.87),
      new THREE.Vector3(1.14, -0.58, -0.62),
    ],
    false,
    'catmullrom',
    0.5,
  );
  const outerRibGeo = makeNormalizedUv(new THREE.TubeGeometry(outerRibCurve, 48, 0.02, 10, false), 1.2);
  const outerRib = new THREE.Mesh(outerRibGeo, dashMat);
  outerRib.name = 'cockpit_dash';
  group.add(outerRib);

  // 3. Inner curved cyan optical accent strip following the bubble canopy arch
  const innerTrimCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.99, -0.44, -0.77),
      new THREE.Vector3(-0.96, -0.13, -0.895),
      new THREE.Vector3(-0.86, 0.20, -0.945),
      new THREE.Vector3(-0.58, 0.425, -0.932),
      new THREE.Vector3(0, 0.478, -0.912),
      new THREE.Vector3(0.58, 0.425, -0.932),
      new THREE.Vector3(0.86, 0.20, -0.945),
      new THREE.Vector3(0.96, -0.13, -0.895),
      new THREE.Vector3(0.99, -0.44, -0.77),
    ],
    false,
    'catmullrom',
    0.5,
  );
  const innerTrimGeo = new THREE.TubeGeometry(innerTrimCurve, 56, 0.007, 8, false);
  const innerTrim = new THREE.Mesh(innerTrimGeo, trimMat);
  innerTrim.name = 'cockpit_trim';
  group.add(innerTrim);

  // 4. Sculpted horseshoe glare-shield coaming (sweeping wrap-around profile cradling wing MFDs)
  const glareTopGeo = buildEllipticalTubeGeometry(
    [
      [-1.14, -0.40, -0.66],
      [-0.86, -0.405, -0.84],
      [-0.50, -0.435, -0.90],
      [0.0, -0.458, -0.91],
      [0.50, -0.435, -0.90],
      [0.86, -0.405, -0.84],
      [1.14, -0.40, -0.66],
    ],
    48,
    14,
    0.042,
    0.098,
  );
  const glareTop = new THREE.Mesh(glareTopGeo, dashMat);
  glareTop.name = 'cockpit_dash';
  group.add(glareTop);

  // 5. Continuous lower console apron sealing smoothly below viewport
  const dashApronGeo = buildEllipticalTubeGeometry(
    [
      [-1.18, -0.54, -0.60],
      [-0.88, -0.53, -0.78],
      [-0.48, -0.56, -0.85],
      [0.0, -0.585, -0.86],
      [0.48, -0.56, -0.85],
      [0.88, -0.53, -0.78],
      [1.18, -0.54, -0.60],
    ],
    40,
    12,
    0.11,
    0.165,
  );
  const dashApron = new THREE.Mesh(dashApronGeo, dashMat);
  dashApron.name = 'cockpit_dash';
  group.add(dashApron);

  // 6. Horseshoe glare-shield cyan trim lip facing pilot
  const dashLipTrimCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-1.02, -0.37, -0.73),
      new THREE.Vector3(-0.78, -0.378, -0.84),
      new THREE.Vector3(-0.46, -0.412, -0.855),
      new THREE.Vector3(0.0, -0.432, -0.865),
      new THREE.Vector3(0.46, -0.412, -0.855),
      new THREE.Vector3(0.78, -0.378, -0.84),
      new THREE.Vector3(1.02, -0.37, -0.73),
    ],
    false,
    'catmullrom',
    0.5,
  );
  const dashLipTrimGeo = new THREE.TubeGeometry(dashLipTrimCurve, 48, 0.0055, 8, false);
  const dashLipTrim = new THREE.Mesh(dashLipTrimGeo, trimMat);
  dashLipTrim.name = 'cockpit_trim';
  group.add(dashLipTrim);

  // 7. Central beveled HUD combiner projector collar
  const combinerShape = makeRoundedRectShape(0.48, 0.06, 0.024);
  const combinerGeo = new THREE.ExtrudeGeometry(combinerShape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 3,
  });
  combinerGeo.center();
  makeNormalizedUv(combinerGeo, 1.4);
  const combiner = new THREE.Mesh(combinerGeo, strutMat);
  combiner.name = 'cockpit_strut';
  combiner.position.set(0, -0.48, -0.84);
  combiner.rotation.x = 0.24;
  group.add(combiner);

  // 8. Angled sculpted side consoles with beveled MFD bezels & holographic screens
  // Positioned above the bottom edge & quick-controls bar in both 1280x720 and 960x540
  // while remaining safely outside the central sightline (|x| >= 0.49 > 0.40).
  const consolePlateShape = makeRoundedRectShape(0.265, 0.132, 0.022);
  const consolePlateGeo = new THREE.ExtrudeGeometry(consolePlateShape, {
    depth: 0.036,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.012,
    bevelSegments: 3,
  });
  consolePlateGeo.center();
  makeNormalizedUv(consolePlateGeo, 1.2);

  const mfdBezelShape = makeRoundedRectShape(0.236, 0.108, 0.014);
  const mfdBezelGeo = new THREE.ExtrudeGeometry(mfdBezelShape, {
    depth: 0.016,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.005,
    bevelSegments: 2,
  });
  mfdBezelGeo.center();
  makeNormalizedUv(mfdBezelGeo, 1.5);

  const mfdScreenGeo = new THREE.PlaneGeometry(0.218, 0.092);

  for (const side of [-1, 1]) {
    const consolePivot = new THREE.Group();
    consolePivot.position.set(side * 0.66, -0.368, -0.96);
    consolePivot.lookAt(0, -0.14, 0);

    const plate = new THREE.Mesh(consolePlateGeo, dashMat);
    plate.name = 'cockpit_dash';
    consolePivot.add(plate);

    const bezel = new THREE.Mesh(mfdBezelGeo, strutMat);
    bezel.name = 'cockpit_strut';
    bezel.position.set(0, 0, 0.02);
    consolePivot.add(bezel);

    const screen = new THREE.Mesh(mfdScreenGeo, screenMat);
    screen.name = 'cockpit_screen';
    screen.position.set(0, 0, 0.034);
    consolePivot.add(screen);

    group.add(consolePivot);
  }

  return group;
}

function verifyScene(scene, spec) {
  let meshCount = 0;
  scene.updateMatrixWorld(true);

  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  let maxRadius = 0;

  scene.traverse((obj) => {
    if (!obj.isMesh) return;
    meshCount += 1;

    const geo = obj.geometry;
    for (const attrName of ['position', 'normal', 'uv']) {
      const attr = geo.getAttribute(attrName);
      if (!attr || attr.count === 0) {
        throw new Error(`${spec.filename}: mesh "${obj.name}" missing attribute "${attrName}"`);
      }
      for (let i = 0; i < attr.array.length; i++) {
        if (!Number.isFinite(attr.array[i])) {
          throw new Error(`${spec.filename}: mesh "${obj.name}" has non-finite "${attrName}"`);
        }
      }
    }

    const pos = geo.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
      box.expandByPoint(v);
      const r = v.length();
      if (r > maxRadius) {
        maxRadius = r;
      }

      if (spec.kind === 'cockpit') {
        if (Math.abs(v.x) < 0.40 && Math.abs(v.y) < 0.36) {
          throw new Error(
            `${spec.filename}: cockpit vertex (${v.x.toFixed(3)}, ${v.y.toFixed(3)}, ${v.z.toFixed(3)}) enters central sightline`,
          );
        }
      }
    }
  });

  if (meshCount === 0) {
    throw new Error(`${spec.filename}: zero meshes exported`);
  }

  if (spec.kind === 'invader' && maxRadius > INVADER_MAX_ALLOWED_RADIUS) {
    throw new Error(
      `${spec.filename}: radius ${maxRadius.toFixed(4)} exceeds ARENA_CONFIG.invaderRadius (${INVADER_MAX_ALLOWED_RADIUS})`,
    );
  }

  if (spec.kind === 'barrier') {
    const eps = 1e-3;
    if (
      Math.abs(box.min.x + 1) > eps ||
      Math.abs(box.max.x - 1) > eps ||
      Math.abs(box.min.y + 1) > eps ||
      Math.abs(box.max.y - 1) > eps ||
      Math.abs(box.min.z + 1) > eps ||
      Math.abs(box.max.z - 1) > eps
    ) {
      throw new Error(
        `${spec.filename}: barrier bounds [${box.min.toArray().join(',')}]..[${box.max.toArray().join(',')}] not unit [-1, 1]`,
      );
    }
  }

  return { meshCount, maxRadius, box };
}

function exportToGlb(group) {
  const exporter = new GLTFExporter();
  return new Promise((resolve, reject) => {
    exporter.parse(
      group,
      (result) => {
        if (result instanceof ArrayBuffer) {
          resolve(Buffer.from(result));
        } else {
          reject(new Error('Expected binary ArrayBuffer from GLTFExporter'));
        }
      },
      (err) => reject(err),
      { binary: true },
    );
  });
}

async function main() {
  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  const loader = new GLTFLoader();

  const specs = [
    { filename: 'invader_commander.glb', kind: 'invader', build: buildCommander },
    { filename: 'invader_heavy.glb', kind: 'invader', build: buildHeavy },
    { filename: 'invader_striker.glb', kind: 'invader', build: buildStriker },
    { filename: 'invader_scout.glb', kind: 'invader', build: buildScout },
    { filename: 'barrier_asteroid.glb', kind: 'barrier', build: buildBarrierAsteroid },
    { filename: 'cockpit_frame.glb', kind: 'cockpit', build: buildCockpitFrame },
  ];

  const results = [];
  for (const spec of specs) {
    const group = spec.build();
    const glbBuffer = await exportToGlb(group);

    // Round-trip parse verification using GLTFLoader.parseAsync
    const arrayBuffer = glbBuffer.buffer.slice(
      glbBuffer.byteOffset,
      glbBuffer.byteOffset + glbBuffer.byteLength,
    );
    const parsed = await loader.parseAsync(arrayBuffer, '');
    const stats = verifyScene(parsed.scene, spec);

    const outPath = path.join(OUTPUT_DIR, spec.filename);
    await fs.writeFile(outPath, glbBuffer);
    results.push({
      filename: spec.filename,
      bytes: glbBuffer.byteLength,
      meshCount: stats.meshCount,
      maxRadius: Number(stats.maxRadius.toFixed(4)),
    });
  }

  console.table(results);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
