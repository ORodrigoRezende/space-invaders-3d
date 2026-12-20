export type AssetKey =
  | 'invader_commander'
  | 'invader_heavy'
  | 'invader_striker'
  | 'invader_scout'
  | 'barrier_asteroid'
  | 'cockpit_frame';

export interface AssetManifestEntry {
  readonly key: AssetKey;
  readonly url: string;
  readonly label: string;
  readonly byteWeight: number;
}

export const ASSET_MANIFEST: readonly AssetManifestEntry[] = [
  {
    key: 'invader_commander',
    url: '/assets/models/invader_commander.glb',
    label: 'Cruzador Comandante',
    byteWeight: 33116,
  },
  {
    key: 'invader_heavy',
    url: '/assets/models/invader_heavy.glb',
    label: 'Cruzador Pesado',
    byteWeight: 29904,
  },
  {
    key: 'invader_striker',
    url: '/assets/models/invader_striker.glb',
    label: 'Corveta Atacante',
    byteWeight: 24796,
  },
  {
    key: 'invader_scout',
    url: '/assets/models/invader_scout.glb',
    label: 'Interceptador Batedor',
    byteWeight: 18644,
  },
  {
    key: 'barrier_asteroid',
    url: '/assets/models/barrier_asteroid.glb',
    label: 'Escudo Asteroide',
    byteWeight: 18640,
  },
  {
    key: 'cockpit_frame',
    url: '/assets/models/cockpit_frame.glb',
    label: 'Cabine Tática',
    byteWeight: 385336,
  },
] as const;

export interface InvaderRowPaletteEntry {
  readonly row: number;
  readonly points: number;
  readonly assetKey: AssetKey;
  readonly colorHex: number;
  readonly emissiveHex: number;
  readonly visorHex: number;
  readonly thrusterHex: number;
  readonly emissiveIntensity: number;
}

export const INVADER_ROW_PALETTE: readonly InvaderRowPaletteEntry[] = [
  {
    row: 0,
    points: 40,
    assetKey: 'invader_commander',
    colorHex: 0xa855f7,
    emissiveHex: 0x581c87,
    visorHex: 0xfef08a,
    thrusterHex: 0xc084fc,
    emissiveIntensity: 0.34,
  },
  {
    row: 1,
    points: 30,
    assetKey: 'invader_heavy',
    colorHex: 0x3b82f6,
    emissiveHex: 0x1e3a8a,
    visorHex: 0x93c5fd,
    thrusterHex: 0x60a5fa,
    emissiveIntensity: 0.34,
  },
  {
    row: 2,
    points: 20,
    assetKey: 'invader_striker',
    colorHex: 0x22d3ee,
    emissiveHex: 0x155e75,
    visorHex: 0xe0f2fe,
    thrusterHex: 0x67e8f9,
    emissiveIntensity: 0.34,
  },
  {
    row: 3,
    points: 10,
    assetKey: 'invader_scout',
    colorHex: 0xf472b6,
    emissiveHex: 0x9d174d,
    visorHex: 0xfdf2f8,
    thrusterHex: 0xf9a8d4,
    emissiveIntensity: 0.34,
  },
] as const;

export function getInvaderRowPalette(row: number): InvaderRowPaletteEntry {
  if (!Number.isFinite(row)) {
    return INVADER_ROW_PALETTE[INVADER_ROW_PALETTE.length - 1];
  }
  const index = Math.max(0, Math.min(INVADER_ROW_PALETTE.length - 1, Math.floor(row)));
  return INVADER_ROW_PALETTE[index];
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(1, value));
}

/**
 * Computes normalized [0, 1] loading progress blending byte progress with
 * completed-asset count progress so progress remains smooth even when servers
 * omit Content-Length headers.
 */
export function computeLoadingProgress(
  loadedBytes: number,
  totalBytes: number,
  completedCount: number,
  totalCount: number,
): number {
  const safeTotalCount = Number.isFinite(totalCount) && totalCount > 0 ? totalCount : 0;
  const safeCompleted =
    Number.isFinite(completedCount) && completedCount > 0 ? completedCount : 0;
  const countRatio = safeTotalCount > 0 ? clamp01(safeCompleted / safeTotalCount) : 0;

  const safeTotalBytes = Number.isFinite(totalBytes) && totalBytes > 0 ? totalBytes : 0;
  const safeLoadedBytes = Number.isFinite(loadedBytes) && loadedBytes > 0 ? loadedBytes : 0;

  if (safeTotalBytes <= 0) {
    return countRatio;
  }

  const byteRatio = clamp01(safeLoadedBytes / safeTotalBytes);
  if (safeTotalCount <= 0) {
    return byteRatio;
  }

  return clamp01(byteRatio * 0.8 + countRatio * 0.2);
}

export interface BarrierFissureAppearance {
  readonly emissiveIntensity: number;
  readonly fissureHex: number;
  readonly albedoHex: number;
}

/**
 * Computes incandescent rock fissure intensity and tint as a barrier takes damage.
 * Intensity strictly increases as HP drops from maxHp -> 1, and drops to 0 at hp <= 0.
 */
export function computeBarrierFissureIntensity(
  hp: number,
  maxHp: number,
): BarrierFissureAppearance {
  if (!Number.isFinite(hp) || !Number.isFinite(maxHp) || hp <= 0 || maxHp <= 0) {
    return {
      emissiveIntensity: 0,
      fissureHex: 0x000000,
      albedoHex: 0x57534e,
    };
  }

  const clampedHp = Math.min(hp, maxHp);
  const damageRatio = clamp01(1 - clampedHp / maxHp);

  if (clampedHp >= maxHp) {
    return {
      emissiveIntensity: 0.22,
      fissureHex: 0x9a3412,
      albedoHex: 0x94a3b8,
    };
  }

  if (damageRatio < 0.35) {
    return {
      emissiveIntensity: 0.65 + damageRatio * 0.9,
      fissureHex: 0xc2410c,
      albedoHex: 0x8a8680,
    };
  }

  if (damageRatio < 0.65) {
    return {
      emissiveIntensity: 1.1 + (damageRatio - 0.35) * 1.4,
      fissureHex: 0xea580c,
      albedoHex: 0x78716c,
    };
  }

  return {
    emissiveIntensity: 1.65 + (damageRatio - 0.65) * 2.2,
    fissureHex: 0xff3d00,
    albedoHex: 0x675854,
  };
}
