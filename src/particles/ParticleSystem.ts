/**
 * ParticleSystem — GPU-accelerated pooled THREE.Points particle engine with a
 * shared procedural texture atlas.
 *
 * Supports:
 *   - exhaust (intensity proportional to throttle + nitro boost)
 *   - tire smoke (active when driftIntensity > 0.3)
 *   - desert dust (active on Desert Circuit)
 *   - rain (10,000-particle angled wrap-around sheet on Rainstorm Highway)
 *   - snow (gentle drifting snow on Snow Mountain + wheel spray)
 *   - splash (water spray triggered by puddles)
 *   - sparks (20–40 particle collision burst)
 *
 * Requirements: 12.1–12.7
 */

import * as THREE from 'three';
import { createParticleAtlasTexture } from '../rendering/ProceduralTextures';

export type ParticleType = 'exhaust' | 'tiresmoke' | 'dust' | 'rain' | 'snow' | 'spark' | 'splash';

interface ParticleSlot {
  active: boolean;
  age: number;
  maxAge: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  size: number;
  atlasIndex: number;
  baseOpacity: number;
}

class PooledPointsEmitter {
  readonly points: THREE.Points;
  private readonly _maxCount: number;
  private readonly _slots: ParticleSlot[];
  private readonly _positions: Float32Array;
  private readonly _colors: Float32Array;
  private readonly _sizes: Float32Array;
  private readonly _alphas: Float32Array;
  private readonly _atlasIndices: Float32Array;
  private readonly _geometry: THREE.BufferGeometry;
  private _cursor = 0;

  constructor(maxCount: number, atlas: THREE.CanvasTexture, additive = false) {
    this._maxCount = maxCount;
    this._slots = [];
    this._positions = new Float32Array(maxCount * 3);
    this._colors = new Float32Array(maxCount * 3);
    this._sizes = new Float32Array(maxCount);
    this._alphas = new Float32Array(maxCount);
    this._atlasIndices = new Float32Array(maxCount);

    for (let i = 0; i < maxCount; i++) {
      this._slots.push({
        active: false,
        age: 0,
        maxAge: 1,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: 0,
        size: 1,
        atlasIndex: 0,
        baseOpacity: 1,
      });
      this._positions[i * 3 + 1] = -9999;
      this._alphas[i] = 0;
    }

    this._geometry = new THREE.BufferGeometry();
    this._geometry.setAttribute('position', new THREE.BufferAttribute(this._positions, 3));
    this._geometry.setAttribute('aColor', new THREE.BufferAttribute(this._colors, 3));
    this._geometry.setAttribute('aSize', new THREE.BufferAttribute(this._sizes, 1));
    this._geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this._alphas, 1));
    this._geometry.setAttribute('aAtlas', new THREE.BufferAttribute(this._atlasIndices, 1));

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uAtlas: { value: atlas },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        attribute float aAtlas;
        varying vec3 vColor;
        varying float vAlpha;
        varying float vAtlas;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vAtlas = aAtlas;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * (280.0 / max(1.0, -mvPos.z)), 1.0, 96.0);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uAtlas;
        varying vec3 vColor;
        varying float vAlpha;
        varying float vAtlas;
        void main() {
          if (vAlpha <= 0.01) discard;
          float idx = floor(vAtlas + 0.5);
          vec2 offset = vec2(mod(idx, 2.0) * 0.5, floor(idx / 2.0) * 0.5);
          // Flip V inside tile to match canvas top-down coordinates
          vec2 uv = offset + vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y) * 0.5;
          vec4 tex = texture2D(uAtlas, uv);
          gl_FragColor = vec4(vColor * tex.rgb, tex.a * vAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });

    this.points = new THREE.Points(this._geometry, material);
    this.points.frustumCulled = false;
  }

  spawn(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    color: THREE.Color,
    size: number,
    lifetime: number,
    gravity: number,
    atlasIndex: number,
    opacity: number,
  ): void {
    const i = this._cursor;
    this._cursor = (this._cursor + 1) % this._maxCount;

    const slot = this._slots[i];
    slot.active = true;
    slot.age = 0;
    slot.maxAge = Math.max(0.05, lifetime);
    slot.vx = vel.x;
    slot.vy = vel.y;
    slot.vz = vel.z;
    slot.gravity = gravity;
    slot.size = size;
    slot.atlasIndex = atlasIndex;
    slot.baseOpacity = opacity;

    this._positions[i * 3] = pos.x;
    this._positions[i * 3 + 1] = pos.y;
    this._positions[i * 3 + 2] = pos.z;
    this._colors[i * 3] = color.r;
    this._colors[i * 3 + 1] = color.g;
    this._colors[i * 3 + 2] = color.b;
    this._sizes[i] = size;
    this._alphas[i] = opacity;
    this._atlasIndices[i] = atlasIndex;
  }

  update(dt: number): void {
    let dirty = false;
    for (let i = 0; i < this._maxCount; i++) {
      const slot = this._slots[i];
      if (!slot.active) continue;
      dirty = true;
      slot.age += dt;
      if (slot.age >= slot.maxAge) {
        slot.active = false;
        this._alphas[i] = 0;
        this._positions[i * 3 + 1] = -9999;
        continue;
      }

      slot.vy += slot.gravity * dt;
      this._positions[i * 3] += slot.vx * dt;
      this._positions[i * 3 + 1] += slot.vy * dt;
      this._positions[i * 3 + 2] += slot.vz * dt;

      const progress = slot.age / slot.maxAge;
      this._alphas[i] = slot.baseOpacity * (1 - progress);
      if (slot.atlasIndex === 0) {
        // Smoke expands gently as it rises
        this._sizes[i] = slot.size * (1 + progress * 1.4);
      }
    }

    if (dirty) {
      this._geometry.attributes.position.needsUpdate = true;
      this._geometry.attributes.aColor.needsUpdate = true;
      this._geometry.attributes.aSize.needsUpdate = true;
      this._geometry.attributes.aAlpha.needsUpdate = true;
      this._geometry.attributes.aAtlas.needsUpdate = true;
    }
  }

  clear(): void {
    for (let i = 0; i < this._maxCount; i++) {
      this._slots[i].active = false;
      this._alphas[i] = 0;
      this._positions[i * 3 + 1] = -9999;
    }
    this._geometry.attributes.position.needsUpdate = true;
    this._geometry.attributes.aAlpha.needsUpdate = true;
  }

  dispose(): void {
    this._geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}

