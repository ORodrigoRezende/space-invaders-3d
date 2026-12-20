import type { PlayerInput } from '../core/player';

function clampNormalized(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(-1, value));
}

export class InputController {
  private readonly targetElement: HTMLElement;
  private moveLeft = false;
  private moveRight = false;
  private aimNormX = 0;
  private aimNormY = 0;
  private fireQueued = false;
  private enabled = true;
  private disposed = false;

  private readonly sampledInput: PlayerInput = {
    moveLeft: false,
    moveRight: false,
    aimNormX: 0,
    aimNormY: 0,
    fireRequested: false,
  };

  constructor(targetElement: HTMLElement) {
    this.targetElement = targetElement;

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('blur', this.handleBlur);
    this.targetElement.addEventListener('pointerdown', this.handlePointerDown);
  }

  private updateAimFromClientCoords(clientX: number, clientY: number): void {
    const rect = this.targetElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }

    const relX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const relY = ((clientY - rect.top) / rect.height) * 2 - 1;
    this.aimNormX = clampNormalized(relX);
    this.aimNormY = clampNormalized(relY);
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (this.disposed || !this.enabled) {
      return;
    }

    switch (event.code) {
      case 'ArrowLeft':
      case 'KeyA':
        if (event.code === 'ArrowLeft') {
          event.preventDefault();
        }
        this.moveLeft = true;
        break;
      case 'ArrowRight':
      case 'KeyD':
        if (event.code === 'ArrowRight') {
          event.preventDefault();
        }
        this.moveRight = true;
        break;
      case 'Space':
        event.preventDefault();
        if (!event.repeat) {
          this.fireQueued = true;
        }
        break;
      default:
        break;
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    if (this.disposed) {
      return;
    }

    switch (event.code) {
      case 'ArrowLeft':
      case 'KeyA':
        this.moveLeft = false;
        break;
      case 'ArrowRight':
      case 'KeyD':
        this.moveRight = false;
        break;
      default:
        break;
    }
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (this.disposed) {
      return;
    }
    this.updateAimFromClientCoords(event.clientX, event.clientY);
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (this.disposed || !this.enabled || event.button !== 0) {
      return;
    }
    this.updateAimFromClientCoords(event.clientX, event.clientY);
    this.fireQueued = true;
  };

  private readonly handleBlur = (): void => {
    this.moveLeft = false;
    this.moveRight = false;
    this.fireQueued = false;
  };

  public setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) {
      return;
    }
    this.enabled = enabled;
    if (!enabled) {
      this.moveLeft = false;
      this.moveRight = false;
      this.fireQueued = false;
    }
  }

  public sampleInput(): Readonly<PlayerInput> {
    if (!this.enabled) {
      this.sampledInput.moveLeft = false;
      this.sampledInput.moveRight = false;
      this.sampledInput.fireRequested = false;
      this.fireQueued = false;
      return this.sampledInput;
    }
    this.sampledInput.moveLeft = this.moveLeft;
    this.sampledInput.moveRight = this.moveRight;
    this.sampledInput.aimNormX = this.aimNormX;
    this.sampledInput.aimNormY = this.aimNormY;
    this.sampledInput.fireRequested = this.fireQueued;
    this.fireQueued = false;
    return this.sampledInput;
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('blur', this.handleBlur);
    this.targetElement.removeEventListener('pointerdown', this.handlePointerDown);

    this.moveLeft = false;
    this.moveRight = false;
    this.fireQueued = false;
  }
}
