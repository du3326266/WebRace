/**
 * AssetLoader — loads GLB models and HDR environment textures.
 *
 * Tracks per-asset load progress and emits aggregate percentage via
 * GameManager's event bus so the loading screen can update its progress bar.
 *
 * Requirements: 16.1, 16.3
 */

import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import * as THREE from 'three';
import { GameManager, GAME_EVENTS } from '../core/GameManager';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** Describes which assets to load for a given map/session. */
export interface AssetManifest {
  /** Paths to GLB model files. */
  glb: string[];
  /** Paths to HDR environment texture files. */
  hdr: string[];
  /**
   * Paths to audio files.
   * Stored here for completeness; actual decoding is handled by AudioManager
   * (task 9.1). AssetLoader does not load audio — it only records the paths.
   */
  audio: string[];
}

/** Container for all assets loaded from a manifest. */
export interface LoadedAssets {
  /** GLB scenes keyed by the original path string. */
  models: Map<string, THREE.Group>;
  /** HDR textures keyed by the original path string. */
  textures: Map<string, THREE.DataTexture>;
}

// ---------------------------------------------------------------------------
// AssetLoader singleton
// ---------------------------------------------------------------------------

export class AssetLoader {
  private static _instance: AssetLoader | null = null;

  private readonly _models: Map<string, THREE.Group> = new Map();
  private readonly _textures: Map<string, THREE.DataTexture> = new Map();

  private readonly _gltfLoader: GLTFLoader = new GLTFLoader();
  private readonly _rgbeLoader: RGBELoader = new RGBELoader();

  private constructor() {}

  /** Returns the shared singleton instance. */
  static getInstance(): AssetLoader {
    if (!AssetLoader._instance) {
      AssetLoader._instance = new AssetLoader();
    }
    return AssetLoader._instance;
  }

  /**
   * Resets the singleton — intended for testing only.
   * @internal
   */
  static _resetInstance(): void {
    AssetLoader._instance = null;
  }

  // -------------------------------------------------------------------------
  // Core load method
  // -------------------------------------------------------------------------

  /**
   * Loads all GLB and HDR assets listed in the manifest.
   *
   * - After each asset resolves (or fails), increments the completed counter,
   *   computes `pct = completed / total * 100`, calls `onProgress(pct)`, and
   *   emits `GAME_EVENTS.ASSET_LOAD_PROGRESS` with `{ pct }`.
   * - If an individual asset fails to load, the error is logged to the
   *   console and loading continues with the remaining assets (the returned
   *   map will simply be missing that entry).
   * - Audio paths in the manifest are ignored here (see AudioManager).
   *
   * @param manifest  Describes all assets to load.
   * @param onProgress  Optional callback receiving aggregate percentage (0–100).
   * @returns Resolves with `{ models, textures }` when every asset attempt completes.
   */
  load(
    manifest: AssetManifest,
    onProgress?: (pct: number) => void,
  ): Promise<LoadedAssets> {
    const models: Map<string, THREE.Group> = new Map();
    const textures: Map<string, THREE.DataTexture> = new Map();

    const total = manifest.glb.length + manifest.hdr.length;

    // If there is nothing to load, resolve immediately with 100 %.
    if (total === 0) {
      this._reportProgress(100, onProgress);
      return Promise.resolve({ models, textures });
    }

    let completed = 0;

    const reportNext = () => {
      completed += 1;
      const pct = (completed / total) * 100;
      this._reportProgress(pct, onProgress);
    };

    // Build one promise per GLB.
    const glbPromises = manifest.glb.map((path) =>
      this._loadGLB(path)
        .then((group) => {
          models.set(path, group);
          // Also cache in the persistent store for later retrieval.
          this._models.set(path, group);
        })
        .catch((err: unknown) => {
          console.error(`[AssetLoader] Failed to load GLB: ${path}`, err);
        })
        .finally(reportNext),
    );

    // Build one promise per HDR.
    const hdrPromises = manifest.hdr.map((path) =>
      this._loadHDR(path)
        .then((texture) => {
          textures.set(path, texture);
          // Also cache in the persistent store for later retrieval.
          this._textures.set(path, texture);
        })
        .catch((err: unknown) => {
          console.error(`[AssetLoader] Failed to load HDR: ${path}`, err);
        })
        .finally(reportNext),
    );

    return Promise.all([...glbPromises, ...hdrPromises]).then(() => ({
      models,
      textures,
    }));
  }

  // -------------------------------------------------------------------------
  // Per-type internal loaders
  // -------------------------------------------------------------------------

  /** Wraps GLTFLoader in a Promise; returns a cloned scene Group. */
  private _loadGLB(path: string): Promise<THREE.Group> {
    return new Promise<THREE.Group>((resolve, reject) => {
      this._gltfLoader.load(
        path,
        (gltf) => {
          // Clone so callers can place multiple instances without sharing state.
          resolve(gltf.scene.clone());
        },
        undefined, // per-asset xhr progress not used here (we track at manifest level)
        (err) => reject(err),
      );
    });
  }

  /** Wraps RGBELoader in a Promise; sets equirectangular mapping on the texture. */
  private _loadHDR(path: string): Promise<THREE.DataTexture> {
    return new Promise<THREE.DataTexture>((resolve, reject) => {
      this._rgbeLoader.load(
        path,
        (texture) => {
          texture.mapping = THREE.EquirectangularReflectionMapping;
          resolve(texture);
        },
        undefined,
        (err) => reject(err),
      );
    });
  }

  // -------------------------------------------------------------------------
  // Progress reporting
  // -------------------------------------------------------------------------

  /** Calls the optional callback and emits the event bus notification. */
  private _reportProgress(pct: number, onProgress?: (pct: number) => void): void {
    onProgress?.(pct);
    GameManager.getInstance().emit(GAME_EVENTS.ASSET_LOAD_PROGRESS, { pct });
  }

  // -------------------------------------------------------------------------
  // Cache accessors
  // -------------------------------------------------------------------------

  /**
   * Returns a previously loaded GLB model group, or `undefined` if not found.
   * The returned group is the cached clone; call `.clone()` again if you need
   * a fresh independent copy.
   */
  getModel(path: string): THREE.Group | undefined {
    return this._models.get(path);
  }

  /**
   * Returns a previously loaded HDR texture, or `undefined` if not found.
   */
  getTexture(path: string): THREE.DataTexture | undefined {
    return this._textures.get(path);
  }

  // -------------------------------------------------------------------------
  // Disposal
  // -------------------------------------------------------------------------

  /**
   * Disposes all cached textures and traverses every cached model geometry,
   * calling `dispose()` on each `BufferGeometry` and `Material` encountered.
   * Clears both internal caches afterward.
   */
  dispose(): void {
    // Dispose all textures.
    for (const texture of this._textures.values()) {
      texture.dispose();
    }
    this._textures.clear();

    // Dispose all model geometries and materials.
    for (const group of this._models.values()) {
      group.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry?.dispose();

          const materials = Array.isArray(object.material)
            ? object.material
            : [object.material];

          for (const mat of materials) {
            if (mat && typeof (mat as THREE.Material).dispose === 'function') {
              (mat as THREE.Material).dispose();
            }
          }
        }
      });
    }
    this._models.clear();
  }
}
