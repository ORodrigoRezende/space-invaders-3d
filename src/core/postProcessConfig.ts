export interface PostProcessSettings {
  readonly enabled: boolean;
  readonly bloomEnabled: boolean;
  readonly bloomStrength: number;
  readonly bloomRadius: number;
  readonly bloomThreshold: number;
  readonly vignetteEnabled: boolean;
  readonly vignetteDarkness: number;
  readonly chromaticAberrationEnabled: boolean;
  readonly chromaticAberrationAmount: number;
}

export const POST_PROCESS_BOUNDS = {
  bloomStrength: { min: 0, max: 2.5 },
  bloomRadius: { min: 0, max: 1.5 },
  bloomThreshold: { min: 0.85, max: 2.5 },
  vignetteDarkness: { min: 0, max: 0.85 },
  chromaticAberrationAmount: { min: 0, max: 0.01 },
} as const;

export const DEFAULT_POST_PROCESS_SETTINGS: PostProcessSettings = {
  enabled: true,
  bloomEnabled: true,
  bloomStrength: 0.5,
  bloomRadius: 0.4,
  bloomThreshold: 1.03,
  vignetteEnabled: true,
  vignetteDarkness: 0.28,
  chromaticAberrationEnabled: true,
  chromaticAberrationAmount: 0.0016,
};

function clampFinite(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, value));
}

function resolveBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function clampPostProcessSettings(
  input?: Partial<PostProcessSettings>,
  base: PostProcessSettings = DEFAULT_POST_PROCESS_SETTINGS,
): PostProcessSettings {
  const safeBase: PostProcessSettings = {
    enabled: resolveBoolean(base.enabled, DEFAULT_POST_PROCESS_SETTINGS.enabled),
    bloomEnabled: resolveBoolean(base.bloomEnabled, DEFAULT_POST_PROCESS_SETTINGS.bloomEnabled),
    bloomStrength: clampFinite(
      base.bloomStrength,
      DEFAULT_POST_PROCESS_SETTINGS.bloomStrength,
      POST_PROCESS_BOUNDS.bloomStrength.min,
      POST_PROCESS_BOUNDS.bloomStrength.max,
    ),
    bloomRadius: clampFinite(
      base.bloomRadius,
      DEFAULT_POST_PROCESS_SETTINGS.bloomRadius,
      POST_PROCESS_BOUNDS.bloomRadius.min,
      POST_PROCESS_BOUNDS.bloomRadius.max,
    ),
    bloomThreshold: clampFinite(
      base.bloomThreshold,
      DEFAULT_POST_PROCESS_SETTINGS.bloomThreshold,
      POST_PROCESS_BOUNDS.bloomThreshold.min,
      POST_PROCESS_BOUNDS.bloomThreshold.max,
    ),
    vignetteEnabled: resolveBoolean(
      base.vignetteEnabled,
      DEFAULT_POST_PROCESS_SETTINGS.vignetteEnabled,
    ),
    vignetteDarkness: clampFinite(
      base.vignetteDarkness,
      DEFAULT_POST_PROCESS_SETTINGS.vignetteDarkness,
      POST_PROCESS_BOUNDS.vignetteDarkness.min,
      POST_PROCESS_BOUNDS.vignetteDarkness.max,
    ),
    chromaticAberrationEnabled: resolveBoolean(
      base.chromaticAberrationEnabled,
      DEFAULT_POST_PROCESS_SETTINGS.chromaticAberrationEnabled,
    ),
    chromaticAberrationAmount: clampFinite(
      base.chromaticAberrationAmount,
      DEFAULT_POST_PROCESS_SETTINGS.chromaticAberrationAmount,
      POST_PROCESS_BOUNDS.chromaticAberrationAmount.min,
      POST_PROCESS_BOUNDS.chromaticAberrationAmount.max,
    ),
  };

  if (!input) {
    return safeBase;
  }

  return {
    enabled: resolveBoolean(input.enabled, safeBase.enabled),
    bloomEnabled: resolveBoolean(input.bloomEnabled, safeBase.bloomEnabled),
    bloomStrength: clampFinite(
      input.bloomStrength,
      safeBase.bloomStrength,
      POST_PROCESS_BOUNDS.bloomStrength.min,
      POST_PROCESS_BOUNDS.bloomStrength.max,
    ),
    bloomRadius: clampFinite(
      input.bloomRadius,
      safeBase.bloomRadius,
      POST_PROCESS_BOUNDS.bloomRadius.min,
      POST_PROCESS_BOUNDS.bloomRadius.max,
    ),
    bloomThreshold: clampFinite(
      input.bloomThreshold,
      safeBase.bloomThreshold,
      POST_PROCESS_BOUNDS.bloomThreshold.min,
      POST_PROCESS_BOUNDS.bloomThreshold.max,
    ),
    vignetteEnabled: resolveBoolean(input.vignetteEnabled, safeBase.vignetteEnabled),
    vignetteDarkness: clampFinite(
      input.vignetteDarkness,
      safeBase.vignetteDarkness,
      POST_PROCESS_BOUNDS.vignetteDarkness.min,
      POST_PROCESS_BOUNDS.vignetteDarkness.max,
    ),
    chromaticAberrationEnabled: resolveBoolean(
      input.chromaticAberrationEnabled,
      safeBase.chromaticAberrationEnabled,
    ),
    chromaticAberrationAmount: clampFinite(
      input.chromaticAberrationAmount,
      safeBase.chromaticAberrationAmount,
      POST_PROCESS_BOUNDS.chromaticAberrationAmount.min,
      POST_PROCESS_BOUNDS.chromaticAberrationAmount.max,
    ),
  };
}
