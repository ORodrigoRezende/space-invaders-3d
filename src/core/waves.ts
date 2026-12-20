import { ARENA_CONFIG } from './config';
import { type InvaderFormation, createInvaderFormation } from './invaders';
import type { SceneState } from './sceneState';

export function isWaveCleared(formation: Readonly<InvaderFormation>): boolean {
  for (let i = 0; i < formation.invaders.length; i++) {
    if (formation.invaders[i].alive) {
      return false;
    }
  }
  return formation.invaders.length > 0;
}

export function advanceWave(state: SceneState): void {
  state.wave += 1;
  state.formation = createInvaderFormation(state.formation.level + 0.5);
  state.waveBannerTimer = 2.0;

  // Clear lingering enemy shots on wave transition; barriers retain damage (matching 2D).
  for (let i = 0; i < state.projectiles.length; i++) {
    if (state.projectiles[i].owner === 'enemy') {
      state.projectiles[i].active = false;
    }
  }

  state.events.push({
    type: 'wave_cleared',
    x: 0,
    y: ARENA_CONFIG.cameraEyeHeight,
    z: 0,
  });
}
