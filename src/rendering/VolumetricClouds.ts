/**
 * Procedural sky dome and volumetric-style layered cloud shader.
 * Switches between ShaderMaterial (High/Ultra) and lightweight billboards
 * (Low/Medium) per quality preset.
 *
 * Requirements: 11.5, 15.1–15.5
 */

import * as THREE from 'three';

export interface SkyConfig {
  topColor: number;
  horizonColor: number;
  cloudColor: number;
  cloudDensity: number; // 0..1
  stormy?: boolean;
  stars?: boolean;
}

export class VolumetricSky {
  readonly group: THREE.Group = new THREE.Group();
  private _domeMat: THREE.ShaderMaterial | null = null;
  private _cloudMat: THREE.ShaderMaterial | null = null;
  private _billboards: THREE.Group = new THREE.Group();
  private _cloudPlane: THREE.Mesh | null = null;
  private _time = 0;

  constructor(config: SkyConfig) {
    // Gradient sky dome
    const domeGeo = new THREE.SphereGeometry(950, 32, 20);
    this._domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTopColor: { value: new THREE.Color(config.topColor) },
        uHorizonColor: { value: new THREE.Color(config.horizonColor) },
        uStars: { value: config.stars ? 1.0 : 0.0 },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform float uStars;
        uniform float uTime;
        varying vec3 vWorldPos;

        float hash(vec3 p) {
          p = fract(p * 0.3183099 + 0.1);
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }

        void main() {
          float h = clamp(vWorldPos.y, 0.0, 1.0);
          vec3 col = mix(uHorizonColor, uTopColor, pow(h, 0.65));
          if (uStars > 0.5 && h > 0.08) {
            float star = step(0.9965, hash(floor(vWorldPos * 220.0)));
            float twinkle = 0.7 + 0.3 * sin(uTime * 2.5 + vWorldPos.x * 90.0);
            col += vec3(star * twinkle * smoothstep(0.08, 0.35, h));
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.group.add(new THREE.Mesh(domeGeo, this._domeMat));

    // Shader volumetric cloud canopy (High / Ultra)
    const cloudGeo = new THREE.PlaneGeometry(1800, 1800, 1, 1);
    cloudGeo.rotateX(Math.PI / 2);
    this._cloudMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uDensity: { value: config.cloudDensity },
        uColor: { value: new THREE.Color(config.cloudColor) },
        uStormy: { value: config.stormy ? 1.0 : 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uDensity;
        uniform vec3 uColor;
        uniform float uStormy;
        varying vec2 vUv;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p *= 2.03;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec2 centered = (vUv - 0.5) * 2.0;
          float radialFade = 1.0 - smoothstep(0.45, 0.98, length(centered));
          vec2 p = vUv * 6.0 + vec2(uTime * (uStormy > 0.5 ? 0.05 : 0.015), uTime * 0.008);
          float n = fbm(p);
          float thresh = mix(0.68, 0.25, uDensity);
          float alpha = smoothstep(thresh, thresh + 0.35, n) * radialFade * mix(0.65, 0.92, uStormy);
          vec3 col = mix(uColor * 0.72, uColor * 1.08, n);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    this._cloudPlane = new THREE.Mesh(cloudGeo, this._cloudMat);
    this._cloudPlane.position.y = 220;
    this.group.add(this._cloudPlane);

    // Lightweight billboard puffs (Low / Medium)
    const puffMat = new THREE.MeshBasicMaterial({
      color: config.cloudColor,
      transparent: true,
      opacity: config.stormy ? 0.65 : 0.45,
      depthWrite: false,
    });
    const puffGeo = new THREE.PlaneGeometry(140, 42);
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      const dist = 340 + (i % 3) * 110;
      const puff = new THREE.Mesh(puffGeo, puffMat);
      puff.position.set(Math.cos(ang) * dist, 180 + (i % 4) * 25, Math.sin(ang) * dist);
      puff.lookAt(0, 180, 0);
      this._billboards.add(puff);
    }
    this._billboards.visible = false;
    this.group.add(this._billboards);
  }

  setUseShaderClouds(useShader: boolean): void {
    if (this._cloudPlane) this._cloudPlane.visible = useShader;
    this._billboards.visible = !useShader;
  }

  update(dt: number, anchor?: THREE.Vector3): void {
    this._time += dt;
    if (this._domeMat) this._domeMat.uniforms.uTime.value = this._time;
    if (this._cloudMat) this._cloudMat.uniforms.uTime.value = this._time;
    if (anchor) {
      this.group.position.set(anchor.x, 0, anchor.z);
    }
  }
}
