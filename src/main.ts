import './style.css';
import type { AudioMixerSettings } from './core/audioConfig';
import { CAMERA_FEEL_CONFIG } from './core/cameraFeel';
import { DEFAULT_POST_PROCESS_SETTINGS } from './core/postProcessConfig';
import {
  DEFAULT_QUALITY_PRESET,
  QUALITY_STORAGE_KEY,
  type QualityPresetId,
  getQualityProfile,
  parseQualityPreset,
} from './core/qualityConfig';
import { type GamePhase, createSceneState, resetMatch, stepSceneState } from './core/sceneState';
import {
  createThreatAssessment,
  evaluateIncomingThreatsInto,
  resetThreatAssessment,
} from './core/threatDetection';
import { ArenaScene } from './render/ArenaScene';
import { AudioManager } from './render/AudioManager';
import { GameLoop } from './render/GameLoop';
import { HudOverlay } from './render/HudOverlay';
import { InputController } from './render/InputController';
import { type LoadedModels, ModelLoader } from './render/ModelLoader';
import { ProceduralTextures } from './render/ProceduralTextures';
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
  readonly activeThreatCount: number;
  readonly threatUrgency: number;
  readonly score: number;
  readonly lives: number;
  readonly wave: number;
  readonly phase: string;
  readonly muted: boolean;
  readonly audioMixer: AudioMixerSettings;
  readonly gameOverPlayCount: number;
  readonly spatialPlayCount: number;
  readonly breachAlarmPlayCount: number;
  readonly ambiencePlaying: boolean;
  readonly postProcessEnabled: boolean;
  readonly qualityPreset: QualityPresetId;
  readonly pixelRatio: number;
  readonly shadowsEnabled: boolean;
  readonly particleDensity: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly cameraTrauma: number;
  readonly cameraBankRoll: number;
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

const INVADER_BURST_COLORS: readonly number[] = [0xa855f7, 0x3b82f6, 0x22d3ee, 0xf472b6];

const appContainer = document.getElementById('app');
if (!appContainer) {
  throw new Error('Root container #app not found.');
}
const container: HTMLElement = appContainer;

const state = createSceneState(Math.random, 'home');
const threatAssessment = createThreatAssessment();
const scoreStorage = new ScoreStorage();
const audioManager = new AudioManager();
const modelLoader = new ModelLoader();

let loadedModels: LoadedModels | null = null;
let proceduralTextures: ProceduralTextures | null = null;
let arenaScene: ArenaScene | null = null;
let inputController: InputController | null = null;
let loop: GameLoop | null = null;
let activeAbortController: AbortController | null = null;

let scoreSavedForRun = false;
let gameOverSoundPlayedForRun = false;
let previousPhase: GamePhase = state.phase;
let cleanedUp = false;

function loadQualityPreset(): QualityPresetId {
  try {
    return parseQualityPreset(window.localStorage.getItem(QUALITY_STORAGE_KEY));
  } catch {
    return DEFAULT_QUALITY_PRESET;
  }
}

function saveQualityPreset(preset: QualityPresetId): void {
  try {
    window.localStorage.setItem(QUALITY_STORAGE_KEY, preset);
  } catch {
    // Ignore storage errors.
  }
}

let currentQualityPreset: QualityPresetId = loadQualityPreset();
let currentQualityProfile = getQualityProfile(currentQualityPreset);

function dispatchEvents(): void {
  if (!arenaScene) {
    return;
  }
  const events = state.events;
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    switch (ev.type) {
      case 'player_shot':
        audioManager.playSpatial('shoot', ev.x, ev.y, ev.z - 0.8);
        arenaScene.triggerTrauma(CAMERA_FEEL_CONFIG.trauma.playerShot);
        break;
      case 'invader_shot':
        arenaScene.spawnBurst(ev.x, ev.y, ev.z, 0xfacc15, 7);
        break;
      case 'invader_destroyed':
        audioManager.playSpatial('explosion', ev.x, ev.y, ev.z);
        arenaScene.triggerTrauma(CAMERA_FEEL_CONFIG.trauma.invaderDestroyed);
        arenaScene.spawnExplosion(
          ev.x,
          ev.y,
          ev.z,
          INVADER_BURST_COLORS[ev.row ?? 3] ?? 0xf472b6,
        );
        break;
      case 'barrier_hit':
        audioManager.playSpatial('barrier_hit', ev.x, ev.y, ev.z);
        arenaScene.triggerTrauma(CAMERA_FEEL_CONFIG.trauma.barrierHit);
        arenaScene.spawnBurst(ev.x, ev.y, ev.z, 0xf97316, 10);
        break;
      case 'projectile_clash':
        audioManager.playSpatial('barrier_hit', ev.x, ev.y, ev.z);
        arenaScene.triggerTrauma(CAMERA_FEEL_CONFIG.trauma.projectileClash);
        arenaScene.spawnBurst(ev.x, ev.y, ev.z, 0x38f8ff, 10);
        break;
      case 'player_hit':
        audioManager.play('damage');
        arenaScene.triggerTrauma(CAMERA_FEEL_CONFIG.trauma.playerHit);
        arenaScene.spawnBurst(ev.x, ev.y, ev.z - 0.85, 0xff3b5c, 14);
        break;
      case 'ship_devoured':
        arenaScene.triggerTrauma(CAMERA_FEEL_CONFIG.trauma.shipDevoured);
        audioManager.playBreachAlarm();
        break;
      case 'game_over':
        if (!gameOverSoundPlayedForRun) {
          gameOverSoundPlayedForRun = true;
          audioManager.play('game_over');
        }
        break;
      case 'wave_cleared':
        break;
      default:
        break;
    }
  }
}

