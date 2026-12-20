import { type FirstPersonCameraState, createInitialCameraState } from './camera';
import { ARENA_CONFIG } from './config';
import { type RngFn, type Star, createStarfield, updateStarfield } from './starfield';
import { clampDeltaTime } from './time';

export interface SceneState {
  stars: Star[];
  camera: FirstPersonCameraState;
  elapsedTime: number;
  gridScrollOffset: number;
}

export function createSceneState(rng: RngFn = Math.random): SceneState {
  return {
    stars: createStarfield(ARENA_CONFIG.starCount, rng),
    camera: createInitialCameraState(),
    elapsedTime: 0,
    gridScrollOffset: 0,
  };
}

export function stepSceneState(
  state: SceneState,
  rawDeltaSeconds: number,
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

  return dt;
}
