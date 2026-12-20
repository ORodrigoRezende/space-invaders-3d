import { describe, expect, it } from 'vitest';
import type { Barrier } from '../src/core/barriers';
import { ARENA_CONFIG } from '../src/core/config';
import { createInvaderFormation, updateInvaderFiring } from '../src/core/invaders';
import { createInitialPlayerState } from '../src/core/player';
import type { Projectile } from '../src/core/projectiles';
import {
  MAX_TRACKED_THREATS,
  createThreatAssessment,
  evaluateIncomingThreatsInto,
  isProjectileBlockedByBarrier,
  isProjectileThreatening,
} from '../src/core/threatDetection';

function makeEnemyBolt(overrides: Partial<Projectile> = {}): Projectile {
  return {
    id: 101,
    owner: 'enemy',
    x: 0,
    y: ARENA_CONFIG.cameraEyeHeight,
    z: -10,
    vx: 0,
    vy: 0,
    vz: 20,
    radius: ARENA_CONFIG.enemyProjectileRadius,
    active: true,
    ...overrides,
  };
}

function makeBarrier(overrides: Partial<Barrier> = {}): Barrier {
  return {
    id: 1,
    x: 0,
    y: ARENA_CONFIG.cameraEyeHeight,
    z: 2.5,
    hp: 5,
    maxHp: 5,
    halfWidth: 1.05,
    halfHeight: 0.75,
    halfDepth: 0.65,
    ...overrides,
  };
}

