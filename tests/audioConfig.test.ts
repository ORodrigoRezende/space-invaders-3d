import { describe, expect, it } from 'vitest';
import {
  AUDIO_MIXER_STORAGE_KEY,
  DEFAULT_AUDIO_MIXER_SETTINGS,
  LEGACY_MUTE_STORAGE_KEY,
  SPATIAL_AUDIO_CONFIG,
  clampUnitVolume,
  computeEffectiveGain,
  parseAudioMixerJson,
  sanitizeAudioMixerSettings,
} from '../src/core/audioConfig';

describe('audioConfig', () => {
  it('exposes expected storage keys and default mixer settings', () => {
    expect(AUDIO_MIXER_STORAGE_KEY).toBe('space_invaders_3d_audio_v1');
    expect(LEGACY_MUTE_STORAGE_KEY).toBe('space_invaders_3d_muted_v1');
    expect(DEFAULT_AUDIO_MIXER_SETTINGS).toEqual({
      muted: false,
      masterVolume: 1,
      sfxVolume: 0.65,
      musicVolume: 0.32,
    });
    expect(SPATIAL_AUDIO_CONFIG.panningModel).toBe('HRTF');
    expect(SPATIAL_AUDIO_CONFIG.distanceModel).toBe('inverse');
    expect(SPATIAL_AUDIO_CONFIG.refDistance).toBe(6);
    expect(SPATIAL_AUDIO_CONFIG.maxDistance).toBe(90);
    expect(SPATIAL_AUDIO_CONFIG.rolloffFactor).toBe(1.15);
  });

  it('clamps volumes into [0, 1] and falls back on non-finite values', () => {
    expect(clampUnitVolume(-0.4, 0.5)).toBe(0);
    expect(clampUnitVolume(1.8, 0.5)).toBe(1);
    expect(clampUnitVolume(0.42, 0.5)).toBeCloseTo(0.42);
    expect(clampUnitVolume(Number.NaN, 0.5)).toBe(0.5);
    expect(clampUnitVolume(Number.POSITIVE_INFINITY, 0.5)).toBe(0.5);
    expect(clampUnitVolume('0.8', 0.5)).toBe(0.5);
  });

  it('sanitizes partial mixer updates while preserving valid base fields', () => {
    const base = sanitizeAudioMixerSettings({
      muted: true,
      masterVolume: 0.8,
      sfxVolume: 0.5,
      musicVolume: 0.25,
    });

    const updated = sanitizeAudioMixerSettings(
      {
        muted: false,
        sfxVolume: 1.5,
        musicVolume: Number.NaN,
      },
      base,
    );

    expect(updated).toEqual({
      muted: false,
      masterVolume: 0.8,
      sfxVolume: 1,
      musicVolume: 0.25,
    });
  });

  it('parses persisted JSON defensively and migrates legacy mute key when absent', () => {
    expect(parseAudioMixerJson(null, null)).toEqual(DEFAULT_AUDIO_MIXER_SETTINGS);
    expect(parseAudioMixerJson(null, '1')).toEqual({
      ...DEFAULT_AUDIO_MIXER_SETTINGS,
      muted: true,
    });
    expect(parseAudioMixerJson('{malformed', '1')).toEqual({
      ...DEFAULT_AUDIO_MIXER_SETTINGS,
      muted: true,
    });
    expect(parseAudioMixerJson('[1,2,3]', '0')).toEqual(DEFAULT_AUDIO_MIXER_SETTINGS);

    const parsed = parseAudioMixerJson(
      JSON.stringify({
        muted: false,
        masterVolume: 0.75,
        sfxVolume: -0.2,
        musicVolume: 2.5,
      }),
      '1',
    );
    expect(parsed).toEqual({
      muted: false,
      masterVolume: 0.75,
      sfxVolume: 0,
      musicVolume: 1,
    });
  });

  it('computes effective gains per channel and zeroes all channels when muted', () => {
    const active = sanitizeAudioMixerSettings({
      muted: false,
      masterVolume: 0.5,
      sfxVolume: 0.8,
      musicVolume: 0.4,
    });

    expect(computeEffectiveGain(active, 'master')).toBeCloseTo(0.5);
    expect(computeEffectiveGain(active, 'sfx')).toBeCloseTo(0.4);
    expect(computeEffectiveGain(active, 'music')).toBeCloseTo(0.2);
    expect(computeEffectiveGain(active, 'ambience')).toBeCloseTo(
      0.5 * SPATIAL_AUDIO_CONFIG.ambienceGainScale,
    );

    const muted = { ...active, muted: true };
    expect(computeEffectiveGain(muted, 'master')).toBe(0);
    expect(computeEffectiveGain(muted, 'sfx')).toBe(0);
    expect(computeEffectiveGain(muted, 'music')).toBe(0);
    expect(computeEffectiveGain(muted, 'ambience')).toBe(0);
  });
});
