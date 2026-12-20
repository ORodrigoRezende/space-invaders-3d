import { type FirstPersonCameraState, createInitialCameraState } from './camera';
import { ARENA_CONFIG } from './config';
import {
  type InvaderFormation,
  createInvaderFormation,
  updateInvaderFiring,
  updateInvaderFormation,
} from './invaders';
import {
  DEFAULT_PLAYER_INPUT,
  type PlayerInput,
  type PlayerState,
  createInitialPlayerState,
  updatePlayerState,
} from './player';
import { type Projectile, trySpawnPlayerProjectile, updateProjectiles } from './projectiles';
import { type RngFn, type Star, createStarfield, updateStarfield } from './starfield';
import { clampDeltaTime } from './time';

export interface SceneState {
  stars: Star[];
  camera: FirstPersonCameraState;
  player: PlayerState;
  formation: InvaderFormation;
  projectiles: Projectile[];
  nextProjectileId: number;
  elapsedTime: number;
  gridScrollOffset: number;
}

export function createSceneState(rng: RngFn = Math.random): SceneState {
  return {
    stars: createStarfield(ARENA_CONFIG.starCount, rng),
    camera: createInitialCameraState(),
    player: createInitialPlayerState(),
    formation: createInvaderFormation(ARENA_CONFIG.initialLevel),
    projectiles: [],
    nextProjectileId: 1,
    elapsedTime: 0,
    gridScrollOffset: 0,
  };
}

export function stepSceneState(
  state: SceneState,
  rawDeltaSeconds: number,
  input: Readonly<PlayerInput> = DEFAULT_PLAYER_INPUT,
  rng: RngFn = Math.random,
): number {
  const dt = clampDeltaTime(rawDeltaSeconds);
  if (dt === 0) {
    return 0;
  }

  state.elapsedTime += dt;
  updateStarfield(state.stars, dt, rng);
  state.gridScrollOffset =
    (state.gridScrollOffset + ARENA_CONFIG.gridScrollSpeed * dt) %
    ARENA_CONFIG.gridCellSpacing;

  updatePlayerState(state.player, input, dt);

  state.camera.position.x = state.player.x;
  state.camera.position.y = state.player.y;
  state.camera.position.z = state.player.z;
  state.camera.yaw = state.player.yaw;
  state.camera.pitch = state.player.pitch;

  updateInvaderFormation(state.formation, dt);
  state.nextProjectileId = updateInvaderFiring(
    state.formation,
    state.projectiles,
    state.nextProjectileId,
    dt,
    state.player.y,
    rng,
  );

  if (input.fireRequested) {
    const result = trySpawnPlayerProjectile(
      state.player,
      state.projectiles,
      state.nextProjectileId,
    );
    state.nextProjectileId = result.nextId;
  }

  updateProjectiles(state.projectiles, dt);

  return dt;
}
