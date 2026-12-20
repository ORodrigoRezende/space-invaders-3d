import {
  AUDIO_MIXER_STORAGE_KEY,
  type AudioMixerSettings,
  DEFAULT_AUDIO_MIXER_SETTINGS,
  LEGACY_MUTE_STORAGE_KEY,
  SPATIAL_AUDIO_CONFIG,
  parseAudioMixerJson,
  sanitizeAudioMixerSettings,
} from '../core/audioConfig';

export type SfxName =
  | 'shoot'
  | 'explosion'
  | 'damage'
  | 'barrier_hit'
  | 'game_over';

const AUDIO_PATHS: Record<SfxName | 'music', string> = {
  shoot: '/assets/audio/shoot.wav',
  explosion: '/assets/audio/explosionSound.mp3',
  damage: '/assets/audio/damageSound.mp3',
  barrier_hit: '/assets/audio/impactBarrierSound.mp3',
  game_over: '/assets/audio/GameOverSound.mp3',
  music: '/assets/audio/musica.mp3',
};

const AMBIENCE_DURATION_SEC = 4.0;
const BREACH_ALARM_DURATION_SEC = 0.85;
const THREAT_PING_DURATION_SEC = 0.14;
const THREAT_PING_COOLDOWN_SEC = 0.75;

function setAudioParamValue(param: AudioParam | undefined, value: number, time: number): void {
  if (!param) {
    return;
  }
  param.setValueAtTime(value, time);
}

function createCabinAmbienceBuffer(ctx: AudioContext): AudioBuffer {
  const sampleRate = Math.max(8000, ctx.sampleRate || 44100);
  const length = Math.max(1, Math.round(sampleRate * AMBIENCE_DURATION_SEC));
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);

  const twoPi = Math.PI * 2;
  // Deterministic PRNG state for subtle periodic ventilation air bed.
  let seed = 0x517cc1b7;
  let lpLeft = 0;
  let lpRight = 0;
  const crossfadeSamples = Math.min(Math.floor(length * 0.08), Math.floor(sampleRate * 0.25));

  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    const phase = i / length;

    // Integer-cycle harmonics over 4.0s guarantee seamless loop boundaries.
    const hum55 = Math.sin(twoPi * 55 * t) * 0.34;
    const hum82 = Math.sin(twoPi * 82.5 * t + 0.35) * 0.16;
    const hum110L = Math.sin(twoPi * 110 * t) * 0.14;
    const hum110R = Math.sin(twoPi * 110 * t + 0.42) * 0.14;
    const subWarmth = Math.sin(twoPi * 27.5 * t) * 0.12;

    // Slow reactor breathing modulation (0.25 Hz & 0.5 Hz = 1 and 2 cycles per 4s).
    const breatheL = 0.82 + 0.18 * Math.sin(twoPi * 0.25 * t);
    const breatheR = 0.82 + 0.18 * Math.sin(twoPi * 0.25 * t + 0.6);

    // Subtle filtered ventilation bed (deterministic LCG + 1-pole low-pass).
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const whiteA = (seed / 0xffffffff) * 2 - 1;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const whiteB = (seed / 0xffffffff) * 2 - 1;
    lpLeft = lpLeft * 0.94 + whiteA * 0.06;
    lpRight = lpRight * 0.94 + whiteB * 0.06;

    // Faint orbital comms shimmer (very subtle harmonic swell every 4s).
    const shimmerEnv = 0.5 - 0.5 * Math.cos(twoPi * phase);
    const shimmerL =
      Math.sin(twoPi * 330 * t) * 0.018 * shimmerEnv +
      Math.sin(twoPi * 495 * t + 0.5) * 0.01 * shimmerEnv;
    const shimmerR =
      Math.sin(twoPi * 330 * t + 0.9) * 0.018 * shimmerEnv +
      Math.sin(twoPi * 495 * t + 1.4) * 0.01 * shimmerEnv;

    const coreL = (hum55 + hum82 + hum110L + subWarmth) * breatheL + shimmerL;
    const coreR = (hum55 + hum82 + hum110R + subWarmth) * breatheR + shimmerR;

    left[i] = Math.max(-0.9, Math.min(0.9, coreL + lpLeft * 0.22));
    right[i] = Math.max(-0.9, Math.min(0.9, coreR + lpRight * 0.22));
  }

  // Smooth the short noise seam at loop wrap using raised-cosine crossfade.
  for (let i = 0; i < crossfadeSamples; i++) {
    const alpha = 0.5 - 0.5 * Math.cos((Math.PI * i) / crossfadeSamples);
    const tailIdx = length - crossfadeSamples + i;
    const blendedL = left[tailIdx] * (1 - alpha) + left[i] * alpha;
    const blendedR = right[tailIdx] * (1 - alpha) + right[i] * alpha;
    left[i] = blendedL;
    right[i] = blendedR;
  }

  return buffer;
}

