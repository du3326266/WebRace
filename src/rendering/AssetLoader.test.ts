/**
 * Unit tests for AssetLoader.
 *
 * Requirements: 16.1, 16.3
 *
 * Because GLTFLoader and RGBELoader make XHR / fetch calls that are not
 * available in Vitest's Node environment, we stub both loaders at the module
 * level before the class is instantiated. This lets us verify all of
 * AssetLoader's own logic (progress accounting, event emission, caching,
 * disposal, error resilience) without hitting the network.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GameManager, GAME_EVENTS } from '../core/GameManager';

// ---------------------------------------------------------------------------
// Loader stubs — must be hoisted before AssetLoader is imported.
// ---------------------------------------------------------------------------

// Minimal fake GLTF result.
const makeGltfScene = () => new THREE.Group();

// Tracks calls so individual tests can resolve / reject on demand.
let gltfLoadCalls: Array<{
  path: string;
  onLoad: (gltf: { scene: THREE.Group }) => void;
  onError: (err: unknown) => void;
}> = [];

let rgbeLoadCalls: Array<{
  path: string;
  onLoad: (tex: THREE.DataTexture) => void;
  onError: (err: unknown) => void;
}> = [];

vi.mock('three/addons/loaders/GLTFLoader.js', () => ({
  GLTFLoader: class {
    load(
      path: string,
      onLoad: (gltf: { scene: THREE.Group }) => void,
      _onProgress: unknown,
      onError: (err: unknown) => void,
    ) {
      gltfLoadCalls.push({ path, onLoad, onError });
    }
  },
}));

vi.mock('three/addons/loaders/RGBELoader.js', () => ({
  RGBELoader: class {
    load(
      path: string,
      onLoad: (tex: THREE.DataTexture) => void,
      _onProgress: unknown,
      onError: (err: unknown) => void,
    ) {
      rgbeLoadCalls.push({ path, onLoad, onError });
    }
  },
}));

// Import after mocks are hoisted.
import { AssetLoader, AssetManifest } from './AssetLoader';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Flush a fake GLB load as a success. */
function resolveGltf(index: number) {
  const call = gltfLoadCalls[index]!;
  const scene = makeGltfScene();
  // GLTFLoader returns { scene } not the Group directly; our loader accesses
  // gltf.scene and clones it.
  call.onLoad({ scene });
}

/** Flush a fake GLB load as a failure. */
function rejectGltf(index: number, err = new Error('gltf load failed')) {
  gltfLoadCalls[index]!.onError(err);
}

/** Flush a fake HDR load as a success. */
function resolveRgbe(index: number) {
  const call = rgbeLoadCalls[index]!;
  const tex = new THREE.DataTexture();
  call.onLoad(tex);
}

