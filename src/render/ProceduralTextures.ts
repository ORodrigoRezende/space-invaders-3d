import * as THREE from 'three';

const TEX_SIZE = 128;

function fract(x: number): number {
  return x - Math.floor(x);
}

function tileNoise(u: number, v: number, freq: number, seed: number): number {
  const ax = u * Math.PI * 2 * freq;
  const ay = v * Math.PI * 2 * freq;
  const n =
    Math.sin(ax + seed) * Math.cos(ay - seed * 0.7) +
    0.5 * Math.sin(ax * 2 - ay + seed * 1.3) +
    0.25 * Math.cos(ax + ay * 3 + seed * 2.1);
  return 0.5 + (n / 3.5);
}

function hash2D(ix: number, iy: number, size: number, seed: number): number {
  const wx = ((ix % size) + size) % size;
  const wy = ((iy % size) + size) % size;
  return fract(Math.sin(wx * 127.1 + wy * 311.7 + seed * 74.7) * 43758.5453123);
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function createDataTexture(
  data: Uint8Array,
  size: number,
  colorSpace: THREE.ColorSpace,
  repeat = 2,
): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.colorSpace = colorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function heightToNormalData(heights: Float32Array, size: number, strength: number): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  const sample = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heights[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // 3x3 Sobel filter
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;

      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);
      const nx = -dx * invLen;
      const ny = -dy * invLen;
      const nz = dz * invLen;

      const idx = (y * size + x) * 4;
      out[idx] = clampByte((nx * 0.5 + 0.5) * 255);
      out[idx + 1] = clampByte((ny * 0.5 + 0.5) * 255);
      out[idx + 2] = clampByte((nz * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }

  return out;
}

function grayscaleToRgba(values: Float32Array, size: number): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const c = clampByte(values[i] * 255);
    const idx = i * 4;
    out[idx] = c;
    out[idx + 1] = c;
    out[idx + 2] = c;
    out[idx + 3] = 255;
  }
  return out;
}

export class ProceduralTextures {
  public readonly hullNormal: THREE.DataTexture;
  public readonly hullRoughness: THREE.DataTexture;
  public readonly hullMetalness: THREE.DataTexture;

  public readonly rockAlbedo: THREE.DataTexture;
  public readonly rockNormal: THREE.DataTexture;
  public readonly rockRoughness: THREE.DataTexture;
  public readonly fissureEmissive: THREE.DataTexture;

  public readonly cockpitNormal: THREE.DataTexture;
  public readonly cockpitRoughness: THREE.DataTexture;

  private readonly ownedTextures: Set<THREE.Texture>;
  private disposed = false;

  constructor() {
    const hullMaps = this.buildHullMaps();
    this.hullNormal = hullMaps.normal;
    this.hullRoughness = hullMaps.roughness;
    this.hullMetalness = hullMaps.metalness;

    const rockMaps = this.buildRockAndFissureMaps();
    this.rockAlbedo = rockMaps.albedo;
    this.rockNormal = rockMaps.normal;
    this.rockRoughness = rockMaps.roughness;
    this.fissureEmissive = rockMaps.fissureEmissive;

    const cockpitMaps = this.buildCockpitMaps();
    this.cockpitNormal = cockpitMaps.normal;
    this.cockpitRoughness = cockpitMaps.roughness;

    this.ownedTextures = new Set<THREE.Texture>([
      this.hullNormal,
      this.hullRoughness,
      this.hullMetalness,
      this.rockAlbedo,
      this.rockNormal,
      this.rockRoughness,
      this.fissureEmissive,
      this.cockpitNormal,
      this.cockpitRoughness,
    ]);
  }

  public ownsTexture(texture: THREE.Texture): boolean {
    return this.ownedTextures.has(texture);
  }

  private buildHullMaps(): {
    normal: THREE.DataTexture;
    roughness: THREE.DataTexture;
    metalness: THREE.DataTexture;
  } {
    const size = TEX_SIZE;
    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);
    const metal = new Float32Array(size * size);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const idx = y * size + x;

        // Military armor plate grid seams
        const gx = Math.abs(fract(u * 2) - 0.5);
        const gy = Math.abs(fract(v * 2) - 0.5);
        const seam = gx > 0.47 || gy > 0.47 ? 1 : 0;

        // Brushed titanium anisotropic streaks + micro grain
        const brush = tileNoise(u, v * 0.25, 4, 1.7) * 0.14 + hash2D(x, Math.floor(y / 2), size, 3) * 0.08;

        // Corner rivets inside armor plates
        const rx = fract(u * 4);
        const ry = fract(v * 4);
        const distRivet = Math.hypot(rx - 0.5, ry - 0.5);
        const rivet = distRivet < 0.08 ? (1 - distRivet / 0.08) * 0.35 : 0;