export class ParticleSystem {
  readonly group = new THREE.Group();
  private readonly _atlas: THREE.CanvasTexture;
  private readonly _smokeEmitter: PooledPointsEmitter;
  private readonly _sparkEmitter: PooledPointsEmitter;
  private _qualityMultiplier = 0.75;

  // Weather wrap-around particle cloud (rain = 10,000 max, snow = 4,000)
  private _weatherPoints: THREE.Points | null = null;
  private _weatherMode: 'none' | 'rain' | 'snow' | 'dust' = 'none';
  private _weatherPositions: Float32Array | null = null;
  private _weatherCount = 0;
  private _weatherBoxSize = 110;
  private _weatherBoxHeight = 45;

  // Temp colors / vectors
  private readonly _tmpPos = new THREE.Vector3();
  private readonly _tmpVel = new THREE.Vector3();
  private readonly _colorWhite = new THREE.Color(0xf1f5f9);
  private readonly _colorGrey = new THREE.Color(0x94a3b8);
  private readonly _colorNitro = new THREE.Color(0x38bdf8);
  private readonly _colorDust = new THREE.Color(0xd9b382);
  private readonly _colorSpark = new THREE.Color(0xffb703);
  private readonly _colorSplash = new THREE.Color(0xcde8ff);
  private readonly _colorSnow = new THREE.Color(0xeef6ff);

  constructor() {
    this._atlas = createParticleAtlasTexture();
    this._smokeEmitter = new PooledPointsEmitter(1600, this._atlas, false);
    this._sparkEmitter = new PooledPointsEmitter(600, this._atlas, true);
    this.group.add(this._smokeEmitter.points);
    this.group.add(this._sparkEmitter.points);
  }

  setQualityMultiplier(mult: number): void {
    this._qualityMultiplier = THREE.MathUtils.clamp(mult, 0.25, 1.0);
    if (this._weatherPoints && this._weatherCount > 0) {
      this._weatherPoints.geometry.setDrawRange(
        0,
        Math.floor(this._weatherCount * this._qualityMultiplier),
      );
    }
  }

