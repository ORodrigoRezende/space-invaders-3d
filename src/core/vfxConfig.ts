export const VFX_POOL_LIMITS = {
  flash: 24,
  sparks: 256,
  smoke: 128,
  debris: 160,
  projectileTrails: 160,
  engineTrails: 160,
  pointLights: 4,
} as const;

export const VFX_DENSITY_BOUNDS = {
  min: 0,
  max: 2,
  defaultMultiplier: 1,
} as const;

export const VFX_TIMING_CONFIG = {
  flashMinDuration: 0.12,
  flashMaxDuration: 0.18,
  sparkMinDuration: 0.24,
  sparkMaxDuration: 0.52,
  smokeMinDuration: 0.55,
  smokeMaxDuration: 0.9,
  debrisMinDuration: 0.55,
  debrisMaxDuration: 1.05,
  projectileTrailDuration: 0.16,
  engineTrailDuration: 0.2,
  projectileTrailInterval: 1 / 60,
  engineTrailInterval: 1 / 24,
  maxTrailStepsPerFrame: 3,
  impactLightDuration: 0.18,
  impactLightDistance: 14,
  impactLightDecay: 2,
  debrisFloorY: 0.05,
} as const;

export interface TrailAccumulatorStep {
  readonly steps: number;
  readonly nextAccumulator: number;
}

export interface MutableTrailAccumulatorStep {
  steps: number;
  nextAccumulator: number;
}

export function clampDensityMultiplier(multiplier: number): number {
  if (typeof multiplier !== 'number' || !Number.isFinite(multiplier)) {
    return VFX_DENSITY_BOUNDS.defaultMultiplier;
  }
  return Math.max(VFX_DENSITY_BOUNDS.min, Math.min(VFX_DENSITY_BOUNDS.max, multiplier));
}

export function computeScaledCount(
  baseCount: number,
  densityMultiplier: number,
  maxAllowed?: number,
): number {
  if (!Number.isFinite(baseCount) || baseCount <= 0) {
    return 0;
  }
  const safeMultiplier = clampDensityMultiplier(densityMultiplier);
  if (safeMultiplier <= 0) {
    return 0;
  }
  const scaled = Math.max(1, Math.round(baseCount * safeMultiplier));
  if (typeof maxAllowed === 'number' && Number.isFinite(maxAllowed) && maxAllowed >= 0) {
    return Math.min(Math.floor(maxAllowed), scaled);
  }
  return scaled;
}

/**
 * Returns normalized flash intensity in [0, 1] using a snappy quadratic decay.
 */
export function computeFlashDecay(remainingSeconds: number, durationSeconds: number): number {
  if (
    !Number.isFinite(remainingSeconds) ||
    !Number.isFinite(durationSeconds) ||
    remainingSeconds <= 0 ||
    durationSeconds <= 0
  ) {
    return 0;
  }
  const ratio = Math.max(0, Math.min(1, remainingSeconds / durationSeconds));
  return ratio * ratio;
}

/**
 * Returns smooth particle fade factor in [0, 1] using smoothstep so particles
 * fade cleanly to 0 at end-of-life without abrupt popping.
 */
export function computeParticleFade(remainingSeconds: number, durationSeconds: number): number {
  if (
    !Number.isFinite(remainingSeconds) ||
    !Number.isFinite(durationSeconds) ||
    remainingSeconds <= 0 ||
    durationSeconds <= 0
  ) {
    return 0;
  }
  const t = Math.max(0, Math.min(1, remainingSeconds / durationSeconds));
  return t * t * (3 - 2 * t);
}

export function advanceTrailAccumulatorInto(
  out: MutableTrailAccumulatorStep,
  accumulatorSeconds: number,
  dtSeconds: number,
  intervalSeconds: number,
  maxStepsPerFrame: number = VFX_TIMING_CONFIG.maxTrailStepsPerFrame,
): MutableTrailAccumulatorStep {
  const safeAcc =
    Number.isFinite(accumulatorSeconds) && accumulatorSeconds > 0 ? accumulatorSeconds : 0;
  if (
    !Number.isFinite(dtSeconds) ||
    dtSeconds <= 0 ||
    !Number.isFinite(intervalSeconds) ||
    intervalSeconds <= 0
  ) {
    out.steps = 0;
    out.nextAccumulator = safeAcc;
    return out;
  }

  const safeMaxSteps =
    Number.isFinite(maxStepsPerFrame) && maxStepsPerFrame > 0 ? Math.floor(maxStepsPerFrame) : 1;

  const total = safeAcc + dtSeconds;
  const rawSteps = Math.floor(total / intervalSeconds);
  out.steps = Math.min(safeMaxSteps, rawSteps);
  out.nextAccumulator = Math.max(0, total - rawSteps * intervalSeconds);
  return out;
}

/**
 * Advances a deterministic dt accumulator for frame-rate-independent trail emission.
 */
export function advanceTrailAccumulator(
  accumulatorSeconds: number,
  dtSeconds: number,
  intervalSeconds: number,
  maxStepsPerFrame: number = VFX_TIMING_CONFIG.maxTrailStepsPerFrame,
): TrailAccumulatorStep {
  const out: MutableTrailAccumulatorStep = { steps: 0, nextAccumulator: 0 };
  advanceTrailAccumulatorInto(out, accumulatorSeconds, dtSeconds, intervalSeconds, maxStepsPerFrame);
  return { steps: out.steps, nextAccumulator: out.nextAccumulator };
}
