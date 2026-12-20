import { ARENA_CONFIG } from './config';
import { clampDeltaTime } from './time';

export interface CameraFeelState {
  trauma: number;
  bankAngleRad: number;
  time: number;
  recoilAmount: number;
}

export interface CameraFeelOffsets {
  shakeYaw: number;
  shakePitch: number;
  shakeRoll: number;
  shakePosX: number;
  shakePosY: number;
  shakePosZ: number;
  bankAngleRad: number;
  totalRollRad: number;
  recoilZ: number;
  trauma: number;
  shakeIntensity: number;
}

export const CAMERA_FEEL_CONFIG = {
  maxTrauma: 1.0,
  traumaDecayPerSecond: 1.65,
  maxBankAngleRad: (2.8 * Math.PI) / 180,
  bankDampingSpeed: 10.5,
  bankSnapEpsilon: 1e-5,
  maxShakeYawRad: 0.022,
  maxShakePitchRad: 0.018,
  maxShakeRollRad: 0.032,
  maxShakePosX: 0.045,
  maxShakePosY: 0.04,
  maxShakePosZ: 0.035,
  maxRecoilZ: 0.035,
  recoilDecayPerSecond: 5.5,
  breachProximityDistanceMeters: 6.0,
  trauma: {
    playerShot: 0.12,
    invaderDestroyed: 0.24,
    barrierHit: 0.1,
    projectileClash: 0.1,
    playerHit: 0.68,
    shipDevoured: 0.9,
  },
} as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function smoothTrigHash(
  t: number,
  freqA: number,
  freqB: number,
  phaseA: number,
  phaseB: number,
): number {
  return Math.sin(t * freqA + phaseA) * 0.62 + Math.cos(t * freqB + phaseB) * 0.38;
}

export function createCameraFeelState(): CameraFeelState {
  return {
    trauma: 0,
    bankAngleRad: 0,
    time: 0,
    recoilAmount: 0,
  };
}

export function createCameraFeelOffsets(): CameraFeelOffsets {
  return {
    shakeYaw: 0,
    shakePitch: 0,
    shakeRoll: 0,
    shakePosX: 0,
    shakePosY: 0,
    shakePosZ: 0,
    bankAngleRad: 0,
    totalRollRad: 0,
    recoilZ: 0,
    trauma: 0,
    shakeIntensity: 0,
  };
}

export function resetCameraFeelState(state: CameraFeelState): void {
  state.trauma = 0;
  state.bankAngleRad = 0;
  state.time = 0;
  state.recoilAmount = 0;
}

export function addTrauma(state: CameraFeelState, amount: number): void {
  if (!Number.isFinite(amount) || amount <= 0) {
    return;
  }
  const baseTrauma = Number.isFinite(state.trauma) ? state.trauma : 0;
  const baseRecoil = Number.isFinite(state.recoilAmount) ? state.recoilAmount : 0;
  state.trauma = clamp(baseTrauma + amount, 0, CAMERA_FEEL_CONFIG.maxTrauma);
  state.recoilAmount = clamp(baseRecoil + amount * 0.75, 0, 1);
}

export function stepCameraFeel(
  state: CameraFeelState,
  rawDeltaSeconds: number,
  moveAxis = 0,
): void {
  const dt = clampDeltaTime(rawDeltaSeconds);
  if (dt === 0) {
    return;
  }

  state.time = (Number.isFinite(state.time) ? state.time : 0) + dt;
  const safeTrauma = Number.isFinite(state.trauma) ? state.trauma : 0;
  state.trauma = Math.max(0, safeTrauma - CAMERA_FEEL_CONFIG.traumaDecayPerSecond * dt);

  const safeRecoil = Number.isFinite(state.recoilAmount) ? state.recoilAmount : 0;
  state.recoilAmount = Math.max(0, safeRecoil - CAMERA_FEEL_CONFIG.recoilDecayPerSecond * dt);

  const clampedAxis = Number.isFinite(moveAxis) ? clamp(moveAxis, -1, 1) : 0;
  const targetBank =
    clampedAxis === 0 ? 0 : -clampedAxis * CAMERA_FEEL_CONFIG.maxBankAngleRad;
  const currentBank = Number.isFinite(state.bankAngleRad) ? state.bankAngleRad : 0;
  const blend = 1 - Math.exp(-CAMERA_FEEL_CONFIG.bankDampingSpeed * dt);
  const nextBank = currentBank + (targetBank - currentBank) * blend;

  if (clampedAxis === 0 && Math.abs(nextBank) < CAMERA_FEEL_CONFIG.bankSnapEpsilon) {
    state.bankAngleRad = 0;
  } else {
    state.bankAngleRad = clamp(
      nextBank,
      -CAMERA_FEEL_CONFIG.maxBankAngleRad,
      CAMERA_FEEL_CONFIG.maxBankAngleRad,
    );
  }
}

