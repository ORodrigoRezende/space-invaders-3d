import type { AudioMixerSettings } from '../core/audioConfig';
import {
  DEFAULT_QUALITY_PRESET,
  QUALITY_PRESET_ORDER,
  QUALITY_PROFILES,
  type QualityPresetId,
} from '../core/qualityConfig';
import type { GamePhase, SceneState } from '../core/sceneState';
import type { ThreatAssessment } from '../core/threatDetection';
import {
  DEFAULT_PLAYER_NAME,
  MAX_PLAYER_NAME_LENGTH,
  type ScoreEntry,
  sanitizePlayerName,
} from '../core/scoreboard';

export interface QualityChangeResult {
  readonly preset: QualityPresetId;
  readonly postProcessEnabled: boolean;
}

export interface HudCallbacks {
  onStartMatch: (playerName: string) => void;
  onRestartMatch: () => void;
  onReturnHome: () => void;
  onToggleMute: () => boolean;
  onChangeAudioMixer: (partial: Partial<AudioMixerSettings>) => AudioMixerSettings;
  onTogglePostProcess: () => boolean;
  onChangeQualityPreset: (preset: QualityPresetId) => QualityChangeResult;
}

export class HudOverlay {
  private readonly parent: HTMLElement;
  private readonly root: HTMLDivElement;
  private readonly callbacks: HudCallbacks;

  private readonly loadingScreen: HTMLDivElement;
  private readonly loadingProgressBar: HTMLDivElement;
  private readonly loadingProgressFill: HTMLDivElement;
  private readonly loadingPercentEl: HTMLSpanElement;
  private readonly loadingStatusEl: HTMLParagraphElement;
  private readonly loadingErrorEl: HTMLParagraphElement;
  private readonly loadingRetryBtn: HTMLButtonElement;
  private pendingRetryHandler: (() => void) | null = null;

  private readonly damageFlashEl: HTMLDivElement;
  private readonly quickControlsEl: HTMLDivElement;
  private readonly audioMixerPanel: HTMLDivElement;
  private readonly audioMixerButton: HTMLButtonElement;
  private readonly masterSlider: HTMLInputElement;
  private readonly masterValueEl: HTMLSpanElement;
  private readonly sfxSlider: HTMLInputElement;
  private readonly sfxValueEl: HTMLSpanElement;
  private readonly musicSlider: HTMLInputElement;
  private readonly musicValueEl: HTMLSpanElement;
  private readonly postFxButton: HTMLButtonElement;
  private readonly muteButton: HTMLButtonElement;
  private readonly qualityButtons = new Map<QualityPresetId, HTMLButtonElement>();
  private readonly qualityButtonHandlers: Array<{
    button: HTMLButtonElement;
    handler: () => void;
  }> = [];
  private audioPanelOpen = false;
  private readonly gameplayHud: HTMLDivElement;
  private readonly livesEl: HTMLSpanElement;
  private readonly scoreEl: HTMLSpanElement;
  private readonly waveEl: HTMLSpanElement;
  private readonly threatWarningEl: HTMLDivElement;
  private readonly waveBannerEl: HTMLDivElement;

  private readonly homeScreen: HTMLDivElement;
  private readonly nameInput: HTMLInputElement;
  private readonly startButton: HTMLButtonElement;
  private readonly scoreboardList: HTMLOListElement;

  private readonly gameOverScreen: HTMLDivElement;
  private readonly gameOverReasonEl: HTMLParagraphElement;
  private readonly finalScoreEl: HTMLParagraphElement;
  private readonly finalWaveEl: HTMLParagraphElement;
  private readonly restartButton: HTMLButtonElement;
  private readonly homeButton: HTMLButtonElement;

  private lastPhase: GamePhase | null = null;
  private lastScore = -1;
  private lastLives = -1;
  private lastWave = -1;
  private lastBannerVisible = false;
  private lastThreatText = '';
  private lastThreatVisible = false;
  private lastThreatCritical = false;
  private lastReason: string | null = null;
  private lastFlashOpacity = -1;
  private disposed = false;