/** Flush a fake HDR load as a failure. */
function rejectRgbe(index: number, err = new Error('rgbe load failed')) {
  rgbeLoadCalls[index]!.onError(err);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('AssetLoader', () => {
  beforeEach(() => {
    // Reset singleton and call queues before each test.
    AssetLoader._resetInstance();
    GameManager._resetInstance();
    gltfLoadCalls = [];
    rgbeLoadCalls = [];
  });

  // -------------------------------------------------------------------------
  // Singleton
  // -------------------------------------------------------------------------

  it('returns the same instance on repeated calls', () => {
    const a = AssetLoader.getInstance();
    const b = AssetLoader.getInstance();
    expect(a).toBe(b);
  });

  // -------------------------------------------------------------------------
  // Empty manifest
  // -------------------------------------------------------------------------

  it('resolves immediately with empty maps when manifest has no assets', async () => {
    const loader = AssetLoader.getInstance();
    const progressValues: number[] = [];

    const result = await loader.load(
      { glb: [], hdr: [], audio: [] },
      (pct) => progressValues.push(pct),
    );

    expect(result.models.size).toBe(0);
    expect(result.textures.size).toBe(0);
    // Progress should jump straight to 100.
    expect(progressValues).toEqual([100]);
  });

  // -------------------------------------------------------------------------
  // GLB loading
  // -------------------------------------------------------------------------

  it('stores a loaded GLB model keyed by its path', async () => {
    const loader = AssetLoader.getInstance();
    const manifest: AssetManifest = { glb: ['models/car.glb'], hdr: [], audio: [] };

    const promise = loader.load(manifest);

    // Flush the pending loader call.
    resolveGltf(0);

    const { models } = await promise;
    expect(models.has('models/car.glb')).toBe(true);
    expect(models.get('models/car.glb')).toBeInstanceOf(THREE.Group);
  });

  it('caches the GLB so getModel returns it after load', async () => {
    const loader = AssetLoader.getInstance();
    const manifest: AssetManifest = { glb: ['models/track.glb'], hdr: [], audio: [] };

    const promise = loader.load(manifest);
    resolveGltf(0);
    await promise;

    expect(loader.getModel('models/track.glb')).toBeInstanceOf(THREE.Group);
  });

  it('returns undefined from getModel for an unknown path', () => {
    const loader = AssetLoader.getInstance();
    expect(loader.getModel('nope.glb')).toBeUndefined();
  });

  // -------------------------------------------------------------------------
  // HDR loading
  // -------------------------------------------------------------------------

  it('stores a loaded HDR texture keyed by its path', async () => {
    const loader = AssetLoader.getInstance();
    const manifest: AssetManifest = { glb: [], hdr: ['env/sky.hdr'], audio: [] };

    const promise = loader.load(manifest);
    resolveRgbe(0);
    const { textures } = await promise;

    expect(textures.has('env/sky.hdr')).toBe(true);
    expect(textures.get('env/sky.hdr')).toBeInstanceOf(THREE.DataTexture);
  });

  it('sets EquirectangularReflectionMapping on loaded HDR textures', async () => {
    const loader = AssetLoader.getInstance();
    const manifest: AssetManifest = { glb: [], hdr: ['env/sky.hdr'], audio: [] };

    const promise = loader.load(manifest);
    resolveRgbe(0);
    const { textures } = await promise;

    expect(textures.get('env/sky.hdr')!.mapping).toBe(
      THREE.EquirectangularReflectionMapping,
    );
  });

  it('caches the HDR so getTexture returns it after load', async () => {
    const loader = AssetLoader.getInstance();
    const manifest: AssetManifest = { glb: [], hdr: ['env/sky.hdr'], audio: [] };

    const promise = loader.load(manifest);
    resolveRgbe(0);
    await promise;

    expect(loader.getTexture('env/sky.hdr')).toBeInstanceOf(THREE.DataTexture);
  });

  it('returns undefined from getTexture for an unknown path', () => {
    const loader = AssetLoader.getInstance();
    expect(loader.getTexture('nope.hdr')).toBeUndefined();
  });

  // -------------------------------------------------------------------------
  // Progress accounting
  // -------------------------------------------------------------------------

  it('calls onProgress after each asset with the correct cumulative percentage', async () => {
    const loader = AssetLoader.getInstance();
    const manifest: AssetManifest = {
      glb: ['a.glb', 'b.glb'],
      hdr: ['c.hdr'],
      audio: [],
    };
    const progressValues: number[] = [];

    const promise = loader.load(manifest, (pct) => progressValues.push(pct));

    // Resolve in order: first GLB, second GLB, HDR.
    // total = 3; each step adds 1/3 * 100.
    resolveGltf(0);
    // Flush microtasks so the .then() inside load() runs.
    await Promise.resolve();

    resolveGltf(1);
    await Promise.resolve();

    resolveRgbe(0);
    await promise;

    expect(progressValues).toHaveLength(3);
    expect(progressValues[0]).toBeCloseTo(100 / 3);
    expect(progressValues[1]).toBeCloseTo(200 / 3);
    expect(progressValues[2]).toBeCloseTo(100);
  });

  it('emits ASSET_LOAD_PROGRESS on the GameManager event bus', async () => {
    const loader = AssetLoader.getInstance();
    const gm = GameManager.getInstance();
    const emittedPayloads: unknown[] = [];

    gm.on(GAME_EVENTS.ASSET_LOAD_PROGRESS, (payload) =>
      emittedPayloads.push(payload),
    );

    const manifest: AssetManifest = { glb: ['x.glb'], hdr: [], audio: [] };
    const promise = loader.load(manifest);
    resolveGltf(0);
    await promise;

    expect(emittedPayloads).toHaveLength(1);
    expect(emittedPayloads[0]).toEqual({ pct: 100 });
  });

  // -------------------------------------------------------------------------
  // Error resilience
  // -------------------------------------------------------------------------

  it('continues loading remaining assets when one GLB fails', async () => {
    const loader = AssetLoader.getInstance();
    const manifest: AssetManifest = {
      glb: ['bad.glb', 'good.glb'],
      hdr: [],
      audio: [],
    };

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const promise = loader.load(manifest);

    rejectGltf(0); // bad.glb fails
    resolveGltf(1); // good.glb succeeds

    const { models } = await promise;

    // Only the successful asset should be in the map.
    expect(models.has('bad.glb')).toBe(false);
    expect(models.has('good.glb')).toBe(true);

    consoleSpy.mockRestore();
  });

  it('continues loading remaining assets when one HDR fails', async () => {
    const loader = AssetLoader.getInstance();
    const manifest: AssetManifest = {
      glb: [],
      hdr: ['bad.hdr', 'good.hdr'],
      audio: [],
    };

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const promise = loader.load(manifest);

    rejectRgbe(0);
    resolveRgbe(1);

    const { textures } = await promise;

    expect(textures.has('bad.hdr')).toBe(false);
    expect(textures.has('good.hdr')).toBe(true);

    consoleSpy.mockRestore();
  });

  it('still increments progress after a failed asset', async () => {
    const loader = AssetLoader.getInstance();
    const manifest: AssetManifest = { glb: ['fail.glb'], hdr: [], audio: [] };
    const progressValues: number[] = [];

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const promise = loader.load(manifest, (pct) => progressValues.push(pct));
    rejectGltf(0);
    await promise;

    // Progress must still reach 100 %.
    expect(progressValues).toEqual([100]);

    consoleSpy.mockRestore();
  });

  // -------------------------------------------------------------------------
  // Audio paths
  // -------------------------------------------------------------------------

  it('ignores audio paths — they do not appear in models or textures', async () => {
    const loader = AssetLoader.getInstance();
    const manifest: AssetManifest = {
      glb: [],
      hdr: [],
      audio: ['sounds/engine.ogg', 'sounds/music.mp3'],
    };

    const result = await loader.load(manifest);

    expect(result.models.size).toBe(0);
    expect(result.textures.size).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Mixed manifest (GLB + HDR together)
  // -------------------------------------------------------------------------

  it('loads GLB and HDR assets from the same manifest call', async () => {
    const loader = AssetLoader.getInstance();
    const manifest: AssetManifest = {
      glb: ['scene.glb'],
      hdr: ['sky.hdr'],
      audio: [],
    };

    const promise = loader.load(manifest);

    resolveGltf(0);
    resolveRgbe(0);

    const { models, textures } = await promise;

    expect(models.has('scene.glb')).toBe(true);
    expect(textures.has('sky.hdr')).toBe(true);
  });

  // -------------------------------------------------------------------------
  // Disposal
  // -------------------------------------------------------------------------

  it('clears all caches after dispose()', async () => {
    const loader = AssetLoader.getInstance();
    const manifest: AssetManifest = {
      glb: ['scene.glb'],
      hdr: ['sky.hdr'],
      audio: [],
    };

    const promise = loader.load(manifest);
    resolveGltf(0);
    resolveRgbe(0);
    await promise;

    loader.dispose();

    expect(loader.getModel('scene.glb')).toBeUndefined();
    expect(loader.getTexture('sky.hdr')).toBeUndefined();
  });

  it('calls dispose() on textures when dispose() is called', async () => {
    const loader = AssetLoader.getInstance();
    const manifest: AssetManifest = { glb: [], hdr: ['sky.hdr'], audio: [] };

    const promise = loader.load(manifest);

    // Capture the texture that will be passed to onLoad so we can spy on it.
    let capturedTexture: THREE.DataTexture | null = null;
    const originalResolve = rgbeLoadCalls; // will be populated after load() is called

    // Flush the RGBE call and capture the texture instance.
    const tex = new THREE.DataTexture();
    const disposeSpy = vi.spyOn(tex, 'dispose');
    rgbeLoadCalls[0]!.onLoad(tex);
    capturedTexture = tex;

    await promise;

    expect(capturedTexture).not.toBeNull();
    loader.dispose();
    expect(disposeSpy).toHaveBeenCalledOnce();

    // Keep originalResolve reference used (avoid unused var lint).
    void originalResolve;
  });
});
