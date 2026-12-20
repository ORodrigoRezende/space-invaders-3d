import { ARENA_CONFIG } from './config';
import type { Projectile } from './projectiles';

export interface Barrier {
  id: number;
  x: number;
  y: number;
  z: number;
  hp: number;
  maxHp: number;
  halfWidth: number;
  halfHeight: number;
  halfDepth: number;
}

export function createBarriers(): Barrier[] {
  const barriers: Barrier[] = [];
  const halfCount = (ARENA_CONFIG.barrierCount - 1) / 2;

  for (let i = 0; i < ARENA_CONFIG.barrierCount; i++) {
    barriers.push({
      id: i + 1,
      x: (i - halfCount) * ARENA_CONFIG.barrierSpacingX,
      y: ARENA_CONFIG.barrierY,
      z: ARENA_CONFIG.barrierZ,
      hp: ARENA_CONFIG.barrierMaxHp,
      maxHp: ARENA_CONFIG.barrierMaxHp,
      halfWidth: ARENA_CONFIG.barrierHalfWidth,
      halfHeight: ARENA_CONFIG.barrierHalfHeight,
      halfDepth: ARENA_CONFIG.barrierHalfDepth,
    });
  }

  return barriers;
}

export function projectileHitsBarrier(p: Readonly<Projectile>, b: Readonly<Barrier>): boolean {
  if (b.hp <= 0) {
    return false;
  }

  const closestX = Math.max(b.x - b.halfWidth, Math.min(p.x, b.x + b.halfWidth));
  const closestY = Math.max(b.y - b.halfHeight, Math.min(p.y, b.y + b.halfHeight));
  const closestZ = Math.max(b.z - b.halfDepth, Math.min(p.z, b.z + b.halfDepth));

  const dx = p.x - closestX;
  const dy = p.y - closestY;
  const dz = p.z - closestZ;

  return dx * dx + dy * dy + dz * dz <= p.radius * p.radius;
}

export function damageBarrier(b: Barrier): boolean {
  if (b.hp <= 0) {
    return false;
  }
  b.hp = Math.max(0, b.hp - 1);
  return true;
}