const hudOverlay = new HudOverlay(
  container,
  {
    onStartMatch(playerName) {
      if (!arenaScene || !inputController) {
        return;
      }
      audioManager.unlock();
      resetMatch(state, playerName);
      resetThreatAssessment(threatAssessment);
      scoreSavedForRun = false;
      gameOverSoundPlayedForRun = false;
      previousPhase = state.phase;
      arenaScene.resetEffects();
      inputController.setEnabled(true);
      arenaScene.sync(state, 0, 0, threatAssessment);
      arenaScene.syncAudioListener(audioManager);
      hudOverlay.sync(state, threatAssessment);
    },
    onRestartMatch() {
      if (!arenaScene || !inputController) {
        return;
      }
      audioManager.unlock();
      resetMatch(state, state.playerName);
      resetThreatAssessment(threatAssessment);
      scoreSavedForRun = false;
      gameOverSoundPlayedForRun = false;
      previousPhase = state.phase;
      arenaScene.resetEffects();
      inputController.setEnabled(true);
      arenaScene.sync(state, 0, 0, threatAssessment);
      arenaScene.syncAudioListener(audioManager);
      hudOverlay.sync(state, threatAssessment);
    },
    onReturnHome() {
      state.phase = 'home';
      state.waveBannerTimer = 0;
      state.damageFlashTimer = 0;
      resetThreatAssessment(threatAssessment);
      gameOverSoundPlayedForRun = false;
      previousPhase = state.phase;
      arenaScene?.resetEffects();
      inputController?.setEnabled(false);
      hudOverlay.renderScores(scoreStorage.loadScores());
      hudOverlay.sync(state, threatAssessment);
    },
    onToggleMute() {
      audioManager.unlock();
      return audioManager.toggleMute();
    },
    onChangeAudioMixer(partial) {
      audioManager.unlock();
      return audioManager.setMixerSettings(partial);
    },
    onTogglePostProcess() {
      if (!arenaScene) {
        return currentQualityProfile.postProcessingEnabled;
      }
      const nextEnabled = !arenaScene.getPostProcessSettings().enabled;
      return arenaScene.setPostProcessSettings({ enabled: nextEnabled }).enabled;
    },
    onChangeQualityPreset(preset) {
      const validPreset = parseQualityPreset(preset);
      currentQualityPreset = validPreset;
      currentQualityProfile = getQualityProfile(validPreset);
      saveQualityPreset(validPreset);
      arenaScene?.applyQualityPreset(currentQualityProfile);
      return {
        preset: validPreset,
        postProcessEnabled:
          arenaScene?.getPostProcessSettings().enabled ??
          currentQualityProfile.postProcessingEnabled,
      };
    },
  },
  audioManager.getMixerSettings(),
  currentQualityProfile.postProcessingEnabled,
  currentQualityPreset,
);