  constructor(
    parent: HTMLElement,
    callbacks: HudCallbacks,
    initialAudioSettings: AudioMixerSettings,
    initialPostProcessEnabled = true,
    initialQualityPreset: QualityPresetId = DEFAULT_QUALITY_PRESET,
  ) {
    this.parent = parent;
    this.callbacks = callbacks;

    this.root = document.createElement('div');
    this.root.className = 'ui-root';

    // Loading screen (blocks start until .glb assets finish loading)
    this.loadingScreen = document.createElement('div');
    this.loadingScreen.className = 'loading-screen';

    const loadingCard = document.createElement('div');
    loadingCard.className = 'panel-card loading-card';

    const loadingTitle = document.createElement('h1');
    loadingTitle.className = 'panel-title';
    loadingTitle.textContent = 'SPACE INVADERS 3D';

    this.loadingStatusEl = document.createElement('p');
    this.loadingStatusEl.className = 'panel-subtitle loading-status';
    this.loadingStatusEl.textContent = 'Carregando modelos táticos 3D...';

    this.loadingProgressBar = document.createElement('div');
    this.loadingProgressBar.className = 'loading-bar-track';
    this.loadingProgressBar.setAttribute('role', 'progressbar');
    this.loadingProgressBar.setAttribute('aria-valuemin', '0');
    this.loadingProgressBar.setAttribute('aria-valuemax', '100');
    this.loadingProgressBar.setAttribute('aria-valuenow', '0');
    this.loadingProgressBar.setAttribute('aria-label', 'Progresso de carregamento dos modelos 3D');

    this.loadingProgressFill = document.createElement('div');
    this.loadingProgressFill.className = 'loading-bar-fill';
    this.loadingProgressBar.append(this.loadingProgressFill);

    this.loadingPercentEl = document.createElement('span');
    this.loadingPercentEl.className = 'loading-percent';
    this.loadingPercentEl.textContent = '0%';

    this.loadingErrorEl = document.createElement('p');
    this.loadingErrorEl.className = 'loading-error hidden';

    this.loadingRetryBtn = document.createElement('button');
    this.loadingRetryBtn.type = 'button';
    this.loadingRetryBtn.className = 'btn btn-primary loading-retry-btn hidden';
    this.loadingRetryBtn.textContent = 'TENTAR NOVAMENTE';

    loadingCard.append(
      loadingTitle,
      this.loadingStatusEl,
      this.loadingProgressBar,
      this.loadingPercentEl,
      this.loadingErrorEl,
      this.loadingRetryBtn,
    );
    this.loadingScreen.append(loadingCard);

    this.damageFlashEl = document.createElement('div');
    this.damageFlashEl.className = 'damage-flash';

    this.quickControlsEl = document.createElement('div');
    this.quickControlsEl.className = 'quick-controls';

    this.audioMixerPanel = document.createElement('div');
    this.audioMixerPanel.className = 'audio-mixer-panel hidden';
    this.audioMixerPanel.setAttribute('role', 'region');
    this.audioMixerPanel.setAttribute('aria-label', 'Mixagem de áudio');

    const mixerTitle = document.createElement('div');
    mixerTitle.className = 'audio-mixer-title';
    mixerTitle.textContent = 'MIXAGEM DE ÁUDIO';

    const createSliderRow = (
      id: string,
      labelText: string,
      channel: 'master' | 'sfx' | 'music',
    ): { row: HTMLDivElement; input: HTMLInputElement; valueEl: HTMLSpanElement } => {
      const row = document.createElement('div');
      row.className = 'audio-mixer-row';

      const rowLabel = document.createElement('label');
      rowLabel.className = 'audio-mixer-label';
      rowLabel.htmlFor = id;
      rowLabel.textContent = labelText;

      const input = document.createElement('input');
      input.id = id;
      input.type = 'range';
      input.min = '0';
      input.max = '100';
      input.step = '1';
      input.className = 'audio-mixer-slider';
      input.dataset.audioChannel = channel;

      const valueEl = document.createElement('span');
      valueEl.className = 'audio-mixer-value';

      row.append(rowLabel, input, valueEl);
      return { row, input, valueEl };
    };

    const masterRow = createSliderRow('audio-master-slider', 'Master', 'master');
    this.masterSlider = masterRow.input;
    this.masterValueEl = masterRow.valueEl;

    const sfxRow = createSliderRow('audio-sfx-slider', 'SFX', 'sfx');
    this.sfxSlider = sfxRow.input;
    this.sfxValueEl = sfxRow.valueEl;

    const musicRow = createSliderRow('audio-music-slider', 'Música', 'music');
    this.musicSlider = musicRow.input;
    this.musicValueEl = musicRow.valueEl;

    this.audioMixerPanel.append(mixerTitle, masterRow.row, sfxRow.row, musicRow.row);

    const qualitySelector = document.createElement('div');
    qualitySelector.className = 'quality-selector';
    qualitySelector.setAttribute('role', 'group');
    qualitySelector.setAttribute('aria-label', 'Qualidade gráfica');

    const qualityLabel = document.createElement('span');
    qualityLabel.className = 'quality-label';
    qualityLabel.textContent = 'Qualidade';

    const qualityOptions = document.createElement('div');
    qualityOptions.className = 'quality-options';

    for (const presetId of QUALITY_PRESET_ORDER) {
      const profile = QUALITY_PROFILES[presetId];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quality-pill';
      btn.textContent = profile.label;
      btn.dataset.qualityPreset = presetId;
      btn.title = `Qualidade ${profile.label}`;
      this.qualityButtons.set(presetId, btn);

      const handler = (): void => {
        const result = this.callbacks.onChangeQualityPreset(presetId);
        this.setQualityPreset(result.preset);
        this.setPostProcessEnabled(result.postProcessEnabled);
        btn.blur();
      };
      btn.addEventListener('click', handler);
      this.qualityButtonHandlers.push({ button: btn, handler });
      qualityOptions.append(btn);
    }

    qualitySelector.append(qualityLabel, qualityOptions);
    this.setQualityPreset(initialQualityPreset);

    const quickRow = document.createElement('div');
    quickRow.className = 'quick-controls-row';

    this.audioMixerButton = document.createElement('button');
    this.audioMixerButton.type = 'button';
    this.audioMixerButton.className = 'control-pill audio-mixer-btn';
    this.audioMixerButton.title = 'Abrir ou fechar mixagem de áudio';
    this.audioMixerButton.textContent = '🎚️ Áudio';
    this.audioMixerButton.setAttribute('aria-expanded', 'false');

    this.postFxButton = document.createElement('button');
    this.postFxButton.type = 'button';
    this.postFxButton.className = 'control-pill postfx-btn';
    this.postFxButton.title = 'Alternar pós-processamento (P)';
    this.updatePostFxLabel(initialPostProcessEnabled);

    this.muteButton = document.createElement('button');
    this.muteButton.type = 'button';
    this.muteButton.className = 'control-pill mute-btn';
    this.muteButton.title = 'Alternar som (M)';

    this.syncAudioMixer(initialAudioSettings);

    quickRow.append(this.audioMixerButton, this.postFxButton, this.muteButton);
    this.quickControlsEl.append(this.audioMixerPanel, qualitySelector, quickRow);

    // Gameplay HUD
    this.gameplayHud = document.createElement('div');
    this.gameplayHud.className = 'hud-bar';

    this.livesEl = document.createElement('span');
    this.livesEl.className = 'hud-lives';
    this.livesEl.setAttribute('aria-label', 'Vidas');

    this.scoreEl = document.createElement('span');
    this.scoreEl.className = 'hud-score';

    this.waveEl = document.createElement('span');
    this.waveEl.className = 'hud-wave';

    this.gameplayHud.append(this.livesEl, this.scoreEl, this.waveEl);

    this.threatWarningEl = document.createElement('div');
    this.threatWarningEl.className = 'threat-warning hidden';
    this.threatWarningEl.setAttribute('aria-live', 'polite');

    this.waveBannerEl = document.createElement('div');
    this.waveBannerEl.className = 'wave-banner hidden';

    // Home screen
    this.homeScreen = document.createElement('div');
    this.homeScreen.className = 'overlay-panel';

    const homeCard = document.createElement('div');
    homeCard.className = 'panel-card';

    const title = document.createElement('h1');
    title.className = 'panel-title';
    title.textContent = 'SPACE INVADERS 3D';

    const subtitle = document.createElement('p');
    subtitle.className = 'panel-subtitle';
    subtitle.textContent =
      'A/D ou Setas: mover  •  Mouse: mirar  •  Espaço/Clique: atirar';

    const formRow = document.createElement('div');
    formRow.className = 'form-row';

    const label = document.createElement('label');
    label.className = 'input-label';
    label.htmlFor = 'player-name-input';
    label.textContent = 'Nome do piloto';

    this.nameInput = document.createElement('input');
    this.nameInput.id = 'player-name-input';
    this.nameInput.className = 'name-input';
    this.nameInput.type = 'text';
    this.nameInput.maxLength = MAX_PLAYER_NAME_LENGTH;
    this.nameInput.placeholder = DEFAULT_PLAYER_NAME;
    this.nameInput.autocomplete = 'off';

    this.startButton = document.createElement('button');
    this.startButton.type = 'button';
    this.startButton.className = 'btn btn-primary';
    this.startButton.textContent = 'INICIAR MISSÃO';
    this.startButton.disabled = true;

    formRow.append(label, this.nameInput, this.startButton);

    const boardTitle = document.createElement('h2');
    boardTitle.className = 'board-title';
    boardTitle.textContent = 'Placar dos 5 últimos jogos';

    this.scoreboardList = document.createElement('ol');
    this.scoreboardList.className = 'scoreboard-list';

    homeCard.append(title, subtitle, formRow, boardTitle, this.scoreboardList);
    this.homeScreen.append(homeCard);

    // Game Over screen
    this.gameOverScreen = document.createElement('div');
    this.gameOverScreen.className = 'overlay-panel hidden';

    const overCard = document.createElement('div');
    overCard.className = 'panel-card';

    const overTitle = document.createElement('h1');
    overTitle.className = 'panel-title title-danger';
    overTitle.textContent = 'ACABOU!';

    this.gameOverReasonEl = document.createElement('p');
    this.gameOverReasonEl.className = 'panel-subtitle';

    this.finalScoreEl = document.createElement('p');
    this.finalScoreEl.className = 'final-stat';

    this.finalWaveEl = document.createElement('p');
    this.finalWaveEl.className = 'final-stat-sub';

    const overActions = document.createElement('div');
    overActions.className = 'button-row';

    this.restartButton = document.createElement('button');
    this.restartButton.type = 'button';
    this.restartButton.className = 'btn btn-primary';
    this.restartButton.textContent = 'JOGAR NOVAMENTE';

    this.homeButton = document.createElement('button');
    this.homeButton.type = 'button';
    this.homeButton.className = 'btn btn-secondary';
    this.homeButton.textContent = 'INÍCIO';

    overActions.append(this.restartButton, this.homeButton);
    overCard.append(
      overTitle,
      this.gameOverReasonEl,
      this.finalScoreEl,
      this.finalWaveEl,
      overActions,
    );
    this.gameOverScreen.append(overCard);

    this.root.append(
      this.damageFlashEl,
      this.gameplayHud,
      this.threatWarningEl,
      this.waveBannerEl,
      this.homeScreen,
      this.gameOverScreen,
      this.loadingScreen,
      this.quickControlsEl,
    );
    this.parent.append(this.root);

    this.startButton.addEventListener('click', this.handleStartClick);
    this.nameInput.addEventListener('keydown', this.handleInputKeyDown);
    this.restartButton.addEventListener('click', this.handleRestartClick);
    this.homeButton.addEventListener('click', this.handleHomeClick);
    this.audioMixerButton.addEventListener('click', this.handleAudioMixerToggleClick);
    this.masterSlider.addEventListener('input', this.handleMasterSliderInput);
    this.sfxSlider.addEventListener('input', this.handleSfxSliderInput);
    this.musicSlider.addEventListener('input', this.handleMusicSliderInput);
    this.postFxButton.addEventListener('click', this.handlePostFxClick);
    this.muteButton.addEventListener('click', this.handleMuteClick);
    this.loadingRetryBtn.addEventListener('click', this.handleRetryClick);
    window.addEventListener('keydown', this.handleGlobalKeyDown);
  }

