import { ARENA_CONFIG } from './config';
import { type Projectile, countActiveProjectiles } from './projectiles';
import type { RngFn } from './starfield';

export interface Invader {
  id: number;
  row: number;
  col: number;
  x: number;
  y: number;
  z: number;
  targetOffsetX: number;
  currentOffsetX: number;
  points: number;
  radius: number;
  alive: boolean;
  fireCooldown: number;
}

export interface InvaderFormation {
  invaders: Invader[];
  centerX: number;
  direction: 1 | -1;
  level: number;
}

export function createInvaderFormation(
  level: number = ARENA_CONFIG.initialLevel,
): InvaderFormation {
  const safeLevel = Number.isFinite(level) && level > 0 ? level : ARENA_CONFIG.initialLevel;
  const invaders: Invader[] = [];
  const halfCols = (ARENA_CONFIG.invaderCols - 1) / 2;
  let nextId = 1;

  for (let row = 0; row < ARENA_CONFIG.invaderRows; row++) {
    // Row 3 is frontmost/lowest (10 pts); Row 0 is farthest/highest (40 pts).
    const depthIndex = ARENA_CONFIG.invaderRows - 1 - row;
    const z = ARENA_CONFIG.invaderFrontRowZ - depthIndex * ARENA_CONFIG.invaderRowDepthStep;
    const y = ARENA_CONFIG.invaderFrontRowY + depthIndex * ARENA_CONFIG.invaderRowHeightStep;
    const points = ARENA_CONFIG.invaderPointsByRow[row] ?? 10;

    for (let col = 0; col < ARENA_CONFIG.invaderCols; col++) {
      const offsetX = (col - halfCols) * ARENA_CONFIG.invaderColSpacing;
      invaders.push({
        id: nextId++,
        row,
        col,
        x: offsetX,
        y,
        z,
        targetOffsetX: offsetX,
        currentOffsetX: offsetX,
        points,
        radius: ARENA_CONFIG.invaderRadius,
        alive: true,
        // Stagger initial cooldown slightly so the first salvo is not instantaneous on frame 1.
        fireCooldown: ARENA_CONFIG.invaderFireCooldownSeconds * (0.4 + (row + col) * 0.08),
      });
    }
  }

  return {
    invaders,
    centerX: 0,
    direction: 1,
    level: safeLevel,
  };
}

export function recomputeRowRegroupTargets(formation: InvaderFormation, row?: number): void {
  const startRow = row ?? 0;
  const endRow = row ?? ARENA_CONFIG.invaderRows - 1;

  for (let r = startRow; r <= endRow; r++) {
    let aliveCount = 0;
    for (let i = 0; i < formation.invaders.length; i++) {
      const inv = formation.invaders[i];
      if (inv.alive && inv.row === r) {
        aliveCount += 1;
      }
    }
    if (aliveCount === 0) {
      continue;
    }

    const half = (aliveCount - 1) / 2;
    let slotIdx = 0;
    for (let i = 0; i < formation.invaders.length; i++) {
      const inv = formation.invaders[i];
      if (inv.alive && inv.row === r) {
        inv.targetOffsetX = (slotIdx - half) * ARENA_CONFIG.invaderColSpacing;
        slotIdx += 1;
      }
    }
  }
}

export function killInvader(formation: InvaderFormation, invaderId: number): Invader | null {
  for (let i = 0; i < formation.invaders.length; i++) {
    const inv = formation.invaders[i];
    if (inv.id === invaderId && inv.alive) {
      inv.alive = false;
      recomputeRowRegroupTargets(formation, inv.row);
      return inv;
    }
  }
  return null;
}

