import { describe, expect, it } from 'vitest';
import { ARENA_CONFIG } from '../src/core/config';
import { DEFAULT_PLAYER_INPUT } from '../src/core/player';
import { createSceneState, stepSceneState } from '../src/core/sceneState';

describe('sceneState', () => {
  it('initializes first-person camera, player, and empty projectile list', () => {
    const state = createSceneState(() => 0.5);

    expect(state.camera.position).toEqual({
      x: 0,
      y: ARENA_CONFIG.cameraEyeHeight,
      z: ARENA_CONFIG.playerZ,
    });
    expect(state.camera.yaw).toBe(0);
    expect(state.camera.pitch).toBe(0);
    expect(state.camera.fov).toBe(ARENA_CONFIG.cameraFov);
    expect(state.player.x).toBe(0);
    expect(state.projectiles).toEqual([]);
    expect(state.nextProjectileId).toBe(1);
    expect(state.stars).toHaveLength(ARENA_CONFIG.starCount);
    expect(state.elapsedTime).toBe(0);
    expect(state.gridScrollOffset).toBe(0);
  });

  it('advances elapsed time, stars, and wraps gridScrollOffset cleanly', () => {
    const state = createSceneState(() => 0.5);
    const initialStarZ = state.stars[0].z;
    const initialStarSpeed = state.stars[0].speed;

    const dt = stepSceneState(state, 0.05, DEFAULT_PLAYER_INPUT, () => 0.5);

    expect(dt).toBe(0.05);
    expect(state.elapsedTime).toBeCloseTo(0.05);
    expect(state.stars[0].z).toBeCloseTo(initialStarZ + initialStarSpeed * 0.05);
    expect(state.gridScrollOffset).toBeCloseTo(
      (ARENA_CONFIG.gridScrollSpeed * 0.05) % ARENA_CONFIG.gridCellSpacing,
    );

    // Step multiple times to verify wrap stays inside [0, gridCellSpacing).
    for (let i = 0; i < 20; i++) {
      stepSceneState(state, 0.05, DEFAULT_PLAYER_INPUT, () => 0.5);
      expect(state.gridScrollOffset).toBeGreaterThanOrEqual(0);
      expect(state.gridScrollOffset).toBeLessThan(ARENA_CONFIG.gridCellSpacing);
    }
  });

  it('synchronizes camera pose with player movement/aim and fires projectile on request', () => {
    const state = createSceneState(() => 0.5);

    stepSceneState(
      state,
      0.05,
      {
        moveLeft: false,
        moveRight: true,
        aimNormX: 0.5,
        aimNormY: -0.5,
        fireRequested: true,
      },
      () => 0.5,
    );

    expect(state.camera.position.x).toBeCloseTo(ARENA_CONFIG.playerMoveSpeed * 0.05);
    expect(state.camera.yaw).toBeCloseTo(-0.5 * ARENA_CONFIG.maxAimYawRad);
    expect(state.camera.pitch).toBeCloseTo(0.5 * ARENA_CONFIG.maxAimPitchRad);
    expect(state.projectiles).toHaveLength(1);
    expect(state.nextProjectileId).toBe(2);
    expect(state.projectiles[0].vz).toBeLessThan(0);

    // After projectile leaves bounds, firing again must succeed.
    for (let i = 0; i < 40; i++) {
      stepSceneState(state, 0.05, DEFAULT_PLAYER_INPUT, () => 0.5);
    }
    expect(state.projectiles).toHaveLength(0);

    stepSceneState(
      state,
      0.05,
      { ...DEFAULT_PLAYER_INPUT, fireRequested: true },
      () => 0.5,
    );
    expect(state.projectiles).toHaveLength(1);
    expect(state.nextProjectileId).toBe(3);
  });

  it('clamps large delta spikes consistently across elapsed time, grid, and star movement', () => {
    const state = createSceneState(() => 0.5);
    const initialStarZ = state.stars[0].z;
    const initialStarSpeed = state.stars[0].speed;

    const appliedDt = stepSceneState(state, 10, DEFAULT_PLAYER_INPUT, () => 0.5);

    expect(appliedDt).toBe(ARENA_CONFIG.maxDeltaTime);
    expect(state.elapsedTime).toBeCloseTo(ARENA_CONFIG.maxDeltaTime);
    expect(state.gridScrollOffset).toBeCloseTo(
      (ARENA_CONFIG.gridScrollSpeed * ARENA_CONFIG.maxDeltaTime) % ARENA_CONFIG.gridCellSpacing,
    );
    expect(state.stars[0].z).toBeCloseTo(
      initialStarZ + initialStarSpeed * ARENA_CONFIG.maxDeltaTime,
    );
  });

  it('returns 0 and leaves state unchanged for invalid delta times', () => {
    const state = createSceneState(() => 0.5);
    const initialStarZ = state.stars[0].z;

    expect(stepSceneState(state, -1)).toBe(0);
    expect(stepSceneState(state, Number.NaN)).toBe(0);
    expect(state.elapsedTime).toBe(0);
    expect(state.gridScrollOffset).toBe(0);
    expect(state.stars[0].z).toBe(initialStarZ);
    expect(state.projectiles).toHaveLength(0);
  });
});
