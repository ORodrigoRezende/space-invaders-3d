import { describe, expect, it } from 'vitest';
import { createBarriers, damageBarrier, projectileHitsBarrier } from '../src/core/barriers';
import { resolveCollisions } from '../src/core/collisions';
import { ARENA_CONFIG } from '../src/core/config';
import { createSceneState } from '../src/core/sceneState';

describe('barriers', () => {
  it('creates 5 symmetrical destructible barriers with 5 HP each', () => {
    const barriers = createBarriers();
    expect(barriers).toHaveLength(ARENA_CONFIG.barrierCount);
    expect(barriers.map((b) => b.x)).toEqual([-8.4, -4.2, 0, 4.2, 8.4]);
    for (const b of barriers) {
      expect(b.hp).toBe(5);
      expect(b.maxHp).toBe(5);
      expect(b.z).toBe(ARENA_CONFIG.barrierZ);
    }
  });

  it('detects sphere-vs-AABB hits and ignores misses or destroyed barriers', () => {
    const [b] = createBarriers();
    const hitShot = {
      id: 1,
      owner: 'player' as const,
      x: b.x,
      y: b.y,
      z: b.z + b.halfDepth + 0.1,
      vx: 0,
      vy: 0,
      vz: -50,
      radius: 0.16,
      active: true,
    };
    const missShot = { ...hitShot, x: b.x + b.halfWidth + 0.5 };

    expect(projectileHitsBarrier(hitShot, b)).toBe(true);
    expect(projectileHitsBarrier(missShot, b)).toBe(false);

    b.hp = 0;
    expect(projectileHitsBarrier(hitShot, b)).toBe(false);
    expect(damageBarrier(b)).toBe(false);
  });

  it('absorbs both player and enemy shots until HP reaches 0, then lets shots pass through (CA-10)', () => {
    const state = createSceneState(() => 0.5, 'playing');
    const center = state.barriers[2];

    for (let i = 1; i <= 5; i++) {
      state.events.length = 0;
      const owner = i % 2 === 1 ? ('player' as const) : ('enemy' as const);
      state.projectiles.push({
        id: i,
        owner,
        x: center.x,
        y: center.y,
        z: center.z,
        vx: 0,
        vy: 0,
        vz: owner === 'player' ? -72 : 22,
        radius: 0.16,
        active: true,
      });

      resolveCollisions(state);
      expect(center.hp).toBe(5 - i);
      expect(state.projectiles[state.projectiles.length - 1].active).toBe(false);
      expect(state.events.map((e) => e.type)).toEqual(['barrier_hit']);
    }

    // 6th shot should pass straight through the destroyed barrier.
    state.events.length = 0;
    const passThrough = {
      id: 6,
      owner: 'player' as const,
      x: center.x,
      y: center.y,
      z: center.z,
      vx: 0,
      vy: 0,
      vz: -72,
      radius: 0.16,
      active: true,
    };
    state.projectiles.push(passThrough);

    resolveCollisions(state);
    expect(passThrough.active).toBe(true);
    expect(state.events).toHaveLength(0);
  });
});
