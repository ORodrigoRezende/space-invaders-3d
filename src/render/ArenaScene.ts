import * as THREE from 'three';
import {
  INVADER_ROW_PALETTE,
  computeBarrierFissureIntensity,
  getInvaderRowPalette,
} from '../core/assetCatalog';
import { ARENA_CONFIG } from '../core/config';
import { LIGHTING_CONFIG } from '../core/lightingConfig';
import type { PostProcessSettings } from '../core/postProcessConfig';
import type { SceneState } from '../core/sceneState';
import type { LoadedModels } from './ModelLoader';
import { OrbitalEnvironment } from './OrbitalEnvironment';
import { PostProcessingPipeline } from './PostProcessingPipeline';
import type { ProceduralTextures } from './ProceduralTextures';

const PLAYER_PROJECTILE_POOL_SIZE = 8;
const ENEMY_PROJECTILE_POOL_SIZE = 16;
const EXPLOSION_PARTICLE_COUNT = 72;
const TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'alphaMap',
] as const;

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
  private readonly cockpitGroup: THREE.Group;
  private readonly cockpitTrimMaterial: THREE.MeshStandardMaterial;
  private readonly invaderMeshes: THREE.Group[];
  private readonly barrierMeshes: THREE.Group[];
  private readonly barrierMaterials: THREE.MeshStandardMaterial[];
  private readonly playerProjectileMeshes: THREE.Mesh[];
  private readonly enemyProjectileMeshes: THREE.Mesh[];
  private readonly particleMesh: THREE.InstancedMesh;
  private readonly particlePos = new Float32Array(EXPLOSION_PARTICLE_COUNT * 3);
  private readonly particleVel = new Float32Array(EXPLOSION_PARTICLE_COUNT * 3);
  private readonly particleLife = new Float32Array(EXPLOSION_PARTICLE_COUNT);
  private readonly particleMaxLife = new Float32Array(EXPLOSION_PARTICLE_COUNT);
  private particleCursor = 0;
  private readonly tempLookTarget = new THREE.Vector3();
  private readonly tempDummy = new THREE.Object3D();
  private readonly tempColor = new THREE.Color();
  private readonly moltenAmberColor = new THREE.Color(0xff9a2e);
  private disposed = false;

  constructor(
    container: HTMLElement,
    initialState: SceneState,
    models: LoadedModels,
    textures: ProceduralTextures,
  ) {
    this.container = container;
    this.proceduralTextures = textures;
    this.sharedPrototypeGeometries = models.prototypeGeometries;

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
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = LIGHTING_CONFIG.toneMappingExposure;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
    this.scene.add(barrierResources.group);

    const projectileResources = this.createProjectilePools();
    this.playerProjectileMeshes = projectileResources.playerMeshes;
    this.enemyProjectileMeshes = projectileResources.enemyMeshes;
    this.scene.add(projectileResources.group);

    this.particleMesh = this.createParticlePool();
    this.scene.add(this.particleMesh);

    const cockpitResources = this.createCockpitFrame(models.cockpitPrototype);
    this.cockpitGroup = cockpitResources.group;
    this.cockpitTrimMaterial = cockpitResources.trimMaterial;
    this.camera.add(this.cockpitGroup);
    this.scene.add(this.camera);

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

  private createCockpitFrame(cockpitPrototype: THREE.Group): {
    group: THREE.Group;
    trimMaterial: THREE.MeshStandardMaterial;
  } {
    const group = new THREE.Group();
    group.name = 'fps-cockpit-frame';

    const dashMat = new THREE.MeshStandardMaterial({
      color: 0x161f30,
      emissive: 0x050a14,
      emissiveIntensity: 0.12,
      roughness: 0.82,
      metalness: 0.14,
      normalMap: this.proceduralTextures.cockpitNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: this.proceduralTextures.cockpitRoughness,
      envMapIntensity: 0.55,
    });

    const strutMat = new THREE.MeshStandardMaterial({
      color: 0x243146,
      emissive: 0x070d1a,
      emissiveIntensity: 0.12,
      roughness: 0.64,
      metalness: 0.45,
      normalMap: this.proceduralTextures.cockpitNormal,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: this.proceduralTextures.hullRoughness,
      metalnessMap: this.proceduralTextures.hullMetalness,
      envMapIntensity: 0.65,
    });

    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.55,
      roughness: 0.55,
      metalness: 0.25,
      envMapIntensity: 0.55,
      transparent: true,
      opacity: 0.86,
    });

    const modelClone = cockpitPrototype.clone(true);
    modelClone.name = 'cockpit-glb-model';
    modelClone.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) {
        return;
      }
      const partName = mesh.name || (mesh.material as THREE.Material)?.name || '';
      if (partName.includes('trim')) {
        mesh.material = trimMat;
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
    group.add(modelClone);

    // Minimalist cyan crosshair aligned with camera forward axis (-Z).
    const crosshairGroup = new THREE.Group();
    crosshairGroup.name = 'fps-crosshair';
    crosshairGroup.position.set(0, 0, -1.1);

    const crosshairMat = new THREE.MeshBasicMaterial({
      color: 0x38f8ff,
      transparent: true,
      opacity: 0.9,
      depthTest: false,
      depthWrite: false,
    });
    const tickGeoH = new THREE.BoxGeometry(0.022, 0.0035, 0.002);
    const tickGeoV = new THREE.BoxGeometry(0.0035, 0.022, 0.002);
    const centerDotGeo = new THREE.BoxGeometry(0.0055, 0.0055, 0.002);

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
    group.add(crosshairGroup);

    return { group, trimMaterial: trimMat };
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
    const enemyMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xa3e635).multiplyScalar(3.4),
    });

    const enemyMeshes: THREE.Mesh[] = [];
    for (let i = 0; i < ENEMY_PROJECTILE_POOL_SIZE; i++) {
      const mesh = new THREE.Mesh(enemyGeo, enemyMat);
      mesh.visible = false;
      mesh.name = `enemy-projectile-${i}`;
      enemyMeshes.push(mesh);
      group.add(mesh);
    }

    return { group, playerMeshes, enemyMeshes };
  }

  private createParticlePool(): THREE.InstancedMesh {
    const geo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const mesh = new THREE.InstancedMesh(geo, mat, EXPLOSION_PARTICLE_COUNT);
    mesh.name = 'explosion-particles';
    mesh.frustumCulled = false;

    this.tempDummy.scale.set(0, 0, 0);
    this.tempDummy.position.set(0, -100, 0);
    this.tempDummy.updateMatrix();
    this.tempColor.setHex(0xffffff);

    for (let i = 0; i < EXPLOSION_PARTICLE_COUNT; i++) {
      mesh.setMatrixAt(i, this.tempDummy.matrix);
      mesh.setColorAt(i, this.tempColor);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }

    return mesh;
  }

  public spawnBurst(x: number, y: number, z: number, colorHex: number, count = 12): void {
    if (this.disposed) {
      return;
    }
    this.tempColor.setHex(colorHex).multiplyScalar(3.2);
    const safeCount = Math.min(count, EXPLOSION_PARTICLE_COUNT);
    for (let i = 0; i < safeCount; i++) {
      const idx = this.particleCursor;
      this.particleCursor = (this.particleCursor + 1) % EXPLOSION_PARTICLE_COUNT;
      const p3 = idx * 3;

      this.particlePos[p3] = x;
      this.particlePos[p3 + 1] = y;
      this.particlePos[p3 + 2] = z;

      const angle = (Math.PI * 2 * i) / safeCount + Math.random() * 0.5;
      const speed = 3.5 + Math.random() * 7.5;
      this.particleVel[p3] = Math.cos(angle) * speed;
      this.particleVel[p3 + 1] = (Math.random() - 0.3) * speed;
      this.particleVel[p3 + 2] = Math.sin(angle) * speed;

      const life = 0.35 + Math.random() * 0.3;
      this.particleLife[idx] = life;
      this.particleMaxLife[idx] = life;
      this.particleMesh.setColorAt(idx, this.tempColor);
    }
    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  private updateParticles(dt: number): void {
    if (dt <= 0) {
      return;
    }
    let anyUpdated = false;
    for (let i = 0; i < EXPLOSION_PARTICLE_COUNT; i++) {
      if (this.particleLife[i] <= 0) {
        continue;
      }
      anyUpdated = true;
      this.particleLife[i] = Math.max(0, this.particleLife[i] - dt);
      const p3 = i * 3;

      if (this.particleLife[i] === 0) {
        this.tempDummy.scale.set(0, 0, 0);
        this.tempDummy.position.set(0, -100, 0);
      } else {
        this.particlePos[p3] += this.particleVel[p3] * dt;
        this.particlePos[p3 + 1] += this.particleVel[p3 + 1] * dt;
        this.particlePos[p3 + 2] += this.particleVel[p3 + 2] * dt;
        this.particleVel[p3 + 1] -= 5.0 * dt;

        const ratio = this.particleLife[i] / this.particleMaxLife[i];
        const scale = ratio * 1.4;
        this.tempDummy.position.set(
          this.particlePos[p3],
          this.particlePos[p3 + 1],
          this.particlePos[p3 + 2],
        );
        this.tempDummy.scale.set(scale, scale, scale);
      }
      this.tempDummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this.tempDummy.matrix);
    }

    if (anyUpdated) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }
  }

  public sync(state: Readonly<SceneState>, dt = 0): void {
    if (this.disposed) {
      return;
    }

    this.camera.position.set(
      state.camera.position.x,
      state.camera.position.y,
      state.camera.position.z,
    );
    this.camera.rotation.y = state.camera.yaw;
    this.camera.rotation.x = state.camera.pitch;
    this.camera.rotation.z = 0;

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
        } else {
          mesh.scale.set(1, 1, 1);
          const bob = Math.sin(state.elapsedTime * 2.8 + inv.col * 0.55 + inv.row * 0.8) * 0.12;
          mesh.position.set(inv.x, inv.y + bob, inv.z);
        }
      }
    }

    const barriers = state.barriers;
    const barrierCount = Math.min(barriers.length, this.barrierMeshes.length);
    for (let i = 0; i < barrierCount; i++) {
      const b = barriers[i];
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

    if (state.damageFlashTimer > 0) {
      this.cockpitTrimMaterial.color.setHex(0xff3b5c);
      this.cockpitTrimMaterial.emissive.setHex(0xf43f5e);
      this.cockpitTrimMaterial.emissiveIntensity = 2.4;
    } else {
      this.cockpitTrimMaterial.color.setHex(0x38bdf8);
      this.cockpitTrimMaterial.emissive.setHex(0x0ea5e9);
      this.cockpitTrimMaterial.emissiveIntensity = 0.55;
    }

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

    this.updateParticles(dt);
  }

  public setPostProcessSettings(partial: Partial<PostProcessSettings>): PostProcessSettings {
    return this.postProcessing.applySettings(partial);
  }

  public getPostProcessSettings(): PostProcessSettings {
    return this.postProcessing.getSettings();
  }

  public render(): void {
    if (this.disposed) {
      return;
    }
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
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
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

    // Dispose orbital environment first so its group is detached before the scene traverse.
    this.orbitalEnvironment.dispose();

    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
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
