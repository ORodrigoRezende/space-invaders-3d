import { describe, expect, it } from 'vitest';
import { ARENA_CONFIG } from '../src/core/config';
import {
  createInvaderFormation,
  killInvader,
  updateInvaderFiring,
  updateInvaderFormation,
} from '../src/core/invaders';
import type { Projectile } from '../src/core/projectiles';

describe('invaders', () => {
  it('creates 28 invaders in a 4x7 terraced 3A formation with 2D row scores', () => {
    const formation = createInvaderFormation();
    expect(formation.invaders).toHaveLength(28);
    expect(formation.direction).toBe(1);
    expect(formation.level).toBe(ARENA_CONFIG.initialLevel);

    const expectedPoints = [40, 30, 20, 10];
    let prevRowZ = Number.NEGATIVE_INFINITY;
    let prevRowY = Number.POSITIVE_INFINITY;

    for (let row = 0; row < ARENA_CONFIG.invaderRows; row++) {
      const rowInvaders = formation.invaders.filter((i) => i.row === row);
      expect(rowInvaders).toHaveLength(ARENA_CONFIG.invaderCols);
      for (const inv of rowInvaders) {
        expect(inv.points).toBe(expectedPoints[row]);
        expect(inv.z).toBe(rowInvaders[0].z);
        expect(inv.y).toBe(rowInvaders[0].y);
      }
      // Terraced monotonicity from back (row 0) to front (row 3): Z increases, Y decreases.
      expect(rowInvaders[0].z).toBeGreaterThan(prevRowZ);
      expect(rowInvaders[0].y).toBeLessThan(prevRowY);
      prevRowZ = rowInvaders[0].z;
      prevRowY = rowInvaders[0].y;
    }
    expect(prevRowZ).toBe(ARENA_CONFIG.invaderFrontRowZ);
  });

  it('moves laterally, reverses at both walls, and advances every invader in +Z', () => {
    const formation = createInvaderFormation(2.0);
    const initialZById = new Map(formation.invaders.map((inv) => [inv.id, inv.z]));
    const startCenterX = formation.centerX;

    updateInvaderFormation(formation, 0.05);
    expect(formation.centerX).toBeGreaterThan(startCenterX);
    for (const inv of formation.invaders) {
      expect(inv.z).toBe(initialZById.get(inv.id));
    }

    let bouncedRight = false;
    for (let i = 0; i < 80; i++) {
      updateInvaderFormation(formation, 0.05);
      if (formation.direction === -1) {
        bouncedRight = true;
        break;
      }
    }

    expect(bouncedRight).toBe(true);
    for (const inv of formation.invaders) {
      expect(inv.z).toBeCloseTo(initialZById.get(inv.id)! + ARENA_CONFIG.invaderAdvanceStepZ);
      expect(inv.x + inv.radius).toBeLessThanOrEqual(
        ARENA_CONFIG.maxX - ARENA_CONFIG.invaderWallMargin + 1e-6,
      );
    }

    let bouncedLeft = false;
    for (let i = 0; i < 160; i++) {
      updateInvaderFormation(formation, 0.05);
      if (formation.direction === 1) {
        bouncedLeft = true;
        break;
      }
    }
    expect(bouncedLeft).toBe(true);
    for (const inv of formation.invaders) {
      expect(inv.z).toBeCloseTo(initialZById.get(inv.id)! + ARENA_CONFIG.invaderAdvanceStepZ * 2);
      expect(inv.x - inv.radius).toBeGreaterThanOrEqual(
        ARENA_CONFIG.minX + ARENA_CONFIG.invaderWallMargin - 1e-6,
      );
    }
  });

  it('regroups surviving row neighbors inward when a middle invader is killed', () => {
    const formation = createInvaderFormation();
    const row3 = formation.invaders.filter((i) => i.row === 3);
    const middle = row3[3]; // center column
    const leftNeighbor = row3[2];
    const rightNeighbor = row3[4];

    const leftStartOffset = leftNeighbor.currentOffsetX;
    const rightStartOffset = rightNeighbor.currentOffsetX;

    const killed = killInvader(formation, middle.id);
    expect(killed?.id).toBe(middle.id);
    expect(middle.alive).toBe(false);

    // 6 survivors should now be centered symmetrically around 0.
    expect(leftNeighbor.targetOffsetX).toBeGreaterThan(leftStartOffset);
    expect(rightNeighbor.targetOffsetX).toBeLessThan(rightStartOffset);
    expect(leftNeighbor.targetOffsetX).toBeCloseTo(-rightNeighbor.targetOffsetX);

    // Other rows stay untouched.
    const row2Mid = formation.invaders.find((i) => i.row === 2 && i.col === 3)!;
    expect(row2Mid.targetOffsetX).toBe(0);

    // Stepping slides survivors into their new target offsets.
    for (let i = 0; i < 20; i++) {
      updateInvaderFormation(formation, 0.05);
    }
    expect(leftNeighbor.currentOffsetX).toBeCloseTo(leftNeighbor.targetOffsetX);
    expect(rightNeighbor.currentOffsetX).toBeCloseTo(rightNeighbor.targetOffsetX);
  });

  it('enforces enemy fire cap and individual invader cooldown independently', () => {
    const formation = createInvaderFormation(2.0);
    const projectiles: Projectile[] = [];

    for (const inv of formation.invaders) {
      inv.fireCooldown = 0;
    }

    const nextId = updateInvaderFiring(
      formation,
      projectiles,
      10,
      0.05,
      ARENA_CONFIG.cameraEyeHeight,
      () => 0.0,
    );

    expect(projectiles.length).toBe(ARENA_CONFIG.maxEnemyProjectiles);
    expect(nextId).toBe(10 + ARENA_CONFIG.maxEnemyProjectiles);
    for (const p of projectiles) {
      expect(p.owner).toBe('enemy');
      expect(p.vz).toBeGreaterThan(0);
    }

    // Immediate call with full projectiles hits the cap.
    const cappedId = updateInvaderFiring(
      formation,
      projectiles,
      nextId,
      0.05,
      ARENA_CONFIG.cameraEyeHeight,
      () => 0.0,
    );
    expect(cappedId).toBe(nextId);

    // Test cooldown directly on a single ready invader with an empty projectile array.
    const singleFormation = createInvaderFormation(2.0);
    for (const inv of singleFormation.invaders) {
      inv.fireCooldown = ARENA_CONFIG.invaderFireCooldownSeconds;
    }
    const shooter = singleFormation.invaders[0];
    shooter.fireCooldown = 0;

    const emptyShots: Projectile[] = [];
    const afterFirstShot = updateInvaderFiring(
      singleFormation,
      emptyShots,
      1,
      0.05,
      Number.NaN, // verifies non-finite targetY sanitization produces finite velocities
      () => 0.0,
    );
    expect(afterFirstShot).toBe(2);
    expect(emptyShots).toHaveLength(1);
    expect(Number.isFinite(emptyShots[0].vy)).toBe(true);
    expect(Number.isFinite(emptyShots[0].vz)).toBe(true);
    expect(shooter.fireCooldown).toBe(ARENA_CONFIG.invaderFireCooldownSeconds);

    // Clearing active projectiles must NOT bypass the shooter's cooldown.
    emptyShots.length = 0;
    const duringCooldown = updateInvaderFiring(
      singleFormation,
      emptyShots,
      afterFirstShot,
      0.05,
      ARENA_CONFIG.cameraEyeHeight,
      () => 0.0,
    );
    expect(duringCooldown).toBe(afterFirstShot);
    expect(emptyShots).toHaveLength(0);
  });
});
