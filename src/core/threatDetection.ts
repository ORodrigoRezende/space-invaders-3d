import type { Barrier } from './barriers';
import { ARENA_CONFIG } from './config';
import type { PlayerState } from './player';
import type { Projectile } from './projectiles';

export const MAX_TRACKED_THREATS = 8;
const SIDE_DEADZONE_X = 0.45;
const WALL_EVASION_MARGIN = 1.8;

export type ThreatSide = 'none' | 'left' | 'center' | 'right';
export type DodgeDirection = 'none' | 'left' | 'right';

export interface ThreateningBolt {
  projectileId: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  predictedX: number;
  predictedY: number;
  timeToImpact: number;
  urgency: number;
  side: Exclude<ThreatSide, 'none'>;
}

export interface ThreatAssessment {
  hasDirectThreat: boolean;
  threatCount: number;
  maxUrgency: number;
  primarySide: ThreatSide;
  recommendedDodge: DodgeDirection;
  nearestTti: number;
  bolts: ThreateningBolt[];
}

function createEmptyBolt(): ThreateningBolt {
  return {
    projectileId: -1,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    predictedX: 0,
    predictedY: 0,
    timeToImpact: Infinity,
    urgency: 0,
    side: 'center',
  };
}

export function createThreatAssessment(): ThreatAssessment {
  const bolts: ThreateningBolt[] = [];
  for (let i = 0; i < MAX_TRACKED_THREATS; i++) {
    bolts.push(createEmptyBolt());
  }
  return {
    hasDirectThreat: false,
    threatCount: 0,
    maxUrgency: 0,
    primarySide: 'none',
    recommendedDodge: 'none',
    nearestTti: Infinity,
    bolts,
  };
}

export function resetThreatAssessment(out: ThreatAssessment): void {
  out.hasDirectThreat = false;
  out.threatCount = 0;
  out.maxUrgency = 0;
  out.primarySide = 'none';
  out.recommendedDodge = 'none';
  out.nearestTti = Infinity;
}

export function isProjectileBlockedByBarrier(
  p: Readonly<Projectile>,
  barriers: readonly Barrier[],
  playerZ: number,
): boolean {
  if (!Number.isFinite(p.vz) || p.vz <= 0.01) {
    return false;
  }

  for (let i = 0; i < barriers.length; i++) {
    const b = barriers[i];
    if (b.hp <= 0) {
      continue;
    }
    if (b.z + b.halfDepth <= p.z || b.z - b.halfDepth >= playerZ) {
      continue;
    }

    const tRaw = (b.z - p.z) / p.vz;
    if (!Number.isFinite(tRaw)) {
      continue;
    }
    // Clamp negative t to 0 so bolts inside the front half of a living barrier stay occluded.
    const t = Math.max(0, tRaw);

    const bx = p.x + p.vx * t;
    const by = p.y + p.vy * t;
    if (
      Math.abs(bx - b.x) <= b.halfWidth + p.radius &&
      Math.abs(by - b.y) <= b.halfHeight + p.radius
    ) {
      return true;
    }
  }

  return false;
}

export function isProjectileThreatening(
  assessment: Readonly<ThreatAssessment>,
  projectileId: number,
): boolean {
  const count = assessment.threatCount;
  for (let i = 0; i < count; i++) {
    if (assessment.bolts[i].projectileId === projectileId) {
      return true;
    }
  }
  return false;
}

