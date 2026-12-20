export type QualityPresetId = 'low' | 'medium' | 'high';

export interface QualityProfile {
  readonly id: QualityPresetId;
  readonly label: string;
  readonly maxPixelRatio: number;
  readonly shadowsEnabled: boolean;
  readonly shadowMapSize: number;
  readonly postProcessingEnabled: boolean;
  readonly bloomEnabled: boolean;
  readonly vignetteEnabled: boolean;
  readonly chromaticAberrationEnabled: boolean;
  readonly particleDensity: number;
  readonly environmentIntensity: number;
}

export const QUALITY_STORAGE_KEY = 'space_invaders_3d_quality_v1';
export const DEFAULT_QUALITY_PRESET: QualityPresetId = 'high';
export const QUALITY_PRESET_ORDER: readonly QualityPresetId[] = ['low', 'medium', 'high'] as const;

export const QUALITY_PROFILES: Readonly<Record<QualityPresetId, QualityProfile>> = {
  low: {
    id: 'low',
    label: 'Baixo',
    maxPixelRatio: 1.0,
    shadowsEnabled: false,
    shadowMapSize: 512,
    postProcessingEnabled: false,
    bloomEnabled: false,
    vignetteEnabled: false,
    chromaticAberrationEnabled: false,
    particleDensity: 0.35,
    environmentIntensity: 0.65,
  },
  medium: {
    id: 'medium',
    label: 'Médio',
    maxPixelRatio: 1.5,
    shadowsEnabled: true,
    shadowMapSize: 1024,
    postProcessingEnabled: true,
    bloomEnabled: true,
    vignetteEnabled: true,
    chromaticAberrationEnabled: false,
    particleDensity: 0.7,
    environmentIntensity: 0.85,
  },
  high: {
    id: 'high',
    label: 'Alto',
    maxPixelRatio: 2.0,
    shadowsEnabled: true,
    shadowMapSize: 2048,
    postProcessingEnabled: true,
    bloomEnabled: true,
    vignetteEnabled: true,
    chromaticAberrationEnabled: true,
    particleDensity: 1.0,
    environmentIntensity: 0.95,
  },
} as const;

export function parseQualityPreset(raw: unknown): QualityPresetId {
  if (typeof raw !== 'string') {
    return DEFAULT_QUALITY_PRESET;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'low' || normalized === 'medium' || normalized === 'high') {
    return normalized;
  }
  return DEFAULT_QUALITY_PRESET;
}

export function getQualityProfile(presetId: unknown): QualityProfile {
  return QUALITY_PROFILES[parseQualityPreset(presetId)];
}
