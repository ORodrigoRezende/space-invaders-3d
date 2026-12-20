import { describe, expect, it } from 'vitest';
import { ARENA_CONFIG } from '../src/core/config';
import {
  DEFAULT_PLAYER_INPUT,
  createInitialPlayerState,
  getAimDirection,
  getPlayerBoundsX,
  updatePlayerState,
} from '../src/core/player';

describe('player', () => {
  it('initializes player at center base facing straight forward (-Z)', () => {
    const player = createInitialPlayerState();
    expect(player).toEqual({
      x: 0,
      y: ARENA_CONFIG.cameraEyeHeight,
      z: ARENA_CONFIG.playerZ,
      yaw: 0,
      pitch: 0,
      fireCooldown: 0,
    });
  });

  it('moves left and right smoothly proportional to deltaTime', () => {
    const player = createInitialPlayerState();

    updatePlayerState(player, { ...DEFAULT_PLAYER_INPUT, moveRight: true }, 0.05);
    expect(player.x).toBeCloseTo(ARENA_CONFIG.playerMoveSpeed * 0.05);

    updatePlayerState(player, { ...DEFAULT_PLAYER_INPUT, moveLeft: true }, 0.05);
    expect(player.x).toBeCloseTo(0);
  });

  it('cancels out movement when both left and right are pressed', () => {
    const player = createInitialPlayerState();
    player.x = 2;

    updatePlayerState(
      player,
      { ...DEFAULT_PLAYER_INPUT, moveLeft: true, moveRight: true },
      0.05,
    );

    expect(player.x).toBeCloseTo(2);
  });

  it('clamps lateral movement to arena bounds minus player margin', () => {
    const player = createInitialPlayerState();
    const bounds = getPlayerBoundsX();

    for (let i = 0; i < 40; i++) {
      updatePlayerState(player, { ...DEFAULT_PLAYER_INPUT, moveLeft: true }, 0.05);
    }
    expect(player.x).toBe(bounds.min);
    expect(player.x).toBeGreaterThan(ARENA_CONFIG.minX);

    for (let i = 0; i < 80; i++) {
      updatePlayerState(player, { ...DEFAULT_PLAYER_INPUT, moveRight: true }, 0.05);
    }
    expect(player.x).toBe(bounds.max);
    expect(player.x).toBeLessThan(ARENA_CONFIG.maxX);
  });

  it('maps normalized mouse input into the clamped frontal yaw/pitch cone', () => {
    const player = createInitialPlayerState();

    updatePlayerState(
      player,
      { ...DEFAULT_PLAYER_INPUT, aimNormX: 2.5, aimNormY: -3.0 },
      0.016,
    );
    expect(player.yaw).toBeCloseTo(-ARENA_CONFIG.maxAimYawRad);
    expect(player.pitch).toBeCloseTo(ARENA_CONFIG.maxAimPitchRad);

    updatePlayerState(
      player,
      { ...DEFAULT_PLAYER_INPUT, aimNormX: -1, aimNormY: 1 },
      0.016,
    );
    expect(player.yaw).toBeCloseTo(ARENA_CONFIG.maxAimYawRad);
    expect(player.pitch).toBeCloseTo(-ARENA_CONFIG.maxAimPitchRad);
  });

  it('sanitizes non-finite aim values to 0 and ignores invalid dt', () => {
    const player = createInitialPlayerState();
    player.x = 3;
    player.fireCooldown = 0.2;

    updatePlayerState(
      player,
      { ...DEFAULT_PLAYER_INPUT, aimNormX: Number.NaN, aimNormY: Number.POSITIVE_INFINITY },
      0.05,
    );
    expect(player.yaw).toBe(0);
    expect(player.pitch).toBe(0);
    expect(player.fireCooldown).toBeCloseTo(0.15);

    updatePlayerState(player, { ...DEFAULT_PLAYER_INPUT, moveRight: true }, 0);
    updatePlayerState(player, { ...DEFAULT_PLAYER_INPUT, moveRight: true }, -1);
    updatePlayerState(player, { ...DEFAULT_PLAYER_INPUT, moveRight: true }, Number.NaN);
    expect(player.x).toBe(3);
    expect(player.fireCooldown).toBeCloseTo(0.15);
  });

  it('computes unit-length forward aim direction vectors matching YXZ camera rotation', () => {
    const straight = getAimDirection(0, 0);
    expect(straight.x).toBeCloseTo(0);
    expect(straight.y).toBeCloseTo(0);
    expect(straight.z).toBeCloseTo(-1);

    // Negative yaw looks right (+X); positive pitch looks up (+Y).
    const rightUp = getAimDirection(-ARENA_CONFIG.maxAimYawRad, ARENA_CONFIG.maxAimPitchRad);
    expect(rightUp.x).toBeGreaterThan(0);
    expect(rightUp.y).toBeGreaterThan(0);
    expect(rightUp.z).toBeLessThan(0);
    expect(Math.hypot(rightUp.x, rightUp.y, rightUp.z)).toBeCloseTo(1);
  });
});
