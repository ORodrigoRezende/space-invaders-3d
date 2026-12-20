import { describe, expect, it } from 'vitest';
import {
  DEFAULT_POST_PROCESS_SETTINGS,
  POST_PROCESS_BOUNDS,
  clampPostProcessSettings,
} from '../src/core/postProcessConfig';

describe('postProcessConfig', () => {
  it('provides selective HDR bloom defaults above 1.0 threshold and subtle lens defaults', () => {
    expect(DEFAULT_POST_PROCESS_SETTINGS.enabled).toBe(true);
    expect(DEFAULT_POST_PROCESS_SETTINGS.bloomEnabled).toBe(true);
    expect(DEFAULT_POST_PROCESS_SETTINGS.bloomThreshold).toBeGreaterThanOrEqual(1.0);
    expect(DEFAULT_POST_PROCESS_SETTINGS.bloomStrength).toBeGreaterThan(0);
    expect(DEFAULT_POST_PROCESS_SETTINGS.bloomRadius).toBeGreaterThan(0);
    expect(DEFAULT_POST_PROCESS_SETTINGS.vignetteEnabled).toBe(true);
    expect(DEFAULT_POST_PROCESS_SETTINGS.vignetteDarkness).toBeGreaterThan(0);
    expect(DEFAULT_POST_PROCESS_SETTINGS.chromaticAberrationEnabled).toBe(true);
    expect(DEFAULT_POST_PROCESS_SETTINGS.chromaticAberrationAmount).toBeGreaterThan(0);
  });

  it('returns default copy when called with undefined or empty partial', () => {
    expect(clampPostProcessSettings()).toEqual(DEFAULT_POST_PROCESS_SETTINGS);
    expect(clampPostProcessSettings({})).toEqual(DEFAULT_POST_PROCESS_SETTINGS);
    expect(clampPostProcessSettings()).not.toBe(DEFAULT_POST_PROCESS_SETTINGS);
  });

  it('clamps out-of-range values to configured bounds', () => {
    const clampedHigh = clampPostProcessSettings({
      bloomStrength: 99,
      bloomRadius: 50,
      bloomThreshold: 12,
      vignetteDarkness: 5,
      chromaticAberrationAmount: 1,
    });
    expect(clampedHigh.bloomStrength).toBe(POST_PROCESS_BOUNDS.bloomStrength.max);
    expect(clampedHigh.bloomRadius).toBe(POST_PROCESS_BOUNDS.bloomRadius.max);
    expect(clampedHigh.bloomThreshold).toBe(POST_PROCESS_BOUNDS.bloomThreshold.max);
    expect(clampedHigh.vignetteDarkness).toBe(POST_PROCESS_BOUNDS.vignetteDarkness.max);
    expect(clampedHigh.chromaticAberrationAmount).toBe(
      POST_PROCESS_BOUNDS.chromaticAberrationAmount.max,
    );

    const clampedLow = clampPostProcessSettings({
      bloomStrength: -4,
      bloomRadius: -2,
      bloomThreshold: 0.1,
      vignetteDarkness: -1,
      chromaticAberrationAmount: -0.5,
    });
    expect(clampedLow.bloomStrength).toBe(POST_PROCESS_BOUNDS.bloomStrength.min);
    expect(clampedLow.bloomRadius).toBe(POST_PROCESS_BOUNDS.bloomRadius.min);
    expect(clampedLow.bloomThreshold).toBe(POST_PROCESS_BOUNDS.bloomThreshold.min);
    expect(clampedLow.vignetteDarkness).toBe(POST_PROCESS_BOUNDS.vignetteDarkness.min);
    expect(clampedLow.chromaticAberrationAmount).toBe(
      POST_PROCESS_BOUNDS.chromaticAberrationAmount.min,
    );
  });

  it('falls back cleanly on NaN and Infinity while preserving valid base settings', () => {
    const customBase = clampPostProcessSettings({
      enabled: false,
      bloomStrength: 0.72,
      vignetteDarkness: 0.35,
    });

    const sanitized = clampPostProcessSettings(
      {
        bloomStrength: Number.NaN,
        bloomRadius: Number.POSITIVE_INFINITY,
        bloomThreshold: Number.NEGATIVE_INFINITY,
        vignetteDarkness: Number.NaN,
        chromaticAberrationAmount: Number.POSITIVE_INFINITY,
      },
      customBase,
    );

    expect(sanitized.enabled).toBe(false);
    expect(sanitized.bloomStrength).toBeCloseTo(0.72);
    expect(sanitized.bloomRadius).toBe(DEFAULT_POST_PROCESS_SETTINGS.bloomRadius);
    expect(sanitized.bloomThreshold).toBe(DEFAULT_POST_PROCESS_SETTINGS.bloomThreshold);
    expect(sanitized.vignetteDarkness).toBeCloseTo(0.35);
    expect(sanitized.chromaticAberrationAmount).toBe(
      DEFAULT_POST_PROCESS_SETTINGS.chromaticAberrationAmount,
    );
  });

  it('merges partial boolean toggles cleanly without altering unrelated numeric settings', () => {
    const updated = clampPostProcessSettings({
      enabled: false,
      bloomEnabled: false,
      chromaticAberrationEnabled: false,
    });
    expect(updated.enabled).toBe(false);
    expect(updated.bloomEnabled).toBe(false);
    expect(updated.chromaticAberrationEnabled).toBe(false);
    expect(updated.vignetteEnabled).toBe(true);
    expect(updated.bloomStrength).toBe(DEFAULT_POST_PROCESS_SETTINGS.bloomStrength);
  });
});
