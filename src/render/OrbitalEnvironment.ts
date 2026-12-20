import * as THREE from 'three';
import {
  LIGHTING_CONFIG,
  computePlanetRotation,
  normalizeVec3,
} from '../core/lightingConfig';

const SKYBOX_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKYBOX_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uSunDir;
  varying vec3 vWorldDir;

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float nebulaPattern(vec3 d) {
    float bandArg = abs(d.y + d.x * 0.35 - 0.08) * 3.1;
    float band = exp(-(bandArg * bandArg));
    float w1 = sin(d.x * 5.2 + d.z * 3.7) * 0.5 + 0.5;
    float w2 = sin(d.y * 8.4 - d.z * 6.1 + d.x * 2.5) * 0.5 + 0.5;
    float w3 = sin((d.x + d.y) * 11.3 + d.z * 7.8) * 0.5 + 0.5;
    return band * (0.45 * w1 + 0.35 * w2 + 0.2 * w3);
  }

  void main() {
    vec3 dir = normalize(vWorldDir);

    // Deep orbital void gradient (authored in sRGB-tuned weights, then converted to linear)
    vec3 color = mix(vec3(0.008, 0.012, 0.032), vec3(0.022, 0.042, 0.095), smoothstep(-0.5, 0.65, dir.y));

    // Subtle cold orbital nebula band (blue / indigo / faint teal)
    float neb = nebulaPattern(dir);
    vec3 nebColor = mix(vec3(0.055, 0.075, 0.22), vec3(0.025, 0.12, 0.20), sin(dir.x * 3.0 + dir.z * 2.0) * 0.5 + 0.5);
    color += nebColor * neb * 0.85;

    // Subtle solar scatter halo around uSunDir
    float sunAlign = max(dot(dir, normalize(uSunDir)), 0.0);
    color += vec3(0.95, 0.72, 0.45) * pow(sunAlign, 18.0) * 0.28;

    // Convert base skybox + nebula to linear space before tone mapping / OutputPass
    color = pow(max(color, vec3(0.0)), vec3(2.2));

    // Fine static multi-temperature background starfield
    vec3 cell = floor(dir * 165.0);
    float rnd = hash31(cell);
    if (rnd > 0.992) {
      float brightness = smoothstep(0.992, 0.9999, rnd);
      float temp = hash31(cell + 17.3);
      vec3 starCol = pow(mix(vec3(0.72, 0.84, 1.0), vec3(1.0, 0.92, 0.78), temp), vec3(2.2));
      color += starCol * brightness * 0.95;
    }

    color += pow(vec3(1.0, 0.95, 0.86), vec3(2.2)) * pow(sunAlign, 220.0) * 1.1;

    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const PLANET_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;
  void main() {
    vLocalPos = normalize(position);
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const PLANET_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uSunDir;
  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;

  float fbm(vec3 p) {
    float v = 0.0;
    v += 0.50 * (sin(p.x * 3.1 + p.z * 2.4) * cos(p.y * 2.7 - p.x * 1.9) * 0.5 + 0.5);
    v += 0.28 * (sin(p.y * 6.3 + p.x * 4.8 - p.z * 3.2) * 0.5 + 0.5);
    v += 0.14 * (cos(p.z * 11.7 - p.y * 9.3 + p.x * 6.1) * 0.5 + 0.5);
    v += 0.08 * (sin((p.x + p.y + p.z) * 19.5) * 0.5 + 0.5);
    return v;
  }

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 L = normalize(uSunDir);
    vec3 V = normalize(cameraPosition - vWorldPos);

    float ndl = dot(N, L);
    float diffuse = smoothstep(-0.08, 0.22, ndl);

    float terrain = fbm(vLocalPos * 1.85);
    float clouds = smoothstep(0.56, 0.78, fbm(vLocalPos * 3.2 + vec3(1.7, 0.4, -2.3)));

    // Deep ocean vs arid slate/ochre continents
    float landMask = smoothstep(0.49, 0.57, terrain);
    vec3 ocean = mix(vec3(0.025, 0.085, 0.20), vec3(0.06, 0.19, 0.36), smoothstep(0.25, 0.52, terrain));
    vec3 land = mix(vec3(0.14, 0.18, 0.20), vec3(0.32, 0.27, 0.21), smoothstep(0.56, 0.85, terrain));
    vec3 polar = vec3(0.72, 0.79, 0.88);
    float polarMask = smoothstep(0.78, 0.93, abs(vLocalPos.y));

    vec3 albedo = mix(ocean, land, landMask);
    albedo = mix(albedo, polar, polarMask);
    albedo = mix(albedo, vec3(0.84, 0.88, 0.94), clouds * 0.78);

    // Subtle specular glint over sunlit oceans
    vec3 halfSum = L + V;
    float halfLen = length(halfSum);
    vec3 H = halfLen > 0.0001 ? halfSum / halfLen : N;
    float oceanSpec = pow(max(dot(N, H), 0.0), 42.0) * (1.0 - landMask) * (1.0 - clouds) * diffuse;

    // Warm sunlit side + soft twilight terminator scattering
    vec3 sunTint = vec3(1.0, 0.94, 0.86);
    float termArg = ndl * 6.5;
    float terminator = exp(-(termArg * termArg));
    vec3 color = albedo * (diffuse * 1.15 * sunTint + vec3(0.015, 0.028, 0.055));
    color += vec3(0.18, 0.38, 0.75) * terminator * 0.18;
    color += vec3(0.85, 0.92, 1.0) * oceanSpec * 0.45;

    // Atmospheric Fresnel rim on sunlit horizon
    float fresnel = pow(clamp(1.0 - dot(N, V), 0.0, 1.0), 3.6);
    float rimLit = smoothstep(-0.25, 0.65, ndl);
    color += mix(vec3(0.20, 0.52, 1.0), vec3(0.95, 0.76, 0.48), pow(max(dot(V, -L), 0.0), 2.0)) * fresnel * rimLit * 0.95;

    // Convert sRGB-authored planet shading into linear space before tone mapping / OutputPass
    color = pow(max(color, vec3(0.0)), vec3(2.2));

    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const ATMOSPHERE_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const ATMOSPHERE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uSunDir;
  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);

    float intensity = pow(clamp(0.68 - dot(N, -V), 0.0, 1.0), 3.2);
    // BackSide does not flip vertex normals in custom ShaderMaterial, so use dot(N, L).
    float sunFactor = smoothstep(-0.35, 0.55, dot(N, L));
    vec3 glowColor = pow(
      mix(vec3(0.16, 0.48, 1.0), vec3(0.98, 0.78, 0.48), pow(max(dot(V, -L), 0.0), 3.0) * 0.6),
      vec3(2.2)
    );
    gl_FragColor = vec4(glowColor * intensity * sunFactor * 1.05, intensity * sunFactor * 0.75);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const RING_VERTEX_SHADER = /* glsl */ `
  varying vec3 vLocalPos;
  varying vec3 vWorldPos;
  void main() {
    vLocalPos = position;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const RING_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uPlanetPos;
  uniform float uPlanetRadius;
  varying vec3 vLocalPos;
  varying vec3 vWorldPos;
  void main() {
    float r = length(vLocalPos.xy);
    float t = clamp((r - 58.0) / 20.0, 0.0, 1.0);

    float bands = 0.55 + 0.25 * sin(t * 42.0) + 0.2 * cos(t * 95.0);
    float edgeFade = smoothstep(0.0, 0.14, t) * (1.0 - smoothstep(0.84, 1.0, t));
    float cassiniArg = (t - 0.56) * 28.0;
    float cassiniGap = 1.0 - exp(-(cassiniArg * cassiniArg)) * 0.78;

    // Simple analytical planet shadow cast onto the ring
    vec3 toPoint = vWorldPos - uPlanetPos;
    vec3 L = normalize(uSunDir);
    float proj = dot(toPoint, L);
    float perpDist = length(toPoint - L * proj);
    float shadow = proj < 0.0 ? smoothstep(uPlanetRadius * 0.94, uPlanetRadius * 1.04, perpDist) : 1.0;

    vec3 baseCol = pow(mix(vec3(0.42, 0.48, 0.60), vec3(0.72, 0.66, 0.58), t), vec3(2.2));
    float alpha = bands * edgeFade * cassiniGap * 0.34;
    vec3 color = baseCol * (0.04 + 0.96 * shadow);

    gl_FragColor = vec4(color, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const CORONA_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CORONA_FRAGMENT_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vec2 centered = vUv * 2.0 - 1.0;
    float dist = length(centered);
    float core = exp(-dist * 9.5) * 1.4;
    float halo = exp(-dist * 3.1) * 0.55;
    vec3 color = pow(
      mix(vec3(1.0, 0.68, 0.34), vec3(1.0, 0.96, 0.88), clamp(core, 0.0, 1.0)),
      vec3(2.2)
    );
    float alpha = clamp((core + halo) * (1.0 - smoothstep(0.72, 1.0, dist)), 0.0, 1.0);
    // HDR boost concentrated in the inner corona so only the solar core blooms.
    float hdrBoost = 1.0 + exp(-dist * 8.0) * 2.6;
    gl_FragColor = vec4(color * alpha * hdrBoost, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class OrbitalEnvironment {
  private readonly scene: THREE.Scene;
  private readonly rootGroup: THREE.Group;
  private readonly planetMesh: THREE.Mesh;
  private readonly envRenderTarget: THREE.WebGLRenderTarget;
  private sunLight!: THREE.DirectionalLight;
  private currentShadowMapSize: number = LIGHTING_CONFIG.shadowMapSize;
  private disposed = false;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    this.scene = scene;
    this.rootGroup = new THREE.Group();
    this.rootGroup.name = 'orbital-environment';

    const sunDirNorm = normalizeVec3(LIGHTING_CONFIG.sunDirection);
    const sunDirVec = new THREE.Vector3(sunDirNorm.x, sunDirNorm.y, sunDirNorm.z);

    this.envRenderTarget = this.buildOrbitalEnvironmentMap(renderer, sunDirVec);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = LIGHTING_CONFIG.environmentIntensity;

    const skybox = this.createSkybox(sunDirVec);
    this.rootGroup.add(skybox);

    const planetGroup = this.createPlanetAssembly(sunDirVec);
    this.planetMesh = planetGroup.planetMesh;
    this.rootGroup.add(planetGroup.group);

    const sunDisc = this.createSunDisc();
    this.rootGroup.add(sunDisc);

    this.setupLightingRig(sunDirNorm);
    this.scene.add(this.rootGroup);
  }

  private buildOrbitalEnvironmentMap(
    renderer: THREE.WebGLRenderer,
    sunDir: THREE.Vector3,
  ): THREE.WebGLRenderTarget {
    const envScene = new THREE.Scene();

    // Base deep-space enclosure for PMREM bounce reflections.
    const bgGeo = new THREE.SphereGeometry(20, 24, 16);
    const bgMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(0.015, 0.028, 0.075),
      side: THREE.BackSide,
    });
    envScene.add(new THREE.Mesh(bgGeo, bgMat));

    // HDR sun panel for crisp specular highlights on brushed metal/cockpit.
    const sunGeo = new THREE.SphereGeometry(2.4, 16, 12);
    const sunMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(8.5, 7.2, 5.5),
    });
    const sunOrb = new THREE.Mesh(sunGeo, sunMat);
    sunOrb.position.copy(sunDir).multiplyScalar(14);
    envScene.add(sunOrb);

    // Blue-sapphire planet albedo bounce panel.
    const planetBounceGeo = new THREE.PlaneGeometry(18, 12);
    const planetBounceMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(0.6, 1.4, 2.8),
      side: THREE.DoubleSide,
    });
    const planetPanel = new THREE.Mesh(planetBounceGeo, planetBounceMat);
    planetPanel.position.set(-6, -4, -13);
    planetPanel.lookAt(0, 0, 0);
    envScene.add(planetPanel);

    // Two subtle cold nebula fill panels so metallic flanks stay readable.
    const nebGeoA = new THREE.PlaneGeometry(14, 6);
    const nebMatA = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(0.45, 0.25, 0.9),
      side: THREE.DoubleSide,
    });
    const nebA = new THREE.Mesh(nebGeoA, nebMatA);
    nebA.position.set(0, 11, -6);
    nebA.lookAt(0, 0, 0);
    envScene.add(nebA);

    const nebGeoB = new THREE.PlaneGeometry(12, 8);
    const nebMatB = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(0.2, 0.65, 0.9),
      side: THREE.DoubleSide,
    });
    const nebB = new THREE.Mesh(nebGeoB, nebMatB);
    nebB.position.set(10, 2, 4);
    nebB.lookAt(0, 0, 0);
    envScene.add(nebB);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    let renderTarget: THREE.WebGLRenderTarget;
    try {
      renderTarget = pmremGenerator.fromScene(envScene, 0.04);
    } finally {
      // Dispose all temporary PMREM scene resources immediately even if fromScene throws.
      envScene.traverse((obj) => {
        const mesh = obj as { geometry?: THREE.BufferGeometry; material?: THREE.Material };
        mesh.geometry?.dispose();
        mesh.material?.dispose();
      });
      pmremGenerator.dispose();
    }

    return renderTarget;
  }

  private createSkybox(sunDir: THREE.Vector3): THREE.Mesh {
    const geo = new THREE.SphereGeometry(LIGHTING_CONFIG.skyboxRadius, 32, 24);
    const mat = new THREE.ShaderMaterial({
      vertexShader: SKYBOX_VERTEX_SHADER,
      fragmentShader: SKYBOX_FRAGMENT_SHADER,
      uniforms: {
        uSunDir: { value: sunDir.clone() },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'orbital-skybox';
    mesh.frustumCulled = false;
    return mesh;
  }

  private createPlanetAssembly(sunDir: THREE.Vector3): {
    group: THREE.Group;
    planetMesh: THREE.Mesh;
  } {
    const group = new THREE.Group();
    group.name = 'orbital-planet-group';
    const pos = LIGHTING_CONFIG.planetPosition;
    group.position.set(pos.x, pos.y, pos.z);

    const planetGeo = new THREE.SphereGeometry(LIGHTING_CONFIG.planetRadius, 48, 36);
    const planetMat = new THREE.ShaderMaterial({
      vertexShader: PLANET_VERTEX_SHADER,
      fragmentShader: PLANET_FRAGMENT_SHADER,
      uniforms: {
        uSunDir: { value: sunDir.clone() },
      },
      fog: false,
    });
    const planetMesh = new THREE.Mesh(planetGeo, planetMat);
    planetMesh.name = 'orbital-planet';
    planetMesh.rotation.z = 0.28;
    group.add(planetMesh);

    const atmosGeo = new THREE.SphereGeometry(LIGHTING_CONFIG.planetAtmosphereRadius, 48, 36);
    const atmosMat = new THREE.ShaderMaterial({
      vertexShader: ATMOSPHERE_VERTEX_SHADER,
      fragmentShader: ATMOSPHERE_FRAGMENT_SHADER,
      uniforms: {
        uSunDir: { value: sunDir.clone() },
      },
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    const atmosMesh = new THREE.Mesh(atmosGeo, atmosMat);
    atmosMesh.name = 'orbital-planet-atmosphere';
    group.add(atmosMesh);

    const ringGeo = new THREE.RingGeometry(58, 78, 96);
    const ringMat = new THREE.ShaderMaterial({
      vertexShader: RING_VERTEX_SHADER,
      fragmentShader: RING_FRAGMENT_SHADER,
      uniforms: {
        uSunDir: { value: sunDir.clone() },
        uPlanetPos: { value: new THREE.Vector3(pos.x, pos.y, pos.z) },
        uPlanetRadius: { value: LIGHTING_CONFIG.planetRadius },
      },
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.name = 'orbital-planet-ring';
    ringMesh.rotation.set(Math.PI * 0.42, 0.24, -0.18);
    group.add(ringMesh);

    return { group, planetMesh };
  }

  private createSunDisc(): THREE.Group {
    const group = new THREE.Group();
    group.name = 'orbital-sun';
    const pos = LIGHTING_CONFIG.sunDiscPosition;
    group.position.set(pos.x, pos.y, pos.z);
    group.lookAt(0, 0, 0);

    const coreGeo = new THREE.SphereGeometry(4.2, 20, 16);
    const coreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xfff5e0).multiplyScalar(3.2),
      fog: false,
    });
    group.add(new THREE.Mesh(coreGeo, coreMat));

    const coronaGeo = new THREE.PlaneGeometry(46, 46);
    const coronaMat = new THREE.ShaderMaterial({
      vertexShader: CORONA_VERTEX_SHADER,
      fragmentShader: CORONA_FRAGMENT_SHADER,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    group.add(new THREE.Mesh(coronaGeo, coronaMat));

    return group;
  }

  private setupLightingRig(sunDirNorm: { x: number; y: number; z: number }): void {
    const sunLight = new THREE.DirectionalLight(
      LIGHTING_CONFIG.sunColor,
      LIGHTING_CONFIG.sunIntensity,
    );
    sunLight.name = 'orbital-sun-light';
    sunLight.position.set(
      sunDirNorm.x * 46,
      sunDirNorm.y * 46,
      -16 + sunDirNorm.z * 46,
    );
    sunLight.target.position.set(0, 2, -16);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(LIGHTING_CONFIG.shadowMapSize, LIGHTING_CONFIG.shadowMapSize);
    sunLight.shadow.camera.left = -26;
    sunLight.shadow.camera.right = 26;
    sunLight.shadow.camera.top = 20;
    sunLight.shadow.camera.bottom = -12;
    sunLight.shadow.camera.near = 4;
    sunLight.shadow.camera.far = 110;
    sunLight.shadow.bias = LIGHTING_CONFIG.shadowBias;
    sunLight.shadow.normalBias = LIGHTING_CONFIG.shadowNormalBias;
    sunLight.shadow.radius = LIGHTING_CONFIG.shadowRadius;
    sunLight.shadow.camera.updateProjectionMatrix();
    this.sunLight = sunLight;

    const rimDirNorm = normalizeVec3(LIGHTING_CONFIG.rimDirection);
    const rimLight = new THREE.DirectionalLight(
      LIGHTING_CONFIG.rimColor,
      LIGHTING_CONFIG.rimIntensity,
    );
    rimLight.name = 'orbital-rim-light';
    rimLight.position.set(rimDirNorm.x * 40, rimDirNorm.y * 40, rimDirNorm.z * 40);

    const hemisphere = new THREE.HemisphereLight(
      LIGHTING_CONFIG.hemisphereSkyColor,
      LIGHTING_CONFIG.hemisphereGroundColor,
      LIGHTING_CONFIG.hemisphereIntensity,
    );
    const ambient = new THREE.AmbientLight(
      LIGHTING_CONFIG.ambientColor,
      LIGHTING_CONFIG.ambientIntensity,
    );

    this.rootGroup.add(sunLight, sunLight.target, rimLight, hemisphere, ambient);
  }

  public setQualitySettings(
    shadowsEnabled: boolean,
    shadowMapSize: number,
    environmentIntensity: number,
  ): void {
    if (this.disposed) {
      return;
    }

    const safeIntensity =
      Number.isFinite(environmentIntensity) && environmentIntensity >= 0
        ? environmentIntensity
        : LIGHTING_CONFIG.environmentIntensity;
    this.scene.environmentIntensity = safeIntensity;

    const safeShadowSize =
      Number.isFinite(shadowMapSize) && shadowMapSize >= 64
        ? Math.floor(shadowMapSize)
        : LIGHTING_CONFIG.shadowMapSize;

    this.sunLight.castShadow = shadowsEnabled;
    if (!shadowsEnabled || this.currentShadowMapSize !== safeShadowSize) {
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
    }
    if (this.currentShadowMapSize !== safeShadowSize) {
      this.sunLight.shadow.mapSize.set(safeShadowSize, safeShadowSize);
      this.currentShadowMapSize = safeShadowSize;
    }
    this.sunLight.shadow.needsUpdate = true;
  }

  public update(elapsedTime: number): void {
    if (this.disposed) {
      return;
    }
    this.planetMesh.rotation.y = computePlanetRotation(elapsedTime);
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    this.scene.environment = null;
    this.envRenderTarget.dispose();
    if (this.sunLight?.shadow.map) {
      this.sunLight.shadow.map.dispose();
      this.sunLight.shadow.map = null;
    }

    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();

    this.rootGroup.traverse((obj) => {
      const light = obj as THREE.Light;
      if (light.isLight && typeof light.dispose === 'function') {
        light.dispose();
      }
      const disposable = obj as {
        geometry?: THREE.BufferGeometry;
        material?: THREE.Material | THREE.Material[];
      };
      if (disposable.geometry) {
        geometries.add(disposable.geometry);
      }
      if (Array.isArray(disposable.material)) {
        for (const mat of disposable.material) {
          materials.add(mat);
        }
      } else if (disposable.material) {
        materials.add(disposable.material);
      }
    });

    for (const geo of geometries) {
      geo.dispose();
    }
    for (const mat of materials) {
      mat.dispose();
    }

    if (this.rootGroup.parent === this.scene) {
      this.scene.remove(this.rootGroup);
    }
  }
}
