import * as THREE from 'three';
import { getInvaderRowPalette } from '../core/assetCatalog';
import type { Invader } from '../core/invaders';
import type { Projectile } from '../core/projectiles';
import { type ThreatAssessment, isProjectileThreatening } from '../core/threatDetection';
import {
  type MutableTrailAccumulatorStep,
  VFX_POOL_LIMITS,
  VFX_TIMING_CONFIG,
  advanceTrailAccumulatorInto,
  clampDensityMultiplier,
  computeFlashDecay,
  computeParticleFade,
  computeScaledCount,
} from '../core/vfxConfig';

const PLAYER_TRAIL_COLOR_HEX = 0x38f8ff;
const ENEMY_TRAIL_COLOR_HEX = 0xa3e635;
const ENEMY_THREAT_TRAIL_COLOR_HEX = 0xff3b4e;
const FLASH_CORE_HEX = 0xfff7cc;

const HIDDEN_Y = -100;
const GRAVITY = 14.5;

export class VfxSystem {
  private readonly scene: THREE.Scene;
  private readonly rootGroup: THREE.Group;

  // 1. Flash / Shockwave pool
  private readonly flashMesh: THREE.InstancedMesh;
  private readonly flashPos = new Float32Array(VFX_POOL_LIMITS.flash * 3);
  private readonly flashLife = new Float32Array(VFX_POOL_LIMITS.flash);
  private readonly flashMaxLife = new Float32Array(VFX_POOL_LIMITS.flash);
  private readonly flashStartScale = new Float32Array(VFX_POOL_LIMITS.flash);
  private readonly flashEndScale = new Float32Array(VFX_POOL_LIMITS.flash);
  private readonly flashColorRgb = new Float32Array(VFX_POOL_LIMITS.flash * 3);
  private readonly flashHdrPeak = new Float32Array(VFX_POOL_LIMITS.flash);
  private flashCursor = 0;

  // 2. Fireball / Ember sparks pool
  private readonly sparkMesh: THREE.InstancedMesh;
  private readonly sparkPos = new Float32Array(VFX_POOL_LIMITS.sparks * 3);
  private readonly sparkVel = new Float32Array(VFX_POOL_LIMITS.sparks * 3);
  private readonly sparkLife = new Float32Array(VFX_POOL_LIMITS.sparks);
  private readonly sparkMaxLife = new Float32Array(VFX_POOL_LIMITS.sparks);
  private readonly sparkSize = new Float32Array(VFX_POOL_LIMITS.sparks);
  private readonly sparkColorRgb = new Float32Array(VFX_POOL_LIMITS.sparks * 3);
  private sparkCursor = 0;

  // 3. Smoke plume pool (per-instance aAlpha attribute + scale fade)
  private readonly smokeMesh: THREE.InstancedMesh;
  private readonly smokeAlphaArray = new Float32Array(VFX_POOL_LIMITS.smoke);
  private readonly smokeAlphaAttr: THREE.InstancedBufferAttribute;
  private readonly smokePos = new Float32Array(VFX_POOL_LIMITS.smoke * 3);
  private readonly smokeVel = new Float32Array(VFX_POOL_LIMITS.smoke * 3);
  private readonly smokeLife = new Float32Array(VFX_POOL_LIMITS.smoke);
  private readonly smokeMaxLife = new Float32Array(VFX_POOL_LIMITS.smoke);
  private readonly smokeStartScale = new Float32Array(VFX_POOL_LIMITS.smoke);
  private readonly smokeEndScale = new Float32Array(VFX_POOL_LIMITS.smoke);
  private smokeCursor = 0;

  // 4. Physical tumbling debris pool
  private readonly debrisMesh: THREE.InstancedMesh;
  private readonly debrisPos = new Float32Array(VFX_POOL_LIMITS.debris * 3);
  private readonly debrisVel = new Float32Array(VFX_POOL_LIMITS.debris * 3);
  private readonly debrisRot = new Float32Array(VFX_POOL_LIMITS.debris * 3);
  private readonly debrisSpin = new Float32Array(VFX_POOL_LIMITS.debris * 3);
  private readonly debrisScale = new Float32Array(VFX_POOL_LIMITS.debris * 3);
  private readonly debrisLife = new Float32Array(VFX_POOL_LIMITS.debris);
  private readonly debrisMaxLife = new Float32Array(VFX_POOL_LIMITS.debris);
  private debrisCursor = 0;

  // 5a. Projectile trail pool
  private readonly projectileTrailMesh: THREE.InstancedMesh;
  private readonly projTrailPos = new Float32Array(VFX_POOL_LIMITS.projectileTrails * 3);
  private readonly projTrailDir = new Float32Array(VFX_POOL_LIMITS.projectileTrails * 3);
  private readonly projTrailLife = new Float32Array(VFX_POOL_LIMITS.projectileTrails);
  private readonly projTrailMaxLife = new Float32Array(VFX_POOL_LIMITS.projectileTrails);
  private readonly projTrailScale = new Float32Array(VFX_POOL_LIMITS.projectileTrails * 2);
  private readonly projTrailColorRgb = new Float32Array(VFX_POOL_LIMITS.projectileTrails * 3);
  private projTrailCursor = 0;

  // 5b. Invader engine trail pool
  private readonly engineTrailMesh: THREE.InstancedMesh;
  private readonly engTrailPos = new Float32Array(VFX_POOL_LIMITS.engineTrails * 3);
  private readonly engTrailVel = new Float32Array(VFX_POOL_LIMITS.engineTrails * 3);
  private readonly engTrailLife = new Float32Array(VFX_POOL_LIMITS.engineTrails);
  private readonly engTrailMaxLife = new Float32Array(VFX_POOL_LIMITS.engineTrails);
  private readonly engTrailColorRgb = new Float32Array(VFX_POOL_LIMITS.engineTrails * 3);
  private engTrailCursor = 0;

