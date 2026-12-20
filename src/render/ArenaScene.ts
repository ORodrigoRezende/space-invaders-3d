import * as THREE from 'three';
import {
  INVADER_ROW_PALETTE,
  computeBarrierFissureIntensity,
  getInvaderRowPalette,
} from '../core/assetCatalog';
import {
  type CameraFeelOffsets,
  type CameraFeelState,
  addTrauma,
  computeCameraOffsetsInto,
  createCameraFeelOffsets,
  createCameraFeelState,
  resetCameraFeelState,
  stepCameraFeel,
} from '../core/cameraFeel';
import { ARENA_CONFIG } from '../core/config';
import { LIGHTING_CONFIG } from '../core/lightingConfig';
import { type Vec3, getAimDirectionInto } from '../core/player';
import type { PostProcessSettings } from '../core/postProcessConfig';
import {
  DEFAULT_QUALITY_PRESET,
  type QualityProfile,
  getQualityProfile,
} from '../core/qualityConfig';
import type { SceneState } from '../core/sceneState';
import { type ThreatAssessment, isProjectileThreatening } from '../core/threatDetection';
import { CockpitRig } from './CockpitRig';
import type { AudioManager } from './AudioManager';
import type { LoadedModels } from './ModelLoader';
import { OrbitalEnvironment } from './OrbitalEnvironment';
import { PostProcessingPipeline } from './PostProcessingPipeline';
import type { ProceduralTextures } from './ProceduralTextures';
import { VfxSystem } from './VfxSystem';

const PLAYER_PROJECTILE_POOL_SIZE = 8;
const ENEMY_PROJECTILE_POOL_SIZE = 16;
const THREAT_RING_POOL_SIZE = 6;
const THREAT_BEAM_POOL_SIZE = 4;
const TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'alphaMap',
] as const;

export interface RenderMetrics {
  readonly drawCalls: number;
  readonly triangles: number;
  readonly geometries: number;
  readonly textures: number;
}

export class ArenaScene {
  private readonly container: HTMLElement;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly postProcessing: PostProcessingPipeline;
  private readonly orbitalEnvironment: OrbitalEnvironment;
  private readonly proceduralTextures: ProceduralTextures;
  private readonly sharedPrototypeGeometries: ReadonlySet<THREE.BufferGeometry>;
  private readonly starPositions: Float32Array;
  private readonly starColors: Float32Array;
  private readonly starPositionAttr: THREE.BufferAttribute;
  private readonly starColorAttr: THREE.BufferAttribute;
  private readonly scrollingGridGroup: THREE.Group;
  private readonly cockpitRig: CockpitRig;
  private readonly cameraFeelState: CameraFeelState = createCameraFeelState();
  private readonly cameraOffsets: CameraFeelOffsets = createCameraFeelOffsets();
  private readonly invaderMeshes: THREE.Group[];
  private readonly barrierMeshes: THREE.Group[];
  private readonly barrierMaterials: THREE.MeshStandardMaterial[];
  private readonly barrierLastHps: number[];
  private readonly playerProjectileMeshes: THREE.Mesh[];
  private readonly enemyProjectileMeshes: THREE.Mesh[];
  private readonly enemySafeProjectileMat: THREE.MeshBasicMaterial;
  private readonly enemyThreatProjectileMat: THREE.MeshBasicMaterial;
  private readonly threatRingMeshes: THREE.Mesh[];
  private readonly threatBeamLines: THREE.Line[];
  private readonly threatBeamAttrs: THREE.BufferAttribute[];
  private readonly targetLockMesh: THREE.LineSegments;
  private readonly vfxSystem: VfxSystem;
  private currentQualityProfile: QualityProfile;
  private readonly tempLookTarget = new THREE.Vector3();
  private readonly scratchAimDir: Vec3 = { x: 0, y: 0, z: -1 };
  private readonly listenerPos = new THREE.Vector3();
  private readonly listenerForward = new THREE.Vector3();
  private readonly listenerUp = new THREE.Vector3();
  private readonly moltenAmberColor = new THREE.Color(0xff9a2e);
  private disposed = false;

