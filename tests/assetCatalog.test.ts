import { describe, expect, it } from 'vitest';
import {
  ASSET_MANIFEST,
  INVADER_ROW_PALETTE,
  computeBarrierFissureIntensity,
  computeLoadingProgress,
  getInvaderRowPalette,
} from '../src/core/assetCatalog';
import { ARENA_CONFIG } from '../src/core/config';

describe('assetCatalog', () => {
  it('defines all 6 required .glb assets under /assets/models/ with positive byte weights', () => {
    expect(ASSET_MANIFEST).toHaveLength(6);

    const keys = new Set(ASSET_MANIFEST.map((entry) => entry.key));
    expect(keys).toEqual(
      new Set([
        'invader_commander',
        'invader_heavy',
        'invader_striker',
        'invader_scout',
        'barrier_asteroid',
        'cockpit_frame',
      ]),
    );

    for (const entry of ASSET_MANIFEST) {
      expect(entry.url.startsWith('/assets/models/')).toBe(true);
      expect(entry.url.endsWith('.glb')).toBe(true);
      expect(entry.byteWeight).toBeGreaterThan(0);
      expect(entry.label.length).toBeGreaterThan(0);
    }
  });

  it('preserves the 4 invader rows (40/30/20/10 points) and canonical colors', () => {
    expect(INVADER_ROW_PALETTE).toHaveLength(ARENA_CONFIG.invaderRows);
    expect(INVADER_ROW_PALETTE.map((p) => p.points)).toEqual([...ARENA_CONFIG.invaderPointsByRow]);
    expect(INVADER_ROW_PALETTE.map((p) => p.colorHex)).toEqual([
      0xa855f7, 0x3b82f6, 0x22d3ee, 0xf472b6,
    ]);

    expect(getInvaderRowPalette(0).assetKey).toBe('invader_commander');
    expect(getInvaderRowPalette(3).assetKey).toBe('invader_scout');
    expect(getInvaderRowPalette(99).row).toBe(3);
    expect(getInvaderRowPalette(Number.NaN).row).toBe(3);
  });

  it('computes clamped [0, 1] loading progress across normal and edge-case inputs', () => {
    expect(computeLoadingProgress(0, 0, 0, 0)).toBe(0);
    expect(computeLoadingProgress(Number.NaN, 100, Number.NaN, 6)).toBe(0);
    expect(computeLoadingProgress(-50, 100, -1, 6)).toBe(0);
    expect(computeLoadingProgress(500, 100, 12, 6)).toBe(1);
    expect(computeLoadingProgress(50, 100, 3, 6)).toBeCloseTo(0.5);
    expect(computeLoadingProgress(0, 0, 3, 6)).toBeCloseTo(0.5);
    expect(computeLoadingProgress(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, 2, 4)).toBeCloseTo(0.5);
  });

  it('monotonically increases barrier fissure glow as HP drops from 5 down to 1', () => {
    const intensities: number[] = [];
    for (let hp = 5; hp >= 1; hp--) {
      const appearance = computeBarrierFissureIntensity(hp, 5);
      intensities.push(appearance.emissiveIntensity);
    }

    for (let i = 1; i < intensities.length; i++) {
      expect(intensities[i]).toBeGreaterThan(intensities[i - 1]);
    }

    expect(computeBarrierFissureIntensity(0, 5).emissiveIntensity).toBe(0);
    expect(computeBarrierFissureIntensity(-2, 5).emissiveIntensity).toBe(0);
    expect(computeBarrierFissureIntensity(Number.NaN, 5).emissiveIntensity).toBe(0);
  });
});
