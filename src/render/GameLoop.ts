export interface GameLoopCallbacks {
  onUpdate: (rawDeltaSeconds: number) => void;
  onRender: () => void;
}

const FPS_SAMPLE_INTERVAL_SECONDS = 0.5;

export class GameLoop {
  private readonly callbacks: GameLoopCallbacks;
  private rafId: number | null = null;
  private running = false;
  private lastTimestampMs: number | null = null;
  private accumulatedTime = 0;
  private accumulatedFrames = 0;
  private fps = 0;

  constructor(callbacks: GameLoopCallbacks) {
    this.callbacks = callbacks;
  }

  public start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    this.lastTimestampMs = null;
    this.accumulatedTime = 0;
    this.accumulatedFrames = 0;
    this.rafId = window.requestAnimationFrame(this.tick);
  }

  public stop(): void {
    if (!this.running && this.rafId === null) {
      return;
    }
    this.running = false;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.lastTimestampMs = null;
  }

  public isRunning(): boolean {
    return this.running;
  }

  public getFps(): number {
    return this.fps;
  }

  private readonly tick = (timestampMs: number): void => {
    if (!this.running) {
      return;
    }

    if (this.lastTimestampMs === null) {
      this.lastTimestampMs = timestampMs;
    }

    const rawDeltaSeconds = (timestampMs - this.lastTimestampMs) / 1000;
    this.lastTimestampMs = timestampMs;

    if (rawDeltaSeconds > 0 && Number.isFinite(rawDeltaSeconds)) {
      this.accumulatedTime += rawDeltaSeconds;
      this.accumulatedFrames += 1;

      if (this.accumulatedTime >= FPS_SAMPLE_INTERVAL_SECONDS) {
        this.fps = Math.round(this.accumulatedFrames / this.accumulatedTime);
        this.accumulatedTime = 0;
        this.accumulatedFrames = 0;
      }
    }

    this.callbacks.onUpdate(rawDeltaSeconds);
    this.callbacks.onRender();

    if (this.running) {
      this.rafId = window.requestAnimationFrame(this.tick);
    }
  };
}