        height[idx] = 0.55 - seam * 0.38 + brush + rivet;
        rough[idx] = seam ? 0.58 : 0.26 + brush * 0.9;
        metal[idx] = seam ? 0.62 : 0.88 - brush * 0.3;
      }
    }

    return {
      normal: createDataTexture(heightToNormalData(height, size, 2.2), size, THREE.NoColorSpace, 2),
      roughness: createDataTexture(grayscaleToRgba(rough, size), size, THREE.NoColorSpace, 2),
      metalness: createDataTexture(grayscaleToRgba(metal, size), size, THREE.NoColorSpace, 2),
    };
  }

  private buildRockAndFissureMaps(): {
    albedo: THREE.DataTexture;
    normal: THREE.DataTexture;
    roughness: THREE.DataTexture;
    fissureEmissive: THREE.DataTexture;
  } {
    const size = TEX_SIZE;
    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);
    const albedoData = new Uint8Array(size * size * 4);
    const fissureData = new Uint8Array(size * size * 4);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const idx = y * size + x;
        const p4 = idx * 4;

        const base =
          tileNoise(u, v, 2, 0.4) * 0.5 +
          tileNoise(u, v, 4, 2.9) * 0.3 +
          tileNoise(u, v, 8, 5.1) * 0.2;
        const grit = hash2D(x, y, size, 9.2) * 0.12;

        // Sharp fracture ridges used both for rock crevices and glowing incandescent fissures
        const ridgeA = Math.abs(Math.sin(u * Math.PI * 4 + Math.cos(v * Math.PI * 4) * 1.15));
        const ridgeB = Math.abs(Math.cos(v * Math.PI * 4 - Math.sin(u * Math.PI * 2) * 1.35));
        const crackField = Math.min(ridgeA, ridgeB);
        const crackMask = Math.max(0, 1 - crackField / 0.13);
        const crackDepth = crackMask * crackMask;

        height[idx] = Math.max(0, base + grit - crackDepth * 0.65);
        rough[idx] = Math.min(0.96, 0.8 + base * 0.16 - crackDepth * 0.18);

        // Basalt & silicate rock albedo (darker inside fractures)
        const shade = 0.42 + base * 0.42 - crackDepth * 0.28;
        albedoData[p4] = clampByte(shade * 195);
        albedoData[p4 + 1] = clampByte(shade * 190);
        albedoData[p4 + 2] = clampByte(shade * 184);
        albedoData[p4 + 3] = 255;

        // Incandescent fissure mask (black outside cracks, glowing hot core inside cracks)
        const core = Math.pow(crackDepth, 1.45);
        fissureData[p4] = clampByte(core * 255);
        fissureData[p4 + 1] = clampByte(core * 145);
        fissureData[p4 + 2] = clampByte(core * 38);
        fissureData[p4 + 3] = 255;
      }
    }

    return {
      albedo: createDataTexture(albedoData, size, THREE.SRGBColorSpace, 2),
      normal: createDataTexture(heightToNormalData(height, size, 3.0), size, THREE.NoColorSpace, 2),
      roughness: createDataTexture(grayscaleToRgba(rough, size), size, THREE.NoColorSpace, 2),
      fissureEmissive: createDataTexture(fissureData, size, THREE.SRGBColorSpace, 2),
    };
  }

  private buildCockpitMaps(): {
    normal: THREE.DataTexture;
    roughness: THREE.DataTexture;
  } {
    const size = TEX_SIZE;
    const height = new Float32Array(size * size);
    const rough = new Float32Array(size * size);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const idx = y * size + x;

        // Fine satin brushed aerospace composite micro-grain & subtle machined seams
        const microGrain = (hash2D(x, y, size, 17.3) - 0.5) * 0.055;
        const brushStreak =
          (hash2D(Math.floor(x / 4), y, size, 31.7) - 0.5) * 0.032 +
          Math.sin(v * Math.PI * 12) * 0.006;
        const seamDistV = Math.min(Math.abs(fract(v * 2) - 0.5), 0.5);
        const seamGroove = seamDistV < 0.012 ? (0.012 - seamDistV) / 0.012 : 0;
        const seamRelief = seamGroove * seamGroove * 0.14;

        height[idx] = 0.5 + microGrain + brushStreak - seamRelief;
        rough[idx] = Math.max(0.45, Math.min(0.76, 0.56 + microGrain * 1.6 + brushStreak * 0.8 + seamRelief * 0.6));
      }
    }

    return {
      normal: createDataTexture(heightToNormalData(height, size, 0.95), size, THREE.NoColorSpace, 2),
      roughness: createDataTexture(grayscaleToRgba(rough, size), size, THREE.NoColorSpace, 2),
    };
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    for (const texture of this.ownedTextures) {
      texture.dispose();
    }
    this.ownedTextures.clear();
  }
}
