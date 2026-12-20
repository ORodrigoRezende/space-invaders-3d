import { describe, expect, it } from 'vitest';
import {
  VFX_DENSITY_BOUNDS,
  VFX_POOL_LIMITS,
  VFX_TIMING_CONFIG,
  advanceTrailAccumulator,
  advanceTrailAccumulatorInto,
  clampDensityMultiplier,
  computeFlashDecay,
  computeParticleFade,
  computeScaledCount,
} from '../src/core/vfxConfig';

describe('vfxConfig', () => {
  it('defines positive pre-allocated pool limits and 4 point lights', () => {
    expect(VFX_POOL_LIMITS.flash).toBeGreaterThanOrEqual(16);
    expect(VFX_POOL_LIMITS.sparks).toBeGreaterThanOrEqual(128);
    expect(VFX_POOL_LIMITS.smoke).toBeGreaterThanOrEqual(64);
    expect(VFX_POOL_LIMITS.debris).toBeGreaterThanOrEqual(64);
    expect(VFX_POOL_LIMITS.projectileTrails).toBeGreaterThanOrEqual(64);
    expect(VFX_POOL_LIMITS.engineTrails).toBeGreaterThanOrEqual(64);
    expect(VFX_POOL_LIMITS.pointLights).toBe(4);

    expect(VFX_TIMING_CONFIG.impactLightDistance).toBe(14);
    expect(VFX_TIMING_CONFIG.impactLightDecay).toBe(2);
    expect(VFX_TIMING_CONFIG.impactLightDuration).toBeCloseTo(0.18);
    expect(VFX_TIMING_CONFIG.debrisFloorY).toBeCloseTo(0.05);
  });

  it('clamps density multiplier cleanly and falls back on non-finite inputs', () => {
    expect(clampDensityMultiplier(0.35)).toBeCloseTo(0.35);
    expect(clampDensityMultiplier(1.0)).toBeCloseTo(1.0);
    expect(clampDensityMultiplier(-5)).toBe(VFX_DENSITY_BOUNDS.min);
    expect(clampDensityMultiplier(99)).toBe(VFX_DENSITY_BOUNDS.max);
    expect(clampDensityMultiplier(Number.NaN)).toBe(VFX_DENSITY_BOUNDS.defaultMultiplier);
    expect(clampDensityMultiplier(Number.POSITIVE_INFINITY)).toBe(
      VFX_DENSITY_BOUNDS.defaultMultiplier,
    );
  });

  it('scales spawn counts monotonically and respects pool ceilings', () => {
    expect(computeScaledCount(20, 1.0)).toBe(20);
    expect(computeScaledCount(20, 0.35)).toBe(7);
    expect(computeScaledCount(1, 0.1)).toBe(1);
    expect(computeScaledCount(20, 0)).toBe(0);
    expect(computeScaledCount(0, 1.0)).toBe(0);
    expect(computeScaledCount(20, 2.0, 24)).toBe(24);
  });

  it('computes monotonic flash decay and smooth particle fade curves', () => {
    expect(computeFlashDecay(0, 0.18)).toBe(0);
    expect(computeFlashDecay(-0.1, 0.18)).toBe(0);
    expect(computeFlashDecay(0.18, 0.18)).toBe(1);
    expect(computeFlashDecay(0.09, 0.18)).toBeCloseTo(0.25);
    expect(computeFlashDecay(Number.NaN, 0.18)).toBe(0);

    expect(computeParticleFade(0, 0.8)).toBe(0);
    expect(computeParticleFade(0.8, 0.8)).toBe(1);
    const earlyFade = computeParticleFade(0.7, 0.8);
    const midFade = computeParticleFade(0.4, 0.8);
    const lateFade = computeParticleFade(0.1, 0.8);
    expect(earlyFade).toBeGreaterThan(midFade);
    expect(midFade).toBeGreaterThan(lateFade);
    expect(midFade).toBeCloseTo(0.5);
  });

  it('keeps trail emission rate independent of frame rate across 60Hz, 120Hz, and stutters', () => {
    const interval = 1 / 60;

    let acc60 = 0;
    let total60 = 0;
    for (let i = 0; i < 60; i++) {
      const step = advanceTrailAccumulator(acc60, 1 / 60, interval);
      total60 += step.steps;
      acc60 = step.nextAccumulator;
    }

    let acc120 = 0;
    let total120 = 0;
    for (let i = 0; i < 120; i++) {
      const step = advanceTrailAccumulator(acc120, 1 / 120, interval);
      total120 += step.steps;
      acc120 = step.nextAccumulator;
    }

    expect(total60).toBe(60);
    expect(total120).toBeGreaterThanOrEqual(59);
    expect(total120).toBeLessThanOrEqual(60);

    // Stutter clamp prevents huge burst backlog on single large dt.
    const stutter = advanceTrailAccumulator(0, 0.5, interval, 3);
    expect(stutter.steps).toBe(3);
    expect(stutter.nextAccumulator).toBeLessThan(interval);

    // Zero or invalid dt makes no steps.
    expect(advanceTrailAccumulator(0.005, 0, interval)).toEqual({
      steps: 0,
      nextAccumulator: 0.005,
    });
    expect(advanceTrailAccumulator(0.005, Number.NaN, interval)).toEqual({
      steps: 0,
      nextAccumulator: 0.005,
    });

    // Zero-allocation out-object helper writes directly into caller buffer.
    const scratch = { steps: 99, nextAccumulator: 99 };
    const returned = advanceTrailAccumulatorInto(scratch, 0.01, 0.01, interval);
    expect(returned).toBe(scratch);
    expect(scratch.steps).toBe(1);
    expect(scratch.nextAccumulator).toBeCloseTo(0.02 - interval);
  });
});