  private updateMuteLabel(muted: boolean): void {
    this.muteButton.textContent = muted ? '🔇 Mudo' : '🔊 Som';
    this.muteButton.setAttribute('aria-pressed', muted ? 'true' : 'false');
  }

  public syncAudioMixer(settings: Readonly<AudioMixerSettings>): void {
    if (this.disposed) {
      return;
    }
    const masterPct = Math.round(settings.masterVolume * 100);
    const sfxPct = Math.round(settings.sfxVolume * 100);
    const musicPct = Math.round(settings.musicVolume * 100);

    this.masterSlider.value = String(masterPct);
    this.masterValueEl.textContent = `${masterPct}%`;
    this.sfxSlider.value = String(sfxPct);
    this.sfxValueEl.textContent = `${sfxPct}%`;
    this.musicSlider.value = String(musicPct);
    this.musicValueEl.textContent = `${musicPct}%`;
    this.updateMuteLabel(settings.muted);
  }

  private updatePostFxLabel(enabled: boolean): void {
    this.postFxButton.textContent = enabled ? '✨ Pós-FX: ON' : '✨ Pós-FX: OFF';
    this.postFxButton.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    this.postFxButton.classList.toggle('is-off', !enabled);
  }

  public setPostProcessEnabled(enabled: boolean): void {
    if (this.disposed) {
      return;
    }
    this.updatePostFxLabel(enabled);
  }

