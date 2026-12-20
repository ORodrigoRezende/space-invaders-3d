import { describe, expect, it } from 'vitest';
import { ARENA_CONFIG } from '../src/core/config';
import { createStarfield, updateStarfield } from '../src/core/starfield';

function makeDeterministicRng(values: number[]): () => number {
  let index = 0;
  return () => {
    const value = values[index % values.length];
    index += 1;
    return value;
  };
}

describe('starfield', () => {
  it('creates the requested number of stars within arena bounds', () => {
    // Period 7 (coprime to the 5 RNG draws per star) so every attribute hits multiple values.
    const rng = makeDeterministicRng([0.0, 0.17, 0.33, 0.5, 0.67, 0.83, 1.0]);
    const stars = createStarfield(25, rng);

    expect(stars).toHaveLength(25);
    const uniqueZ = new Set<number>();
    const uniqueBrightness = new Set<number>();
    for (const star of stars) {
      expect(star.x).toBeGreaterThanOrEqual(-ARENA_CONFIG.starFieldHalfWidth);
      expect(star.x).toBeLessThanOrEqual(ARENA_CONFIG.starFieldHalfWidth);
      expect(star.y).toBeGreaterThanOrEqual(-4);
      expect(star.y).toBeLessThanOrEqual(ARENA_CONFIG.starFieldHalfHeight);
      expect(star.z).toBeGreaterThanOrEqual(ARENA_CONFIG.starMinZ);
      expect(star.z).toBeLessThanOrEqual(ARENA_CONFIG.starMaxZ);
      expect(star.speed).toBeGreaterThanOrEqual(ARENA_CONFIG.starSpeedMin);
      expect(star.speed).toBeLessThanOrEqual(ARENA_CONFIG.starSpeedMax);
      expect(star.brightness).toBeGreaterThanOrEqual(0.45);
      expect(star.brightness).toBeLessThanOrEqual(1.0);
      uniqueZ.add(star.z);
      uniqueBrightness.add(star.brightness);
    }
    expect(uniqueZ.size).toBeGreaterThan(1);
    expect(uniqueBrightness.size).toBeGreaterThan(1);
  });

  it('handles zero, negative, and non-finite counts safely', () => {
    expect(createStarfield(0)).toEqual([]);
    expect(createStarfield(-5)).toEqual([]);
    expect(createStarfield(Number.POSITIVE_INFINITY)).toEqual([]);
    expect(createStarfield(Number.NaN)).toEqual([]);
  });

  it('moves stars forward along +Z proportional to speed and deltaTime', () => {
    const stars = [
      { x: 1, y: 2, z: -20, speed: 20, brightness: 0.8 },
      { x: -3, y: 4, z: -10, speed: 30, brightness: 0.9 },
    ];

    updateStarfield(stars, 0.05);

    expect(stars[0].z).toBeCloseTo(-19);
    expect(stars[1].z).toBeCloseTo(-8.5);
  });

  it('recycles stars back to starMinZ when passing starMaxZ using wrapped overshoot', () => {
    const stars = [{ x: 0, y: 0, z: ARENA_CONFIG.starMaxZ - 0.1, speed: 20, brightness: 0.5 }];
    const rng = makeDeterministicRng([0.5, 0.25, 1.0, 0.0]);

    updateStarfield(stars, 0.02, rng); // advances by +0.4 -> overshoot = 0.3

    expect(stars[0].z).toBeCloseTo(ARENA_CONFIG.starMinZ + 0.3);
    expect(stars[0].x).toBeCloseTo(0);
    expect(stars[0].y).toBeCloseTo(-4 + (ARENA_CONFIG.starFieldHalfHeight + 4) * 0.25);
    expect(stars[0].speed).toBeCloseTo(ARENA_CONFIG.starSpeedMax);
    expect(stars[0].brightness).toBeCloseTo(0.45);
  });

  it('ignores non-positive and invalid delta times', () => {
    const stars = [{ x: 2, y: 3, z: -15, speed: 25, brightness: 0.7 }];

    updateStarfield(stars, 0);
    updateStarfield(stars, -0.5);
    updateStarfield(stars, Number.NaN);

    expect(stars[0].z).toBe(-15);
  });
});
