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

    const frontInv = formation.invaders.find((i) => i.row === 3)!;
    const backInv = formation.invaders.find((i) => i.row === 0)!;

    expect(frontInv.points).toBe(10);
    expect(backInv.points).toBe(40);
    expect(frontInv.z).toBe(ARENA_CONFIG.invaderFrontRowZ);
    expect(backInv.z).toBeLessThan(frontInv.z);
    expect(backInv.y).toBeGreaterThan(frontInv.y);
    expect(formation.invaders.find((i) => i.row === 1)!.points).toBe(30);
    expect(formation.invaders.find((i) => i.row === 2)!.points).toBe(20);
  });

  it('moves laterally, reverses direction at walls, and advances toward player (+Z)', () => {
    const formation = createInvaderFormation(2.0);
    const startZ = formation.invaders[0].z;
    const startCenterX = formation.centerX;

    updateInvaderFormation(formation, 0.05);
    expect(formation.centerX).toBeGreaterThan(startCenterX);
    expect(formation.invaders[0].z).toBe(startZ);

    let bounced = false;
    for (let i = 0; i < 80; i++) {
      updateInvaderFormation(formation, 0.05);
      if (formation.direction === -1) {
        bounced = true;
        break;
      }
    }

    expect(bounced).toBe(true);
    for (const inv of formation.invaders) {
      expect(inv.z).toBeGreaterThan(startZ);
      expect(inv.x + inv.radius).toBeLessThanOrEqual(
        ARENA_CONFIG.maxX - ARENA_CONFIG.invaderWallMargin + 1e-6,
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

  it('fires enemy projectiles respecting cooldown, cap, and moving toward +Z', () => {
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

    // Immediate second call respects maxEnemyProjectiles cap.
    const unchangedId = updateInvaderFiring(
      formation,
      projectiles,
      nextId,
      0.05,
      ARENA_CONFIG.cameraEyeHeight,
      () => 0.0,
    );
    expect(unchangedId).toBe(nextId);
  });
});