function createBreachAlarmBuffer(ctx: AudioContext): AudioBuffer {
  const sampleRate = Math.max(8000, ctx.sampleRate || 44100);
  const length = Math.max(1, Math.round(sampleRate * BREACH_ALARM_DURATION_SEC));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  const twoPi = Math.PI * 2;
  let phaseA = 0;
  let phaseB = 0;

  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    const norm = t / BREACH_ALARM_DURATION_SEC;

    // Two urgent descending hull-breach warning pulses + low impact thud.
    const pulseLocal = (norm * 2.0) % 1.0;
    const pulseEnv =
      Math.min(1, pulseLocal / 0.06) * Math.exp(-3.1 * pulseLocal) * (1 - 0.25 * norm);

    const freqA = 520 - 260 * pulseLocal - 90 * norm;
    const freqB = 260 - 130 * pulseLocal - 45 * norm;
    phaseA += (twoPi * freqA) / sampleRate;
    phaseB += (twoPi * freqB) / sampleRate;

    const alarmTone =
      (Math.sin(phaseA) * 0.55 + Math.sin(phaseA * 2) * 0.22 + Math.sin(phaseB) * 0.45) *
      pulseEnv;

    const crunchEnv = Math.exp(-9.5 * t);
    const hullThump = Math.sin(twoPi * (78 - 34 * norm) * t) * crunchEnv * 0.45;

    const fadeOut = norm > 0.9 ? (1 - norm) / 0.1 : 1;
    data[i] = Math.max(-0.95, Math.min(0.95, (alarmTone * 0.72 + hullThump) * fadeOut));
  }

  return buffer;
}

function createThreatPingBuffer(ctx: AudioContext): AudioBuffer {
  const sampleRate = Math.max(8000, ctx.sampleRate || 44100);
  const length = Math.max(1, Math.round(sampleRate * THREAT_PING_DURATION_SEC));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  const twoPi = Math.PI * 2;
  let phase = 0;

  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    const norm = t / THREAT_PING_DURATION_SEC;
    const isSecondBeep = norm >= 0.5;
    const localNorm = isSecondBeep ? (norm - 0.5) * 2 : norm * 2;
    const freq = isSecondBeep ? 1480 : 1180;
    phase += (twoPi * freq) / sampleRate;

    const env = Math.min(1, localNorm / 0.12) * Math.exp(-3.6 * localNorm);
    data[i] = Math.max(-0.8, Math.min(0.8, Math.sin(phase) * env * 0.55));
  }

  return buffer;
}