  public setQualityPreset(preset: QualityPresetId): void {
    if (this.disposed) {
      return;
    }
    for (const [id, btn] of this.qualityButtons) {
      const active = id === preset;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  private readonly handleAudioMixerToggleClick = (): void => {
    this.audioPanelOpen = !this.audioPanelOpen;
    this.audioMixerPanel.classList.toggle('hidden', !this.audioPanelOpen);
    this.audioMixerButton.setAttribute('aria-expanded', this.audioPanelOpen ? 'true' : 'false');
    this.audioMixerButton.classList.toggle('is-active', this.audioPanelOpen);
    this.audioMixerButton.blur();
  };

  private readonly handleMasterSliderInput = (): void => {
    const masterVolume = Number(this.masterSlider.value) / 100;
    const next = this.callbacks.onChangeAudioMixer({ masterVolume });
    this.syncAudioMixer(next);
  };

  private readonly handleSfxSliderInput = (): void => {
    const sfxVolume = Number(this.sfxSlider.value) / 100;
    const next = this.callbacks.onChangeAudioMixer({ sfxVolume });
    this.syncAudioMixer(next);
  };

  private readonly handleMusicSliderInput = (): void => {
    const musicVolume = Number(this.musicSlider.value) / 100;
    const next = this.callbacks.onChangeAudioMixer({ musicVolume });
    this.syncAudioMixer(next);
  };

  private readonly handleMuteClick = (): void => {
    this.updateMuteLabel(this.callbacks.onToggleMute());
    this.muteButton.blur();
  };

  private readonly handlePostFxClick = (): void => {
    this.updatePostFxLabel(this.callbacks.onTogglePostProcess());
    this.postFxButton.blur();
  };

  private readonly handleGlobalKeyDown = (event: KeyboardEvent): void => {
    if (this.disposed || event.repeat || document.activeElement === this.nameInput) {
      return;
    }
    const key = event.key.toLowerCase();
    if (key === 'm') {
      this.updateMuteLabel(this.callbacks.onToggleMute());
    } else if (key === 'p') {
      this.updatePostFxLabel(this.callbacks.onTogglePostProcess());
    }
  };

  private readonly handleStartClick = (): void => {
    this.callbacks.onStartMatch(sanitizePlayerName(this.nameInput.value));
  };

  private readonly handleInputKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.callbacks.onStartMatch(sanitizePlayerName(this.nameInput.value));
    }
  };

