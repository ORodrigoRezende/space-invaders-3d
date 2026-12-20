import { ARENA_CONFIG } from './config';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface PlayerInput {
  moveLeft: boolean;
  moveRight: boolean;
  aimNormX: number;
  aimNormY: number;
  fireRequested: boolean;
}

export const DEFAULT_PLAYER_INPUT: Readonly<PlayerInput> = {
  moveLeft: false,
  moveRight: false,
  aimNormX: 0,
  aimNormY: 0,
  fireRequested: false,
};

export interface PlayerState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  fireCooldown: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function sanitizeNormalizedAxis(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return clamp(value, -1, 1);
}

const PLAYER_BOUNDS_X = {
  min: ARENA_CONFIG.minX + ARENA_CONFIG.playerMarginX,
  max: ARENA_CONFIG.maxX - ARENA_CONFIG.playerMarginX,
} as const;

export function getPlayerBoundsX(): { readonly min: number; readonly max: number } {
  return PLAYER_BOUNDS_X;
}

export function createInitialPlayerState(): PlayerState {
  return {
    x: 0,
    y: ARENA_CONFIG.cameraEyeHeight,
    z: ARENA_CONFIG.playerZ,
    yaw: 0,
    pitch: 0,
    fireCooldown: 0,
  };
}

export function getAimDirectionInto(yaw: number, pitch: number, out: Vec3): Vec3 {
  const cosPitch = Math.cos(pitch);
  const sinYaw = Math.sin(yaw);
  const cosYaw = Math.cos(yaw);
  out.x = sinYaw === 0 ? 0 : -sinYaw * cosPitch;
  out.y = Math.sin(pitch);
  out.z = cosYaw === 0 ? 0 : -cosYaw * cosPitch;
  return out;
}

export function getAimDirection(yaw: number, pitch: number): Vec3 {
  return getAimDirectionInto(yaw, pitch, { x: 0, y: 0, z: 0 });
}

export function updatePlayerState(
  player: PlayerState,
  input: Readonly<PlayerInput>,
  dt: number,
): void {
  if (!Number.isFinite(dt) || dt <= 0) {
    return;
  }

  const moveAxis = (input.moveRight ? 1 : 0) - (input.moveLeft ? 1 : 0);
  player.x = clamp(
    player.x + moveAxis * ARENA_CONFIG.playerMoveSpeed * dt,
    PLAYER_BOUNDS_X.min,
    PLAYER_BOUNDS_X.max,
  );

  const normX = sanitizeNormalizedAxis(input.aimNormX);
  const normY = sanitizeNormalizedAxis(input.aimNormY);
  player.yaw = normX === 0 ? 0 : -normX * ARENA_CONFIG.maxAimYawRad;
  player.pitch = normY === 0 ? 0 : -normY * ARENA_CONFIG.maxAimPitchRad;

  player.fireCooldown = Math.max(0, player.fireCooldown - dt);
}