export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private musicSource: AudioBufferSourceNode | null = null;
  private ambienceSource: AudioBufferSourceNode | null = null;
  private ambienceBuffer: AudioBuffer | null = null;
  private breachAlarmBuffer: AudioBuffer | null = null;
  private threatPingBuffer: AudioBuffer | null = null;
  private lastThreatPingTime = -Infinity;
  private readonly buffers = new Map<SfxName | 'music', AudioBuffer>();
  private loadingStarted = false;
  private musicRequested = false;
  private mixerSettings: AudioMixerSettings;
  private disposed = false;

  private gameOverPlayCount = 0;
  private spatialPlayCount = 0;
  private breachAlarmPlayCount = 0;

  constructor() {
    this.mixerSettings = this.loadMixerSettings();
  }

  private loadMixerSettings(): AudioMixerSettings {
    try {
      const rawJson = window.localStorage.getItem(AUDIO_MIXER_STORAGE_KEY);
      const legacyMuted = window.localStorage.getItem(LEGACY_MUTE_STORAGE_KEY);
      const parsed = parseAudioMixerJson(rawJson, legacyMuted);
      if (rawJson === null && legacyMuted !== null) {
        this.saveMixerSettings(parsed);
      }
      return parsed;
    } catch {
      return { ...DEFAULT_AUDIO_MIXER_SETTINGS };
    }
  }

  private saveMixerSettings(settings: AudioMixerSettings): void {
    try {
      window.localStorage.setItem(AUDIO_MIXER_STORAGE_KEY, JSON.stringify(settings));
      window.localStorage.setItem(LEGACY_MUTE_STORAGE_KEY, settings.muted ? '1' : '0');
    } catch {
      // Ignore storage errors.
    }
  }

  private applyGainNodes(): void {
    if (!this.ctx || this.disposed) {
      return;
    }
    const now = this.ctx.currentTime;
    const masterValue = this.mixerSettings.muted ? 0 : this.mixerSettings.masterVolume;
    setAudioParamValue(this.masterGain?.gain, masterValue, now);
    setAudioParamValue(this.sfxGain?.gain, this.mixerSettings.sfxVolume, now);
    setAudioParamValue(this.musicGain?.gain, this.mixerSettings.musicVolume, now);
    setAudioParamValue(
      this.ambienceGain?.gain,
      SPATIAL_AUDIO_CONFIG.ambienceGainScale,
      now,
    );
  }

  private ensureContext(): AudioContext | null {
    if (this.disposed) {
      return null;
    }
    if (this.ctx) {
      return this.ctx;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      return null;
    }

    try {
      const ctx = new AudioCtx();

      const masterGain = ctx.createGain();
      masterGain.gain.value = this.mixerSettings.muted ? 0 : this.mixerSettings.masterVolume;
      masterGain.connect(ctx.destination);

      const sfxGain = ctx.createGain();
      sfxGain.gain.value = this.mixerSettings.sfxVolume;
      sfxGain.connect(masterGain);

      const musicGain = ctx.createGain();
      musicGain.gain.value = this.mixerSettings.musicVolume;
      musicGain.connect(masterGain);

      const ambienceGain = ctx.createGain();
      ambienceGain.gain.value = SPATIAL_AUDIO_CONFIG.ambienceGainScale;
      ambienceGain.connect(masterGain);

      this.ctx = ctx;
      this.masterGain = masterGain;
      this.sfxGain = sfxGain;
      this.musicGain = musicGain;
      this.ambienceGain = ambienceGain;

      this.ambienceBuffer = createCabinAmbienceBuffer(ctx);
      this.breachAlarmBuffer = createBreachAlarmBuffer(ctx);
      this.threatPingBuffer = createThreatPingBuffer(ctx);

      return ctx;
    } catch {
      return null;
    }
  }

  private async preloadAll(ctx: AudioContext): Promise<void> {
    const entries = Object.entries(AUDIO_PATHS) as Array<[SfxName | 'music', string]>;
    await Promise.all(
      entries.map(async ([key, url]) => {
        try {
          const response = await fetch(url);
          if (!response.ok || this.disposed) {
            return;
          }
          const data = await response.arrayBuffer();
          if (this.disposed) {
            return;
          }
          const decoded = await ctx.decodeAudioData(data);
          if (this.disposed) {
            return;
          }
          this.buffers.set(key, decoded);
          if (key === 'music' && this.musicRequested) {
            this.startMusicLoop();
          }
        } catch {
          // Silently ignore audio decode/network failures in headless or restricted contexts.
        }
      }),
    );
  }

  private startMusicLoop(): void {
    if (this.disposed || this.musicSource || !this.ctx || !this.musicGain) {
      return;
    }
    const buffer = this.buffers.get('music');
    if (!buffer) {
      return;
    }

    try {
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(this.musicGain);
      source.start(0);
      this.musicSource = source;
    } catch {
      this.musicSource = null;
    }
  }

  private startAmbienceLoop(): void {
    if (this.disposed || this.ambienceSource || !this.ctx || !this.ambienceGain) {
      return;
    }
    if (!this.ambienceBuffer) {
      try {
        this.ambienceBuffer = createCabinAmbienceBuffer(this.ctx);
      } catch {
        return;
      }
    }

    try {
      const source = this.ctx.createBufferSource();
      source.buffer = this.ambienceBuffer;
      source.loop = true;
      source.connect(this.ambienceGain);
      source.start(0);
      this.ambienceSource = source;
    } catch {
      this.ambienceSource = null;
    }
  }

  public unlock(): void {
    if (this.disposed) {
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // Ignore resume rejection if gesture policy blocks playback.
      });
    }

    this.musicRequested = true;
    this.startAmbienceLoop();

    if (!this.loadingStarted) {
      this.loadingStarted = true;
      void this.preloadAll(ctx);
    } else {
      this.startMusicLoop();
    }
  }

  public updateListener(
    px: number,
    py: number,
    pz: number,
    fx: number,
    fy: number,
    fz: number,
    ux: number,
    uy: number,
    uz: number,
  ): void {
    if (this.disposed || !this.ctx) {
      return;
    }
    if (
      !Number.isFinite(px) ||
      !Number.isFinite(py) ||
      !Number.isFinite(pz) ||
      !Number.isFinite(fx) ||
      !Number.isFinite(fy) ||
      !Number.isFinite(fz) ||
      !Number.isFinite(ux) ||
      !Number.isFinite(uy) ||
      !Number.isFinite(uz)
    ) {
      return;
    }

    if (fx * fx + fy * fy + fz * fz <= 1e-8 || ux * ux + uy * uy + uz * uz <= 1e-8) {
      return;
    }

    const listener = this.ctx.listener;
    if (!listener) {
      return;
    }

    try {
      if (
        listener.positionX &&
        listener.positionY &&
        listener.positionZ &&
        listener.forwardX &&
        listener.forwardY &&
        listener.forwardZ &&
        listener.upX &&
        listener.upY &&
        listener.upZ
      ) {
        listener.positionX.value = px;
        listener.positionY.value = py;
        listener.positionZ.value = pz;
        listener.forwardX.value = fx;
        listener.forwardY.value = fy;
        listener.forwardZ.value = fz;
        listener.upX.value = ux;
        listener.upY.value = uy;
        listener.upZ.value = uz;
      } else {
        const legacyListener = listener as unknown as {
          setPosition?: (x: number, y: number, z: number) => void;
          setOrientation?: (
            fx: number,
            fy: number,
            fz: number,
            ux: number,
            uy: number,
            uz: number,
          ) => void;
        };
        legacyListener.setPosition?.(px, py, pz);
        legacyListener.setOrientation?.(fx, fy, fz, ux, uy, uz);
      }
    } catch {
      // Ignore Web Audio listener errors in headless or restricted contexts.
    }
  }

  public play(name: SfxName): void {
    if (this.disposed || this.mixerSettings.muted || !this.ctx || !this.sfxGain) {
      return;
    }
    if (this.ctx.state !== 'running') {
      return;
    }
    const buffer = this.buffers.get(name);
    if (!buffer) {
      return;
    }

    try {
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      const gain = this.ctx.createGain();
      gain.gain.value = 1;
      source.connect(gain);
      gain.connect(this.sfxGain);
      source.onended = () => {
        source.disconnect();
        gain.disconnect();
      };
      source.start(0);
      if (name === 'game_over') {
        this.gameOverPlayCount += 1;
      }
    } catch {
      // Ignore transient playback failure.
    }
  }

  public playSpatial(name: SfxName, x: number, y: number, z: number): void {
    if (
      this.disposed ||
      this.mixerSettings.muted ||
      !this.ctx ||
      !this.sfxGain ||
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(z)
    ) {
      return;
    }
    if (this.ctx.state !== 'running') {
      return;
    }
    const buffer = this.buffers.get(name);
    if (!buffer) {
      return;
    }

    let source: AudioBufferSourceNode | null = null;
    let gain: GainNode | null = null;
    let panner: PannerNode | null = null;

    try {
      source = this.ctx.createBufferSource();
      source.buffer = buffer;
      gain = this.ctx.createGain();
      gain.gain.value = 1;
      source.connect(gain);

      try {
        panner = this.ctx.createPanner();
        panner.panningModel = SPATIAL_AUDIO_CONFIG.panningModel;
        panner.distanceModel = SPATIAL_AUDIO_CONFIG.distanceModel;
        panner.refDistance = SPATIAL_AUDIO_CONFIG.refDistance;
        panner.maxDistance = SPATIAL_AUDIO_CONFIG.maxDistance;
        panner.rolloffFactor = SPATIAL_AUDIO_CONFIG.rolloffFactor;

        if (panner.positionX && panner.positionY && panner.positionZ) {
          panner.positionX.value = x;
          panner.positionY.value = y;
          panner.positionZ.value = z;
        } else {
          const legacyPanner = panner as unknown as {
            setPosition?: (px: number, py: number, pz: number) => void;
          };
          legacyPanner.setPosition?.(x, y, z);
        }

        gain.connect(panner);
        panner.connect(this.sfxGain);
        this.spatialPlayCount += 1;
      } catch {
        panner = null;
        gain.connect(this.sfxGain);
      }

      const activeSource = source;
      const activeGain = gain;
      const activePanner = panner;
      activeSource.onended = () => {
        activeSource.disconnect();
        activeGain.disconnect();
        activePanner?.disconnect();
      };
      activeSource.start(0);

      if (name === 'game_over') {
        this.gameOverPlayCount += 1;
      }
    } catch {
      source?.disconnect();
      gain?.disconnect();
      panner?.disconnect();
    }
  }

  public playBreachAlarm(): void {
    if (this.disposed || this.mixerSettings.muted || !this.ctx || !this.sfxGain) {
      return;
    }
    if (this.ctx.state !== 'running') {
      return;
    }
    if (!this.breachAlarmBuffer) {
      try {
        this.breachAlarmBuffer = createBreachAlarmBuffer(this.ctx);
      } catch {
        return;
      }
    }

    try {
      const source = this.ctx.createBufferSource();
      source.buffer = this.breachAlarmBuffer;
      const gain = this.ctx.createGain();
      gain.gain.value = SPATIAL_AUDIO_CONFIG.breachAlarmGainScale;
      source.connect(gain);
      gain.connect(this.sfxGain);
      source.onended = () => {
        source.disconnect();
        gain.disconnect();
      };
      source.start(0);
      this.breachAlarmPlayCount += 1;
    } catch {
      // Ignore transient playback failure.
    }
  }

  public playThreatPing(): void {
    if (this.disposed || this.mixerSettings.muted || !this.ctx || !this.sfxGain) {
      return;
    }
    if (this.ctx.state !== 'running') {
      return;
    }
    const now = this.ctx.currentTime;
    if (now - this.lastThreatPingTime < THREAT_PING_COOLDOWN_SEC) {
      return;
    }
    if (!this.threatPingBuffer) {
      try {
        this.threatPingBuffer = createThreatPingBuffer(this.ctx);
      } catch {
        return;
      }
    }

    let source: AudioBufferSourceNode | null = null;
    let gain: GainNode | null = null;

    try {
      source = this.ctx.createBufferSource();
      source.buffer = this.threatPingBuffer;
      gain = this.ctx.createGain();
      gain.gain.value = 0.24;
      source.connect(gain);
      gain.connect(this.sfxGain);
      const activeSource = source;
      const activeGain = gain;
      activeSource.onended = () => {
        activeSource.disconnect();
        activeGain.disconnect();
      };
      activeSource.start(0);
      this.lastThreatPingTime = now;
    } catch {
      source?.disconnect();
      gain?.disconnect();
    }
  }

  public getMixerSettings(): AudioMixerSettings {
    return { ...this.mixerSettings };
  }

  public setMixerSettings(partial: Partial<AudioMixerSettings>): AudioMixerSettings {
    this.mixerSettings = sanitizeAudioMixerSettings(partial, this.mixerSettings);
    this.saveMixerSettings(this.mixerSettings);
    this.applyGainNodes();
    return this.getMixerSettings();
  }

  public isMuted(): boolean {
    return this.mixerSettings.muted;
  }

  public setMuted(muted: boolean): void {
    this.setMixerSettings({ muted });
  }

  public toggleMute(): boolean {
    return this.setMixerSettings({ muted: !this.mixerSettings.muted }).muted;
  }

  public getGameOverPlayCount(): number {
    return this.gameOverPlayCount;
  }

  public getSpatialPlayCount(): number {
    return this.spatialPlayCount;
  }

  public getBreachAlarmPlayCount(): number {
    return this.breachAlarmPlayCount;
  }

  public isAmbiencePlaying(): boolean {
    return !this.disposed && this.ambienceSource !== null && this.ctx?.state === 'running';
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.musicRequested = false;

    if (this.musicSource) {
      try {
        this.musicSource.stop();
        this.musicSource.disconnect();
      } catch {
        // Ignore already stopped source.
      }
      this.musicSource = null;
    }

    if (this.ambienceSource) {
      try {
        this.ambienceSource.stop();
        this.ambienceSource.disconnect();
      } catch {
        // Ignore already stopped source.
      }
      this.ambienceSource = null;
    }

    try {
      this.sfxGain?.disconnect();
      this.musicGain?.disconnect();
      this.ambienceGain?.disconnect();
      this.masterGain?.disconnect();
    } catch {
      // Ignore disconnect errors.
    }

    this.buffers.clear();
    this.ambienceBuffer = null;
    this.breachAlarmBuffer = null;
    this.threatPingBuffer = null;
    this.lastThreatPingTime = -Infinity;
    this.sfxGain = null;
    this.musicGain = null;
    this.ambienceGain = null;
    this.masterGain = null;

    if (this.ctx) {
      void this.ctx.close().catch(() => {
        // Ignore close errors.
      });
      this.ctx = null;
    }
  }
}
