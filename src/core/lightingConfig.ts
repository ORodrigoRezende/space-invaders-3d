export interface Vec3Readonly {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export const LIGHTING_CONFIG = {
  toneMappingExposure: 1.15,
  environmentIntensity: 0.85,
  fogColor: 0x02040a,
  fogDensity: 0.0045,
  sunDirection: { x: 26, y: 20, z: -18 } as Vec3Readonly,
  sunColor: 0xfff1dc,
  sunIntensity: 3.1,
  rimDirection: { x: -24, y: 8, z: -36 } as Vec3Readonly,
  rimColor: 0x4f8cff,
  rimIntensity: 1.35,
  hemisphereSkyColor: 0x6ba4ff,
  hemisphereGroundColor: 0x0a1328,
  hemisphereIntensity: 0.45,
  ambientColor: 0x162238,
  ambientIntensity: 0.22,
  shadowMapSize: 1024,
  shadowBias: -0.0006,
  shadowNormalBias: 0.04,
  shadowRadius: 3,
  skyboxRadius: 240,
  planetPosition: { x: -28, y: -15, z: -125 } as Vec3Readonly,
  planetRadius: 48,
  planetAtmosphereRadius: 50.4,
  planetRotationSpeed: 0.014,
  // Aligned with sunDirection so skybox solar scatter matches the visible sun disc.
  sunDiscPosition: { x: 140, y: 108, z: -97 } as Vec3Readonly,
} as const;

const TWO_PI = Math.PI * 2;

export function normalizeVec3(v: Vec3Readonly): { x: number; y: number; z: number } {
  if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) {
    return { x: 0, y: 1, z: 0 };
  }
  const length = Math.hypot(v.x, v.y, v.z);
  if (!Number.isFinite(length) || length === 0) {
    return { x: 0, y: 1, z: 0 };
  }
  return {
    x: v.x / length,
    y: v.y / length,
    z: v.z / length,
  };
}

export function computePlanetRotation(
  elapsedTime: number,
  speed: number = LIGHTING_CONFIG.planetRotationSpeed,
): number {
  if (!Number.isFinite(elapsedTime) || elapsedTime < 0) {
    return 0;
  }
  if (!Number.isFinite(speed) || speed === 0) {
    return 0;
  }
  const raw = (elapsedTime * speed) % TWO_PI;
  return raw < 0 ? raw + TWO_PI : raw;
}

export function isPowerOfTwo(n: number): boolean {
  if (!Number.isFinite(n) || !Number.isInteger(n) || n <= 0) {
    return false;
  }
  return (n & (n - 1)) === 0;
}
