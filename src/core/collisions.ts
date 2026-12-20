import { damageBarrier, projectileHitsBarrier } from './barriers';
import { ARENA_CONFIG } from './config';
import { type Invader, killInvader } from './invaders';
import type { SceneState } from './sceneState';

export type GameEventType =
  | 'player_shot'
  | 'invader_shot'
  | 'invader_destroyed'
  | 'player_hit'
  | 'projectile_clash'
  | 'barrier_hit'
  | 'ship_devoured'
  | 'game_over'
  | 'wave_cleared';

export interface GameEvent {
  type: GameEventType;
  x: number;
  y: number;
  z: number;
  row?: number;
  points?: number;
}

export function spheresOverlap(
  ax: number,
  ay: number,
  az: number,
  ar: number,
  bx: number,
  by: number,
  bz: number,
  br: number,
): boolean {
  const dx = ax - bx;
  const dy = ay - by;
  const dz = az - bz;
  const sumR = ar + br;
  return dx * dx + dy * dy + dz * dz <= sumR * sumR;
}

function findBreachingInvader(invaders: readonly Invader[]): Invader | null {
  for (let i = 0; i < invaders.length; i++) {
    const inv = invaders[i];
    if (inv.alive && inv.z + inv.radius * 0.5 >= ARENA_CONFIG.defenseLineZ) {
      return inv;
    }
  }
  return null;
}

export function resolveCollisions(state: SceneState): void {
  if (state.phase !== 'playing') {
    return;
  }

  const projectiles = state.projectiles;
  const invaders = state.formation.invaders;
  const events = state.events;

  // 1. Player projectile vs enemy projectile clash (CA-09).
  for (let i = 0; i < projectiles.length; i++) {
    const a = projectiles[i];
    if (!a.active || a.owner !== 'player') {
      continue;
    }
    for (let j = 0; j < projectiles.length; j++) {
      const b = projectiles[j];
      if (!b.active || b.owner !== 'enemy') {
        continue;
      }
      if (
        spheresOverlap(
          a.x,
          a.y,
          a.z,
          a.radius + ARENA_CONFIG.projectileClashPadding,
          b.x,
          b.y,
          b.z,
          b.radius,
        )
      ) {
        a.active = false;
        b.active = false;
        events.push({
          type: 'projectile_clash',
          x: (a.x + b.x) * 0.5,
          y: (a.y + b.y) * 0.5,
          z: (a.z + b.z) * 0.5,
        });
        break;
      }
    }
  }

  // 1b. Both player and enemy projectiles vs active destructible barriers (CA-10).
  const barriers = state.barriers;
  for (let i = 0; i < projectiles.length; i++) {
    const p = projectiles[i];
    if (!p.active) {
      continue;
    }
    for (let bIdx = 0; bIdx < barriers.length; bIdx++) {
      const barrier = barriers[bIdx];
      if (barrier.hp <= 0) {
        continue;
      }
      if (projectileHitsBarrier(p, barrier)) {
        p.active = false;
        damageBarrier(barrier);
        events.push({
          type: 'barrier_hit',
          x: p.x,
          y: p.y,
          z: p.z,
        });
        break;
      }
    }
  }

  // 2. Player projectile vs alive invader (CA-07 + triggers lateral regrouping).
  for (let i = 0; i < projectiles.length; i++) {
    const p = projectiles[i];
    if (!p.active || p.owner !== 'player') {
      continue;
    }
    for (let k = 0; k < invaders.length; k++) {
      const inv = invaders[k];
      if (!inv.alive) {
        continue;
      }
      if (spheresOverlap(p.x, p.y, p.z, p.radius, inv.x, inv.y, inv.z, inv.radius)) {
        p.active = false;
        const killed = killInvader(state.formation, inv.id);
        if (killed) {
          state.score += killed.points;
          events.push({
            type: 'invader_destroyed',
            x: killed.x,
            y: killed.y,
            z: killed.z,
            row: killed.row,
            points: killed.points,
          });
        }
        break;
      }
    }
  }

  // 3. Enemy projectile vs player hitbox (CA-08).
  for (let i = 0; i < projectiles.length; i++) {
    const p = projectiles[i];
    if (!p.active || p.owner !== 'enemy') {
      continue;
    }
    if (
      spheresOverlap(
        p.x,
        p.y,
        p.z,
        p.radius,
        state.player.x,
        state.player.y,
        state.player.z,
        ARENA_CONFIG.playerHitRadius,
      )
    ) {
      p.active = false;
      state.lives = Math.max(0, state.lives - 1);
      state.damageFlashTimer = ARENA_CONFIG.damageFlashDuration;
      events.push({
        type: 'player_hit',
        x: state.player.x,
        y: state.player.y,
        z: state.player.z,
      });

      if (state.lives === 0) {
        state.phase = 'gameover';
        state.gameOverReason = 'lives';
        events.push({
          type: 'game_over',
          x: state.player.x,
          y: state.player.y,
          z: state.player.z,
        });
        return;
      }
    }
  }

  // 4. Invader reaches defense line -> ship is devoured (CA-12).
  const breacher = findBreachingInvader(invaders);
  if (breacher) {
    state.phase = 'devouring';
    state.devouringInvaderId = breacher.id;
    state.devourTimer = ARENA_CONFIG.devourDuration;
    state.lives = 0;
    state.damageFlashTimer = ARENA_CONFIG.damageFlashDuration;
    events.push({
      type: 'ship_devoured',
      x: breacher.x,
      y: breacher.y,
      z: breacher.z,
      row: breacher.row,
    });
  }
}
