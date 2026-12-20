import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import {
  DEFAULT_POST_PROCESS_SETTINGS,
  type PostProcessSettings,
  clampPostProcessSettings,
} from '../core/postProcessConfig';

/**
 * Combined single-pass radial vignette + peripheral chromatic aberration shader.
 * Both effects fall off to zero in the central aiming zone so the cyan
 * crosshair and central targets remain razor-sharp.
 */
const CinematicLensShader = {
  name: 'CinematicLensShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uVignetteEnabled: { value: 1.0 },
    uVignetteDarkness: { value: DEFAULT_POST_PROCESS_SETTINGS.vignetteDarkness },
    uAberrationEnabled: { value: 1.0 },
    uAberrationAmount: { value: DEFAULT_POST_PROCESS_SETTINGS.chromaticAberrationAmount },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uVignetteEnabled;
    uniform float uVignetteDarkness;
    uniform float uAberrationEnabled;
    uniform float uAberrationAmount;
    varying vec2 vUv;

    void main() {
      vec2 centered = vUv - vec2(0.5);
      float dist = length(centered);

      vec4 baseSample = texture2D(tDiffuse, vUv);
      vec3 color = baseSample.rgb;

      if (uAberrationEnabled > 0.5 && uAberrationAmount > 0.0 && dist > 0.0001) {
        // Zero aberration at center (dist == 0); smoothly ramps toward screen edges.
        // Guarding dist > 0.0001 also avoids undefined pow(0.0, 1.85) in GLSL ES.
        float radialEdge = pow(clamp(dist * 1.41421356, 0.0, 1.0), 1.85);
        vec2 dir = centered / dist;
        vec2 offset = dir * (uAberrationAmount * radialEdge);

        float r = texture2D(tDiffuse, clamp(vUv + offset, 0.0, 1.0)).r;
        float b = texture2D(tDiffuse, clamp(vUv - offset, 0.0, 1.0)).b;
        color.r = r;
        color.b = b;
      }

      if (uVignetteEnabled > 0.5 && uVignetteDarkness > 0.0) {
        float vignetteMask = smoothstep(0.30, 0.86, dist);
        color *= 1.0 - vignetteMask * uVignetteDarkness;
      }

      gl_FragColor = vec4(color, baseSample.a);
    }
  `,
};

/**
 * HDR post-processing pipeline built on Three.js EffectComposer:
 *   1. RenderPass (linear HDR HalfFloat target with clamped WebGL2 MSAA)
 *   2. UnrealBloomPass (selective HDR bloom with threshold >= 1.0)
 *   3. ShaderPass(CinematicLensShader) (vignette + peripheral chromatic aberration)
 *   4. OutputPass (single ACESFilmicToneMapping + sRGB conversion)
 *
 * Note on SSAO: Omitted by default because this sparse orbital arena has minimal
 * overlapping contact geometry, so SSAO yields negligible visual gain while
 * adding a costly full-scene depth/normal pre-pass and blur that hurts the 60 FPS target.
 */
export class PostProcessingPipeline {
  private readonly renderTarget: THREE.WebGLRenderTarget;
  private readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly bloomPass: UnrealBloomPass;
  private readonly cinematicPass: ShaderPass;
  private readonly outputPass: OutputPass;
  private settings: PostProcessSettings;
  private disposed = false;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    cssWidth: number,
    cssHeight: number,
    pixelRatio: number,
    initialSettings?: Partial<PostProcessSettings>,
  ) {
    this.settings = clampPostProcessSettings(initialSettings, DEFAULT_POST_PROCESS_SETTINGS);

    const safeWidth = Math.max(1, Math.floor(cssWidth));
    const safeHeight = Math.max(1, Math.floor(cssHeight));
    const safePixelRatio = Math.max(0.5, pixelRatio);

    const samples = renderer.capabilities.isWebGL2
      ? Math.min(4, renderer.capabilities.maxSamples)
      : 0;

    this.renderTarget = new THREE.WebGLRenderTarget(safeWidth, safeHeight, {
      type: THREE.HalfFloatType,
      samples,
    });
    this.renderTarget.texture.name = 'PostProcessing.hdrTarget';

    this.composer = new EffectComposer(renderer, this.renderTarget);

    this.renderPass = new RenderPass(scene, camera);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(safeWidth, safeHeight),
      this.settings.bloomStrength,
      this.settings.bloomRadius,
      this.settings.bloomThreshold,
    );
    this.cinematicPass = new ShaderPass(CinematicLensShader);
    this.outputPass = new OutputPass();

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.cinematicPass);
    this.composer.addPass(this.outputPass);

    this.setSize(safeWidth, safeHeight, safePixelRatio);
    this.syncPassSettings();
  }

  private syncPassSettings(): void {
    this.bloomPass.enabled = this.settings.bloomEnabled;
    this.bloomPass.strength = this.settings.bloomStrength;
    this.bloomPass.radius = this.settings.bloomRadius;
    this.bloomPass.threshold = this.settings.bloomThreshold;

    const uniforms = this.cinematicPass.uniforms as {
      uVignetteEnabled: { value: number };
      uVignetteDarkness: { value: number };
      uAberrationEnabled: { value: number };
      uAberrationAmount: { value: number };
    };
    uniforms.uVignetteEnabled.value = this.settings.vignetteEnabled ? 1.0 : 0.0;
    uniforms.uVignetteDarkness.value = this.settings.vignetteDarkness;
    uniforms.uAberrationEnabled.value = this.settings.chromaticAberrationEnabled ? 1.0 : 0.0;
    uniforms.uAberrationAmount.value = this.settings.chromaticAberrationAmount;
    this.cinematicPass.enabled =
      this.settings.vignetteEnabled || this.settings.chromaticAberrationEnabled;
  }

  public applySettings(partial: Partial<PostProcessSettings>): PostProcessSettings {
    if (this.disposed) {
      return this.settings;
    }
    this.settings = clampPostProcessSettings(partial, this.settings);
    this.syncPassSettings();
    return this.settings;
  }

  public isEnabled(): boolean {
    return this.settings.enabled;
  }

  public getSettings(): PostProcessSettings {
    return { ...this.settings };
  }

  public setSize(cssWidth: number, cssHeight: number, pixelRatio: number): void {
    if (this.disposed) {
      return;
    }
    const safeWidth = Math.max(1, Math.floor(cssWidth));
    const safeHeight = Math.max(1, Math.floor(cssHeight));
    const safePixelRatio = Math.max(0.5, pixelRatio);

    this.composer.setPixelRatio(safePixelRatio);
    this.composer.setSize(safeWidth, safeHeight);
  }

  public render(): void {
    if (this.disposed || !this.settings.enabled) {
      return;
    }
    this.composer.render();
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    this.bloomPass.dispose();
    this.cinematicPass.dispose();
    this.outputPass.dispose();
    const renderPassDisposable = this.renderPass as { dispose?: () => void };
    renderPassDisposable.dispose?.();

    this.composer.dispose();
    this.renderTarget.dispose();
  }
}