  // 6. Dynamic impact PointLight pool (added once at construction)
  private readonly pointLights: THREE.PointLight[] = [];
  private readonly lightLife = new Float32Array(VFX_POOL_LIMITS.pointLights);
  private readonly lightMaxLife = new Float32Array(VFX_POOL_LIMITS.pointLights);
  private readonly lightPeakIntensity = new Float32Array(VFX_POOL_LIMITS.pointLights);

  // Pre-allocated scratch helpers (zero per-frame allocations)
  private readonly scratchDummy = new THREE.Object3D();
  private readonly scratchColor = new THREE.Color();
  private readonly scratchColorB = new THREE.Color();
  private readonly scratchLookTarget = new THREE.Vector3();
  private readonly scratchSparkHot = new THREE.Color(0xfff4b8);
  private readonly scratchSparkMid = new THREE.Color(0xff7b1c);
  private readonly scratchSmokeDark = new THREE.Color(0x283244);
  private readonly scratchDebrisMetal = new THREE.Color(0x475569);
  private readonly trailStepScratch: MutableTrailAccumulatorStep = {
    steps: 0,
    nextAccumulator: 0,
  };

  private densityMultiplier = 1;
  private projectileTrailAcc = 0;
  private engineTrailAcc = 0;
  private engineSubToggle = 0;
  private disposed = false;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.rootGroup = new THREE.Group();
    this.rootGroup.name = 'vfx-system';

    // 1. Flash / shockwave mesh
    const flashGeo = new THREE.IcosahedronGeometry(0.45, 1);
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.flashMesh = this.createPooledInstancedMesh(
      flashGeo,
      flashMat,
      VFX_POOL_LIMITS.flash,
      'vfx-flash',
    );
    this.rootGroup.add(this.flashMesh);

    // 2. Fireball / ember sparks mesh
    const sparkGeo = new THREE.BoxGeometry(0.11, 0.11, 0.36);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkMesh = this.createPooledInstancedMesh(
      sparkGeo,
      sparkMat,
      VFX_POOL_LIMITS.sparks,
      'vfx-sparks',
    );
    this.rootGroup.add(this.sparkMesh);

    // 3. Smoke plume mesh with per-instance aAlpha InstancedBufferAttribute
    const smokeGeo = new THREE.IcosahedronGeometry(0.38, 1);
    this.smokeAlphaAttr = new THREE.InstancedBufferAttribute(this.smokeAlphaArray, 1);
    this.smokeAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    smokeGeo.setAttribute('aAlpha', this.smokeAlphaAttr);