  private readonly handleRestartClick = (): void => {
    this.callbacks.onRestartMatch();
  };

  private readonly handleHomeClick = (): void => {
    this.callbacks.onReturnHome();
  };

  private readonly handleRetryClick = (): void => {
    const handler = this.pendingRetryHandler;
    if (handler) {
      this.pendingRetryHandler = null;
      handler();
    }
  };

  public setLoadingProgress(progress01: number, statusText?: string): void {
    if (this.disposed) {
      return;
    }
    const clamped = Number.isFinite(progress01) ? Math.max(0, Math.min(1, progress01)) : 0;
    const pct = Math.round(clamped * 100);

    this.loadingScreen.classList.remove('hidden');
    this.loadingErrorEl.classList.add('hidden');
    this.loadingRetryBtn.classList.add('hidden');
    this.pendingRetryHandler = null;
    this.startButton.disabled = true;

    this.loadingProgressBar.setAttribute('aria-valuenow', String(pct));
    this.loadingProgressFill.style.width = `${pct}%`;
    this.loadingPercentEl.textContent = `${pct}%`;
    if (statusText) {
      this.loadingStatusEl.textContent = statusText;
    }
  }

  public setLoadingComplete(): void {
    if (this.disposed) {
      return;
    }
    this.setLoadingProgress(1, 'Sistemas orbitais prontos');
    this.loadingScreen.classList.add('hidden');
    this.startButton.disabled = false;
  }

