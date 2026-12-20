import { describe, expect, it } from 'vitest';
import { ARENA_CONFIG } from '../src/core/config';
import { DEFAULT_PLAYER_INPUT } from '../src/core/player';
import { createSceneState, resetMatch, stepSceneState } from '../src/core/sceneState';
import { advanceWave, isWaveCleared } from '../src/core/waves';

describe('waves', () => {
  it('detects when all invaders in a formation are eliminated', () => {
    const state = createSceneState(() => 0.5, 'playing');
    expect(isWaveCleared(state.formation)).toBe(false);

    for (const inv of state.formation.invaders) {
      inv.alive = false;
    }
    expect(isWaveCleared(state.formation)).toBe(true);
  });

  it('advances wave number, increases level by 0.5, keeps barrier wear, and clears enemy shots (CA-11)', () => {
    const state = createSceneState(() => 0.5, 'playing');
    state.barriers[2].hp = 2;
    state.projectiles.push({
      id: 1,
      owner: 'enemy',
      x: 0,
      y: 2,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 20,
      radius: 0.2,
      active: true,
    });

    for (const inv of state.formation.invaders) {
      inv.alive = false;
    }

    advanceWave(state);

    expect(state.wave).toBe(2);
    expect(state.formation.level).toBe(ARENA_CONFIG.initialLevel + 0.5);
    expect(state.formation.invaders).toHaveLength(28);
    expect(state.formation.invaders.every((i) => i.alive)).toBe(true);
    expect(state.barriers[2].hp).toBe(2);
    expect(state.projectiles[0].active).toBe(false);
    expect(state.waveBannerTimer).toBe(2.0);
    expect(state.events.map((e) => e.type)).toEqual(['wave_cleared']);
  });

  it('automatically transitions to wave 2 during stepSceneState when wave 1 is cleared', () => {
    const state = createSceneState(() => 0.5, 'playing');
    for (const inv of state.formation.invaders) {
      inv.alive = false;
    }

    stepSceneState(state, 0.05, DEFAULT_PLAYER_INPUT, () => 0.5);

    expect(state.wave).toBe(2);
    expect(state.formation.level).toBe(ARENA_CONFIG.initialLevel + 0.5);
    expect(isWaveCleared(state.formation)).toBe(false);
  });

  it('resets all match state cleanly on resetMatch (CA-14)', () => {
    const state = createSceneState(() => 0.5, 'gameover');
    state.score = 1230;
    state.lives = 0;
    state.wave = 4;
    state.barriers[0].hp = 0;
    state.damageFlashTimer = 0.5;
    state.gameOverReason = 'devoured';
    state.devouringInvaderId = 28;

    resetMatch(state, '  Rodrigo  ');

    expect(state.phase).toBe('playing');
    expect(state.playerName).toBe('Rodrigo');
    expect(state.score).toBe(0);
    expect(state.lives).toBe(ARENA_CONFIG.initialLives);
    expect(state.wave).toBe(1);
    expect(state.formation.level).toBe(ARENA_CONFIG.initialLevel);
    expect(state.barriers.every((b) => b.hp === ARENA_CONFIG.barrierMaxHp)).toBe(true);
    expect(state.damageFlashTimer).toBe(0);
    expect(state.gameOverReason).toBeNull();
    expect(state.devouringInvaderId).toBeNull();
  });
});