  /** Configures map-wide ambient weather particles (rain, snow, desert dust). */
  setWeatherMode(mode: 'none' | 'rain' | 'snow' | 'dust'): void {
    if (this._weatherPoints) {
      this.group.remove(this._weatherPoints);
      this._weatherPoints.geometry.dispose();
      (this._weatherPoints.material as THREE.Material).dispose();
      this._weatherPoints = null;
    }

    this._weatherMode = mode;
    if (mode === 'none') {
      this._weatherCount = 0;
      this._weatherPositions = null;
      return;
    }

    const count = mode === 'rain' ? 10000 : mode === 'snow' ? 3500 : 1200;
    this._weatherCount = count;
    const positions = new Float32Array(count * 3);
    const box = mode === 'rain' ? 120 : 140;
    const h = 48;
    this._weatherBoxSize = box;
    this._weatherBoxHeight = h;

    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * box;
      positions[i * 3 + 1] = Math.random() * h;
      positions[i * 3 + 2] = (Math.random() - 0.5) * box;
    }
    this._weatherPositions = positions;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setDrawRange(0, Math.floor(count * this._qualityMultiplier));

    const mat = new THREE.PointsMaterial({
      color: mode === 'rain' ? 0xcadfff : mode === 'snow' ? 0xf8fbff : 0xdcb98a,
      size: mode === 'rain' ? 0.45 : mode === 'snow' ? 0.65 : 0.9,
      transparent: true,
      opacity: mode === 'rain' ? 0.55 : mode === 'snow' ? 0.78 : 0.28,
      depthWrite: false,
    });

