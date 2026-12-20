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

const INVADER_TARGET_RADIUS = 0.80;
const INVADER_MAX_ALLOWED_RADIUS = 0.85;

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
  const mandibleGeo = new THREE.BoxGeometry(0.16, 0.18, 0.48);
  addSymmetryPair(group, mandibleGeo, accentMat, 'hull_accent', 0.52, -0.14, 0.44, 0.08, 0, 0);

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
  const barrelGeo = new THREE.CylinderGeometry(0.065, 0.08, 0.42, 10);
  barrelGeo.rotateX(Math.PI / 2);
  addSymmetryPair(group, barrelGeo, accentMat, 'hull_accent', 0.56, -0.1, 0.56);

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

  // Wingtip blaster pods
  const tipGeo = new THREE.BoxGeometry(0.12, 0.24, 0.62);
  addSymmetryPair(group, tipGeo, accentMat, 'hull_accent', 0.94, -0.12, 0.08);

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
  const noseGeo = new THREE.ConeGeometry(0.14, 0.36, 6);
  noseGeo.rotateX(Math.PI / 2);
  const nose = new THREE.Mesh(noseGeo, accentMat);
  nose.name = 'hull_accent';
  nose.position.set(0, -0.04, 0.48);
  group.add(nose);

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
// 6. Cockpit Frame (Outside central sightline |x| < 0.40 && |y| < 0.36)
// ---------------------------------------------------------------------------
function buildCockpitFrame() {
  const group = new THREE.Group();
  group.name = 'cockpit_frame';

  const dashMat = makeMaterial('cockpit_dash', 0x111827, 0.28, 0.65);
  const strutMat = makeMaterial('cockpit_strut', 0x1e293b, 0.85, 0.32);
  const trimMat = makeMaterial('cockpit_trim', 0x38bdf8, 0.25, 0.25, 0x0ea5e9, 0.85);

  // Main angled lower tactical console dash (safely below y = -0.44)
  const dashBaseGeo = new THREE.BoxGeometry(1.9, 0.18, 0.42);
  const dashBase = new THREE.Mesh(dashBaseGeo, dashMat);
  dashBase.name = 'cockpit_dash';
  dashBase.position.set(0, -0.55, -0.92);
  dashBase.rotation.x = 0.22;
  group.add(dashBase);

  // Center recessed HUD projector cowl on lower dash
  const cowlGeo = new THREE.BoxGeometry(0.64, 0.07, 0.24);
  const cowl = new THREE.Mesh(cowlGeo, strutMat);
  cowl.name = 'cockpit_dash';
  cowl.position.set(0, -0.47, -0.86);
  cowl.rotation.x = 0.14;
  group.add(cowl);

  // Side wing instrument consoles
  const sideWingGeo = new THREE.BoxGeometry(0.46, 0.14, 0.34);
  addSymmetryPair(group, sideWingGeo, dashMat, 'cockpit_dash', 0.72, -0.47, -0.89, 0.18, -0.22, -0.14);

  // Lateral canopy A-pillar struts (outside |x| >= 0.88)
  const strutGeo = new THREE.BoxGeometry(0.055, 1.32, 0.075);
  addSymmetryPair(group, strutGeo, strutMat, 'cockpit_strut', 1.0, 0.04, -0.95, 0.06, 0, 0.22);

  // Reinforced strut gussets near dash junction
  const gussetGeo = new THREE.BoxGeometry(0.11, 0.28, 0.12);
  addSymmetryPair(group, gussetGeo, strutMat, 'cockpit_strut', 0.92, -0.42, -0.93, 0.1, 0, 0.22);

  // Upper peripheral canopy brow frame (safely above y = +0.52)
  const browGeo = new THREE.BoxGeometry(1.72, 0.065, 0.12);
  const brow = new THREE.Mesh(browGeo, strutMat);
  brow.name = 'cockpit_strut';
  brow.position.set(0, 0.59, -0.96);
  brow.rotation.x = -0.18;
  group.add(brow);

  // Tactical cyan trim accent strips on dash lip & inner struts
  const dashTrimGeo = new THREE.BoxGeometry(1.42, 0.014, 0.02);
  const dashTrim = new THREE.Mesh(dashTrimGeo, trimMat);
  dashTrim.name = 'cockpit_trim';
  dashTrim.position.set(0, -0.435, -0.81);
  group.add(dashTrim);

  const strutTrimGeo = new THREE.BoxGeometry(0.012, 1.18, 0.016);
  addSymmetryPair(group, strutTrimGeo, trimMat, 'cockpit_trim', 0.965, 0.04, -0.92, 0.06, 0, 0.22);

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
