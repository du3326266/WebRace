/**
 * RenderManager — owns the WebGL2 renderer, scene, EffectComposer pipeline
 * (RenderPass → SSRPass → UnrealBloomPass → OutputPass), shadows, and live
 * quality preset switching without page reload.
 *
 * Requirements: 11.1, 11.6, 11.8, 11.10, 15.1–15.6
 */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SSRPass } from 'three/addons/postprocessing/SSRPass.js';

export type QualityPreset = 'low' | 'medium' | 'high' | 'ultra';

export interface QualitySettings {
  shadows: boolean;
  shadowMapSize: number;
  ssr: boolean;
  bloom: boolean;
  bloomStrength: number;
  particleMultiplier: number;
  shaderClouds: boolean;
  lodBias: number;
  exposure: number;
}

export const QUALITY_PRESETS: Record<QualityPreset, QualitySettings> = {
  low: {
    shadows: false,
    shadowMapSize: 512,
    ssr: false,
    bloom: false,
    bloomStrength: 0,
    particleMultiplier: 0.25,
    shaderClouds: false,
    lodBias: 0.65,
    exposure: 1.0,
  },
  medium: {
    shadows: true,
    shadowMapSize: 512,
    ssr: false,
    bloom: true,
    bloomStrength: 0.22,
    particleMultiplier: 0.5,
    shaderClouds: false,
    lodBias: 1.0,
    exposure: 1.0,
  },
  high: {
    shadows: true,
    shadowMapSize: 2048,
    ssr: true,
    bloom: true,
    bloomStrength: 0.35,
    particleMultiplier: 0.75,
    shaderClouds: true,
    lodBias: 1.0,
    exposure: 1.05,
  },
  ultra: {
    shadows: true,
    shadowMapSize: 4096,
    ssr: true,
    bloom: true,
    bloomStrength: 0.48,
    particleMultiplier: 1.0,
    shaderClouds: true,
    lodBias: 1.35,
    exposure: 1.1,
  },
};

export class RenderManager {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer;
  currentPreset: QualityPreset = 'high';

  private _renderPass: RenderPass;
  private _bloomPass: UnrealBloomPass;
  private _ssrPass: SSRPass | null = null;
  private _outputPass: OutputPass;
  private _sunLight: THREE.DirectionalLight | null = null;
  private _onQualityChanged: Array<(preset: QualityPreset, settings: QualitySettings) => void> = [];
  private _resizeHandler: () => void;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      logarithmicDepthBuffer: true,
    });

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    const aspect = (canvas.clientWidth || window.innerWidth) / Math.max(1, canvas.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(72, aspect, 0.25, 1600);

    // Build post-processing composer
    this.composer = new EffectComposer(this.renderer);

    this._renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this._renderPass);

    // SSRPass kept optional and gated to High/Ultra (and only active when a
    // reflective mesh list is registered, avoiding cost/artifacts on matte maps).
    try {
      this._ssrPass = new SSRPass({
        renderer: this.renderer,
        scene: this.scene,
        camera: this.camera,
        width: Math.max(1, Math.floor(window.innerWidth * 0.5)),
        height: Math.max(1, Math.floor(window.innerHeight * 0.5)),
        groundReflector: null,
        selects: [],
      });
      this._ssrPass.thickness = 0.018;
      this._ssrPass.infiniteThick = false;
      this._ssrPass.maxDistance = 60;
      this._ssrPass.opacity = 0.45;
      this._ssrPass.enabled = false;
      this.composer.addPass(this._ssrPass);
    } catch {
      this._ssrPass = null;
    }

    this._bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.35,
      0.45,
      0.88,
    );
    this.composer.addPass(this._bloomPass);

    this._outputPass = new OutputPass();
    this.composer.addPass(this._outputPass);

    this._resizeHandler = () => this.onResize();
    window.addEventListener('resize', this._resizeHandler);

    this.setQualityPreset('high');
  }

  /** Registers the active directional sun light so quality presets adjust shadow map size. */
  setSunLight(light: THREE.DirectionalLight | null): void {
    this._sunLight = light;
    this._applyShadowSettings(QUALITY_PRESETS[this.currentPreset]);
  }

  /** Configures SSR reflective meshes (used heavily on Rainstorm Highway & City Night). */
  setReflectiveMeshes(meshes: THREE.Object3D[], opacity = 0.4): void {
    if (!this._ssrPass) return;
    this._ssrPass.selects = meshes;
    this._ssrPass.opacity = opacity;
    const presetSettings = QUALITY_PRESETS[this.currentPreset];
    this._ssrPass.enabled = presetSettings.ssr && meshes.length > 0;
  }

  onQualityChange(cb: (preset: QualityPreset, settings: QualitySettings) => void): void {
    this._onQualityChanged.push(cb);
  }

  getQualitySettings(): QualitySettings {
    return QUALITY_PRESETS[this.currentPreset];
  }

  /**
   * Applies a quality preset live without reloading the page.
   *
   * Requirements: 15.1–15.6
   */
  setQualityPreset(preset: QualityPreset): void {
    this.currentPreset = preset;
    const cfg = QUALITY_PRESETS[preset];

    this.renderer.shadowMap.enabled = cfg.shadows;
    this.renderer.toneMappingExposure = cfg.exposure;
    this._bloomPass.enabled = cfg.bloom;
    this._bloomPass.strength = cfg.bloomStrength;

    if (this._ssrPass) {
      this._ssrPass.enabled = cfg.ssr && (this._ssrPass.selects?.length ?? 0) > 0;
    }

    this._applyShadowSettings(cfg);

    for (const cb of this._onQualityChanged) {
      cb(preset, cfg);
    }
  }

  private _applyShadowSettings(cfg: QualitySettings): void {
    if (!this._sunLight) return;
    this._sunLight.castShadow = cfg.shadows;
    if (cfg.shadows) {
      this._sunLight.shadow.mapSize.set(cfg.shadowMapSize, cfg.shadowMapSize);
      if (this._sunLight.shadow.map) {
        this._sunLight.shadow.map.dispose();
        this._sunLight.shadow.map = null;
      }
      this._sunLight.shadow.needsUpdate = true;
    }
  }

  /** Removes all objects from the scene before loading a new map or returning to menu. */
  clearScene(): void {
    while (this.scene.children.length > 0) {
      const child = this.scene.children[0];
      this.scene.remove(child);
    }
    this._sunLight = null;
    if (this._ssrPass) {
      this._ssrPass.selects = [];
      this._ssrPass.enabled = false;
    }
  }

  /** Renders the scene through the post-processing composer. */
  render(): void {
    this._renderPass.camera = this.camera;
    if (this._ssrPass) this._ssrPass.camera = this.camera;
    // Direct render fallback if composer encounters WebGL quirks, else full pipeline
    this.composer.render();
  }

  /** Updates renderer size, composer passes, and camera aspect on window resize. */
  onResize(): void {
    const width = window.innerWidth;
    const height = Math.max(1, window.innerHeight);

    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    this.composer.setSize(width, height);
    this._bloomPass.setSize(width, height);
    if (this._ssrPass) {
      this._ssrPass.setSize(
        Math.max(1, Math.floor(width * 0.5)),
        Math.max(1, Math.floor(height * 0.5)),
      );
    }
  }

  /** Releases GPU resources and listeners. */
  dispose(): void {
    window.removeEventListener('resize', this._resizeHandler);
    this.clearScene();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