export function evaluateIncomingThreatsInto(
  projectiles: readonly Projectile[],
  barriers: readonly Barrier[],
  player: Readonly<PlayerState>,
  out: ThreatAssessment,
): ThreatAssessment {
  resetThreatAssessment(out);

  if (
    !Number.isFinite(player.x) ||
    !Number.isFinite(player.y) ||
    !Number.isFinite(player.z)
  ) {
    return out;
  }

  const minPlayerX = ARENA_CONFIG.minX + ARENA_CONFIG.playerMarginX;
  const maxPlayerX = ARENA_CONFIG.maxX - ARENA_CONFIG.playerMarginX;
  const maxTti = ARENA_CONFIG.threatMaxTtiSeconds;

  let primaryIdx = -1;

  for (let i = 0; i < projectiles.length; i++) {
    const p = projectiles[i];
    if (!p.active || p.owner !== 'enemy') {
      continue;
    }
    if (
      !Number.isFinite(p.x) ||
      !Number.isFinite(p.y) ||
      !Number.isFinite(p.z) ||
      !Number.isFinite(p.vx) ||
      !Number.isFinite(p.vy) ||
      !Number.isFinite(p.vz) ||
      !Number.isFinite(p.radius)
    ) {
      continue;
    }
    if (p.vz <= 0.01 || p.z >= player.z) {
      continue;
    }

    const tti = (player.z - p.z) / p.vz;
    if (!Number.isFinite(tti) || tti <= 0 || tti > maxTti) {
      continue;
    }

    const predictedX = p.x + p.vx * tti;
    const predictedY = p.y + p.vy * tti;
    const dx = predictedX - player.x;
    const dy = predictedY - player.y;
    const dangerRadius =
      ARENA_CONFIG.playerHitRadius + Math.max(0, p.radius) + ARENA_CONFIG.threatHitPadding;

    if (dx * dx + dy * dy > dangerRadius * dangerRadius) {
      continue;
    }

    if (isProjectileBlockedByBarrier(p, barriers, player.z)) {
      continue;
    }

    const baseUrgency = Math.max(0, Math.min(1, 1 - tti / maxTti));
    const proximityBoost = Math.max(0, 1 - Math.hypot(dx, dy) / Math.max(0.001, dangerRadius));
    const urgency = Math.min(1, baseUrgency * 0.8 + proximityBoost * 0.1 + 0.1);
    const side: Exclude<ThreatSide, 'none'> =
      dx < -SIDE_DEADZONE_X ? 'left' : dx > SIDE_DEADZONE_X ? 'right' : 'center';

    let writeIdx = -1;
    if (out.threatCount < MAX_TRACKED_THREATS) {
      writeIdx = out.threatCount;
      out.threatCount += 1;
    } else {
      let worstIdx = 0;
      let worstTti = out.bolts[0].timeToImpact;
      for (let j = 1; j < MAX_TRACKED_THREATS; j++) {
        if (out.bolts[j].timeToImpact > worstTti) {
          worstTti = out.bolts[j].timeToImpact;
          worstIdx = j;
        }
      }
      if (tti < worstTti) {
        writeIdx = worstIdx;
      }
    }

    if (writeIdx === -1) {
      continue;
    }

    const slot = out.bolts[writeIdx];
    slot.projectileId = p.id;
    slot.x = p.x;
    slot.y = p.y;
    slot.z = p.z;
    slot.vx = p.vx;
    slot.vy = p.vy;
    slot.vz = p.vz;
    slot.predictedX = predictedX;
    slot.predictedY = predictedY;
    slot.timeToImpact = tti;
    slot.urgency = urgency;
    slot.side = side;

    if (tti < out.nearestTti) {
      out.nearestTti = tti;
      out.primarySide = side;
      out.hasDirectThreat = true;
      primaryIdx = writeIdx;
    }
    if (urgency > out.maxUrgency) {
      out.maxUrgency = urgency;
    }
  }

  if (primaryIdx !== -1) {
    const primary = out.bolts[primaryIdx];
    const primaryDx = primary.predictedX - player.x;
    const roomLeft = player.x - minPlayerX;
    const roomRight = maxPlayerX - player.x;

    // Dodge opposite to incoming side, flipping if pinned near an arena wall.
    const preferLeft = primaryDx >= 0;
    if (preferLeft) {
      out.recommendedDodge = roomLeft < WALL_EVASION_MARGIN && roomRight >= roomLeft ? 'right' : 'left';
    } else {
      out.recommendedDodge = roomRight < WALL_EVASION_MARGIN && roomLeft >= roomRight ? 'left' : 'right';
    }
  }

  return out;
}
