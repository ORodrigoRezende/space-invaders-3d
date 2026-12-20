export interface AudioMixerSettings {
  muted: boolean;
  masterVolume: number;
  sfxVolume: number;
  musicVolume: number;
}

export type AudioChannel = 'master' | 'sfx' | 'music' | 'ambience';

export const AUDIO_MIXER_STORAGE_KEY = 'space_invaders_3d_audio_v1';
export const LEGACY_MUTE_STORAGE_KEY = 'space_invaders_3d_muted_v1';

export const DEFAULT_AUDIO_MIXER_SETTINGS: Readonly<AudioMixerSettings> = {
  muted: false,
  masterVolume: 1,
  sfxVolume: 0.65,
  musicVolume: 0.32,
};

export const SPATIAL_AUDIO_CONFIG = {
  panningModel: 'HRTF',
  distanceModel: 'inverse',
  refDistance: 6,
  maxDistance: 90,
  rolloffFactor: 1.15,
  ambienceGainScale: 0.16,
  breachAlarmGainScale: 0.85,
} as const;

export function clampUnitVolume(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  if (value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

export function sanitizeAudioMixerSettings(
  partial?: Partial<AudioMixerSettings> | null,
  base: Readonly<AudioMixerSettings> = DEFAULT_AUDIO_MIXER_SETTINGS,
): AudioMixerSettings {
  const safeBase: AudioMixerSettings = {
    muted: typeof base.muted === 'boolean' ? base.muted : DEFAULT_AUDIO_MIXER_SETTINGS.muted,
    masterVolume: clampUnitVolume(base.masterVolume, DEFAULT_AUDIO_MIXER_SETTINGS.masterVolume),
    sfxVolume: clampUnitVolume(base.sfxVolume, DEFAULT_AUDIO_MIXER_SETTINGS.sfxVolume),
    musicVolume: clampUnitVolume(base.musicVolume, DEFAULT_AUDIO_MIXER_SETTINGS.musicVolume),
  };

  if (!partial || typeof partial !== 'object') {
    return safeBase;
  }

  return {
    muted: typeof partial.muted === 'boolean' ? partial.muted : safeBase.muted,
    masterVolume: clampUnitVolume(partial.masterVolume, safeBase.masterVolume),
    sfxVolume: clampUnitVolume(partial.sfxVolume, safeBase.sfxVolume),
    musicVolume: clampUnitVolume(partial.musicVolume, safeBase.musicVolume),
  };
}

export function parseAudioMixerJson(
  rawJson: string | null,
  legacyMutedFlag?: string | null,
): AudioMixerSettings {
  const legacyMuted = legacyMutedFlag === '1';

  if (typeof rawJson === 'string' && rawJson.trim().length > 0) {
    try {
      const parsed: unknown = JSON.parse(rawJson);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return sanitizeAudioMixerSettings(parsed as Partial<AudioMixerSettings>);
      }
    } catch {
      // Fall through to defaults / legacy migration when JSON is malformed.
    }
  }

  return {
    ...DEFAULT_AUDIO_MIXER_SETTINGS,
    muted: legacyMuted,
  };
}

export function computeEffectiveGain(
  settings: Readonly<AudioMixerSettings>,
  channel: AudioChannel,
): number {
  const safe = sanitizeAudioMixerSettings(settings);
  if (safe.muted) {
    return 0;
  }

  switch (channel) {
    case 'master':
      return safe.masterVolume;
    case 'sfx':
      return safe.masterVolume * safe.sfxVolume;
    case 'music':
      return safe.masterVolume * safe.musicVolume;
    case 'ambience':
      return safe.masterVolume * SPATIAL_AUDIO_CONFIG.ambienceGainScale;
  }
}