  constructor(
    container: HTMLElement,
    initialState: SceneState,
    models: LoadedModels,
    textures: ProceduralTextures,
    initialQuality: QualityProfile = getQualityProfile(DEFAULT_QUALITY_PRESET),
  ) {
    this.container = container;
    this.proceduralTextures = textures;
    this.sharedPrototypeGeometries = models.prototypeGeometries;
    this.currentQualityProfile = initialQuality;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(LIGHTING_CONFIG.fogColor);
    this.scene.fog = new THREE.FogExp2(LIGHTING_CONFIG.fogColor, LIGHTING_CONFIG.fogDensity);

    const { width, height } = this.getViewportSize();
    this.camera = new THREE.PerspectiveCamera(
      initialState.camera.fov,
      width / height,
      ARENA_CONFIG.cameraNear,
      ARENA_CONFIG.cameraFar,
    );
    this.camera.rotation.order = 'YXZ';

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'default',
    });
    const pixelRatio = Math.min(window.devicePixelRatio || 1, this.currentQualityProfile.maxPixelRatio);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = LIGHTING_CONFIG.toneMappingExposure;
    this.renderer.shadowMap.enabled = this.currentQualityProfile.shadowsEnabled;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.info.autoReset = false;
    this.container.appendChild(this.renderer.domElement);

    this.orbitalEnvironment = new OrbitalEnvironment(this.scene, this.renderer);
    this.postProcessing = new PostProcessingPipeline(
      this.renderer,
      this.scene,
      this.camera,
      width,
      height,
      pixelRatio,
    );

    const starResources = this.createStarfieldPoints(initialState);
    this.starPositions = starResources.positions;
    this.starColors = starResources.colors;
    this.starPositionAttr = starResources.positionAttr;
    this.starColorAttr = starResources.colorAttr;
    this.scene.add(starResources.points);

    this.scrollingGridGroup = this.createArenaCorridor();
    this.scene.add(this.scrollingGridGroup);

    const invaderResources = this.createInvaderMeshes(initialState, models.invadersByRow);
    this.invaderMeshes = invaderResources.meshes;
    this.scene.add(invaderResources.group);

    const barrierResources = this.createBarrierMeshes(initialState, models.barrierPrototype);
    this.barrierMeshes = barrierResources.meshes;
    this.barrierMaterials = barrierResources.materials;
    this.barrierLastHps = initialState.barriers.map((b) => b.hp);
    this.scene.add(barrierResources.group);

    const projectileResources = this.createProjectilePools();
    this.playerProjectileMeshes = projectileResources.playerMeshes;
    this.enemyProjectileMeshes = projectileResources.enemyMeshes;
    this.enemySafeProjectileMat = projectileResources.enemySafeMat;
    this.enemyThreatProjectileMat = projectileResources.enemyThreatMat;
    this.scene.add(projectileResources.group);

    const threatVfx = this.createThreatIndicatorPools();
    this.threatRingMeshes = threatVfx.rings;
    this.threatBeamLines = threatVfx.beams;
    this.threatBeamAttrs = threatVfx.beamAttrs;
    this.scene.add(threatVfx.group);

    this.targetLockMesh = this.createTargetLockBracket();
    this.scene.add(this.targetLockMesh);

    this.vfxSystem = new VfxSystem(this.scene);

    this.cockpitRig = new CockpitRig(models.cockpitPrototype, this.proceduralTextures);
    this.camera.add(this.cockpitRig.getGroup());
    this.scene.add(this.camera);

    this.applyQualityPreset(this.currentQualityProfile);
    this.sync(initialState);
    window.addEventListener('resize', this.handleResize);
  }

  private getViewportSize(): { width: number; height: number } {
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    return { width, height };
  }

  private createStarfieldPoints(initialState: SceneState): {
    points: THREE.Points;
    positions: Float32Array;
    colors: Float32Array;
    positionAttr: THREE.BufferAttribute;
    colorAttr: THREE.BufferAttribute;
  } {
    const count = initialState.stars.length;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);

    const geometry = new THREE.BufferGeometry();
    const positionAttr = new THREE.BufferAttribute(positions, 3);
    const colorAttr = new THREE.BufferAttribute(colors, 3);
    geometry.setAttribute('position', positionAttr);
    geometry.setAttribute('color', colorAttr);

    const material = new THREE.PointsMaterial({
      size: 0.28,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      sizeAttenuation: true,
      depthWrite: false,
    });

    const points = new THREE.Points(geometry, material);
    points.name = 'starfield';

    return { points, positions, colors, positionAttr, colorAttr };
  }

  private createArenaCorridor(): THREE.Group {
    const staticGroup = new THREE.Group();
    staticGroup.name = 'arena-static-rails';

    const minZ = ARENA_CONFIG.starMinZ + 12;
    const maxZ = ARENA_CONFIG.playerZ + 6;
    const length = maxZ - minZ;
    const centerZ = (minZ + maxZ) / 2;

    // Longitudinal floor grid lines for depth perception.
    const floorVertices: number[] = [];
    for (let x = ARENA_CONFIG.minX; x <= ARENA_CONFIG.maxX; x += ARENA_CONFIG.gridCellSpacing) {
      floorVertices.push(x, 0, minZ, x, 0, maxZ);
    }
    const floorGeo = new THREE.BufferGeometry();
    floorGeo.setAttribute('position', new THREE.Float32BufferAttribute(floorVertices, 3));
    const floorMat = new THREE.LineBasicMaterial({
      color: 0x3b82f6,
      transparent: true,
      opacity: 0.28,
    });
    staticGroup.add(new THREE.LineSegments(floorGeo, floorMat));

    // Subtle soft-shadow receiver plane aligned with tactical orbital floor.
    const shadowPlaneGeo = new THREE.PlaneGeometry(ARENA_CONFIG.width, 64);
    shadowPlaneGeo.rotateX(-Math.PI / 2);
    const shadowPlaneMat = new THREE.ShadowMaterial({
      opacity: 0.35,
    });
    const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
    shadowPlane.name = 'arena-shadow-receiver';
    shadowPlane.position.set(0, 0.004, -18);
    shadowPlane.receiveShadow = true;
    staticGroup.add(shadowPlane);

    // Shared lateral glowing rails marking x = minX and x = maxX.
    const railGeo = new THREE.BoxGeometry(0.18, 0.16, length);
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.48,
      roughness: 0.58,
      metalness: 0.42,
      envMapIntensity: 0.65,
    });
    const leftRail = new THREE.Mesh(railGeo, railMat);
    leftRail.position.set(ARENA_CONFIG.minX, 0.08, centerZ);
    const rightRail = new THREE.Mesh(railGeo, railMat);
    rightRail.position.set(ARENA_CONFIG.maxX, 0.08, centerZ);
    staticGroup.add(leftRail, rightRail);

    // Subtle shared upper guide rails for corridor framing.
    const topRailGeo = new THREE.BoxGeometry(0.08, 0.08, length);
    const topRailMat = new THREE.MeshBasicMaterial({
      color: 0x60a5fa,
      transparent: true,
      opacity: 0.18,
    });
    const topLeftRail = new THREE.Mesh(topRailGeo, topRailMat);
    topLeftRail.position.set(ARENA_CONFIG.minX, ARENA_CONFIG.height * 0.72, centerZ);
    const topRightRail = new THREE.Mesh(topRailGeo, topRailMat);
    topRightRail.position.set(ARENA_CONFIG.maxX, ARENA_CONFIG.height * 0.72, centerZ);
    staticGroup.add(topLeftRail, topRightRail);

    // Defense line marker clearly visible in first-person view at z = defenseLineZ.
    const defenseMat = new THREE.MeshStandardMaterial({
      color: 0xff3b5c,
      emissive: 0xf43f5e,
      emissiveIntensity: 0.65,
      roughness: 0.52,
      metalness: 0.35,
      envMapIntensity: 0.65,
      transparent: true,
      opacity: 0.9,
    });
    const defenseGeo = new THREE.BoxGeometry(ARENA_CONFIG.width, 0.08, 0.24);
    const defenseLine = new THREE.Mesh(defenseGeo, defenseMat);
    defenseLine.position.set(0, 0.06, ARENA_CONFIG.defenseLineZ);
    defenseLine.name = 'defense-line';
    staticGroup.add(defenseLine);

    const pylonGeo = new THREE.BoxGeometry(0.22, 2.0, 0.22);
    const leftPylon = new THREE.Mesh(pylonGeo, defenseMat);
    leftPylon.position.set(ARENA_CONFIG.minX, 1.0, ARENA_CONFIG.defenseLineZ);
    leftPylon.name = 'defense-line-pylon-left';
    const rightPylon = new THREE.Mesh(pylonGeo, defenseMat);
    rightPylon.position.set(ARENA_CONFIG.maxX, 1.0, ARENA_CONFIG.defenseLineZ);
    rightPylon.name = 'defense-line-pylon-right';
    staticGroup.add(leftPylon, rightPylon);

    this.scene.add(staticGroup);

    // Scrolling cross-bars moving in +Z to deliver continuous forward-motion sensation.
    const scrollingGroup = new THREE.Group();
    scrollingGroup.name = 'arena-scrolling-grid';
    const barVertices: number[] = [];
    for (
      let z = minZ - ARENA_CONFIG.gridCellSpacing;
      z <= maxZ + ARENA_CONFIG.gridCellSpacing;
      z += ARENA_CONFIG.gridCellSpacing
    ) {
      barVertices.push(ARENA_CONFIG.minX, 0.01, z, ARENA_CONFIG.maxX, 0.01, z);
    }
    const barGeo = new THREE.BufferGeometry();
    barGeo.setAttribute('position', new THREE.Float32BufferAttribute(barVertices, 3));
    const barMat = new THREE.LineBasicMaterial({
      color: 0x3b82f6,
      transparent: true,
      opacity: 0.24,
    });
    scrollingGroup.add(new THREE.LineSegments(barGeo, barMat));

    return scrollingGroup;
  }

  private createInvaderMeshes(
    initialState: SceneState,
    invadersByRow: readonly THREE.Group[],
  ): {
    group: THREE.Group;
    meshes: THREE.Group[];
  } {
    const group = new THREE.Group();
    group.name = 'invader-formation';

    interface RowMaterialSet {
      primary: THREE.MeshStandardMaterial;
      accent: THREE.MeshStandardMaterial;
      visor: THREE.MeshStandardMaterial;
      thruster: THREE.MeshStandardMaterial;
    }

    const accentMaterial = new THREE.MeshStandardMaterial({
      color: 0x2b3648,
      emissive: 0x090f1c,
      emissiveIntensity: 0.16,
      roughness: 0.48,
      metalness: 0.78,
      normalMap: this.proceduralTextures.hullNormal,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: this.proceduralTextures.hullRoughness,
      metalnessMap: this.proceduralTextures.hullMetalness,
      envMapIntensity: 0.85,
    });

    const rowMaterialSets: RowMaterialSet[] = INVADER_ROW_PALETTE.map((palette) => ({
      primary: new THREE.MeshStandardMaterial({
        color: palette.colorHex,
        emissive: palette.emissiveHex,
        emissiveIntensity: palette.emissiveIntensity,
        roughness: 0.44,
        metalness: 0.78,
        normalMap: this.proceduralTextures.hullNormal,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: this.proceduralTextures.hullRoughness,
        metalnessMap: this.proceduralTextures.hullMetalness,
        envMapIntensity: 0.85,
      }),
      accent: accentMaterial,
      visor: new THREE.MeshStandardMaterial({
        color: palette.visorHex,
        emissive: palette.visorHex,
        emissiveIntensity: 3.2,
        roughness: 0.18,
        metalness: 0.25,
      }),
      thruster: new THREE.MeshStandardMaterial({
        color: palette.thrusterHex,
        emissive: palette.thrusterHex,
        emissiveIntensity: 4.8,
        roughness: 0.2,
        metalness: 0.25,
      }),
    }));

    const meshes: THREE.Group[] = [];
    for (let i = 0; i < initialState.formation.invaders.length; i++) {
      const inv = initialState.formation.invaders[i];
      const palette = getInvaderRowPalette(inv.row);
      const prototype = invadersByRow[palette.row] ?? invadersByRow[invadersByRow.length - 1];
      const matSet = rowMaterialSets[palette.row] ?? rowMaterialSets[rowMaterialSets.length - 1];

      const ship = prototype.clone(true);
      ship.name = `invader-${inv.id}`;
      ship.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) {
          return;
        }
        const partName = mesh.name || (mesh.material as THREE.Material)?.name || '';
        if (partName.includes('visor')) {
          mesh.material = matSet.visor;
          mesh.castShadow = false;
          mesh.receiveShadow = true;
        } else if (partName.includes('thruster')) {
          mesh.material = matSet.thruster;
          mesh.castShadow = false;
          mesh.receiveShadow = true;
        } else if (partName.includes('accent')) {
          mesh.material = matSet.accent;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        } else {
          mesh.material = matSet.primary;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        }
      });

      ship.position.set(inv.x, inv.y, inv.z);
      meshes.push(ship);
      group.add(ship);
    }

    return { group, meshes };
  }

  private createBarrierMeshes(
    initialState: SceneState,
    barrierPrototype: THREE.Group,
  ): {
    group: THREE.Group;
    meshes: THREE.Group[];
    materials: THREE.MeshStandardMaterial[];
  } {
    const group = new THREE.Group();
    group.name = 'barrier-shields';

    const meshes: THREE.Group[] = [];
    const materials: THREE.MeshStandardMaterial[] = [];

    for (let i = 0; i < initialState.barriers.length; i++) {
      const b = initialState.barriers[i];
      const appearance = computeBarrierFissureIntensity(b.hp, b.maxHp);
      const damageRatio = b.maxHp > 0 ? Math.max(0, Math.min(1, 1 - b.hp / b.maxHp)) : 0;
      const fissureHdrBoost = b.hp < b.maxHp ? 1.0 + damageRatio * 9.5 : 1.0;
      const mat = new THREE.MeshStandardMaterial({
        color: appearance.albedoHex,
        map: this.proceduralTextures.rockAlbedo,
        normalMap: this.proceduralTextures.rockNormal,
        normalScale: new THREE.Vector2(1.15, 1.15),
        roughnessMap: this.proceduralTextures.rockRoughness,
        roughness: 0.92,
        metalness: 0.12,
        envMapIntensity: 0.7,
        emissiveMap: this.proceduralTextures.fissureEmissive,
        emissive: appearance.fissureHex,
        emissiveIntensity: appearance.emissiveIntensity * fissureHdrBoost,
      });
      if (b.hp < b.maxHp) {
        mat.emissive.lerp(this.moltenAmberColor, 0.45);
      }

      const asteroid = barrierPrototype.clone(true);
      asteroid.name = `barrier-${b.id}`;
      asteroid.position.set(b.x, b.y, b.z);
      asteroid.scale.set(b.halfWidth, b.halfHeight, b.halfDepth);
      // 180-degree alternating yaw preserves exact AABB extents while adding visual variety.
      asteroid.rotation.set(0, i % 2 === 1 ? Math.PI : 0, 0);
      asteroid.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.material = mat;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        }
      });

      meshes.push(asteroid);
      materials.push(mat);
      group.add(asteroid);
    }

    return { group, meshes, materials };
  }

  private createProjectilePools(): {
    group: THREE.Group;
    playerMeshes: THREE.Mesh[];
    enemyMeshes: THREE.Mesh[];
    enemySafeMat: THREE.MeshBasicMaterial;
    enemyThreatMat: THREE.MeshBasicMaterial;
  } {
    const group = new THREE.Group();
    group.name = 'projectile-pools';

    const playerGeo = new THREE.CapsuleGeometry(0.11, 0.9, 6, 8);
    playerGeo.rotateX(Math.PI / 2);
    const playerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x38f8ff).multiplyScalar(3.4),
    });

    const playerMeshes: THREE.Mesh[] = [];
    for (let i = 0; i < PLAYER_PROJECTILE_POOL_SIZE; i++) {
      const mesh = new THREE.Mesh(playerGeo, playerMat);
      mesh.visible = false;
      mesh.name = `player-projectile-${i}`;
      playerMeshes.push(mesh);
      group.add(mesh);
    }

    const enemyGeo = new THREE.CapsuleGeometry(0.14, 0.72, 6, 8);
    enemyGeo.rotateX(Math.PI / 2);
    const enemySafeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xa3e635).multiplyScalar(2.5),
    });
    const enemyThreatMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff2a3c).multiplyScalar(3.9),
    });

    const enemyMeshes: THREE.Mesh[] = [];
    for (let i = 0; i < ENEMY_PROJECTILE_POOL_SIZE; i++) {
      const mesh = new THREE.Mesh(enemyGeo, enemySafeMat);
      mesh.visible = false;
      mesh.name = `enemy-projectile-${i}`;
      enemyMeshes.push(mesh);
      group.add(mesh);
    }

    return { group, playerMeshes, enemyMeshes, enemySafeMat, enemyThreatMat };
  }

  private createThreatIndicatorPools(): {
    group: THREE.Group;
    rings: THREE.Mesh[];
    beams: THREE.Line[];
    beamAttrs: THREE.BufferAttribute[];
  } {
    const group = new THREE.Group();
    group.name = 'threat-indicator-pools';

    // RingGeometry(..., 4) places vertices at 0/90/180/270 deg -> crisp tactical diamond (◇).
    const ringGeo = new THREE.RingGeometry(0.42, 0.56, 4);
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff3344).multiplyScalar(3.1),
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const rings: THREE.Mesh[] = [];
    for (let i = 0; i < THREAT_RING_POOL_SIZE; i++) {
      const mesh = new THREE.Mesh(ringGeo, ringMat);
      mesh.visible = false;
      mesh.name = `threat-ring-${i}`;
      mesh.renderOrder = 4;
      rings.push(mesh);
      group.add(mesh);
    }

    const beamMat = new THREE.LineBasicMaterial({
      color: 0xff4d4d,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const beams: THREE.Line[] = [];
    const beamAttrs: THREE.BufferAttribute[] = [];
    for (let i = 0; i < THREAT_BEAM_POOL_SIZE; i++) {
      const positions = new Float32Array(6);
      const attr = new THREE.BufferAttribute(positions, 3);
      attr.setUsage(THREE.DynamicDrawUsage);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', attr);
      const line = new THREE.Line(geo, beamMat);
      line.frustumCulled = false;
      line.visible = false;
      line.name = `threat-beam-${i}`;
      line.renderOrder = 3;
      beams.push(line);
      beamAttrs.push(attr);
      group.add(line);
    }

    return { group, rings, beams, beamAttrs };
  }

  private createTargetLockBracket(): THREE.LineSegments {
    const s = 1.0;
    const c = 0.62;
    const verts = new Float32Array([
      // Top-left corner
      -s, s, 0, -c, s, 0, -s, s, 0, -s, c, 0,
      // Top-right corner
      s, s, 0, c, s, 0, s, s, 0, s, c, 0,
      // Bottom-left corner
      -s, -s, 0, -c, -s, 0, -s, -s, 0, -s, -c, 0,
      // Bottom-right corner
      s, -s, 0, c, -s, 0, s, -s, 0, s, -c, 0,
    ]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0x38f8ff,
      transparent: true,
      opacity: 0.78,
      depthTest: false,
      depthWrite: false,
    });
    const bracket = new THREE.LineSegments(geo, mat);
    bracket.name = 'target-lock-bracket';
    bracket.visible = false;
    bracket.renderOrder = 5;
    return bracket;
  }

  public spawnBurst(x: number, y: number, z: number, colorHex: number, count = 12): void {
    if (this.disposed) {
      return;
    }
    this.vfxSystem.spawnImpactBurst(x, y, z, colorHex, count);
  }

  public spawnExplosion(x: number, y: number, z: number, colorHex: number): void {
    if (this.disposed) {
      return;
    }
    this.vfxSystem.spawnExplosion(x, y, z, colorHex);
  }

  public triggerTrauma(amount: number): void {
    if (this.disposed) {
      return;
    }
    addTrauma(this.cameraFeelState, amount);
  }

  public getCameraTrauma(): number {
    return this.cameraFeelState.trauma;
  }

  public getCameraBankRoll(): number {
    return this.cameraFeelState.bankAngleRad;
  }

  public resetEffects(): void {
    if (this.disposed) {
      return;
    }
    this.vfxSystem.reset();
    resetCameraFeelState(this.cameraFeelState);
    computeCameraOffsetsInto(this.cameraFeelState, this.cameraOffsets);
    this.cockpitRig.reset();
    for (let i = 0; i < this.threatRingMeshes.length; i++) {
      this.threatRingMeshes[i].visible = false;
    }
    for (let i = 0; i < this.threatBeamLines.length; i++) {
      this.threatBeamLines[i].visible = false;
    }
    this.targetLockMesh.visible = false;
  }

  public sync(
    state: Readonly<SceneState>,
    dt = 0,
    moveAxis = 0,
    threat?: Readonly<ThreatAssessment>,
  ): void {
    if (this.disposed) {
      return;
    }

    stepCameraFeel(this.cameraFeelState, dt, moveAxis);
    computeCameraOffsetsInto(this.cameraFeelState, this.cameraOffsets);

    this.camera.position.set(
      state.camera.position.x + this.cameraOffsets.shakePosX,
      state.camera.position.y + this.cameraOffsets.shakePosY,
      state.camera.position.z + this.cameraOffsets.shakePosZ,
    );
    this.camera.rotation.y = state.camera.yaw + this.cameraOffsets.shakeYaw;
    this.camera.rotation.x = state.camera.pitch + this.cameraOffsets.shakePitch;
    this.camera.rotation.z = this.cameraOffsets.totalRollRad;

    if (this.camera.fov !== state.camera.fov) {
      this.camera.fov = state.camera.fov;
      this.camera.updateProjectionMatrix();
    }

    const stars = state.stars;
    const count = Math.min(stars.length, this.starPositions.length / 3);
    for (let i = 0; i < count; i++) {
      const star = stars[i];
      const idx = i * 3;
      this.starPositions[idx] = star.x;
      this.starPositions[idx + 1] = star.y;
      this.starPositions[idx + 2] = star.z;

      const b = star.brightness;
      this.starColors[idx] = b * 0.85;
      this.starColors[idx + 1] = b * 0.92;
      this.starColors[idx + 2] = b;
    }
    this.starPositionAttr.needsUpdate = true;
    this.starColorAttr.needsUpdate = true;

    this.scrollingGridGroup.position.z = state.gridScrollOffset;
    this.orbitalEnvironment.update(state.elapsedTime);

    const invaders = state.formation.invaders;
    const invCount = Math.min(invaders.length, this.invaderMeshes.length);
    const aimDir = getAimDirectionInto(state.camera.yaw, state.camera.pitch, this.scratchAimDir);
    let lockedIdx = -1;
    let lockedDistSq = Infinity;
    let lockedBobY = 0;

    for (let i = 0; i < invCount; i++) {
      const inv = invaders[i];
      const mesh = this.invaderMeshes[i];
      const isDevouring =
        state.devouringInvaderId === inv.id &&
        (state.phase === 'devouring' ||
          (state.phase === 'gameover' && state.gameOverReason === 'devoured'));
      mesh.visible = inv.alive || isDevouring;
      if (inv.alive) {
        if (isDevouring) {
          const progress = 1 - Math.max(0, state.devourTimer / ARENA_CONFIG.devourDuration);
          const scale = 1 + progress * 2.8;
          mesh.scale.set(scale, scale, scale);
          mesh.position.set(inv.x, inv.y, inv.z);
          mesh.rotation.set(0, 0, 0);
        } else {
          mesh.scale.set(1, 1, 1);
          const bob = Math.sin(state.elapsedTime * 2.8 + inv.col * 0.55 + inv.row * 0.8) * 0.12;
          const posY = inv.y + bob;
          mesh.position.set(inv.x, posY, inv.z);
          mesh.rotation.z =
            -state.formation.direction * 0.14 + Math.sin(state.elapsedTime * 3.1 + inv.col) * 0.04;
          mesh.rotation.x = 0.09 + Math.cos(state.elapsedTime * 2.2 + inv.row) * 0.03;

          if (state.phase === 'playing') {
            const ox = inv.x - state.camera.position.x;
            const oy = posY - state.camera.position.y;
            const oz = inv.z - state.camera.position.z;
            const proj = ox * aimDir.x + oy * aimDir.y + oz * aimDir.z;
            if (proj > 2) {
              const px = ox - aimDir.x * proj;
              const py = oy - aimDir.y * proj;
              const pz = oz - aimDir.z * proj;
              const perpSq = px * px + py * py + pz * pz;
              const lockRadius = inv.radius * 1.45;
              if (perpSq <= lockRadius * lockRadius && perpSq < lockedDistSq) {
                lockedDistSq = perpSq;
                lockedIdx = i;
                lockedBobY = posY;
              }
            }
          }
        }
      }
    }

    if (lockedIdx !== -1) {
      const inv = invaders[lockedIdx];
      const pulse = 1.0 + 0.06 * Math.sin(state.elapsedTime * 9.0);
      const bracketScale = inv.radius * 1.08 * pulse;
      this.targetLockMesh.position.set(inv.x, lockedBobY, inv.z);
      this.targetLockMesh.scale.set(bracketScale, bracketScale, 1);
      this.targetLockMesh.lookAt(this.camera.position);
      this.targetLockMesh.visible = true;
    } else {
      this.targetLockMesh.visible = false;
    }

    const barriers = state.barriers;
    const barrierCount = Math.min(barriers.length, this.barrierMeshes.length);
    for (let i = 0; i < barrierCount; i++) {
      const b = barriers[i];
      if (b.hp === this.barrierLastHps[i]) {
        continue;
      }
      this.barrierLastHps[i] = b.hp;
      const mesh = this.barrierMeshes[i];
      const mat = this.barrierMaterials[i];
      mesh.visible = b.hp > 0;
      if (b.hp > 0) {
        const ratio = b.hp / b.maxHp;
        const shrink = 0.62 + 0.38 * ratio;
        mesh.scale.set(b.halfWidth * shrink, b.halfHeight * shrink, b.halfDepth * shrink);
        const appearance = computeBarrierFissureIntensity(b.hp, b.maxHp);
        const damageRatio = b.maxHp > 0 ? Math.max(0, Math.min(1, 1 - b.hp / b.maxHp)) : 0;
        const fissureHdrBoost = b.hp < b.maxHp ? 1.0 + damageRatio * 9.5 : 1.0;
        mat.color.setHex(appearance.albedoHex);
        mat.emissive.setHex(appearance.fissureHex);
        if (b.hp < b.maxHp) {
          mat.emissive.lerp(this.moltenAmberColor, 0.45);
        }
        mat.emissiveIntensity = appearance.emissiveIntensity * fissureHdrBoost;
      }
    }

    this.cockpitRig.sync(state, this.cameraOffsets, dt, threat);

    const projectiles = state.projectiles;
    let playerPoolIdx = 0;
    let enemyPoolIdx = 0;
    for (let i = 0; i < projectiles.length; i++) {
      const projectile = projectiles[i];
      if (!projectile.active) {
        continue;
      }

      let mesh: THREE.Mesh | undefined;
      if (projectile.owner === 'player') {
        if (playerPoolIdx < this.playerProjectileMeshes.length) {
          mesh = this.playerProjectileMeshes[playerPoolIdx];
          playerPoolIdx += 1;
        }
      } else if (enemyPoolIdx < this.enemyProjectileMeshes.length) {
        mesh = this.enemyProjectileMeshes[enemyPoolIdx];
        const isThreat = Boolean(threat && isProjectileThreatening(threat, projectile.id));
        const targetMat = isThreat ? this.enemyThreatProjectileMat : this.enemySafeProjectileMat;
        if (mesh.material !== targetMat) {
          mesh.material = targetMat;
        }
        if (isThreat) {
          mesh.scale.set(1.45, 1.45, 1.35);
        } else {
          mesh.scale.set(1, 1, 1);
        }
        enemyPoolIdx += 1;
      }

      if (!mesh) {
        continue;
      }

      mesh.position.set(projectile.x, projectile.y, projectile.z);
      this.tempLookTarget.set(
        projectile.x + projectile.vx,
        projectile.y + projectile.vy,
        projectile.z + projectile.vz,
      );
      mesh.lookAt(this.tempLookTarget);
      mesh.visible = true;
    }

    for (let i = playerPoolIdx; i < this.playerProjectileMeshes.length; i++) {
      this.playerProjectileMeshes[i].visible = false;
    }
    for (let i = enemyPoolIdx; i < this.enemyProjectileMeshes.length; i++) {
      this.enemyProjectileMeshes[i].visible = false;
    }

    // Threat 3D warning diamond rings & subtle predicted trajectory beams (zero allocations)
    const activeThreatCount =
      state.phase === 'playing' && threat ? Math.min(threat.threatCount, this.threatRingMeshes.length) : 0;
    for (let i = 0; i < activeThreatCount; i++) {
      const bolt = threat!.bolts[i];
      const ring = this.threatRingMeshes[i];
      const pulse = 1.0 + 0.32 * Math.sin(state.elapsedTime * 14 + i) + bolt.urgency * 0.48;
      ring.position.set(bolt.x, bolt.y, bolt.z);
      ring.scale.set(pulse, pulse, 1);
      ring.lookAt(this.camera.position);
      ring.visible = true;
    }
    for (let i = activeThreatCount; i < this.threatRingMeshes.length; i++) {
      this.threatRingMeshes[i].visible = false;
    }

    let beamIdx = 0;
    if (state.phase === 'playing' && threat) {
      const targetZ = state.player.z - 1.2;
      for (let i = 0; i < threat.threatCount && beamIdx < this.threatBeamLines.length; i++) {
        const bolt = threat.bolts[i];
        if (bolt.urgency <= 0.12 || bolt.z >= targetZ || bolt.vz <= 0.01) {
          continue;
        }
        const tToTarget = (targetZ - bolt.z) / bolt.vz;
        const attr = this.threatBeamAttrs[beamIdx];
        const arr = attr.array as Float32Array;
        arr[0] = bolt.x;
        arr[1] = bolt.y;
        arr[2] = bolt.z;
        arr[3] = bolt.x + bolt.vx * tToTarget;
        arr[4] = bolt.y + bolt.vy * tToTarget;
        arr[5] = targetZ;
        attr.needsUpdate = true;
        this.threatBeamLines[beamIdx].visible = true;
        beamIdx += 1;
      }
    }
    for (let i = beamIdx; i < this.threatBeamLines.length; i++) {
      this.threatBeamLines[i].visible = false;
    }

    this.vfxSystem.update(dt, state.projectiles, state.formation.invaders, threat);
  }

  public setPostProcessSettings(partial: Partial<PostProcessSettings>): PostProcessSettings {
    return this.postProcessing.applySettings(partial);
  }

  public getPostProcessSettings(): PostProcessSettings {
    return this.postProcessing.getSettings();
  }

  public applyQualityPreset(profile: QualityProfile): void {
    if (this.disposed) {
      return;
    }
    this.currentQualityProfile = profile;

    const { width, height } = this.getViewportSize();
    const pixelRatio = Math.min(window.devicePixelRatio || 1, profile.maxPixelRatio);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height);
    this.postProcessing.setSize(width, height, pixelRatio);

    this.vfxSystem.setDensityMultiplier(profile.particleDensity);
    this.postProcessing.applySettings({
      enabled: profile.postProcessingEnabled,
      bloomEnabled: profile.bloomEnabled,
      vignetteEnabled: profile.vignetteEnabled,
      chromaticAberrationEnabled: profile.chromaticAberrationEnabled,
    });

    this.renderer.shadowMap.enabled = profile.shadowsEnabled;
    this.orbitalEnvironment.setQualitySettings(
      profile.shadowsEnabled,
      profile.shadowMapSize,
      profile.environmentIntensity,
    );
    this.renderer.shadowMap.needsUpdate = true;
  }

  public getQualityProfile(): QualityProfile {
    return this.currentQualityProfile;
  }

  public getPixelRatio(): number {
    return this.renderer.getPixelRatio();
  }

  public getRenderMetrics(): RenderMetrics {
    return {
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
    };
  }

  public syncAudioListener(audioManager: AudioManager): void {
    if (this.disposed) {
      return;
    }
    this.camera.getWorldPosition(this.listenerPos);
    this.camera.getWorldDirection(this.listenerForward);
    this.listenerUp.copy(this.camera.up).applyQuaternion(this.camera.quaternion).normalize();
    audioManager.updateListener(
      this.listenerPos.x,
      this.listenerPos.y,
      this.listenerPos.z,
      this.listenerForward.x,
      this.listenerForward.y,
      this.listenerForward.z,
      this.listenerUp.x,
      this.listenerUp.y,
      this.listenerUp.z,
    );
  }

  public render(): void {
    if (this.disposed) {
      return;
    }
    this.renderer.info.reset();
    if (this.postProcessing.isEnabled()) {
      this.postProcessing.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  public getDomElement(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  private readonly handleResize = (): void => {
    if (this.disposed) {
      return;
    }
    const { width, height } = this.getViewportSize();
    const pixelRatio = Math.min(
      window.devicePixelRatio || 1,
      this.currentQualityProfile.maxPixelRatio,
    );
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height);
    this.postProcessing.setSize(width, height, pixelRatio);
  };

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    window.removeEventListener('resize', this.handleResize);

    // Dispose post-processing targets/passes before destroying renderer/context.
    this.postProcessing.dispose();

    // Dispose orbital environment, cockpit rig, and VFX pools before the scene traverse.
    this.orbitalEnvironment.dispose();
    this.cockpitRig.dispose();
    this.vfxSystem.dispose();

    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>([
      this.enemySafeProjectileMat,
      this.enemyThreatProjectileMat,
    ]);
    const textures = new Set<THREE.Texture>();

    this.scene.traverse((object) => {
      const disposableObject = object as {
        geometry?: THREE.BufferGeometry;
        material?: THREE.Material | THREE.Material[];
      };

      if (disposableObject.geometry && !this.sharedPrototypeGeometries.has(disposableObject.geometry)) {
        geometries.add(disposableObject.geometry);
      }

      const mats = Array.isArray(disposableObject.material)
        ? disposableObject.material
        : disposableObject.material
          ? [disposableObject.material]
          : [];

      for (const mat of mats) {
        materials.add(mat);
        const record = mat as unknown as Record<string, unknown>;
        for (const slot of TEXTURE_SLOTS) {
          const tex = record[slot];
          if (tex instanceof THREE.Texture && !this.proceduralTextures.ownsTexture(tex)) {
            textures.add(tex);
          }
        }
      }
    });

    for (const texture of textures) {
      texture.dispose();
    }
    for (const geometry of geometries) {
      geometry.dispose();
    }
    for (const material of materials) {
      material.dispose();
    }

    this.renderer.dispose();
    this.renderer.forceContextLoss();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
