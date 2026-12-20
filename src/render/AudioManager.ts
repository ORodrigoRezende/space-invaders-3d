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

const MUTE_STORAGE_KEY = 'space_invaders_3d_muted_v1';
const MUSIC_VOLUME = 0.32;
const SFX_VOLUME = 0.65;

export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private musicSource: AudioBufferSourceNode | null = null;
  private readonly buffers = new Map<SfxName | 'music', AudioBuffer>();
  private loadingStarted = false;
  private musicRequested = false;
  private muted: boolean;
  private disposed = false;

  constructor() {
    this.muted = this.loadMutedPreference();
  }

  private loadMutedPreference(): boolean {
    try {
      return window.localStorage.getItem(MUTE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }

  private saveMutedPreference(muted: boolean): void {
    try {
      window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
    } catch {
      // Ignore storage errors.
    }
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
      masterGain.gain.value = this.muted ? 0 : 1;
      masterGain.connect(ctx.destination);

      const musicGain = ctx.createGain();
      musicGain.gain.value = MUSIC_VOLUME;
      musicGain.connect(masterGain);

      this.ctx = ctx;
      this.masterGain = masterGain;
      this.musicGain = musicGain;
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
    if (!this.loadingStarted) {
      this.loadingStarted = true;
      void this.preloadAll(ctx);
    } else {
      this.startMusicLoop();
    }
  }

  public play(name: SfxName): void {
    if (this.disposed || this.muted || !this.ctx || !this.masterGain) {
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
      gain.gain.value = SFX_VOLUME;
      source.connect(gain);
      gain.connect(this.masterGain);
      source.onended = () => {
        source.disconnect();
        gain.disconnect();
      };
      source.start(0);
    } catch {
      // Ignore transient playback failure.
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.saveMutedPreference(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(muted ? 0 : 1, this.ctx.currentTime);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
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

    this.buffers.clear();
    this.musicGain = null;
    this.masterGain = null;

    if (this.ctx) {
      void this.ctx.close().catch(() => {
        // Ignore close errors.
      });
      this.ctx = null;
    }
  }
}