    const smokeMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });
    smokeMat.customProgramCacheKey = () => 'vfx-smoke-instance-alpha';
    smokeMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aAlpha;\nvarying float vInstanceAlpha;')
        .replace('#include <begin_vertex>', 'vInstanceAlpha = aAlpha;\n#include <begin_vertex>');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vInstanceAlpha;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vInstanceAlpha;');
    };
    this.smokeMesh = this.createPooledInstancedMesh(
      smokeGeo,
      smokeMat,
      VFX_POOL_LIMITS.smoke,
      'vfx-smoke',
    );
    this.rootGroup.add(this.smokeMesh);

    // 4. Physical tumbling debris mesh
    const debrisGeo = new THREE.IcosahedronGeometry(0.15, 0);
    const debrisMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      metalness: 0.72,
      roughness: 0.42,
      envMapIntensity: 0.85,
    });
    this.debrisMesh = this.createPooledInstancedMesh(
      debrisGeo,
      debrisMat,
      VFX_POOL_LIMITS.debris,
      'vfx-debris',
    );
    this.rootGroup.add(this.debrisMesh);

    // 5a. Projectile trail mesh
    const projTrailGeo = new THREE.BoxGeometry(0.085, 0.085, 0.48);
    const projTrailMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.projectileTrailMesh = this.createPooledInstancedMesh(
      projTrailGeo,
      projTrailMat,
      VFX_POOL_LIMITS.projectileTrails,
      'vfx-projectile-trails',
    );
    this.rootGroup.add(this.projectileTrailMesh);

    // 5b. Invader engine trail mesh
    const engTrailGeo = new THREE.BoxGeometry(0.11, 0.11, 0.38);
    const engTrailMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.engineTrailMesh = this.createPooledInstancedMesh(
      engTrailGeo,
      engTrailMat,
      VFX_POOL_LIMITS.engineTrails,
      'vfx-engine-trails',
    );
    this.rootGroup.add(this.engineTrailMesh);

    this.scene.add(this.rootGroup);

    // 6. Pre-allocated PointLight impact pool added once to scene
    for (let i = 0; i < VFX_POOL_LIMITS.pointLights; i++) {
      const light = new THREE.PointLight(
        0xffffff,
        0,
        VFX_TIMING_CONFIG.impactLightDistance,
        VFX_TIMING_CONFIG.impactLightDecay,
      );
      light.name = `vfx-impact-light-${i}`;
      light.castShadow = false;
      light.position.set(0, HIDDEN_Y, 0);
      this.pointLights.push(light);
      this.scene.add(light);
    }
  }

  private createPooledInstancedMesh(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    capacity: number,
    name: string,
  ): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;

    this.scratchDummy.position.set(0, HIDDEN_Y, 0);
    this.scratchDummy.rotation.set(0, 0, 0);
    this.scratchDummy.scale.set(0, 0, 0);
    this.scratchDummy.updateMatrix();
    this.scratchColor.setHex(0xffffff);

    for (let i = 0; i < capacity; i++) {
      mesh.setMatrixAt(i, this.scratchDummy.matrix);
      mesh.setColorAt(i, this.scratchColor);
    }

    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor.needsUpdate = true;
    }

    return mesh;
  }

  public setDensityMultiplier(multiplier: number): void {
    this.densityMultiplier = clampDensityMultiplier(multiplier);
  }

  public spawnExplosion(x: number, y: number, z: number, colorHex: number): void {
    if (
      this.disposed ||
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(z)
    ) {
      return;
    }

    // 1. Bright core flash + row-tinted shockwave
    this.spawnFlash(x, y, z, FLASH_CORE_HEX, 0.13, 0.65, 2.4, 4.8);
    this.spawnFlash(x, y, z, colorHex, 0.17, 0.9, 3.6, 3.4);

    // 2. Fireball / ember sparks
    const sparkCount = computeScaledCount(26, this.densityMultiplier, VFX_POOL_LIMITS.sparks);
    this.spawnSparks(x, y, z, colorHex, sparkCount, 4.5, 14.0, 0.34, 0.52);

    // 3. Expanding decelerating smoke plume
    const smokeCount = computeScaledCount(10, this.densityMultiplier, VFX_POOL_LIMITS.smoke);
    this.spawnSmoke(x, y, z, colorHex, smokeCount, 0.55, 2.25);

    // 4. Physical tumbling debris
    const debrisCount = computeScaledCount(14, this.densityMultiplier, VFX_POOL_LIMITS.debris);
    this.spawnDebris(x, y, z, colorHex, debrisCount, 3.2, 9.5);

    // 5. Dynamic PointLight impact illumination
    this.spawnPointLightFlash(
      x,
      y,
      z,
      colorHex,
      26,
      VFX_TIMING_CONFIG.impactLightDuration,
    );
  }

  public spawnImpactBurst(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    count = 12,
  ): void {
    if (
      this.disposed ||
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(z)
    ) {
      return;
    }

    const safeCount = Number.isFinite(count) && count > 0 ? count : 12;

    // 1. Crisp impact flash
    this.spawnFlash(x, y, z, colorHex, 0.12, 0.4, 1.45, 3.0);

    // 2. Sparks
    const sparkCount = computeScaledCount(safeCount, this.densityMultiplier, VFX_POOL_LIMITS.sparks);
    this.spawnSparks(x, y, z, colorHex, sparkCount, 3.2, 9.8, 0.24, 0.42);

    // 3. Subtle smoke puff
    const smokeBase = Math.max(2, Math.floor(safeCount * 0.25));
    const smokeCount = computeScaledCount(smokeBase, this.densityMultiplier, VFX_POOL_LIMITS.smoke);
    this.spawnSmoke(x, y, z, colorHex, smokeCount, 0.35, 1.25);

    // 4. Small rocky/metallic debris chips
    const debrisBase = Math.max(3, Math.floor(safeCount * 0.35));
    const debrisCount = computeScaledCount(debrisBase, this.densityMultiplier, VFX_POOL_LIMITS.debris);
    this.spawnDebris(x, y, z, colorHex, debrisCount, 2.2, 6.8);

    // 5. Dynamic impact flash light
    this.spawnPointLightFlash(x, y, z, colorHex, 14, 0.14);
  }

  private spawnFlash(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    duration: number,
    startScale: number,
    endScale: number,
    hdrPeak: number,
  ): void {
    if (this.densityMultiplier <= 0) {
      return;
    }
    const idx = this.flashCursor;
    this.flashCursor = (this.flashCursor + 1) % VFX_POOL_LIMITS.flash;
    const p3 = idx * 3;

    this.flashPos[p3] = x;
    this.flashPos[p3 + 1] = y;
    this.flashPos[p3 + 2] = z;
    this.flashLife[idx] = duration;
    this.flashMaxLife[idx] = duration;
    this.flashStartScale[idx] = startScale;
    this.flashEndScale[idx] = endScale;
    this.flashHdrPeak[idx] = hdrPeak;

    this.scratchColor.setHex(colorHex);
    this.flashColorRgb[p3] = this.scratchColor.r;
    this.flashColorRgb[p3 + 1] = this.scratchColor.g;
    this.flashColorRgb[p3 + 2] = this.scratchColor.b;
  }

  private spawnSparks(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    count: number,
    minSpeed: number,
    maxSpeed: number,
    minLife: number,
    maxLife: number,
  ): void {
    if (count <= 0) {
      return;
    }
    this.scratchColor.setHex(colorHex);
    const speedSpan = maxSpeed - minSpeed;
    const lifeSpan = maxLife - minLife;

    for (let i = 0; i < count; i++) {
      const idx = this.sparkCursor;
      this.sparkCursor = (this.sparkCursor + 1) % VFX_POOL_LIMITS.sparks;
      const p3 = idx * 3;

      this.sparkPos[p3] = x;
      this.sparkPos[p3 + 1] = y;
      this.sparkPos[p3 + 2] = z;

      const theta = ((Math.PI * 2 * i) / count) + (Math.random() - 0.5) * 0.6;
      const phi = (Math.random() - 0.35) * Math.PI * 0.85;
      const cosPhi = Math.cos(phi);
      const speed = minSpeed + Math.random() * speedSpan;

      this.sparkVel[p3] = Math.cos(theta) * cosPhi * speed;
      this.sparkVel[p3 + 1] = Math.sin(phi) * speed + 1.2;
      this.sparkVel[p3 + 2] = Math.sin(theta) * cosPhi * speed;

      const life = minLife + Math.random() * lifeSpan;
      this.sparkLife[idx] = life;
      this.sparkMaxLife[idx] = life;
      this.sparkSize[idx] = 0.7 + Math.random() * 0.75;

      this.sparkColorRgb[p3] = this.scratchColor.r;
      this.sparkColorRgb[p3 + 1] = this.scratchColor.g;
      this.sparkColorRgb[p3 + 2] = this.scratchColor.b;
    }
  }

  private spawnSmoke(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    count: number,
    startScale: number,
    endScale: number,
  ): void {
    if (count <= 0) {
      return;
    }
    this.scratchColor.setHex(colorHex);
    this.scratchColorB.copy(this.scratchSmokeDark).lerp(this.scratchColor, 0.18);
    const minLife = VFX_TIMING_CONFIG.smokeMinDuration;
    const lifeSpan = VFX_TIMING_CONFIG.smokeMaxDuration - minLife;
    let colorDirty = false;

    for (let i = 0; i < count; i++) {
      const idx = this.smokeCursor;
      this.smokeCursor = (this.smokeCursor + 1) % VFX_POOL_LIMITS.smoke;
      const p3 = idx * 3;

      this.smokePos[p3] = x + (Math.random() - 0.5) * 0.45;
      this.smokePos[p3 + 1] = y + (Math.random() - 0.5) * 0.35;
      this.smokePos[p3 + 2] = z + (Math.random() - 0.5) * 0.45;

      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.7;
      const radialSpeed = 0.8 + Math.random() * 2.4;
      this.smokeVel[p3] = Math.cos(angle) * radialSpeed;
      this.smokeVel[p3 + 1] = 0.55 + Math.random() * 1.4;
      this.smokeVel[p3 + 2] = Math.sin(angle) * radialSpeed;

      const life = minLife + Math.random() * lifeSpan;
      this.smokeLife[idx] = life;
      this.smokeMaxLife[idx] = life;
      this.smokeStartScale[idx] = startScale * (0.85 + Math.random() * 0.35);
      this.smokeEndScale[idx] = endScale * (0.85 + Math.random() * 0.4);
      this.smokeAlphaArray[idx] = 0.65;
      this.smokeMesh.setColorAt(idx, this.scratchColorB);
      colorDirty = true;
    }

    if (colorDirty && this.smokeMesh.instanceColor) {
      this.smokeMesh.instanceColor.needsUpdate = true;
    }
    this.smokeAlphaAttr.needsUpdate = true;
  }

  private spawnDebris(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    count: number,
    minSpeed: number,
    maxSpeed: number,
  ): void {
    if (count <= 0) {
      return;
    }
    this.scratchColor.setHex(colorHex);
    const speedSpan = maxSpeed - minSpeed;
    const minLife = VFX_TIMING_CONFIG.debrisMinDuration;
    const lifeSpan = VFX_TIMING_CONFIG.debrisMaxDuration - minLife;
    let colorDirty = false;

    for (let i = 0; i < count; i++) {
      const idx = this.debrisCursor;
      this.debrisCursor = (this.debrisCursor + 1) % VFX_POOL_LIMITS.debris;
      const p3 = idx * 3;

      this.debrisPos[p3] = x + (Math.random() - 0.5) * 0.35;
      this.debrisPos[p3 + 1] = Math.max(VFX_TIMING_CONFIG.debrisFloorY, y + (Math.random() - 0.5) * 0.3);
      this.debrisPos[p3 + 2] = z + (Math.random() - 0.5) * 0.35;

      const angle = ((Math.PI * 2 * i) / count) + (Math.random() - 0.5) * 0.7;
      const speed = minSpeed + Math.random() * speedSpan;
      this.debrisVel[p3] = Math.cos(angle) * speed;
      this.debrisVel[p3 + 1] = 1.6 + Math.random() * speed * 0.72;
      this.debrisVel[p3 + 2] = Math.sin(angle) * speed;

      this.debrisRot[p3] = Math.random() * Math.PI * 2;
      this.debrisRot[p3 + 1] = Math.random() * Math.PI * 2;
      this.debrisRot[p3 + 2] = Math.random() * Math.PI * 2;

      this.debrisSpin[p3] = (Math.random() - 0.5) * 14;
      this.debrisSpin[p3 + 1] = (Math.random() - 0.5) * 14;
      this.debrisSpin[p3 + 2] = (Math.random() - 0.5) * 14;

      this.debrisScale[p3] = 0.65 + Math.random() * 0.85;
      this.debrisScale[p3 + 1] = 0.45 + Math.random() * 0.75;
      this.debrisScale[p3 + 2] = 0.65 + Math.random() * 0.9;

      const life = minLife + Math.random() * lifeSpan;
      this.debrisLife[idx] = life;
      this.debrisMaxLife[idx] = life;

      // Alternate between metallic gunmetal and darkened hull/asteroid tint
      if (i % 2 === 0) {
        this.scratchColorB.copy(this.scratchDebrisMetal).lerp(this.scratchColor, 0.38);
      } else {
        this.scratchColorB.copy(this.scratchDebrisMetal);
      }
      this.debrisMesh.setColorAt(idx, this.scratchColorB);
      colorDirty = true;
    }

    if (colorDirty && this.debrisMesh.instanceColor) {
      this.debrisMesh.instanceColor.needsUpdate = true;
    }
  }

  private spawnPointLightFlash(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    peakIntensity: number,
    duration: number,
  ): void {
    // Select the light slot with minimum remaining life (prefer idle slots first)
    let bestIdx = 0;
    let lowestLife = this.lightLife[0];
    for (let i = 1; i < VFX_POOL_LIMITS.pointLights; i++) {
      if (this.lightLife[i] < lowestLife) {
        lowestLife = this.lightLife[i];
        bestIdx = i;
      }
    }

    const light = this.pointLights[bestIdx];
    light.position.set(x, y, z);
    light.color.setHex(colorHex);
    light.intensity = peakIntensity;

    this.lightLife[bestIdx] = duration;
    this.lightMaxLife[bestIdx] = duration;
    this.lightPeakIntensity[bestIdx] = peakIntensity;
  }

  private emitProjectileTrail(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    isPlayer: boolean,
    isThreat = false,
  ): void {
    const idx = this.projTrailCursor;
    this.projTrailCursor = (this.projTrailCursor + 1) % VFX_POOL_LIMITS.projectileTrails;
    const p3 = idx * 3;
    const p2 = idx * 2;

    this.projTrailPos[p3] = x;
    this.projTrailPos[p3 + 1] = y;
    this.projTrailPos[p3 + 2] = z;

    this.projTrailDir[p3] = vx;
    this.projTrailDir[p3 + 1] = vy;
    this.projTrailDir[p3 + 2] = vz;

    this.projTrailLife[idx] = VFX_TIMING_CONFIG.projectileTrailDuration;
    this.projTrailMaxLife[idx] = VFX_TIMING_CONFIG.projectileTrailDuration;
    this.projTrailScale[p2] = isPlayer ? 1.15 : isThreat ? 1.38 : 0.95; // length
    this.projTrailScale[p2 + 1] = isPlayer ? 0.95 : isThreat ? 1.4 : 1.05; // thickness

    this.scratchColor.setHex(
      isPlayer
        ? PLAYER_TRAIL_COLOR_HEX
        : isThreat
          ? ENEMY_THREAT_TRAIL_COLOR_HEX
          : ENEMY_TRAIL_COLOR_HEX,
    );
    this.projTrailColorRgb[p3] = this.scratchColor.r;
    this.projTrailColorRgb[p3 + 1] = this.scratchColor.g;
    this.projTrailColorRgb[p3 + 2] = this.scratchColor.b;
  }

  private emitEngineTrail(x: number, y: number, z: number, colorHex: number): void {
    const idx = this.engTrailCursor;
    this.engTrailCursor = (this.engTrailCursor + 1) % VFX_POOL_LIMITS.engineTrails;
    const p3 = idx * 3;

    this.engTrailPos[p3] = x;
    this.engTrailPos[p3 + 1] = y;
    this.engTrailPos[p3 + 2] = z;

    this.engTrailVel[p3] = (Math.random() - 0.5) * 0.35;
    this.engTrailVel[p3 + 1] = (Math.random() - 0.5) * 0.25;
    this.engTrailVel[p3 + 2] = -2.1;

    this.engTrailLife[idx] = VFX_TIMING_CONFIG.engineTrailDuration;
    this.engTrailMaxLife[idx] = VFX_TIMING_CONFIG.engineTrailDuration;

    this.scratchColor.setHex(colorHex);
    this.engTrailColorRgb[p3] = this.scratchColor.r;
    this.engTrailColorRgb[p3 + 1] = this.scratchColor.g;
    this.engTrailColorRgb[p3 + 2] = this.scratchColor.b;
  }

  public update(
    dt: number,
    projectiles: readonly Projectile[],
    invaders: readonly Invader[],
    threat?: Readonly<ThreatAssessment>,
  ): void {
    if (this.disposed || !Number.isFinite(dt) || dt <= 0) {
      return;
    }

    const safeDt = Math.min(dt, 0.05);

    // Frame-rate-independent dt trail emission
    if (this.densityMultiplier > 0) {
      const rateScale = Math.max(0.25, this.densityMultiplier);
      const projInterval = VFX_TIMING_CONFIG.projectileTrailInterval / rateScale;
      advanceTrailAccumulatorInto(
        this.trailStepScratch,
        this.projectileTrailAcc,
        safeDt,
        projInterval,
      );
      this.projectileTrailAcc = this.trailStepScratch.nextAccumulator;

      if (this.trailStepScratch.steps > 0) {
        const steps = this.trailStepScratch.steps;
        for (let i = 0; i < projectiles.length; i++) {
          const p = projectiles[i];
          if (!p.active) {
            continue;
          }
          const isPlayer = p.owner === 'player';
          const isThreat = !isPlayer && threat ? isProjectileThreatening(threat, p.id) : false;
          for (let s = 0; s < steps; s++) {
            const backTime = s * projInterval * 0.45;
            this.emitProjectileTrail(
              p.x - p.vx * backTime,
              p.y - p.vy * backTime,
              p.z - p.vz * backTime,
              p.vx,
              p.vy,
              p.vz,
              isPlayer,
              isThreat,
            );
          }
        }
      }

      const engInterval = VFX_TIMING_CONFIG.engineTrailInterval / rateScale;
      advanceTrailAccumulatorInto(
        this.trailStepScratch,
        this.engineTrailAcc,
        safeDt,
        engInterval,
      );
      this.engineTrailAcc = this.trailStepScratch.nextAccumulator;

      if (this.trailStepScratch.steps > 0) {
        this.engineSubToggle = this.engineSubToggle === 0 ? 1 : 0;
        const twinSide = this.engineSubToggle === 0 ? -0.26 : 0.26;
        for (let i = 0; i < invaders.length; i++) {
          const inv = invaders[i];
          if (!inv.alive) {
            continue;
          }
          const palette = getInvaderRowPalette(inv.row);
          // Rows 0 and 1 have twin rear thrusters; rows 2 and 3 have central rear thrusters.
          const offsetX = inv.row <= 1 ? twinSide : 0;
          this.emitEngineTrail(inv.x + offsetX, inv.y, inv.z - 0.54, palette.thrusterHex);
        }
      }
    }

    this.updateFlashLayer(safeDt);
    this.updateSparkLayer(safeDt);
    this.updateSmokeLayer(safeDt);
    this.updateDebrisLayer(safeDt);
    this.updateProjectileTrailLayer(safeDt);
    this.updateEngineTrailLayer(safeDt);
    this.updatePointLights(safeDt);
  }

  private updateFlashLayer(dt: number): void {
    let anyUpdated = false;
    for (let i = 0; i < VFX_POOL_LIMITS.flash; i++) {
      if (this.flashLife[i] <= 0) {
        continue;
      }
      anyUpdated = true;
      const nextLife = Math.max(0, this.flashLife[i] - dt);
      this.flashLife[i] = nextLife;
      const p3 = i * 3;

      if (nextLife === 0) {
        this.scratchDummy.position.set(0, HIDDEN_Y, 0);
        this.scratchDummy.rotation.set(0, 0, 0);
        this.scratchDummy.scale.set(0, 0, 0);
        this.scratchColor.setRGB(0, 0, 0);
      } else {
        const maxLife = this.flashMaxLife[i];
        const ageRatio = 1 - nextLife / maxLife;
        const scale =
          this.flashStartScale[i] +
          (this.flashEndScale[i] - this.flashStartScale[i]) * (1 - (1 - ageRatio) * (1 - ageRatio));
        const decay = computeFlashDecay(nextLife, maxLife);
        const hdr = this.flashHdrPeak[i] * decay;

        this.scratchDummy.position.set(
          this.flashPos[p3],
          this.flashPos[p3 + 1],
          this.flashPos[p3 + 2],
        );
        this.scratchDummy.rotation.set(0, 0, 0);
        this.scratchDummy.scale.set(scale, scale, scale);
        this.scratchColor.setRGB(
          this.flashColorRgb[p3] * hdr,
          this.flashColorRgb[p3 + 1] * hdr,
          this.flashColorRgb[p3 + 2] * hdr,
        );
      }

      this.scratchDummy.updateMatrix();
      this.flashMesh.setMatrixAt(i, this.scratchDummy.matrix);
      this.flashMesh.setColorAt(i, this.scratchColor);
    }

    if (anyUpdated) {
      this.flashMesh.instanceMatrix.needsUpdate = true;
      if (this.flashMesh.instanceColor) {
        this.flashMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  private updateSparkLayer(dt: number): void {
    let anyUpdated = false;
    const drag = Math.exp(-2.4 * dt);

    for (let i = 0; i < VFX_POOL_LIMITS.sparks; i++) {
      if (this.sparkLife[i] <= 0) {
        continue;
      }
      anyUpdated = true;
      const nextLife = Math.max(0, this.sparkLife[i] - dt);
      this.sparkLife[i] = nextLife;
      const p3 = i * 3;

      if (nextLife === 0) {
        this.scratchDummy.position.set(0, HIDDEN_Y, 0);
        this.scratchDummy.rotation.set(0, 0, 0);
        this.scratchDummy.scale.set(0, 0, 0);
        this.scratchColor.setRGB(0, 0, 0);
      } else {
        this.sparkVel[p3] *= drag;
        this.sparkVel[p3 + 1] = this.sparkVel[p3 + 1] * drag - 4.2 * dt;
        this.sparkVel[p3 + 2] *= drag;

        this.sparkPos[p3] += this.sparkVel[p3] * dt;
        this.sparkPos[p3 + 1] += this.sparkVel[p3 + 1] * dt;
        this.sparkPos[p3 + 2] += this.sparkVel[p3 + 2] * dt;

        if (this.sparkPos[p3 + 1] < VFX_TIMING_CONFIG.debrisFloorY) {
          this.sparkPos[p3 + 1] = VFX_TIMING_CONFIG.debrisFloorY;
          if (this.sparkVel[p3 + 1] < 0) {
            this.sparkVel[p3 + 1] *= -0.35;
          }
        }

        const maxLife = this.sparkMaxLife[i];
        const remainingRatio = nextLife / maxLife;
        const fade = computeParticleFade(nextLife, maxLife);
        const px = this.sparkPos[p3];
        const py = this.sparkPos[p3 + 1];
        const pz = this.sparkPos[p3 + 2];

        this.scratchDummy.position.set(px, py, pz);
        this.scratchLookTarget.set(
          px + this.sparkVel[p3],
          py + this.sparkVel[p3 + 1],
          pz + this.sparkVel[p3 + 2],
        );
        this.scratchDummy.lookAt(this.scratchLookTarget);

        const size = this.sparkSize[i] * (0.45 + 0.55 * remainingRatio);
        const stretch = size * (0.85 + Math.min(1.6, Math.hypot(this.sparkVel[p3], this.sparkVel[p3 + 1], this.sparkVel[p3 + 2]) * 0.12));
        this.scratchDummy.scale.set(size, size, stretch);

        // White-yellow core -> orange/row hue -> ember fade
        this.scratchColorB.setRGB(
          this.sparkColorRgb[p3],
          this.sparkColorRgb[p3 + 1],
          this.sparkColorRgb[p3 + 2],
        );
        if (remainingRatio > 0.65) {
          const t = (remainingRatio - 0.65) / 0.35;
          this.scratchColor.copy(this.scratchSparkMid).lerp(this.scratchSparkHot, t);
        } else {
          const t = remainingRatio / 0.65;
          this.scratchColor.copy(this.scratchColorB).lerp(this.scratchSparkMid, t);
        }
        const hdrScale = 3.6 * fade;
        this.scratchColor.multiplyScalar(hdrScale);
      }

      this.scratchDummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, this.scratchDummy.matrix);
      this.sparkMesh.setColorAt(i, this.scratchColor);
    }

    if (anyUpdated) {
      this.sparkMesh.instanceMatrix.needsUpdate = true;
      if (this.sparkMesh.instanceColor) {
        this.sparkMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  private updateSmokeLayer(dt: number): void {
    let anyUpdated = false;
    const drag = Math.exp(-3.1 * dt);

    for (let i = 0; i < VFX_POOL_LIMITS.smoke; i++) {
      if (this.smokeLife[i] <= 0) {
        continue;
      }
      anyUpdated = true;
      const nextLife = Math.max(0, this.smokeLife[i] - dt);
      this.smokeLife[i] = nextLife;
      const p3 = i * 3;

      if (nextLife === 0) {
        this.smokeAlphaArray[i] = 0;
        this.scratchDummy.position.set(0, HIDDEN_Y, 0);
        this.scratchDummy.rotation.set(0, 0, 0);
        this.scratchDummy.scale.set(0, 0, 0);
      } else {
        this.smokeVel[p3] *= drag;
        this.smokeVel[p3 + 1] *= drag;
        this.smokeVel[p3 + 2] *= drag;

        this.smokePos[p3] += this.smokeVel[p3] * dt;
        this.smokePos[p3 + 1] += this.smokeVel[p3 + 1] * dt;
        this.smokePos[p3 + 2] += this.smokeVel[p3 + 2] * dt;

        const maxLife = this.smokeMaxLife[i];
        const ageRatio = 1 - nextLife / maxLife;
        const fade = computeParticleFade(nextLife, maxLife);
        // Smooth expansion + subtle end-of-life shrink so smoke never pops
        const tailShrink = nextLife / maxLife < 0.2 ? (nextLife / maxLife) / 0.2 : 1;
        const scale =
          (this.smokeStartScale[i] +
            (this.smokeEndScale[i] - this.smokeStartScale[i]) * (1 - (1 - ageRatio) * (1 - ageRatio))) *
          (0.65 + 0.35 * tailShrink);

        this.smokeAlphaArray[i] = fade * 0.68;
        this.scratchDummy.position.set(
          this.smokePos[p3],
          this.smokePos[p3 + 1],
          this.smokePos[p3 + 2],
        );
        this.scratchDummy.rotation.set(ageRatio * 0.9 + i, ageRatio * 1.1, 0);
        this.scratchDummy.scale.set(scale, scale, scale);
      }

      this.scratchDummy.updateMatrix();
      this.smokeMesh.setMatrixAt(i, this.scratchDummy.matrix);
    }

    if (anyUpdated) {
      this.smokeMesh.instanceMatrix.needsUpdate = true;
      this.smokeAlphaAttr.needsUpdate = true;
    }
  }

  private updateDebrisLayer(dt: number): void {
    let anyUpdated = false;

    for (let i = 0; i < VFX_POOL_LIMITS.debris; i++) {
      if (this.debrisLife[i] <= 0) {
        continue;
      }
      anyUpdated = true;
      const nextLife = Math.max(0, this.debrisLife[i] - dt);
      this.debrisLife[i] = nextLife;
      const p3 = i * 3;

      if (nextLife === 0) {
        this.scratchDummy.position.set(0, HIDDEN_Y, 0);
        this.scratchDummy.rotation.set(0, 0, 0);
        this.scratchDummy.scale.set(0, 0, 0);
      } else {
        this.debrisVel[p3 + 1] -= GRAVITY * dt;

        this.debrisPos[p3] += this.debrisVel[p3] * dt;
        this.debrisPos[p3 + 1] += this.debrisVel[p3 + 1] * dt;
        this.debrisPos[p3 + 2] += this.debrisVel[p3 + 2] * dt;

        if (this.debrisPos[p3 + 1] <= VFX_TIMING_CONFIG.debrisFloorY) {
          this.debrisPos[p3 + 1] = VFX_TIMING_CONFIG.debrisFloorY;
          if (this.debrisVel[p3 + 1] < 0) {
            this.debrisVel[p3 + 1] = -this.debrisVel[p3 + 1] * 0.42;
            this.debrisVel[p3] *= 0.76;
            this.debrisVel[p3 + 2] *= 0.76;
            this.debrisSpin[p3] *= 0.75;
            this.debrisSpin[p3 + 1] *= 0.75;
            this.debrisSpin[p3 + 2] *= 0.75;
          }
        }

        this.debrisRot[p3] += this.debrisSpin[p3] * dt;
        this.debrisRot[p3 + 1] += this.debrisSpin[p3 + 1] * dt;
        this.debrisRot[p3 + 2] += this.debrisSpin[p3 + 2] * dt;

        const ratio = nextLife / this.debrisMaxLife[i];
        const shrink = ratio < 0.25 ? ratio / 0.25 : 1;

        this.scratchDummy.position.set(
          this.debrisPos[p3],
          this.debrisPos[p3 + 1],
          this.debrisPos[p3 + 2],
        );
        this.scratchDummy.rotation.set(
          this.debrisRot[p3],
          this.debrisRot[p3 + 1],
          this.debrisRot[p3 + 2],
        );
        this.scratchDummy.scale.set(
          this.debrisScale[p3] * shrink,
          this.debrisScale[p3 + 1] * shrink,
          this.debrisScale[p3 + 2] * shrink,
        );
      }

      this.scratchDummy.updateMatrix();
      this.debrisMesh.setMatrixAt(i, this.scratchDummy.matrix);
    }

    if (anyUpdated) {
      this.debrisMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private updateProjectileTrailLayer(dt: number): void {
    let anyUpdated = false;

    for (let i = 0; i < VFX_POOL_LIMITS.projectileTrails; i++) {
      if (this.projTrailLife[i] <= 0) {
        continue;
      }
      anyUpdated = true;
      const nextLife = Math.max(0, this.projTrailLife[i] - dt);
      this.projTrailLife[i] = nextLife;
      const p3 = i * 3;
      const p2 = i * 2;

      if (nextLife === 0) {
        this.scratchDummy.position.set(0, HIDDEN_Y, 0);
        this.scratchDummy.rotation.set(0, 0, 0);
        this.scratchDummy.scale.set(0, 0, 0);
        this.scratchColor.setRGB(0, 0, 0);
      } else {
        const fade = computeParticleFade(nextLife, this.projTrailMaxLife[i]);
        const px = this.projTrailPos[p3];
        const py = this.projTrailPos[p3 + 1];
        const pz = this.projTrailPos[p3 + 2];

        this.scratchDummy.position.set(px, py, pz);
        this.scratchLookTarget.set(
          px + this.projTrailDir[p3],
          py + this.projTrailDir[p3 + 1],
          pz + this.projTrailDir[p3 + 2],
        );
        this.scratchDummy.lookAt(this.scratchLookTarget);

        const length = this.projTrailScale[p2] * (0.4 + 0.6 * fade);
        const thickness = this.projTrailScale[p2 + 1] * (0.25 + 0.75 * fade);
        this.scratchDummy.scale.set(thickness, thickness, length);

        const hdrScale = 2.6 * fade;
        this.scratchColor.setRGB(
          this.projTrailColorRgb[p3] * hdrScale,
          this.projTrailColorRgb[p3 + 1] * hdrScale,
          this.projTrailColorRgb[p3 + 2] * hdrScale,
        );
      }

      this.scratchDummy.updateMatrix();
      this.projectileTrailMesh.setMatrixAt(i, this.scratchDummy.matrix);
      this.projectileTrailMesh.setColorAt(i, this.scratchColor);
    }

    if (anyUpdated) {
      this.projectileTrailMesh.instanceMatrix.needsUpdate = true;
      if (this.projectileTrailMesh.instanceColor) {
        this.projectileTrailMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  private updateEngineTrailLayer(dt: number): void {
    let anyUpdated = false;

    for (let i = 0; i < VFX_POOL_LIMITS.engineTrails; i++) {
      if (this.engTrailLife[i] <= 0) {
        continue;
      }
      anyUpdated = true;
      const nextLife = Math.max(0, this.engTrailLife[i] - dt);
      this.engTrailLife[i] = nextLife;
      const p3 = i * 3;

      if (nextLife === 0) {
        this.scratchDummy.position.set(0, HIDDEN_Y, 0);
        this.scratchDummy.rotation.set(0, 0, 0);
        this.scratchDummy.scale.set(0, 0, 0);
        this.scratchColor.setRGB(0, 0, 0);
      } else {
        this.engTrailPos[p3] += this.engTrailVel[p3] * dt;
        this.engTrailPos[p3 + 1] += this.engTrailVel[p3 + 1] * dt;
        this.engTrailPos[p3 + 2] += this.engTrailVel[p3 + 2] * dt;

        const fade = computeParticleFade(nextLife, this.engTrailMaxLife[i]);
        const scale = 0.25 + 0.85 * fade;

        this.scratchDummy.position.set(
          this.engTrailPos[p3],
          this.engTrailPos[p3 + 1],
          this.engTrailPos[p3 + 2],
        );
        this.scratchDummy.rotation.set(0, 0, 0);
        this.scratchDummy.scale.set(scale * 0.9, scale * 0.9, scale * 1.25);

        const hdrScale = 2.2 * fade;
        this.scratchColor.setRGB(
          this.engTrailColorRgb[p3] * hdrScale,
          this.engTrailColorRgb[p3 + 1] * hdrScale,
          this.engTrailColorRgb[p3 + 2] * hdrScale,
        );
      }

      this.scratchDummy.updateMatrix();
      this.engineTrailMesh.setMatrixAt(i, this.scratchDummy.matrix);
      this.engineTrailMesh.setColorAt(i, this.scratchColor);
    }

    if (anyUpdated) {
      this.engineTrailMesh.instanceMatrix.needsUpdate = true;
      if (this.engineTrailMesh.instanceColor) {
        this.engineTrailMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  private updatePointLights(dt: number): void {
    for (let i = 0; i < VFX_POOL_LIMITS.pointLights; i++) {
      if (this.lightLife[i] <= 0) {
        continue;
      }
      const nextLife = Math.max(0, this.lightLife[i] - dt);
      this.lightLife[i] = nextLife;

      if (nextLife === 0) {
        this.pointLights[i].intensity = 0;
      } else {
        const decay = computeFlashDecay(nextLife, this.lightMaxLife[i]);
        this.pointLights[i].intensity = this.lightPeakIntensity[i] * decay;
      }
    }
  }

  private clearInstancedMesh(mesh: THREE.InstancedMesh, capacity: number): void {
    this.scratchDummy.position.set(0, HIDDEN_Y, 0);
    this.scratchDummy.rotation.set(0, 0, 0);
    this.scratchDummy.scale.set(0, 0, 0);
    this.scratchDummy.updateMatrix();
    for (let i = 0; i < capacity; i++) {
      mesh.setMatrixAt(i, this.scratchDummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  public reset(): void {
    if (this.disposed) {
      return;
    }

    this.flashLife.fill(0);
    this.sparkLife.fill(0);
    this.smokeLife.fill(0);
    this.debrisLife.fill(0);
    this.projTrailLife.fill(0);
    this.engTrailLife.fill(0);
    this.lightLife.fill(0);

    this.smokeAlphaArray.fill(0);
    this.smokeAlphaAttr.needsUpdate = true;

    this.clearInstancedMesh(this.flashMesh, VFX_POOL_LIMITS.flash);
    this.clearInstancedMesh(this.sparkMesh, VFX_POOL_LIMITS.sparks);
    this.clearInstancedMesh(this.smokeMesh, VFX_POOL_LIMITS.smoke);
    this.clearInstancedMesh(this.debrisMesh, VFX_POOL_LIMITS.debris);
    this.clearInstancedMesh(this.projectileTrailMesh, VFX_POOL_LIMITS.projectileTrails);
    this.clearInstancedMesh(this.engineTrailMesh, VFX_POOL_LIMITS.engineTrails);

    for (let i = 0; i < VFX_POOL_LIMITS.pointLights; i++) {
      this.pointLights[i].intensity = 0;
      this.pointLights[i].position.set(0, HIDDEN_Y, 0);
    }

    this.projectileTrailAcc = 0;
    this.engineTrailAcc = 0;
    this.engineSubToggle = 0;
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    this.scene.remove(this.rootGroup);
    for (let i = 0; i < this.pointLights.length; i++) {
      const light = this.pointLights[i];
      this.scene.remove(light);
      light.dispose();
    }
    this.pointLights.length = 0;

    const meshes = [
      this.flashMesh,
      this.sparkMesh,
      this.smokeMesh,
      this.debrisMesh,
      this.projectileTrailMesh,
      this.engineTrailMesh,
    ];
    for (let i = 0; i < meshes.length; i++) {
      const mesh = meshes[i];
      mesh.geometry.dispose();
      if (Array.isArray(mesh.material)) {
        for (let m = 0; m < mesh.material.length; m++) {
          mesh.material[m].dispose();
        }
      } else {
        mesh.material.dispose();
      }
      mesh.dispose();
    }
  }
}
