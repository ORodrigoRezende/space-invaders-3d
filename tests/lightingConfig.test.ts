import { describe, expect, it } from 'vitest';
import { ARENA_CONFIG } from '../src/core/config';
import {
  LIGHTING_CONFIG,
  computePlanetRotation,
  isPowerOfTwo,
  normalizeVec3,
} from '../src/core/lightingConfig';

describe('lightingConfig', () => {
  it('defines valid finite lighting intensities, power-of-two shadow map, and unclipped skybox far plane', () => {
    expect(Number.isFinite(LIGHTING_CONFIG.toneMappingExposure)).toBe(true);
    expect(LIGHTING_CONFIG.toneMappingExposure).toBeGreaterThan(0);
    expect(Number.isFinite(LIGHTING_CONFIG.environmentIntensity)).toBe(true);
    expect(LIGHTING_CONFIG.environmentIntensity).toBeGreaterThan(0);
    expect(Number.isFinite(LIGHTING_CONFIG.sunIntensity)).toBe(true);
    expect(LIGHTING_CONFIG.sunIntensity).toBeGreaterThan(0);
    expect(Number.isFinite(LIGHTING_CONFIG.rimIntensity)).toBe(true);
    expect(LIGHTING_CONFIG.rimIntensity).toBeGreaterThan(0);
    expect(Number.isFinite(LIGHTING_CONFIG.hemisphereIntensity)).toBe(true);
    expect(LIGHTING_CONFIG.hemisphereIntensity).toBeGreaterThan(0);
    expect(Number.isFinite(LIGHTING_CONFIG.ambientIntensity)).toBe(true);
    expect(LIGHTING_CONFIG.ambientIntensity).toBeGreaterThan(0);
    expect(isPowerOfTwo(LIGHTING_CONFIG.shadowMapSize)).toBe(true);
    expect(ARENA_CONFIG.cameraFar).toBeGreaterThan(LIGHTING_CONFIG.skyboxRadius);
    expect(LIGHTING_CONFIG.planetAtmosphereRadius).toBeGreaterThan(LIGHTING_CONFIG.planetRadius);
  });

  it('normalizes vectors to unit length and falls back safely for zero or non-finite inputs', () => {
    const sunNorm = normalizeVec3(LIGHTING_CONFIG.sunDirection);
    expect(Math.hypot(sunNorm.x, sunNorm.y, sunNorm.z)).toBeCloseTo(1);
    expect(sunNorm.x).toBeGreaterThan(0);
    expect(sunNorm.y).toBeGreaterThan(0);

    expect(normalizeVec3({ x: 0, y: 0, z: 0 })).toEqual({ x: 0, y: 1, z: 0 });
    expect(normalizeVec3({ x: Number.NaN, y: 1, z: 0 })).toEqual({ x: 0, y: 1, z: 0 });
    expect(normalizeVec3({ x: Number.POSITIVE_INFINITY, y: 0, z: 0 })).toEqual({
      x: 0,
      y: 1,
      z: 0,
    });
  });

  it('computes planet rotation wrapped inside [0, 2*PI) and rejects invalid inputs', () => {
    expect(computePlanetRotation(0)).toBe(0);
    expect(computePlanetRotation(-10)).toBe(0);
    expect(computePlanetRotation(Number.NaN)).toBe(0);
    expect(computePlanetRotation(Number.POSITIVE_INFINITY)).toBe(0);
    expect(computePlanetRotation(10, 0)).toBe(0);
    expect(computePlanetRotation(10, Number.NaN)).toBe(0);

    const negativeSpeed = computePlanetRotation(0.5, -1);
    expect(negativeSpeed).toBeCloseTo(Math.PI * 2 - 0.5);
    expect(negativeSpeed).toBeGreaterThanOrEqual(0);
    expect(negativeSpeed).toBeLessThan(Math.PI * 2);

    const quarter = computePlanetRotation(Math.PI / 2, 1);
    expect(quarter).toBeCloseTo(Math.PI / 2);

    const wrapped = computePlanetRotation(Math.PI * 5 + 0.3, 1);
    expect(wrapped).toBeCloseTo(Math.PI + 0.3);
    expect(wrapped).toBeGreaterThanOrEqual(0);
    expect(wrapped).toBeLessThan(Math.PI * 2);
  });

  it('checks power-of-two integers accurately', () => {
    expect(isPowerOfTwo(1)).toBe(true);
    expect(isPowerOfTwo(512)).toBe(true);
    expect(isPowerOfTwo(1024)).toBe(true);
    expect(isPowerOfTwo(2048)).toBe(true);

    expect(isPowerOfTwo(0)).toBe(false);
    expect(isPowerOfTwo(-4)).toBe(false);
    expect(isPowerOfTwo(1000)).toBe(false);
    expect(isPowerOfTwo(1024.5)).toBe(false);
    expect(isPowerOfTwo(Number.NaN)).toBe(false);
    expect(isPowerOfTwo(Number.POSITIVE_INFINITY)).toBe(false);
  });
});