  public setLoadingError(message: string, onRetry: () => void): void {
    if (this.disposed) {
      return;
    }
    this.loadingScreen.classList.remove('hidden');
    this.loadingStatusEl.textContent = 'Falha ao carregar ativos 3D';
    this.loadingErrorEl.textContent = message;
    this.loadingErrorEl.classList.remove('hidden');
    this.loadingRetryBtn.classList.remove('hidden');
    this.pendingRetryHandler = onRetry;
    this.startButton.disabled = true;
  }

  public renderScores(scores: readonly ScoreEntry[]): void {
    this.scoreboardList.replaceChildren();

    if (scores.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'scoreboard-empty';
      empty.textContent = 'Nenhuma partida registrada ainda.';
      this.scoreboardList.append(empty);
      return;
    }

    for (let i = 0; i < scores.length; i++) {
      const entry = scores[i];
      const item = document.createElement('li');
      item.className = 'scoreboard-item';

      const left = document.createElement('span');
      left.textContent = `${i + 1}. ${entry.player}`;

      const right = document.createElement('span');
      right.textContent = `${entry.score} pts • Onda ${entry.wave}`;

      item.append(left, right);
      this.scoreboardList.append(item);
    }
  }

  public sync(state: Readonly<SceneState>, threat?: Readonly<ThreatAssessment>): void {
    if (this.disposed) {
      return;
    }

    if (state.phase !== this.lastPhase) {
      this.lastPhase = state.phase;
      this.homeScreen.classList.toggle('hidden', state.phase !== 'home');
      this.gameOverScreen.classList.toggle('hidden', state.phase !== 'gameover');
      this.gameplayHud.classList.toggle('hidden', state.phase === 'home');
    }

    if (state.lives !== this.lastLives) {
      this.lastLives = state.lives;
      this.livesEl.textContent = state.lives > 0 ? '♥ '.repeat(state.lives).trim() : '✕';
    }

    if (state.score !== this.lastScore) {
      this.lastScore = state.score;
      this.scoreEl.textContent = `Pontos: ${state.score}`;
      this.finalScoreEl.textContent = `Pontuação Final: ${state.score}`;
    }

    if (state.wave !== this.lastWave) {
      this.lastWave = state.wave;
      this.waveEl.textContent = `Onda ${state.wave}`;
      this.waveBannerEl.textContent = `ONDA ${state.wave}`;
      this.finalWaveEl.textContent = `Onda alcançada: ${state.wave}`;
    }

    const bannerVisible = state.phase === 'playing' && state.waveBannerTimer > 0;
    if (bannerVisible !== this.lastBannerVisible) {
      this.lastBannerVisible = bannerVisible;
      this.waveBannerEl.classList.toggle('hidden', !bannerVisible);
    }

    const threatVisible = Boolean(
      state.phase === 'playing' && threat && threat.hasDirectThreat,
    );
    if (threatVisible !== this.lastThreatVisible) {
      this.lastThreatVisible = threatVisible;
      this.threatWarningEl.classList.toggle('hidden', !threatVisible);
    }
    if (threatVisible && threat) {
      const text =
        threat.recommendedDodge === 'left'
          ? '◀ DESVIE À ESQUERDA — IMPACTO IMINENTE'
          : threat.recommendedDodge === 'right'
            ? 'IMPACTO IMINENTE — DESVIE À DIREITA ▶'
            : '⚠ PROJÉTIL EM ROTA DE COLISÃO ⚠';
      if (text !== this.lastThreatText) {
        this.lastThreatText = text;
        this.threatWarningEl.textContent = text;
      }
      const isCritical = threat.maxUrgency >= 0.65;
      if (isCritical !== this.lastThreatCritical) {
        this.lastThreatCritical = isCritical;
        this.threatWarningEl.classList.toggle('is-critical', isCritical);
      }
    } else if (this.lastThreatCritical) {
      this.lastThreatCritical = false;
      this.threatWarningEl.classList.remove('is-critical');
    }

    if (state.phase === 'gameover' && state.gameOverReason !== this.lastReason) {
      this.lastReason = state.gameOverReason;
      this.gameOverReasonEl.textContent =
        state.gameOverReason === 'devoured'
          ? 'Sua nave foi devorada pelos invasores!'
          : 'Suas vidas chegaram a zero!';
    } else if (state.phase !== 'gameover') {
      this.lastReason = null;
    }

    const flashOpacity =
      state.damageFlashTimer > 0 ? Math.min(0.5, 0.5 * (state.damageFlashTimer / 0.8)) : 0;
    if (Math.abs(flashOpacity - this.lastFlashOpacity) > 0.005) {
      this.lastFlashOpacity = flashOpacity;
      this.damageFlashEl.style.opacity = flashOpacity.toFixed(3);
    }
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    this.startButton.removeEventListener('click', this.handleStartClick);
    this.nameInput.removeEventListener('keydown', this.handleInputKeyDown);
    this.restartButton.removeEventListener('click', this.handleRestartClick);
    this.homeButton.removeEventListener('click', this.handleHomeClick);
    this.audioMixerButton.removeEventListener('click', this.handleAudioMixerToggleClick);
    this.masterSlider.removeEventListener('input', this.handleMasterSliderInput);
    this.sfxSlider.removeEventListener('input', this.handleSfxSliderInput);
    this.musicSlider.removeEventListener('input', this.handleMusicSliderInput);
    this.postFxButton.removeEventListener('click', this.handlePostFxClick);
    this.muteButton.removeEventListener('click', this.handleMuteClick);
    this.loadingRetryBtn.removeEventListener('click', this.handleRetryClick);
    for (const { button, handler } of this.qualityButtonHandlers) {
      button.removeEventListener('click', handler);
    }
    this.qualityButtonHandlers.length = 0;
    this.qualityButtons.clear();
    this.pendingRetryHandler = null;
    window.removeEventListener('keydown', this.handleGlobalKeyDown);

    if (this.root.parentElement === this.parent) {
      this.parent.removeChild(this.root);
    }
  }
}