    this._weatherPoints = new THREE.Points(geo, mat);
    this._weatherPoints.frustumCulled = false;
    this.group.add(this._weatherPoints);
  }

  emitExhaust(
    position: THREE.Vector3,
    heading: THREE.Vector3,
    throttle: number,
    nitroActive: boolean,
  ): void {
    const chance = (nitroActive ? 1.0 : throttle * 0.65) * this._qualityMultiplier;
    if (Math.random() > chance) return;

    const count = nitroActive ? 2 : 1;
    for (let i = 0; i < count; i++) {
      this._tmpPos
        .copy(position)
        .addScaledVector(heading, -2.2)
        .add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0.38, (Math.random() - 0.5) * 0.5));
      this._tmpVel
        .copy(heading)
        .multiplyScalar(nitroActive ? -9 : -3)
        .add(new THREE.Vector3((Math.random() - 0.5) * 1.1, 0.8 + Math.random() * 0.8, (Math.random() - 0.5) * 1.1));

      if (nitroActive) {
        this._sparkEmitter.spawn(this._tmpPos, this._tmpVel, this._colorNitro, 1.35, 0.28, 0, 1, 0.95);
      } else {
        const col = throttle > 0.7 ? this._colorGrey : this._colorWhite;
        this._smokeEmitter.spawn(this._tmpPos, this._tmpVel, col, 0.9, 0.55, 0.6, 0, 0.42);
      }
    }
  }

  emitTireSmoke(
    position: THREE.Vector3,
    heading: THREE.Vector3,
    driftIntensity: number,
    surfaceType: 'dry' | 'wet' | 'snow',
  ): void {
    if (driftIntensity <= 0.3) return;
    if (Math.random() > driftIntensity * this._qualityMultiplier) return;

    const right = new THREE.Vector3(-heading.z, 0, heading.x).normalize();
    const color =
      surfaceType === 'snow'
        ? this._colorSnow
        : surfaceType === 'wet'
          ? this._colorSplash
          : this._colorWhite;

    for (const side of [-0.9, 0.9]) {
      this._tmpPos
        .copy(position)
        .addScaledVector(heading, -1.35)
        .addScaledVector(right, side)
        .add(new THREE.Vector3(0, 0.22, 0));
      this._tmpVel.set(
        (Math.random() - 0.5) * 1.5,
        1.1 + Math.random() * 1.0,
        (Math.random() - 0.5) * 1.5,
      );
      this._smokeEmitter.spawn(this._tmpPos, this._tmpVel, color, 1.4, 0.75, 0.2, 0, 0.52 * driftIntensity);
    }
  }

  emitWheelSurfaceSpray(
    position: THREE.Vector3,
    heading: THREE.Vector3,
    speedKmh: number,
    kind: 'dust' | 'snow' | 'splash',
  ): void {
    if (speedKmh < 18) return;
    const chance = Math.min(0.85, speedKmh / 140) * this._qualityMultiplier;
    if (Math.random() > chance) return;

    const right = new THREE.Vector3(-heading.z, 0, heading.x).normalize();
    const side = Math.random() < 0.5 ? -0.9 : 0.9;
    this._tmpPos
      .copy(position)
      .addScaledVector(heading, -1.4)
      .addScaledVector(right, side)
      .add(new THREE.Vector3(0, 0.2, 0));
    this._tmpVel.set(
      (Math.random() - 0.5) * 2.2,
      kind === 'splash' ? 2.8 + Math.random() * 1.6 : 1.0 + Math.random() * 0.9,
      (Math.random() - 0.5) * 2.2,
    );
    const col = kind === 'dust' ? this._colorDust : kind === 'snow' ? this._colorSnow : this._colorSplash;
    this._smokeEmitter.spawn(
      this._tmpPos,
      this._tmpVel,
      col,
      kind === 'splash' ? 0.95 : 1.6,
      kind === 'splash' ? 0.45 : 0.9,
      kind === 'splash' ? -7.5 : -0.3,
      0,
      kind === 'dust' ? 0.36 : 0.46,
    );
  }

  emitSparks(position: THREE.Vector3, normal?: THREE.Vector3): void {
    const count = Math.max(8, Math.round((20 + Math.random() * 20) * this._qualityMultiplier));
    const n = normal ? normal.clone().normalize() : new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < count; i++) {
      this._tmpVel
        .copy(n)
        .multiplyScalar(4 + Math.random() * 6)
        .add(new THREE.Vector3((Math.random() - 0.5) * 9, 2 + Math.random() * 6, (Math.random() - 0.5) * 9));
      this._sparkEmitter.spawn(
        position,
        this._tmpVel,
        this._colorSpark,
        0.9 + Math.random() * 0.6,
        0.25 + Math.random() * 0.3,
        -16,
        1,
        1.0,
      );
    }
  }

  update(dt: number, anchor?: THREE.Vector3): void {
    this._smokeEmitter.update(dt);
    this._sparkEmitter.update(dt);

    if (this._weatherPoints && this._weatherPositions) {
      const pos = this._weatherPositions;
      const half = this._weatherBoxSize * 0.5;
      const h = this._weatherBoxHeight;
      const ax = anchor?.x ?? 0;
      const az = anchor?.z ?? 0;

      const fallSpeed = this._weatherMode === 'rain' ? 38 : this._weatherMode === 'snow' ? 5.5 : 0.8;
      const windX = this._weatherMode === 'rain' ? 6.5 : this._weatherMode === 'snow' ? 1.8 : 4.2;
      const windZ = this._weatherMode === 'rain' ? 3.2 : 1.0;

      const activeCount = Math.floor(this._weatherCount * this._qualityMultiplier);
      for (let i = 0; i < activeCount; i++) {
        let x = pos[i * 3] + windX * dt;
        let y = pos[i * 3 + 1] - fallSpeed * dt;
        let z = pos[i * 3 + 2] + windZ * dt;

        // Wrap around player camera/vehicle anchor
        if (x - ax > half) x -= this._weatherBoxSize;
        if (x - ax < -half) x += this._weatherBoxSize;
        if (z - az > half) z -= this._weatherBoxSize;
        if (z - az < -half) z += this._weatherBoxSize;
        if (y < 0) y += h;
        if (y > h) y -= h;

        pos[i * 3] = x;
        pos[i * 3 + 1] = y;
        pos[i * 3 + 2] = z;
      }
      this._weatherPoints.geometry.attributes.position.needsUpdate = true;
    }
  }

  clear(): void {
    this._smokeEmitter.clear();
    this._sparkEmitter.clear();
  }

  dispose(): void {
    this._smokeEmitter.dispose();
    this._sparkEmitter.dispose();
    this._atlas.dispose();
    this.setWeatherMode('none');
  }
}
