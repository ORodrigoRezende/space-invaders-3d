import { describe, expect, it } from 'vitest';
import { resolveCollisions, spheresOverlap } from '../src/core/collisions';
import { ARENA_CONFIG } from '../src/core/config';
import { createSceneState, stepSceneState } from '../src/core/sceneState';
import { DEFAULT_PLAYER_INPUT } from '../src/core/player';

describe('collisions', () => {
  it('computes 3D sphere overlap accurately without false positives', () => {
    expect(spheresOverlap(0, 0, 0, 1, 1.5, 0, 0, 1)).toBe(true);
    expect(spheresOverlap(0, 0, 0, 1, 2.0, 0, 0, 1)).toBe(true);
    expect(spheresOverlap(0, 0, 0, 1, 2.1, 0, 0, 1)).toBe(false);
  });

  it('destroys invaders, adds row-based score (10/20/30/40), and triggers lateral regrouping', () => {
    const state = createSceneState(() => 0.5, 'playing');
    const targetRow3 = state.formation.invaders.find((i) => i.row === 3 && i.col === 3)!;
    const leftNeighbor = state.formation.invaders.find((i) => i.row === 3 && i.col === 2)!;
    const initialLeftTarget = leftNeighbor.targetOffsetX;

    state.projectiles.push({
      id: 100,
      owner: 'player',
      x: targetRow3.x,
      y: targetRow3.y,
      z: targetRow3.z,
      vx: 0,
      vy: 0,
      vz: -50,
      radius: ARENA_CONFIG.projectileRadius,
      active: true,
    });

    resolveCollisions(state);

    expect(targetRow3.alive).toBe(false);
    expect(state.projectiles[0].active).toBe(false);
    expect(state.score).toBe(10);
    expect(leftNeighbor.targetOffsetX).toBeGreaterThan(initialLeftTarget);
    expect(state.events).toHaveLength(1);
    expect(state.events[0].type).toBe('invader_destroyed');
    expect(state.events[0].points).toBe(10);

    // Hit row 0 invader (40 pts).
    const targetRow0 = state.formation.invaders.find((i) => i.row === 0 && i.col === 0)!;
    state.events.length = 0;
    state.projectiles.push({
      id: 101,
      owner: 'player',
      x: targetRow0.x,
      y: targetRow0.y,
      z: targetRow0.z,
      vx: 0,
      vy: 0,
      vz: -50,
      radius: ARENA_CONFIG.projectileRadius,
      active: true,
    });

    resolveCollisions(state);
    expect(state.score).toBe(50);
    expect(state.events[0].points).toBe(40);
  });

  it('neutralizes colliding player and enemy projectiles (CA-09)', () => {
    const state = createSceneState(() => 0.5, 'playing');
    state.projectiles.push(
      {
        id: 1,
        owner: 'player',
        x: 0,
        y: 2,
        z: -5,
        vx: 0,
        vy: 0,
        vz: -50,
        radius: 0.16,
        active: true,
      },
      {
        id: 2,
        owner: 'enemy',
        x: 0.1,
        y: 2,
        z: -5,
        vx: 0,
        vy: 0,
        vz: 20,
        radius: 0.2,
        active: true,
      },
    );

    resolveCollisions(state);

    expect(state.projectiles[0].active).toBe(false);
    expect(state.projectiles[1].active).toBe(false);
    expect(state.events).toHaveLength(1);
    expect(state.events[0].type).toBe('projectile_clash');
  });

  it('deducts player lives, sets red flash timer, and triggers game over at 0 lives (CA-08)', () => {
    const state = createSceneState(() => 0.5, 'playing');
    expect(state.lives).toBe(3);

    for (let hit = 1; hit <= 3; hit++) {
      state.events.length = 0;
      state.projectiles.push({
        id: hit,
        owner: 'enemy',
        x: state.player.x,
        y: state.player.y,
        z: state.player.z,
        vx: 0,
        vy: 0,
        vz: 20,
        radius: 0.2,
        active: true,
      });

      resolveCollisions(state);
      expect(state.lives).toBe(3 - hit);
      expect(state.damageFlashTimer).toBe(ARENA_CONFIG.damageFlashDuration);
    }

    expect(state.phase).toBe('gameover');
    expect(state.gameOverReason).toBe('lives');
    expect(state.events.map((e) => e.type)).toEqual(['player_hit', 'game_over']);
  });

  it('triggers devouring sequence and game over when an invader breaches defenseLineZ (CA-12)', () => {
    const state = createSceneState(() => 0.5, 'playing');
    const breacher = state.formation.invaders[27];
    breacher.z = ARENA_CONFIG.defenseLineZ;

    resolveCollisions(state);

    expect(state.phase).toBe('devouring');
    expect(state.devouringInvaderId).toBe(breacher.id);
    expect(state.lives).toBe(0);
    expect(state.damageFlashTimer).toBe(ARENA_CONFIG.damageFlashDuration);
    expect(state.events.map((e) => e.type)).toEqual(['ship_devoured']);

    const startZ = breacher.z;
    for (let i = 0; i < 20; i++) {
      stepSceneState(state, 0.05, DEFAULT_PLAYER_INPUT, () => 0.5);
    }

    expect(breacher.z).toBeGreaterThan(startZ);
    expect(state.phase).toBe('gameover');
    expect(state.gameOverReason).toBe('devoured');
  });
});
