import { describe, expect, it } from 'vitest';
import { ARENA_CONFIG } from '../src/core/config';
import { DEFAULT_PLAYER_INPUT } from '../src/core/player';
import { createSceneState, stepSceneState } from '../src/core/sceneState';

describe('events and visual effects', () => {
  it('emits player_shot event when firing succeeds and does not emit when blocked by cooldown', () => {
    const state = createSceneState(() => 0.5, 'playing');

    stepSceneState(state, 0.05, { ...DEFAULT_PLAYER_INPUT, fireRequested: true }, () => 0.5);
    expect(state.events.map((e) => e.type)).toContain('player_shot');

    stepSceneState(state, 0.05, { ...DEFAULT_PLAYER_INPUT, fireRequested: true }, () => 0.5);
    expect(state.events.map((e) => e.type)).not.toContain('player_shot');
  });

  it('decays damageFlashTimer smoothly from 0.8s down to 0', () => {
    const state = createSceneState(() => 0.5, 'playing');
    state.damageFlashTimer = ARENA_CONFIG.damageFlashDuration;

    stepSceneState(state, 0.05, DEFAULT_PLAYER_INPUT, () => 0.5);
    expect(state.damageFlashTimer).toBeCloseTo(ARENA_CONFIG.damageFlashDuration - 0.05);

    for (let i = 0; i < 20; i++) {
      stepSceneState(state, 0.05, DEFAULT_PLAYER_INPUT, () => 0.5);
    }
    expect(state.damageFlashTimer).toBe(0);
  });

  it('emits invader_destroyed with row metadata for explosions and audio', () => {
    const state = createSceneState(() => 0.5, 'playing');
    const target = state.formation.invaders.find((i) => i.row === 1 && i.col === 3)!;
    state.projectiles.push({
      id: 1,
      owner: 'player',
      x: target.x,
      y: target.y,
      z: target.z,
      vx: 0,
      vy: 0,
      vz: -1,
      radius: 0.2,
      active: true,
    });

    stepSceneState(state, 0.01, DEFAULT_PLAYER_INPUT, () => 0.5);
    const destroyed = state.events.find((e) => e.type === 'invader_destroyed');
    expect(destroyed).toBeDefined();
    expect(destroyed?.row).toBe(1);
    expect(destroyed?.points).toBe(30);
  });
});
