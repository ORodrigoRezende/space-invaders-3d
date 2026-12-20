import { describe, expect, it } from 'vitest';
import {
  DEFAULT_QUALITY_PRESET,
  QUALITY_PRESET_ORDER,
  QUALITY_PROFILES,
  QUALITY_STORAGE_KEY,
  getQualityProfile,
  parseQualityPreset,
} from '../src/core/qualityConfig';

describe('qualityConfig', () => {
  it('defines stable storage key, default preset, and ordered presets', () => {
    expect(QUALITY_STORAGE_KEY).toBe('space_invaders_3d_quality_v1');
    expect(DEFAULT_QUALITY_PRESET).toBe('high');
    expect(QUALITY_PRESET_ORDER).toEqual(['low', 'medium', 'high']);
  });

  it('provides monotonic low -> medium -> high quality profiles', () => {
    const low = QUALITY_PROFILES.low;
    const medium = QUALITY_PROFILES.medium;
    const high = QUALITY_PROFILES.high;

    expect(low.label).toBe('Baixo');
    expect(medium.label).toBe('Médio');
    expect(high.label).toBe('Alto');

    expect(low.maxPixelRatio).toBe(1.0);
    expect(medium.maxPixelRatio).toBe(1.5);
    expect(high.maxPixelRatio).toBe(2.0);

    expect(low.shadowsEnabled).toBe(false);
    expect(medium.shadowsEnabled).toBe(true);
    expect(high.shadowsEnabled).toBe(true);

    expect(low.shadowMapSize).toBeLessThan(medium.shadowMapSize);
    expect(medium.shadowMapSize).toBeLessThan(high.shadowMapSize);

    expect(low.postProcessingEnabled).toBe(false);
    expect(medium.postProcessingEnabled).toBe(true);
    expect(medium.chromaticAberrationEnabled).toBe(false);
    expect(high.postProcessingEnabled).toBe(true);
    expect(high.chromaticAberrationEnabled).toBe(true);

    expect(low.particleDensity).toBe(0.35);
    expect(medium.particleDensity).toBe(0.7);
    expect(high.particleDensity).toBe(1.0);

    expect(low.environmentIntensity).toBeLessThan(medium.environmentIntensity);
    expect(medium.environmentIntensity).toBeLessThan(high.environmentIntensity);
  });

  it('parses valid presets and falls back to DEFAULT_QUALITY_PRESET on invalid values', () => {
    expect(parseQualityPreset('low')).toBe('low');
    expect(parseQualityPreset('medium')).toBe('medium');
    expect(parseQualityPreset('high')).toBe('high');
    expect(parseQualityPreset('  MEDIUM ')).toBe('medium');

    expect(parseQualityPreset(null)).toBe(DEFAULT_QUALITY_PRESET);
    expect(parseQualityPreset(undefined)).toBe(DEFAULT_QUALITY_PRESET);
    expect(parseQualityPreset('')).toBe(DEFAULT_QUALITY_PRESET);
    expect(parseQualityPreset('ultra')).toBe(DEFAULT_QUALITY_PRESET);
    expect(parseQualityPreset(123)).toBe(DEFAULT_QUALITY_PRESET);
    expect(parseQualityPreset({})).toBe(DEFAULT_QUALITY_PRESET);
  });

  it('returns the corresponding profile via getQualityProfile', () => {
    expect(getQualityProfile('low')).toBe(QUALITY_PROFILES.low);
    expect(getQualityProfile('medium')).toBe(QUALITY_PROFILES.medium);
    expect(getQualityProfile('high')).toBe(QUALITY_PROFILES.high);
    expect(getQualityProfile('invalid')).toBe(QUALITY_PROFILES.high);
  });
});
