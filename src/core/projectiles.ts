import { ARENA_CONFIG } from './config';
import { type PlayerState, getAimDirection } from './player';
import { clampDeltaTime } from './time';

export type ProjectileOwner = 'player' | 'enemy';

export interface Projectile {
  id: number;
  owner: ProjectileOwner;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  active: boolean;
}

export function countActiveProjectiles(
  projectiles: readonly Projectile[],
  owner: ProjectileOwner,
): number {
  let count = 0;
  for (let i = 0; i < projectiles.length; i++) {
    const p = projectiles[i];
    if (p.active && p.owner === owner) {
      count += 1;
    }
  }
  return count;
}

export function isProjectileOutOfBounds(p: Readonly<Projectile>): boolean {
  return (
    p.z < ARENA_CONFIG.projectileMinZ ||
    p.z > ARENA_CONFIG.projectileMaxZ ||
    Math.abs(p.x) > ARENA_CONFIG.projectileMaxX ||
    p.y < ARENA_CONFIG.projectileMinY ||
    p.y > ARENA_CONFIG.projectileMaxY
  );
}

export function trySpawnPlayerProjectile(
  player: PlayerState,
  projectiles: Projectile[],
  nextId: number,
): { spawned: boolean; nextId: number } {
  if (player.fireCooldown > 0) {
    return { spawned: false, nextId };
  }

  if (countActiveProjectiles(projectiles, 'player') >= ARENA_CONFIG.playerMaxActiveProjectiles) {
    return { spawned: false, nextId };
  }

  const dir = getAimDirection(player.yaw, player.pitch);
  const spawnX = player.x + dir.x * ARENA_CONFIG.projectileSpawnForwardOffset;
  const spawnY =
    player.y +
    dir.y * ARENA_CONFIG.projectileSpawnForwardOffset +
    ARENA_CONFIG.projectileSpawnVerticalOffset;
  const spawnZ = player.z + dir.z * ARENA_CONFIG.projectileSpawnForwardOffset;

  const targetX = player.x + dir.x * ARENA_CONFIG.projectileAimConvergenceDistance;
  const targetY = player.y + dir.y * ARENA_CONFIG.projectileAimConvergenceDistance;
  const targetZ = player.z + dir.z * ARENA_CONFIG.projectileAimConvergenceDistance;

  const dx = targetX - spawnX;
  const dy = targetY - spawnY;
  const dz = targetZ - spawnZ;
  const length = Math.hypot(dx, dy, dz);
  const safeLength = length > 0 ? length : 1;
  const speed = ARENA_CONFIG.playerProjectileSpeed;

  projectiles.push({
    id: nextId,
    owner: 'player',
    x: spawnX,
    y: spawnY,
    z: spawnZ,
    vx: (dx / safeLength) * speed,
    vy: (dy / safeLength) * speed,
    vz: (dz / safeLength) * speed,
    radius: ARENA_CONFIG.projectileRadius,
    active: true,
  });

  player.fireCooldown = ARENA_CONFIG.playerFireCooldownSeconds;
  return { spawned: true, nextId: nextId + 1 };
}

export function updateProjectiles(projectiles: Projectile[], rawDeltaSeconds: number): void {
  const dt = clampDeltaTime(rawDeltaSeconds);
  if (dt === 0) {
    return;
  }

  let writeIdx = 0;
  for (let i = 0; i < projectiles.length; i++) {
    const p = projectiles[i];
    if (!p.active) {
      continue;
    }

    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;

    if (isProjectileOutOfBounds(p)) {
      p.active = false;
      continue;
    }

    projectiles[writeIdx] = p;
    writeIdx += 1;
  }

  projectiles.length = writeIdx;
}
