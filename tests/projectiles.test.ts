import { describe, expect, it } from 'vitest';
import { ARENA_CONFIG } from '../src/core/config';
import { createInitialPlayerState, getAimDirection } from '../src/core/player';
import {
  type Projectile,
  countActiveProjectiles,
  isProjectileOutOfBounds,
  trySpawnPlayerProjectile,
  updateProjectiles,
} from '../src/core/projectiles';

describe('projectiles', () => {
  it('spawns a player projectile moving toward the convergence point along the aim ray', () => {
    const player = createInitialPlayerState();
    player.x = 2;
    player.yaw = -ARENA_CONFIG.maxAimYawRad;
    player.pitch = ARENA_CONFIG.maxAimPitchRad * 0.5;
    const projectiles: Projectile[] = [];

    const result = trySpawnPlayerProjectile(player, projectiles, 1);

    expect(result).toEqual({ spawned: true, nextId: 2 });
    expect(projectiles).toHaveLength(1);
    expect(player.fireCooldown).toBe(ARENA_CONFIG.playerFireCooldownSeconds);

    const p = projectiles[0];
    expect(p.id).toBe(1);
    expect(p.owner).toBe('player');
    expect(p.active).toBe(true);
    expect(p.radius).toBe(ARENA_CONFIG.projectileRadius);
    expect(Math.hypot(p.vx, p.vy, p.vz)).toBeCloseTo(ARENA_CONFIG.playerProjectileSpeed);
    expect(p.vx).toBeGreaterThan(0);
    expect(p.vy).toBeGreaterThan(0);
    expect(p.vz).toBeLessThan(0);

    // Verify trajectory passes through the crosshair convergence target point.
    const dir = getAimDirection(player.yaw, player.pitch);
    const targetX = player.x + dir.x * ARENA_CONFIG.projectileAimConvergenceDistance;
    const targetY = player.y + dir.y * ARENA_CONFIG.projectileAimConvergenceDistance;
    const targetZ = player.z + dir.z * ARENA_CONFIG.projectileAimConvergenceDistance;
    const timeToTarget = (targetZ - p.z) / p.vz;

    expect(timeToTarget).toBeGreaterThan(0);
    expect(p.x + p.vx * timeToTarget).toBeCloseTo(targetX, 3);
    expect(p.y + p.vy * timeToTarget).toBeCloseTo(targetY, 3);
  });

  it('enforces cooldown and max active projectile limit for the player', () => {
    const player = createInitialPlayerState();
    const projectiles: Projectile[] = [];

    expect(trySpawnPlayerProjectile(player, projectiles, 1).spawned).toBe(true);

    // Blocked by cooldown even before checking active count.
    const duringCooldown = trySpawnPlayerProjectile(player, projectiles, 2);
    expect(duringCooldown).toEqual({ spawned: false, nextId: 2 });

    // Cooldown expired, still blocked while 1 player projectile is active.
    player.fireCooldown = 0;
    const whileActive = trySpawnPlayerProjectile(player, projectiles, 2);
    expect(whileActive).toEqual({ spawned: false, nextId: 2 });
    expect(countActiveProjectiles(projectiles, 'player')).toBe(1);
    expect(countActiveProjectiles(projectiles, 'enemy')).toBe(0);

    // Allowed once the active projectile is removed.
    projectiles.length = 0;
    const afterClear = trySpawnPlayerProjectile(player, projectiles, 2);
    expect(afterClear).toEqual({ spawned: true, nextId: 3 });
  });

  it('advances projectiles, compacts out-of-bounds entries in-place, and ignores invalid dt', () => {
    const player = createInitialPlayerState();
    const projectiles: Projectile[] = [];
    trySpawnPlayerProjectile(player, projectiles, 1);
    const startZ = projectiles[0].z;
    const vz = projectiles[0].vz;

    updateProjectiles(projectiles, 0);
    updateProjectiles(projectiles, -0.5);
    updateProjectiles(projectiles, Number.NaN);
    expect(projectiles[0].z).toBe(startZ);

    updateProjectiles(projectiles, 0.05);
    expect(projectiles[0].z).toBeCloseTo(startZ + vz * 0.05);

    // Move near the far boundary and step until cleaned up.
    projectiles[0].z = ARENA_CONFIG.projectileMinZ + 0.5;
    expect(isProjectileOutOfBounds(projectiles[0])).toBe(false);

    updateProjectiles(projectiles, 0.05);
    expect(projectiles).toHaveLength(0);
  });

  it('removes already inactive projectiles during update compaction', () => {
    const projectiles: Projectile[] = [
      { id: 1, owner: 'player', x: 0, y: 2, z: 0, vx: 0, vy: 0, vz: -50, radius: 0.16, active: false },
      { id: 2, owner: 'enemy', x: 0, y: 2, z: 0, vx: 0, vy: 0, vz: 20, radius: 0.16, active: true },
    ];

    updateProjectiles(projectiles, 0.05);

    expect(projectiles).toHaveLength(1);
    expect(projectiles[0].id).toBe(2);
    expect(projectiles[0].z).toBeCloseTo(1);
  });
});
