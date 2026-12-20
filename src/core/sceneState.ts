import { type Barrier, createBarriers } from './barriers';
import { type FirstPersonCameraState, createInitialCameraState } from './camera';
import { type GameEvent, resolveCollisions } from './collisions';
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
import { DEFAULT_PLAYER_NAME, sanitizePlayerName } from './scoreboard';
import { type RngFn, type Star, createStarfield, updateStarfield } from './starfield';
import { clampDeltaTime } from './time';
import { advanceWave, isWaveCleared } from './waves';

export type GamePhase = 'home' | 'playing' | 'devouring' | 'gameover';
export type GameOverReason = 'lives' | 'devoured' | null;

export interface SceneState {
  stars: Star[];
  camera: FirstPersonCameraState;
  player: PlayerState;
  formation: InvaderFormation;
  barriers: Barrier[];
  projectiles: Projectile[];
  nextProjectileId: number;
  elapsedTime: number;
  gridScrollOffset: number;
  score: number;
  lives: number;
  wave: number;
  playerName: string;
  waveBannerTimer: number;
  phase: GamePhase;
  gameOverReason: GameOverReason;
  damageFlashTimer: number;
  devourTimer: number;
  devouringInvaderId: number | null;
  events: GameEvent[];
}

export function createSceneState(
  rng: RngFn = Math.random,
  initialPhase: GamePhase = 'home',
): SceneState {
  return {
    stars: createStarfield(ARENA_CONFIG.starCount, rng),
    camera: createInitialCameraState(),
    player: createInitialPlayerState(),
    formation: createInvaderFormation(ARENA_CONFIG.initialLevel),
    barriers: createBarriers(),
    projectiles: [],
    nextProjectileId: 1,
    elapsedTime: 0,
    gridScrollOffset: 0,
    score: 0,
    lives: ARENA_CONFIG.initialLives,
    wave: 1,
    playerName: DEFAULT_PLAYER_NAME,
    waveBannerTimer: 0,
    phase: initialPhase,
    gameOverReason: null,
    damageFlashTimer: 0,
    devourTimer: 0,
    devouringInvaderId: null,
    events: [],
  };
}

export function resetMatch(state: SceneState, rawPlayerName: string): void {
  state.player = createInitialPlayerState();
  state.camera = createInitialCameraState();
  state.formation = createInvaderFormation(ARENA_CONFIG.initialLevel);
  state.barriers = createBarriers();
  state.projectiles.length = 0;
  state.nextProjectileId = 1;
  state.score = 0;
  state.lives = ARENA_CONFIG.initialLives;
  state.wave = 1;
  state.playerName = sanitizePlayerName(rawPlayerName);
  state.waveBannerTimer = 2.0;
  state.phase = 'playing';
  state.gameOverReason = null;
  state.damageFlashTimer = 0;
  state.devourTimer = 0;
  state.devouringInvaderId = null;
  state.events.length = 0;
}

function stepDevouring(state: SceneState, dt: number): void {
  state.devourTimer = Math.max(0, state.devourTimer - dt);

  if (state.devouringInvaderId !== null) {
    const invaders = state.formation.invaders;
    for (let i = 0; i < invaders.length; i++) {
      const inv = invaders[i];
      if (inv.id === state.devouringInvaderId) {
        const blend = Math.min(1, dt * 6.5);
        inv.x += (state.player.x - inv.x) * blend;
        inv.y += (state.player.y - inv.y) * blend;
        inv.z += (state.player.z - 0.8 - inv.z) * blend;
        break;
      }
    }
  }

  if (state.devourTimer <= 0) {
    state.phase = 'gameover';
    state.gameOverReason = 'devoured';
    state.events.push({
      type: 'game_over',
      x: state.player.x,
      y: state.player.y,
      z: state.player.z,
    });
  }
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

  state.events.length = 0;
  state.elapsedTime += dt;
  updateStarfield(state.stars, dt, rng);
  state.gridScrollOffset =
    (state.gridScrollOffset + ARENA_CONFIG.gridScrollSpeed * dt) %
    ARENA_CONFIG.gridCellSpacing;

  if (state.damageFlashTimer > 0) {
    state.damageFlashTimer = Math.max(0, state.damageFlashTimer - dt);
  }

  if (state.waveBannerTimer > 0) {
    state.waveBannerTimer = Math.max(0, state.waveBannerTimer - dt);
  }

  if (state.phase === 'home' || state.phase === 'gameover') {
    return dt;
  }

  if (state.phase === 'devouring') {
    stepDevouring(state, dt);
    return dt;
  }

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
    state.events,
  );

  if (input.fireRequested) {
    const result = trySpawnPlayerProjectile(
      state.player,
      state.projectiles,
      state.nextProjectileId,
    );
    state.nextProjectileId = result.nextId;
    if (result.spawned) {
      state.events.push({
        type: 'player_shot',
        x: state.player.x,
        y: state.player.y,
        z: state.player.z,
      });
    }
  }

  updateProjectiles(state.projectiles, dt);
  resolveCollisions(state);

  if (state.phase === 'playing' && isWaveCleared(state.formation)) {
    advanceWave(state);
  }

  return dt;
}