export function computeCameraOffsetsInto(
  state: Readonly<CameraFeelState>,
  out: CameraFeelOffsets,
): CameraFeelOffsets {
  const trauma = Number.isFinite(state.trauma)
    ? clamp(state.trauma, 0, CAMERA_FEEL_CONFIG.maxTrauma)
    : 0;
  const shake = trauma * trauma;
  const t = Number.isFinite(state.time) ? state.time : 0;
  const bank = Number.isFinite(state.bankAngleRad)
    ? clamp(
        state.bankAngleRad,
        -CAMERA_FEEL_CONFIG.maxBankAngleRad,
        CAMERA_FEEL_CONFIG.maxBankAngleRad,
      )
    : 0;
  const safeRecoil = Number.isFinite(state.recoilAmount)
    ? clamp(state.recoilAmount, 0, 1)
    : 0;

  if (shake === 0) {
    out.shakeYaw = 0;
    out.shakePitch = 0;
    out.shakeRoll = 0;
    out.shakePosX = 0;
    out.shakePosY = 0;
    out.shakePosZ = 0;
  } else {
    out.shakeYaw =
      smoothTrigHash(t, 41.3, 67.1, 0.37, 1.91) *
      shake *
      CAMERA_FEEL_CONFIG.maxShakeYawRad;
    out.shakePitch =
      smoothTrigHash(t, 47.9, 73.3, 2.15, 0.63) *
      shake *
      CAMERA_FEEL_CONFIG.maxShakePitchRad;
    out.shakeRoll =
      smoothTrigHash(t, 35.7, 59.9, 1.12, 3.04) *
      shake *
      CAMERA_FEEL_CONFIG.maxShakeRollRad;
    out.shakePosX =
      smoothTrigHash(t, 53.1, 83.7, 0.85, 2.47) *
      shake *
      CAMERA_FEEL_CONFIG.maxShakePosX;
    out.shakePosY =
      smoothTrigHash(t, 58.3, 89.1, 1.74, 0.29) *
      shake *
      CAMERA_FEEL_CONFIG.maxShakePosY;
    out.shakePosZ =
      smoothTrigHash(t, 43.7, 71.9, 2.81, 1.38) *
      shake *
      CAMERA_FEEL_CONFIG.maxShakePosZ;
  }

  out.bankAngleRad = bank === 0 ? 0 : bank;
  out.totalRollRad = out.bankAngleRad + out.shakeRoll;
  out.recoilZ = safeRecoil === 0 ? 0 : safeRecoil * CAMERA_FEEL_CONFIG.maxRecoilZ;
  out.trauma = trauma;
  out.shakeIntensity = shake;
  return out;
}

export function computeCameraOffsets(state: Readonly<CameraFeelState>): CameraFeelOffsets {
  return computeCameraOffsetsInto(state, createCameraFeelOffsets());
}

export function computeWeaponChargeRatio(
  fireCooldown: number,
  maxCooldown: number = ARENA_CONFIG.playerFireCooldownSeconds,
): number {
  if (!Number.isFinite(fireCooldown) || fireCooldown <= 0) {
    return 1;
  }
  if (!Number.isFinite(maxCooldown) || maxCooldown <= 0) {
    return 1;
  }
  return clamp(1 - fireCooldown / maxCooldown, 0, 1);
}

export function computeBreachProximityAlert(
  nearestDistanceToDefenseLine: number,
  thresholdMeters: number = CAMERA_FEEL_CONFIG.breachProximityDistanceMeters,
): number {
  if (!Number.isFinite(nearestDistanceToDefenseLine) || !Number.isFinite(thresholdMeters)) {
    return 0;
  }
  if (thresholdMeters <= 0 || nearestDistanceToDefenseLine > thresholdMeters) {
    return 0;
  }
  return clamp(1 - nearestDistanceToDefenseLine / thresholdMeters, 0, 1);
}
