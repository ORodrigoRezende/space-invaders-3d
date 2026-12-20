import './style.css';
import { createSceneState, stepSceneState } from './core/sceneState';
import { ArenaScene } from './render/ArenaScene';
import { GameLoop } from './render/GameLoop';
import { InputController } from './render/InputController';

export interface SceneTelemetrySnapshot {
  readonly fps: number;
  readonly elapsedTime: number;
  readonly starCount: number;
  readonly gridScrollOffset: number;
  readonly playerX: number;
  readonly cameraYaw: number;
  readonly cameraPitch: number;
  readonly activeProjectileCount: number;
  readonly score: number;
  readonly lives: number;
  readonly phase: string;
  readonly cameraPosition: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  };
}

declare global {
  interface Window {
    readonly __SPACE_INVADERS_TELEMETRY__?: SceneTelemetrySnapshot;
  }
}

const container = document.getElementById('app');
if (!container) {
  throw new Error('Root container #app not found.');
}

const state = createSceneState();
const arenaScene = new ArenaScene(container, state);
const inputController = new InputController(arenaScene.getDomElement());

const loop = new GameLoop({
  onUpdate(rawDeltaSeconds) {
    stepSceneState(state, rawDeltaSeconds, inputController.sampleInput());
    arenaScene.sync(state);
  },
  onRender() {
    arenaScene.render();
  },
});

const telemetryDescriptor: PropertyDescriptor = {
  configurable: true,
  enumerable: false,
  get(): SceneTelemetrySnapshot {
    let activeProjectileCount = 0;
    for (let i = 0; i < state.projectiles.length; i++) {
      if (state.projectiles[i].active) {
        activeProjectileCount += 1;
      }
    }

    return {
      fps: loop.getFps(),
      elapsedTime: state.elapsedTime,
      starCount: state.stars.length,
      gridScrollOffset: state.gridScrollOffset,
      playerX: state.player.x,
      cameraYaw: state.camera.yaw,
      cameraPitch: state.camera.pitch,
      activeProjectileCount,
      score: state.score,
      lives: state.lives,
      phase: state.phase,
      cameraPosition: {
        x: state.camera.position.x,
        y: state.camera.position.y,
        z: state.camera.position.z,
      },
    };
  },
};

if (import.meta.env.DEV) {
  Object.defineProperty(window, '__SPACE_INVADERS_TELEMETRY__', telemetryDescriptor);
}

let cleanedUp = false;
function cleanup(): void {
  if (cleanedUp) {
    return;
  }
  cleanedUp = true;
  loop.stop();
  inputController.dispose();
  arenaScene.dispose();
  window.removeEventListener('beforeunload', cleanup);
  delete (window as { __SPACE_INVADERS_TELEMETRY__?: SceneTelemetrySnapshot })
    .__SPACE_INVADERS_TELEMETRY__;
}

window.addEventListener('beforeunload', cleanup);
loop.start();

if (import.meta.hot) {
  import.meta.hot.dispose(cleanup);
}