describe('threatDetection', () => {
  it('detects direct incoming enemy bolt with exact tti and urgency', () => {
    const player = createInitialPlayerState();
    const out = createThreatAssessment();
    const bolt = makeEnemyBolt({ id: 7, x: player.x + 0.1, z: -8, vz: 20 });

    evaluateIncomingThreatsInto([bolt], [], player, out);

    expect(out.hasDirectThreat).toBe(true);
    expect(out.threatCount).toBe(1);
    expect(out.nearestTti).toBeCloseTo((player.z - -8) / 20, 6);
    expect(out.maxUrgency).toBeGreaterThan(0);
    expect(out.maxUrgency).toBeLessThanOrEqual(1);
    expect(out.primarySide).toBe('center');
    expect(isProjectileThreatening(out, 7)).toBe(true);
    expect(isProjectileThreatening(out, 999)).toBe(false);
  });

  it('ignores off-axis enemy shots and player projectiles', () => {
    const player = createInitialPlayerState();
    const out = createThreatAssessment();
    const farBolt = makeEnemyBolt({ id: 1, x: player.x + 5.0 });
    const playerBolt = makeEnemyBolt({ id: 2, owner: 'player', x: player.x, vz: -72 });

    evaluateIncomingThreatsInto([farBolt, playerBolt], [], player, out);

    expect(out.hasDirectThreat).toBe(false);
    expect(out.threatCount).toBe(0);
    expect(out.primarySide).toBe('none');
    expect(out.recommendedDodge).toBe('none');
    expect(out.nearestTti).toBe(Infinity);
  });

  it('suppresses false alarms when a living barrier blocks the bolt, then alerts once destroyed', () => {
    const player = createInitialPlayerState();
    const out = createThreatAssessment();
    const bolt = makeEnemyBolt({ id: 42, x: 0, z: -8, vz: 20 });
    const barrier = makeBarrier({ x: 0, y: player.y, z: 2.5, hp: 2 });

    expect(isProjectileBlockedByBarrier(bolt, [barrier], player.z)).toBe(true);
    evaluateIncomingThreatsInto([bolt], [barrier], player, out);
    expect(out.hasDirectThreat).toBe(false);
    expect(out.threatCount).toBe(0);

    barrier.hp = 0;
    expect(isProjectileBlockedByBarrier(bolt, [barrier], player.z)).toBe(false);
    evaluateIncomingThreatsInto([bolt], [barrier], player, out);
    expect(out.hasDirectThreat).toBe(true);
    expect(isProjectileThreatening(out, 42)).toBe(true);
  });

  it('recommends dodging opposite the incoming side and flips when pinned near walls', () => {
    const player = createInitialPlayerState();
    const out = createThreatAssessment();

    // Incoming slightly from the right -> dodge left
    player.x = 0;
    const rightBolt = makeEnemyBolt({ id: 10, x: 0.7, z: -6, vz: 20 });
    evaluateIncomingThreatsInto([rightBolt], [], player, out);
    expect(out.primarySide).toBe('right');
    expect(out.recommendedDodge).toBe('left');

    // Player pinned at left wall -> flips to dodge right
    const minPlayerX = ARENA_CONFIG.minX + ARENA_CONFIG.playerMarginX;
    player.x = minPlayerX + 0.2;
    const leftWallBolt = makeEnemyBolt({ id: 11, x: player.x + 0.5, z: -6, vz: 20 });
    evaluateIncomingThreatsInto([leftWallBolt], [], player, out);
    expect(out.recommendedDodge).toBe('right');

    // Player pinned at right wall -> flips to dodge left
    const maxPlayerX = ARENA_CONFIG.maxX - ARENA_CONFIG.playerMarginX;
    player.x = maxPlayerX - 0.2;
    const rightWallBolt = makeEnemyBolt({ id: 12, x: player.x - 0.5, z: -6, vz: 20 });
    evaluateIncomingThreatsInto([rightWallBolt], [], player, out);
    expect(out.recommendedDodge).toBe('left');
  });

  it('reuses the pre-allocated bolts array and safely ignores invalid kinematics', () => {
    const player = createInitialPlayerState();
    const out = createThreatAssessment();
    const originalBoltsRef = out.bolts;

    const badBolts: Projectile[] = [
      makeEnemyBolt({ id: 1, z: Number.NaN }),
      makeEnemyBolt({ id: 2, vz: 0 }),
      makeEnemyBolt({ id: 3, vz: -10 }),
      makeEnemyBolt({ id: 4, z: player.z + 1 }),
      makeEnemyBolt({ id: 5, z: -50, vz: 10 }), // beyond threatMaxTtiSeconds
    ];
    evaluateIncomingThreatsInto(badBolts, [], player, out);
    expect(out.hasDirectThreat).toBe(false);
    expect(out.bolts).toBe(originalBoltsRef);

    // Fill beyond MAX_TRACKED_THREATS and ensure closest threat is retained.
    const swarm: Projectile[] = [];
    for (let i = 0; i < MAX_TRACKED_THREATS + 3; i++) {
      swarm.push(makeEnemyBolt({ id: 100 + i, z: -12 + i * 1.5, vz: 20 }));
    }
    evaluateIncomingThreatsInto(swarm, [], player, out);
    expect(out.threatCount).toBe(MAX_TRACKED_THREATS);
    expect(out.bolts).toBe(originalBoltsRef);
    expect(isProjectileThreatening(out, 100 + MAX_TRACKED_THREATS + 2)).toBe(true);
  });

  it('emits invader_shot event when outEvents sink is provided to updateInvaderFiring', () => {
    const formation = createInvaderFormation(1.0);
    for (const inv of formation.invaders) {
      inv.fireCooldown = 0;
    }
    const projectiles: Projectile[] = [];
    const emitted: Array<{ type: 'invader_shot'; x: number; y: number; z: number; row: number }> = [];

    updateInvaderFiring(formation, projectiles, 1, 0.5, ARENA_CONFIG.cameraEyeHeight, () => 0, emitted);

    expect(projectiles.length).toBeGreaterThan(0);
    expect(emitted.length).toBe(projectiles.length);
    expect(emitted[0].type).toBe('invader_shot');
    expect(emitted[0].x).toBe(projectiles[0].x);
    expect(emitted[0].z).toBe(projectiles[0].z);

    // Backward-compatible call without outEvents still works identically
    const formationB = createInvaderFormation(1.0);
    for (const inv of formationB.invaders) {
      inv.fireCooldown = 0;
    }
    const projectilesB: Projectile[] = [];
    updateInvaderFiring(formationB, projectilesB, 1, 0.5, ARENA_CONFIG.cameraEyeHeight, () => 0);
    expect(projectilesB.length).toBe(projectiles.length);
  });

  it('keeps maxUrgency invariant to input order and occludes bolts inside front half of barrier', () => {
    const player = createInitialPlayerState();
    const outA = createThreatAssessment();
    const outB = createThreatAssessment();

    // Dead-center bolt slightly further away vs off-center bolt slightly closer
    const centerFar = makeEnemyBolt({ id: 201, x: 0, z: -2.0, vz: 20 });
    const edgeClose = makeEnemyBolt({ id: 202, x: 1.8, z: -1.6, vz: 20 });

    evaluateIncomingThreatsInto([centerFar, edgeClose], [], player, outA);
    evaluateIncomingThreatsInto([edgeClose, centerFar], [], player, outB);

    expect(outA.maxUrgency).toBeCloseTo(outB.maxUrgency, 6);
    expect(outA.nearestTti).toBeCloseTo(outB.nearestTti, 6);

    // Bolt already inside the front half of a living barrier (z between b.z and b.z + halfDepth)
    const barrier = makeBarrier({ x: 0, y: player.y, z: 2.5, hp: 3, halfDepth: 0.65 });
    const insideFrontHalf = makeEnemyBolt({ id: 300, x: 0, z: 2.9, vz: 20 });
    expect(isProjectileBlockedByBarrier(insideFrontHalf, [barrier], player.z)).toBe(true);

    // Non-positive velocity guard & non-finite player guard
    const stalled = makeEnemyBolt({ id: 301, x: 0, z: 0, vz: 0 });
    expect(isProjectileBlockedByBarrier(stalled, [barrier], player.z)).toBe(false);

    const nanPlayer = { ...player, x: Number.NaN };
    evaluateIncomingThreatsInto([centerFar], [], nanPlayer, outA);
    expect(outA.hasDirectThreat).toBe(false);
    expect(outA.threatCount).toBe(0);
  });
});