export function updateInvaderFormation(formation: InvaderFormation, dt: number): void {
  if (!Number.isFinite(dt) || dt <= 0) {
    return;
  }

  const regroupStep = ARENA_CONFIG.invaderRegroupSpeed * dt;
  const leftEdgeLimit = ARENA_CONFIG.minX + ARENA_CONFIG.invaderWallMargin;
  const rightEdgeLimit = ARENA_CONFIG.maxX - ARENA_CONFIG.invaderWallMargin;

  let hasAlive = false;
  let minOffset = Number.POSITIVE_INFINITY;
  let maxOffset = Number.NEGATIVE_INFINITY;

  for (let i = 0; i < formation.invaders.length; i++) {
    const inv = formation.invaders[i];
    if (!inv.alive) {
      continue;
    }
    hasAlive = true;

    const deltaOffset = inv.targetOffsetX - inv.currentOffsetX;
    if (Math.abs(deltaOffset) <= regroupStep) {
      inv.currentOffsetX = inv.targetOffsetX;
    } else {
      inv.currentOffsetX += Math.sign(deltaOffset) * regroupStep;
    }

    const leftExtent = inv.currentOffsetX - inv.radius;
    const rightExtent = inv.currentOffsetX + inv.radius;
    if (leftExtent < minOffset) minOffset = leftExtent;
    if (rightExtent > maxOffset) maxOffset = rightExtent;

    inv.fireCooldown = Math.max(0, inv.fireCooldown - dt);
  }

  if (!hasAlive) {
    return;
  }

  const lateralSpeed = ARENA_CONFIG.invaderBaseSpeed * formation.level;
  formation.centerX += formation.direction * lateralSpeed * dt;

  let hitWall = false;
  if (formation.direction === 1 && formation.centerX + maxOffset >= rightEdgeLimit) {
    formation.centerX = rightEdgeLimit - maxOffset;
    hitWall = true;
  } else if (formation.direction === -1 && formation.centerX + minOffset <= leftEdgeLimit) {
    formation.centerX = leftEdgeLimit - minOffset;
    hitWall = true;
  }

  if (hitWall) {
    formation.direction = formation.direction === 1 ? -1 : 1;
    for (let i = 0; i < formation.invaders.length; i++) {
      const inv = formation.invaders[i];
      if (inv.alive) {
        inv.z += ARENA_CONFIG.invaderAdvanceStepZ;
      }
    }
  }

  for (let i = 0; i < formation.invaders.length; i++) {
    const inv = formation.invaders[i];
    if (inv.alive) {
      inv.x = formation.centerX + inv.currentOffsetX;
    }
  }
}

export interface InvaderShotSink {
  push(event: {
    type: 'invader_shot';
    x: number;
    y: number;
    z: number;
    row: number;
  }): void;
}

export function updateInvaderFiring(
  formation: InvaderFormation,
  projectiles: Projectile[],
  nextId: number,
  dt: number,
  targetY: number,
  rng: RngFn = Math.random,
  outEvents?: InvaderShotSink,
): number {
  if (!Number.isFinite(dt) || dt <= 0) {
    return nextId;
  }

  let activeEnemyShots = countActiveProjectiles(projectiles, 'enemy');
  if (activeEnemyShots >= ARENA_CONFIG.maxEnemyProjectiles) {
    return nextId;
  }

  const fireChance = Math.min(0.85, ARENA_CONFIG.invaderFireRateBase * formation.level * dt);
  const safeTargetY = Number.isFinite(targetY) ? targetY : ARENA_CONFIG.cameraEyeHeight;
  let currentNextId = nextId;

  for (let i = 0; i < formation.invaders.length; i++) {
    if (activeEnemyShots >= ARENA_CONFIG.maxEnemyProjectiles) {
      break;
    }

    const inv = formation.invaders[i];
    if (!inv.alive || inv.fireCooldown > 0) {
      continue;
    }

    if (rng() < fireChance) {
      const dz = Math.max(1, ARENA_CONFIG.playerZ - inv.z);
      const dy = safeTargetY - inv.y;
      const length = Math.hypot(dy, dz);
      const safeLength = length > 0 ? length : 1;
      const speed = ARENA_CONFIG.enemyProjectileSpeed;
      const spawnZ = inv.z + inv.radius * 0.6;

      projectiles.push({
        id: currentNextId++,
        owner: 'enemy',
        x: inv.x,
        y: inv.y,
        z: spawnZ,
        vx: 0,
        vy: (dy / safeLength) * speed,
        vz: (dz / safeLength) * speed,
        radius: ARENA_CONFIG.enemyProjectileRadius,
        active: true,
      });

      if (outEvents) {
        outEvents.push({
          type: 'invader_shot',
          x: inv.x,
          y: inv.y,
          z: spawnZ,
          row: inv.row,
        });
      }

      inv.fireCooldown = ARENA_CONFIG.invaderFireCooldownSeconds;
      activeEnemyShots += 1;
    }
  }

  return currentNextId;
}
