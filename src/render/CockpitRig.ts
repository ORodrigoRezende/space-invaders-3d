import * as THREE from 'three';
import {
  type CameraFeelOffsets,
  computeBreachProximityAlert,
  computeWeaponChargeRatio,
} from '../core/cameraFeel';
import { ARENA_CONFIG } from '../core/config';
import { type Vec3, getAimDirectionInto } from '../core/player';
import type { SceneState } from '../core/sceneState';
import type { ThreatAssessment } from '../core/threatDetection';
import type { ProceduralTextures } from './ProceduralTextures';

const RETICLE_DISTANCE = 1.1;
const CANOPY_TEX_SIZE = 128;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function createCanopyEdgeTexture(): THREE.DataTexture {
  const size = CANOPY_TEX_SIZE;
  const data = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / (size - 1);
    const dy = (v - 0.5) * 2;
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1);
      const dx = (u - 0.5) * 2;
      const idx = (y * size + x) * 4;

      // Elliptical distance from canopy center; keep inner aiming cone 100% clear.
      const radial = Math.hypot(dx * 0.92, dy * 1.06);
      const edgeRim = clamp01((radial - 0.56) / 0.44);
      const edgeGlow = edgeRim * edgeRim;

      // Deterministic hairline micro-scratches restricted strictly to outer perimeter.
      const scratchA = Math.pow(
        Math.max(0, Math.sin(u * 47.0 + v * 19.0) * Math.cos(v * 63.0 - u * 13.0)),
        8,
      );
      const scratchB = Math.pow(
        Math.max(0, Math.sin(u * 71.0 - v * 29.0 + 1.4) * Math.cos(u * 31.0 + v * 41.0)),
        10,
      );
      const microScratch = (scratchA * 0.6 + scratchB * 0.4) * edgeRim;

      const intensity = clamp01(edgeGlow * 0.72 + microScratch * 0.55);
      const alpha = clamp01(edgeGlow * 0.78 + microScratch * 0.65);

      data[idx] = clampByte(intensity * 210);
      data[idx + 1] = clampByte(intensity * 236);
      data[idx + 2] = clampByte(intensity * 255);
      data[idx + 3] = clampByte(alpha * 255);
    }
  }

  const texture = new THREE.DataTexture(
    data,
    size,
    size,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  );
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function createCurvedCanopyGeometry(): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(1.94, 1.04, 24, 10);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const xNorm = x / 0.97;
    const yNorm = y / 0.52;
    // Gentle aerospace bubble curvature arching forward (-Z) near center.
    const zCurve = -0.075 * (1 - xNorm * xNorm) - 0.02 * (1 - yNorm * yNorm);
    pos.setZ(i, zCurve);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function createRoundedPanelGeometry(
  width: number,
  height: number,
  depth: number,
  cornerRadius: number,
): THREE.BufferGeometry {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const r = Math.min(cornerRadius, hw, hh);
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

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.003,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

function createMfdDisplayTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#04101d';
    ctx.fillRect(0, 0, 256, 128);

    // Subtle scanline grid
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.lineWidth = 1;
    for (let x = 16; x < 256; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 128);
      ctx.stroke();
    }
    for (let y = 16; y < 128; y += 20) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
    }

    // Tactical border frame
    ctx.strokeStyle = 'rgba(56, 248, 255, 0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(6, 6, 244, 116);

    // Orbital radar rings (left side)
    const cx = 66;
    const cy = 64;
    ctx.strokeStyle = 'rgba(56, 248, 255, 0.45)';
    ctx.lineWidth = 1.5;
    for (const r of [16, 30, 44]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(56, 248, 255, 0.25)';
    ctx.beginPath();
    ctx.moveTo(cx - 48, cy);
    ctx.lineTo(cx + 48, cy);
    ctx.moveTo(cx, cy - 48);
    ctx.lineTo(cx, cy + 48);
    ctx.stroke();

    // Synthetic radar contacts
    ctx.fillStyle = '#38f8ff';
    const blips = [
      [cx - 14, cy - 18],
      [cx + 18, cy - 12],
      [cx + 6, cy - 26],
      [cx - 24, cy + 4],
    ];
    for (const [bx, by] of blips) {
      ctx.beginPath();
      ctx.arc(bx, by, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Telemetry bars & artificial horizon (right side)
    ctx.strokeStyle = 'rgba(56, 248, 255, 0.65)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(132, 38);
    ctx.lineTo(176, 38);
    ctx.moveTo(192, 38);
    ctx.lineTo(234, 38);
    ctx.stroke();

    const bars = [0.78, 0.56, 0.9, 0.42, 0.66];
    for (let i = 0; i < bars.length; i++) {
      const y = 56 + i * 12;
      ctx.fillStyle = 'rgba(14, 165, 233, 0.24)';
      ctx.fillRect(132, y, 102, 7);
      ctx.fillStyle = i === 2 ? '#38f8ff' : '#0ea5e9';
      ctx.fillRect(132, y, Math.round(102 * bars[i]), 7);
    }

    ctx.fillStyle = 'rgba(148, 232, 255, 0.85)';
    ctx.font = 'bold 11px monospace';
    ctx.fillText('ORBITAL RADAR', 132, 26);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export class CockpitRig {
  private readonly rootGroup: THREE.Group;
  private readonly chassisGroup: THREE.Group;
  private readonly reticleGroup: THREE.Group;

  private readonly trimMaterial: THREE.MeshStandardMaterial;
  private readonly canopyMaterial: THREE.MeshStandardMaterial;
  private readonly canopyEdgeTexture: THREE.DataTexture;
  private readonly mfdTexture: THREE.CanvasTexture;

  private readonly hullPipMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly threatArcMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly capacitorFillMesh: THREE.Mesh;
  private readonly capacitorFillMaterial: THREE.MeshStandardMaterial;
  private readonly beaconMaterial: THREE.MeshStandardMaterial;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];

  private readonly cyanTrimColor = new THREE.Color(0x38bdf8);
  private readonly cyanTrimEmissive = new THREE.Color(0x0ea5e9);
  private readonly crimsonColor = new THREE.Color(0xff3b5c);
  private readonly crimsonEmissive = new THREE.Color(0xf43f5e);
  private readonly threatRedColor = new THREE.Color(0xff2a3c);
  private readonly amberColor = new THREE.Color(0xf59e0b);
  private readonly healthyHullColor = new THREE.Color(0x10b981);
  private readonly healthyHullEmissive = new THREE.Color(0x22d3ee);
  private readonly dimPipColor = new THREE.Color(0x1e293b);
  private readonly readyCapacitorColor = new THREE.Color(0x38f8ff);
  private readonly standbyBeaconColor = new THREE.Color(0x0ea5e9);
  private readonly scratchColor = new THREE.Color();
  private readonly scratchEmissive = new THREE.Color();

  private readonly scratchCamEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly scratchTrueEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly scratchCamQuat = new THREE.Quaternion();
  private readonly scratchInvCamQuat = new THREE.Quaternion();
  private readonly scratchTrueQuat = new THREE.Quaternion();
  private readonly scratchTargetWorld = new THREE.Vector3();
  private readonly scratchShakenCamPos = new THREE.Vector3();
  private readonly scratchToTarget = new THREE.Vector3();
  private readonly scratchAimDir: Vec3 = { x: 0, y: 0, z: -1 };

  private shudderTime = 0;
  private disposed = false;

  constructor(
    cockpitPrototype: THREE.Group,
    proceduralTextures: ProceduralTextures,
  ) {
    this.rootGroup = new THREE.Group();
    this.rootGroup.name = 'fps-cockpit-frame';

    this.chassisGroup = new THREE.Group();
    this.chassisGroup.name = 'fps-cockpit-chassis';
    this.rootGroup.add(this.chassisGroup);

    const dashMat = new THREE.MeshStandardMaterial({
      color: 0x151e2d,
      emissive: 0x040912,
      emissiveIntensity: 0.14,
      roughness: 0.68,
      metalness: 0.24,
      normalMap: proceduralTextures.cockpitNormal,
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughnessMap: proceduralTextures.cockpitRoughness,
      envMapIntensity: 0.65,
    });

    const strutMat = new THREE.MeshStandardMaterial({
      color: 0x26354a,
      emissive: 0x070d1a,
      emissiveIntensity: 0.12,
      roughness: 0.42,
      metalness: 0.62,
      normalMap: proceduralTextures.cockpitNormal,
      normalScale: new THREE.Vector2(0.24, 0.24),
      roughnessMap: proceduralTextures.hullRoughness,
      metalnessMap: proceduralTextures.hullMetalness,
      envMapIntensity: 0.78,
    });

    this.trimMaterial = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.6,
      roughness: 0.35,
      metalness: 0.22,
      envMapIntensity: 0.55,
      transparent: true,
      opacity: 0.88,
    });

    this.mfdTexture = createMfdDisplayTexture();
    this.ownedTextures.push(this.mfdTexture);
    const mfdScreenMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.mfdTexture,
      emissive: 0x38bdf8,
      emissiveMap: this.mfdTexture,
      emissiveIntensity: 0.95,
      roughness: 0.18,
      metalness: 0.15,
      envMapIntensity: 0.8,
    });

    this.ownedMaterials.push(dashMat, strutMat, this.trimMaterial, mfdScreenMaterial);

    const modelClone = cockpitPrototype.clone(true);
    modelClone.name = 'cockpit-glb-model';
    modelClone.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) {
        return;
      }
      const partName = mesh.name || (mesh.material as THREE.Material)?.name || '';
      if (partName.includes('screen')) {
        mesh.material = mfdScreenMaterial;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
      } else if (partName.includes('trim')) {
        mesh.material = this.trimMaterial;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
      } else if (partName.includes('strut')) {
        mesh.material = strutMat;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
      } else {
        mesh.material = dashMat;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
      }
    });
    this.chassisGroup.add(modelClone);

    // Translucent glass canopy with orbital IBL micro-reflections & zero center haze
    this.canopyEdgeTexture = createCanopyEdgeTexture();
    const canopyGeo = createCurvedCanopyGeometry();
    this.ownedGeometries.push(canopyGeo);

    this.canopyMaterial = new THREE.MeshStandardMaterial({
      color: 0x99d9ff,
      map: this.canopyEdgeTexture,
      emissive: 0xff2a4d,
      emissiveMap: this.canopyEdgeTexture,
      emissiveIntensity: 0,
      roughness: 0.06,
      metalness: 0.14,
      envMapIntensity: 1.75,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    this.ownedMaterials.push(this.canopyMaterial);

    const canopyMesh = new THREE.Mesh(canopyGeo, this.canopyMaterial);
    canopyMesh.name = 'cockpit-glass-canopy';
    canopyMesh.position.set(0, 0.08, -0.895);
    canopyMesh.rotation.x = -0.13;
    canopyMesh.renderOrder = 2;
    canopyMesh.castShadow = false;
    canopyMesh.receiveShadow = false;
    this.chassisGroup.add(canopyMesh);

    // Diegetic 3D dashboard indicators placed cleanly on lower console (below aim cone)
    const indicatorSetup = this.createDiegeticIndicators();
    this.capacitorFillMesh = indicatorSetup.capacitorFillMesh;
    this.capacitorFillMaterial = indicatorSetup.capacitorFillMaterial;
    this.beaconMaterial = indicatorSetup.beaconMaterial;
    this.chassisGroup.add(indicatorSetup.group);

    // Crisp holographic reticle kept separate from chassis shudder & counter-rotated for 2B aim
    this.reticleGroup = this.createReticle();
    this.rootGroup.add(this.reticleGroup);
  }

  private createDiegeticIndicators(): {
    group: THREE.Group;
    capacitorFillMesh: THREE.Mesh;
    capacitorFillMaterial: THREE.MeshStandardMaterial;
    beaconMaterial: THREE.MeshStandardMaterial;
  } {
    const group = new THREE.Group();
    group.name = 'cockpit-diegetic-indicators';

    const housingMat = new THREE.MeshStandardMaterial({
      color: 0x0b1120,
      roughness: 0.78,
      metalness: 0.32,
      envMapIntensity: 0.45,
    });
    const trackMat = new THREE.MeshStandardMaterial({
      color: 0x162033,
      roughness: 0.7,
      metalness: 0.2,
    });
    this.ownedMaterials.push(housingMat, trackMat);

    // 1. Hull Integrity / Lives LED Pips (3 segments, rounded bezel on curved left dash)
    const hullPanel = new THREE.Group();
    hullPanel.name = 'indicator-hull-pips';
    hullPanel.position.set(-0.31, -0.415, -0.822);
    hullPanel.rotation.set(0.32, 0.16, -0.02);

    const hullHousingGeo = createRoundedPanelGeometry(0.18, 0.026, 0.02, 0.008);
    const hullPipGeo = createRoundedPanelGeometry(0.044, 0.012, 0.008, 0.004);
    this.ownedGeometries.push(hullHousingGeo, hullPipGeo);

    const hullHousing = new THREE.Mesh(hullHousingGeo, housingMat);
    hullPanel.add(hullHousing);

    for (let i = 0; i < 3; i++) {
      const pipMat = new THREE.MeshStandardMaterial({
        color: 0x10b981,
        emissive: 0x22d3ee,
        emissiveIntensity: 0.9,
        roughness: 0.3,
        metalness: 0.15,
      });
      this.hullPipMaterials.push(pipMat);
      this.ownedMaterials.push(pipMat);

      const pipMesh = new THREE.Mesh(hullPipGeo, pipMat);
      pipMesh.position.set((i - 1) * 0.052, 0, 0.012);
      hullPanel.add(pipMesh);
    }
    group.add(hullPanel);

    // 2. Weapon Capacitor / Fire-Ready Charge Bar (center curved dash lip)
    const capPanel = new THREE.Group();
    capPanel.name = 'indicator-weapon-capacitor';
    capPanel.position.set(0, -0.428, -0.818);
    capPanel.rotation.set(0.32, 0, 0);

    const capHousingGeo = createRoundedPanelGeometry(0.245, 0.024, 0.018, 0.009);
    const capTrackGeo = createRoundedPanelGeometry(0.21, 0.01, 0.006, 0.003);
    const capFillGeo = new THREE.BoxGeometry(0.21, 0.01, 0.008);
    // Anchor left edge at x = 0 so scale.x grows cleanly left-to-right without allocations.
    capFillGeo.translate(0.105, 0, 0);
    this.ownedGeometries.push(capHousingGeo, capTrackGeo, capFillGeo);

    const capHousing = new THREE.Mesh(capHousingGeo, housingMat);
    const capTrack = new THREE.Mesh(capTrackGeo, trackMat);
    capTrack.position.set(0, 0, 0.01);

    const capacitorFillMaterial = new THREE.MeshStandardMaterial({
      color: 0x38f8ff,
      emissive: 0x38f8ff,
      emissiveIntensity: 0.95,
      roughness: 0.28,
      metalness: 0.15,
    });
    this.ownedMaterials.push(capacitorFillMaterial);

    const capacitorFillMesh = new THREE.Mesh(capFillGeo, capacitorFillMaterial);
    capacitorFillMesh.position.set(-0.105, 0, 0.012);
    capPanel.add(capHousing, capTrack, capacitorFillMesh);
    group.add(capPanel);

    // 3. Breach Proximity Beacon (rounded bezel on curved right dash)
    const beaconPanel = new THREE.Group();
    beaconPanel.name = 'indicator-breach-beacon';
    beaconPanel.position.set(0.31, -0.415, -0.822);
    beaconPanel.rotation.set(0.32, -0.16, 0.02);

    const beaconHousingGeo = createRoundedPanelGeometry(0.14, 0.026, 0.02, 0.008);
    const beaconCoreGeo = new THREE.CylinderGeometry(0.011, 0.013, 0.014, 12);
    beaconCoreGeo.rotateX(Math.PI / 2);
    const beaconWingGeo = createRoundedPanelGeometry(0.032, 0.008, 0.008, 0.003);
    this.ownedGeometries.push(beaconHousingGeo, beaconCoreGeo, beaconWingGeo);

    const beaconHousing = new THREE.Mesh(beaconHousingGeo, housingMat);
    const beaconMaterial = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.28,
      roughness: 0.28,
      metalness: 0.2,
    });
    this.ownedMaterials.push(beaconMaterial);

    const beaconCore = new THREE.Mesh(beaconCoreGeo, beaconMaterial);
    beaconCore.position.set(0, 0, 0.012);
    const leftWing = new THREE.Mesh(beaconWingGeo, beaconMaterial);
    leftWing.position.set(-0.036, 0, 0.011);
    const rightWing = new THREE.Mesh(beaconWingGeo, beaconMaterial);
    rightWing.position.set(0.036, 0, 0.011);

    beaconPanel.add(beaconHousing, beaconCore, leftWing, rightWing);
    group.add(beaconPanel);

    // 4. Diegetic 3-segment curved incoming-threat arc mounted above center combiner
    const threatArcGroup = new THREE.Group();
    threatArcGroup.name = 'indicator-threat-arc';
    threatArcGroup.position.set(0, -0.495, -0.835);

    const arcConfigs = [
      { name: 'threat-arc-right', startAngle: Math.PI * 0.16, span: Math.PI * 0.18 },
      { name: 'threat-arc-center', startAngle: Math.PI * 0.41, span: Math.PI * 0.18 },
      { name: 'threat-arc-left', startAngle: Math.PI * 0.66, span: Math.PI * 0.18 },
    ];
    for (let i = 0; i < arcConfigs.length; i++) {
      const cfg = arcConfigs[i];
      const arcGeo = new THREE.TorusGeometry(0.185, 0.0045, 8, 20, cfg.span);
      this.ownedGeometries.push(arcGeo);

      const arcMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.22,
        roughness: 0.25,
        metalness: 0.1,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
      });
      this.ownedMaterials.push(arcMat);
      this.threatArcMaterials.push(arcMat);

      const arcMesh = new THREE.Mesh(arcGeo, arcMat);
      arcMesh.name = cfg.name;
      arcMesh.rotation.z = cfg.startAngle;
      arcMesh.renderOrder = 3;
      threatArcGroup.add(arcMesh);
    }
    group.add(threatArcGroup);

    return {
      group,
      capacitorFillMesh,
      capacitorFillMaterial,
      beaconMaterial,
    };
  }

  private createReticle(): THREE.Group {
    const crosshairGroup = new THREE.Group();
    crosshairGroup.name = 'fps-crosshair';
    crosshairGroup.position.set(0, 0, -RETICLE_DISTANCE);

    const crosshairMat = new THREE.MeshBasicMaterial({
      color: 0x38f8ff,
      transparent: true,
      opacity: 0.92,
      depthTest: false,
      depthWrite: false,
    });
    this.ownedMaterials.push(crosshairMat);

    const tickGeoH = new THREE.BoxGeometry(0.022, 0.0035, 0.002);
    const tickGeoV = new THREE.BoxGeometry(0.0035, 0.022, 0.002);
    const centerDotGeo = new THREE.BoxGeometry(0.0055, 0.0055, 0.002);
    this.ownedGeometries.push(tickGeoH, tickGeoV, centerDotGeo);

    const leftTick = new THREE.Mesh(tickGeoH, crosshairMat);
    leftTick.position.set(-0.024, 0, 0);
    leftTick.renderOrder = 10;

    const rightTick = new THREE.Mesh(tickGeoH, crosshairMat);
    rightTick.position.set(0.024, 0, 0);
    rightTick.renderOrder = 10;

    const topTick = new THREE.Mesh(tickGeoV, crosshairMat);
    topTick.position.set(0, 0.024, 0);
    topTick.renderOrder = 10;

    const bottomTick = new THREE.Mesh(tickGeoV, crosshairMat);
    bottomTick.position.set(0, -0.024, 0);
    bottomTick.renderOrder = 10;

    const centerDot = new THREE.Mesh(centerDotGeo, crosshairMat);
    centerDot.renderOrder = 10;

    crosshairGroup.add(leftTick, rightTick, topTick, bottomTick, centerDot);
    return crosshairGroup;
  }

  public getGroup(): THREE.Group {
    return this.rootGroup;
  }

  public reset(): void {
    if (this.disposed) {
      return;
    }
    this.shudderTime = 0;
    this.chassisGroup.position.set(0, 0, 0);
    this.chassisGroup.rotation.set(0, 0, 0);
    this.reticleGroup.position.set(0, 0, -RETICLE_DISTANCE);
    this.reticleGroup.quaternion.identity();
    this.canopyMaterial.emissiveIntensity = 0;
    this.trimMaterial.color.copy(this.cyanTrimColor);
    this.trimMaterial.emissive.copy(this.cyanTrimEmissive);
    this.trimMaterial.emissiveIntensity = 0.6;
    for (let i = 0; i < this.threatArcMaterials.length; i++) {
      const mat = this.threatArcMaterials[i];
      mat.color.copy(this.cyanTrimColor);
      mat.emissive.copy(this.cyanTrimEmissive);
      mat.emissiveIntensity = 0.22;
      mat.opacity = 0.24;
    }
  }

  public sync(
    state: Readonly<SceneState>,
    offsets: Readonly<CameraFeelOffsets>,
    dt: number,
    threat?: Readonly<ThreatAssessment>,
  ): void {
    if (this.disposed) {
      return;
    }

    if (Number.isFinite(dt) && dt > 0) {
      this.shudderTime += dt;
    }

    const damageRatio =
      ARENA_CONFIG.damageFlashDuration > 0
        ? clamp01(state.damageFlashTimer / ARENA_CONFIG.damageFlashDuration)
        : 0;
    const isDevouring =
      state.phase === 'devouring' ||
      (state.phase === 'gameover' && state.gameOverReason === 'devoured');

    // 1. Cockpit shudder recoil & crimson trim + canopy edge damage rim glow
    const damageShudder = isDevouring ? 0.85 : damageRatio;
    const recoilZ = offsets.recoilZ;
    if (damageShudder > 0 || recoilZ > 0) {
      const shudderAmp = damageShudder * 0.014;
      const sx = Math.sin(this.shudderTime * 68.0) * shudderAmp;
      const sy = Math.cos(this.shudderTime * 82.0) * shudderAmp * 0.85;
      const pitchKick = recoilZ * 0.28 + Math.sin(this.shudderTime * 54.0) * damageShudder * 0.012;
      const rollKick = Math.cos(this.shudderTime * 62.0) * damageShudder * 0.018;
      this.chassisGroup.position.set(sx, sy - recoilZ * 0.14, recoilZ);
      this.chassisGroup.rotation.set(-pitchKick, 0, rollKick);
    } else {
      this.chassisGroup.position.set(0, 0, 0);
      this.chassisGroup.rotation.set(0, 0, 0);
    }

    const trimAlert = Math.max(damageRatio, isDevouring ? 1 : 0);
    if (trimAlert > 0) {
      this.trimMaterial.color.copy(this.cyanTrimColor).lerp(this.crimsonColor, trimAlert);
      this.trimMaterial.emissive.copy(this.cyanTrimEmissive).lerp(this.crimsonEmissive, trimAlert);
      this.trimMaterial.emissiveIntensity = 0.55 + trimAlert * 1.45;
      this.canopyMaterial.emissiveIntensity = trimAlert * 0.85;
    } else {
      this.trimMaterial.color.copy(this.cyanTrimColor);
      this.trimMaterial.emissive.copy(this.cyanTrimEmissive);
      this.trimMaterial.emissiveIntensity = 0.55;
      this.canopyMaterial.emissiveIntensity = 0;
    }

    // 2. Diegetic Indicator 1: Hull Integrity / Lives LED pips
    const lives = Math.max(0, Math.min(3, state.lives));
    if (lives >= 3) {
      this.scratchColor.copy(this.healthyHullColor);
      this.scratchEmissive.copy(this.healthyHullEmissive);
    } else if (lives === 2) {
      this.scratchColor.copy(this.amberColor);
      this.scratchEmissive.copy(this.amberColor);
    } else {
      this.scratchColor.copy(this.crimsonColor);
      this.scratchEmissive.copy(this.crimsonEmissive);
    }

    for (let i = 0; i < this.hullPipMaterials.length; i++) {
      const pipMat = this.hullPipMaterials[i];
      if (i < lives) {
        pipMat.color.copy(this.scratchColor);
        pipMat.emissive.copy(this.scratchEmissive);
        pipMat.emissiveIntensity = lives === 1 ? 1.1 : 0.92;
      } else {
        pipMat.color.copy(this.dimPipColor);
        pipMat.emissive.copy(this.dimPipColor);
        pipMat.emissiveIntensity = 0.04;
      }
    }

    // 3. Diegetic Indicator 2: Weapon Capacitor / Fire-Ready charge bar
    const chargeRatio = computeWeaponChargeRatio(state.player.fireCooldown);
    this.capacitorFillMesh.scale.x = Math.max(0.05, chargeRatio);
    if (chargeRatio >= 0.99) {
      this.capacitorFillMaterial.color.copy(this.readyCapacitorColor);
      this.capacitorFillMaterial.emissive.copy(this.readyCapacitorColor);
      this.capacitorFillMaterial.emissiveIntensity = 0.95;
    } else {
      this.capacitorFillMaterial.color.copy(this.amberColor);
      this.capacitorFillMaterial.emissive.copy(this.amberColor);
      this.capacitorFillMaterial.emissiveIntensity = 0.85;
    }

    // 4. Diegetic Indicator 3: Breach Proximity Beacon
    let maxAliveZ = -Infinity;
    const invaders = state.formation.invaders;
    for (let i = 0; i < invaders.length; i++) {
      const inv = invaders[i];
      if (inv.alive && inv.z > maxAliveZ) {
        maxAliveZ = inv.z;
      }
    }
    const distToDefense = Number.isFinite(maxAliveZ)
      ? ARENA_CONFIG.defenseLineZ - maxAliveZ
      : Infinity;
    const proximityAlert =
      state.phase === 'playing' ? computeBreachProximityAlert(distToDefense) : 0;

    if (damageRatio > 0 || isDevouring) {
      this.beaconMaterial.color.copy(this.crimsonColor);
      this.beaconMaterial.emissive.copy(this.crimsonEmissive);
      this.beaconMaterial.emissiveIntensity = 1.25;
    } else if (proximityAlert > 0) {
      const pulseFreq = 6.5 + proximityAlert * 10.0;
      const pulse = 0.5 + 0.5 * Math.sin(state.elapsedTime * pulseFreq);
      this.scratchColor.copy(this.amberColor).lerp(this.crimsonColor, proximityAlert);
      this.beaconMaterial.color.copy(this.scratchColor);
      this.beaconMaterial.emissive.copy(this.scratchColor);
      this.beaconMaterial.emissiveIntensity = 0.35 + pulse * (0.65 + proximityAlert * 0.45);
    } else {
      this.beaconMaterial.color.copy(this.standbyBeaconColor);
      this.beaconMaterial.emissive.copy(this.standbyBeaconColor);
      this.beaconMaterial.emissiveIntensity = 0.28;
    }

    // 4b. Diegetic 3-segment curved incoming-threat arc (indices: 0=right, 1=center, 2=left)
    const hasThreat = Boolean(threat && threat.hasDirectThreat && state.phase === 'playing');
    const threatPulse = hasThreat
      ? 0.6 + 0.4 * Math.sin(state.elapsedTime * (10 + (threat?.maxUrgency ?? 0) * 14))
      : 0;
    for (let i = 0; i < this.threatArcMaterials.length; i++) {
      const mat = this.threatArcMaterials[i];
      if (!hasThreat || !threat) {
        mat.color.copy(this.cyanTrimColor);
        mat.emissive.copy(this.cyanTrimEmissive);
        mat.emissiveIntensity = 0.22;
        mat.opacity = 0.24;
        continue;
      }
      const isPrimary =
        (i === 0 && threat.primarySide === 'right') ||
        (i === 1 && threat.primarySide === 'center') ||
        (i === 2 && threat.primarySide === 'left');
      const segmentUrgency = isPrimary ? threat.maxUrgency : threat.maxUrgency * 0.42;
      this.scratchColor.copy(this.amberColor).lerp(this.threatRedColor, Math.min(1, segmentUrgency * 1.25));
      mat.color.copy(this.scratchColor);
      mat.emissive.copy(this.scratchColor);
      mat.emissiveIntensity = (isPrimary ? 1.55 : 0.7) * (0.65 + threatPulse * 0.75) * (0.7 + threat.maxUrgency * 0.55);
      mat.opacity = isPrimary ? 0.95 : 0.55;
    }

    // 5. 2B Aim & Crosshair Integrity: counter-rotate & compensate positional shake
    // so the holographic reticle always aligns with getAimDirection(player.yaw, player.pitch).
    const trueAim = getAimDirectionInto(state.camera.yaw, state.camera.pitch, this.scratchAimDir);
    const convergenceDist = ARENA_CONFIG.projectileAimConvergenceDistance;

    this.scratchTargetWorld.set(
      state.camera.position.x + trueAim.x * convergenceDist,
      state.camera.position.y + trueAim.y * convergenceDist,
      state.camera.position.z + trueAim.z * convergenceDist,
    );
    this.scratchShakenCamPos.set(
      state.camera.position.x + offsets.shakePosX,
      state.camera.position.y + offsets.shakePosY,
      state.camera.position.z + offsets.shakePosZ,
    );
    this.scratchToTarget
      .subVectors(this.scratchTargetWorld, this.scratchShakenCamPos)
      .normalize();

    this.scratchCamEuler.set(
      state.camera.pitch + offsets.shakePitch,
      state.camera.yaw + offsets.shakeYaw,
      offsets.totalRollRad,
      'YXZ',
    );
    this.scratchCamQuat.setFromEuler(this.scratchCamEuler);
    this.scratchInvCamQuat.copy(this.scratchCamQuat).invert();

    this.scratchToTarget.applyQuaternion(this.scratchInvCamQuat).normalize();
    this.reticleGroup.position.copy(this.scratchToTarget).multiplyScalar(RETICLE_DISTANCE);

    this.scratchTrueEuler.set(state.camera.pitch, state.camera.yaw, offsets.bankAngleRad, 'YXZ');
    this.scratchTrueQuat.setFromEuler(this.scratchTrueEuler);
    this.reticleGroup.quaternion.copy(this.scratchInvCamQuat).multiply(this.scratchTrueQuat);
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    this.rootGroup.removeFromParent();
    this.canopyEdgeTexture.dispose();

    for (let i = 0; i < this.ownedTextures.length; i++) {
      this.ownedTextures[i].dispose();
    }
    this.ownedTextures.length = 0;

    for (let i = 0; i < this.ownedGeometries.length; i++) {
      this.ownedGeometries[i].dispose();
    }
    this.ownedGeometries.length = 0;

    for (let i = 0; i < this.ownedMaterials.length; i++) {
      this.ownedMaterials[i].dispose();
    }
    this.ownedMaterials.length = 0;
  }
}