hudOverlay.renderScores(scoreStorage.loadScores());
hudOverlay.sync(state);
hudOverlay.setLoadingProgress(0, 'Inicializando ativos 3D...');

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

    const activeProfile = arenaScene?.getQualityProfile() ?? currentQualityProfile;
    const renderMetrics = arenaScene?.getRenderMetrics() ?? {
      drawCalls: 0,
      triangles: 0,
      geometries: 0,
      textures: 0,
    };

    return {
      fps: loop?.getFps() ?? 0,
      elapsedTime: state.elapsedTime,
      starCount: state.stars.length,
      gridScrollOffset: state.gridScrollOffset,
      playerX: state.player.x,
      cameraYaw: state.camera.yaw,
      cameraPitch: state.camera.pitch,
      activeProjectileCount,
      activeThreatCount: threatAssessment.threatCount,
      threatUrgency: threatAssessment.maxUrgency,
      score: state.score,
      lives: state.lives,
      wave: state.wave,
      phase: state.phase,
      muted: audioManager.isMuted(),
      audioMixer: audioManager.getMixerSettings(),
      gameOverPlayCount: audioManager.getGameOverPlayCount(),
      spatialPlayCount: audioManager.getSpatialPlayCount(),
      breachAlarmPlayCount: audioManager.getBreachAlarmPlayCount(),
      ambiencePlaying: audioManager.isAmbiencePlaying(),
      postProcessEnabled:
        arenaScene?.getPostProcessSettings().enabled ?? DEFAULT_POST_PROCESS_SETTINGS.enabled,
      qualityPreset: currentQualityPreset,
      pixelRatio:
        arenaScene?.getPixelRatio() ??
        Math.min(window.devicePixelRatio || 1, activeProfile.maxPixelRatio),
      shadowsEnabled: activeProfile.shadowsEnabled,
      particleDensity: activeProfile.particleDensity,
      drawCalls: renderMetrics.drawCalls,
      triangles: renderMetrics.triangles,
      cameraTrauma: arenaScene?.getCameraTrauma() ?? 0,
      cameraBankRoll: arenaScene?.getCameraBankRoll() ?? 0,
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

async function startAssetLoading(): Promise<void> {
  if (cleanedUp) {
    return;
  }
  activeAbortController?.abort();
  const controller = new AbortController();
  activeAbortController = controller;

  hudOverlay.setLoadingProgress(0, 'Carregando modelos táticos 3D...');

  try {
    const models = await modelLoader.loadAll((progress, label) => {
      if (!cleanedUp && !controller.signal.aborted) {
        hudOverlay.setLoadingProgress(progress, label);
      }
    }, controller.signal);

    if (cleanedUp || controller.signal.aborted) {
      models.dispose();
      return;
    }

    loadedModels = models;
    proceduralTextures = new ProceduralTextures();
    arenaScene = new ArenaScene(
      container,
      state,
      loadedModels,
      proceduralTextures,
      currentQualityProfile,
    );
    hudOverlay.setQualityPreset(currentQualityPreset);
    hudOverlay.setPostProcessEnabled(arenaScene.getPostProcessSettings().enabled);
    inputController = new InputController(arenaScene.getDomElement());
    inputController.setEnabled(false);

    const activeScene = arenaScene;
    const activeInput = inputController;

    loop = new GameLoop({
      onUpdate(rawDeltaSeconds) {
        const sampledInput = activeInput.sampleInput();
        const dt = stepSceneState(state, rawDeltaSeconds, sampledInput);
        dispatchEvents();

        if (state.phase !== previousPhase) {
          activeInput.setEnabled(state.phase === 'playing');
          if (state.phase === 'gameover' && !scoreSavedForRun) {
            scoreSavedForRun = true;
            hudOverlay.renderScores(
              scoreStorage.saveScore(state.playerName, state.score, state.wave),
            );
          }
          previousPhase = state.phase;
        }

        if (state.phase === 'playing') {
          evaluateIncomingThreatsInto(
            state.projectiles,
            state.barriers,
            state.player,
            threatAssessment,
          );
          if (threatAssessment.hasDirectThreat && threatAssessment.maxUrgency >= 0.25) {
            audioManager.playThreatPing();
          }
        } else {
          resetThreatAssessment(threatAssessment);
        }

        const moveAxis =
          state.phase === 'playing'
            ? (sampledInput.moveRight ? 1 : 0) - (sampledInput.moveLeft ? 1 : 0)
            : 0;
        activeScene.sync(state, dt, moveAxis, threatAssessment);
        activeScene.syncAudioListener(audioManager);
        hudOverlay.sync(state, threatAssessment);
      },
      onRender() {
        activeScene.render();
      },
    });

    hudOverlay.setLoadingComplete();
    loop.start();
  } catch (error) {
    if (cleanedUp || controller.signal.aborted) {
      return;
    }
    if (error instanceof Error && error.name === 'AbortError') {
      return;
    }
    const message =
      error instanceof Error && error.message
        ? error.message
        : 'Erro desconhecido ao carregar modelos 3D.';
    hudOverlay.setLoadingError(message, () => {
      void startAssetLoading();
    });
  }
}

function cleanup(): void {
  if (cleanedUp) {
    return;
  }
  cleanedUp = true;
  activeAbortController?.abort();
  activeAbortController = null;

  loop?.stop();
  loop = null;

  inputController?.dispose();
  inputController = null;

  hudOverlay.dispose();
  audioManager.dispose();

  arenaScene?.dispose();
  arenaScene = null;

  loadedModels?.dispose();
  loadedModels = null;

  proceduralTextures?.dispose();
  proceduralTextures = null;

  modelLoader.dispose();

  window.removeEventListener('beforeunload', cleanup);
  delete (window as { __SPACE_INVADERS_TELEMETRY__?: SceneTelemetrySnapshot })
    .__SPACE_INVADERS_TELEMETRY__;
}

window.addEventListener('beforeunload', cleanup);
void startAssetLoading();

if (import.meta.hot) {
  import.meta.hot.dispose(cleanup);
}
