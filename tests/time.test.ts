import { describe, expect, it } from 'vitest';
import { ARENA_CONFIG } from '../src/core/config';
import { clampDeltaTime } from '../src/core/time';

describe('clampDeltaTime', () => {
  it('returns the delta unchanged when within valid bounds', () => {
    expect(clampDeltaTime(0.016)).toBeCloseTo(0.016);
    expect(clampDeltaTime(ARENA_CONFIG.maxDeltaTime)).toBe(ARENA_CONFIG.maxDeltaTime);
  });

  it('clamps spikes above maxDeltaTime', () => {
    expect(clampDeltaTime(2.5)).toBe(ARENA_CONFIG.maxDeltaTime);
    expect(clampDeltaTime(0.25, 0.03)).toBe(0.03);
  });

  it('returns 0 for zero, negative, NaN, and infinite inputs', () => {
    expect(clampDeltaTime(0)).toBe(0);
    expect(clampDeltaTime(-0.016)).toBe(0);
    expect(clampDeltaTime(Number.NaN)).toBe(0);
    expect(clampDeltaTime(Number.POSITIVE_INFINITY)).toBe(0);
    expect(clampDeltaTime(Number.NEGATIVE_INFINITY)).toBe(0);
  });

  it('returns 0 when custom maxDelta is invalid', () => {
    expect(clampDeltaTime(0.016, 0)).toBe(0);
    expect(clampDeltaTime(0.016, -1)).toBe(0);
    expect(clampDeltaTime(0.016, Number.NaN)).toBe(0);
    expect(clampDeltaTime(0.016, Number.POSITIVE_INFINITY)).toBe(0);
  });
});
