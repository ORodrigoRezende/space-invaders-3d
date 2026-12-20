import './style.css';
import { type GamePhase, createSceneState, resetMatch, stepSceneState } from './core/sceneState';
import { ArenaScene } from './render/ArenaScene';
import { GameLoop } from './render/GameLoop';
import { HudOverlay } from './render/HudOverlay';
import { InputController } from './render/InputController';
import { ScoreStorage } from './render/ScoreStorage';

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
  readonly wave: number;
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

const state = createSceneState(Math.random, 'home');
const arenaScene = new ArenaScene(container, state);
const inputController = new InputController(arenaScene.getDomElement());
const scoreStorage = new ScoreStorage();
let scoreSavedForRun = false;
let previousPhase: GamePhase = state.phase;

const hudOverlay = new HudOverlay(container, {
  onStartMatch(playerName) {
    resetMatch(state, playerName);
    scoreSavedForRun = false;
    previousPhase = state.phase;
    inputController.setEnabled(true);
    arenaScene.sync(state);
    hudOverlay.sync(state);
  },
  onRestartMatch() {
    resetMatch(state, state.playerName);
    scoreSavedForRun = false;
    previousPhase = state.phase;
    inputController.setEnabled(true);
    arenaScene.sync(state);
    hudOverlay.sync(state);
  },
  onReturnHome() {
    state.phase = 'home';
    state.waveBannerTimer = 0;
    state.damageFlashTimer = 0;
    previousPhase = state.phase;
    inputController.setEnabled(false);
    hudOverlay.renderScores(scoreStorage.loadScores());
    hudOverlay.sync(state);
  },
});

inputController.setEnabled(false);
hudOverlay.renderScores(scoreStorage.loadScores());
hudOverlay.sync(state);

const loop = new GameLoop({
  onUpdate(rawDeltaSeconds) {
    stepSceneState(state, rawDeltaSeconds, inputController.sampleInput());

    if (state.phase !== previousPhase) {
      inputController.setEnabled(state.phase === 'playing');
      if (state.phase === 'gameover' && !scoreSavedForRun) {
        scoreSavedForRun = true;
        hudOverlay.renderScores(
          scoreStorage.saveScore(state.playerName, state.score, state.wave),
        );
      }
      previousPhase = state.phase;
    }

    arenaScene.sync(state);
    hudOverlay.sync(state);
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
      wave: state.wave,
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
  hudOverlay.dispose();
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
