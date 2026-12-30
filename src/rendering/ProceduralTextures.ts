/**
 * Procedural PBR texture generator — creates seamless diffuse, normal,
 * roughness, and AO CanvasTextures for roads, terrain, markings, and neon signs.
 *
 * Requirements: 11.2, 11.3
 */

import * as THREE from 'three';

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Converts a grayscale height canvas into a tangent-space normal map texture. */
function heightToNormalTexture(heightCanvas: HTMLCanvasElement, strength = 2.0): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const hCtx = heightCanvas.getContext('2d')!;
  const src = hCtx.getImageData(0, 0, w, h).data;

  const [nCanvas, nCtx] = makeCanvas(w, h);
  const dst = nCtx.createImageData(w, h);

  const sample = (x: number, y: number): number => {
    const cx = ((x % w) + w) % w;
    const cy = ((y % h) + h) % h;
    return src[(cy * w + cx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, nz);
      const i = (y * w + x) * 4;
      dst.data[i] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      dst.data[i + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      dst.data[i + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      dst.data[i + 3] = 255;
    }
  }
  nCtx.putImageData(dst, 0, 0);

  const tex = new THREE.CanvasTexture(nCanvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function finalizeTexture(canvas: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates PBR textures for a racing road surface.
 * UV convention: U runs across the road width (0..1), V tiles along length.
 */
export function createRoadTextures(
  variant: 'dry' | 'wet' | 'snow' | 'night' | 'desert',
): PBRTextureSet {
  const size = 512;
  const rand = seededRand(variant.charCodeAt(0) * 1337);

  const [diffC, diff] = makeCanvas(size, size);
  const [heightC, height] = makeCanvas(size, size);
  const [roughC, rough] = makeCanvas(size, size);
  const [aoC, ao] = makeCanvas(size, size);

  const baseColor =
    variant === 'snow'
      ? '#cfdbe6'
      : variant === 'wet'
        ? '#262b33'
        : variant === 'night'
          ? '#1f232c'
          : variant === 'desert'
            ? '#47433e'
            : '#33363c';

  diff.fillStyle = baseColor;
  diff.fillRect(0, 0, size, size);

  height.fillStyle = '#808080';
  height.fillRect(0, 0, size, size);

  const baseRough =
    variant === 'wet' ? '#404040' : variant === 'night' ? '#707070' : variant === 'snow' ? '#c8c8c8' : '#b8b8b8';
  rough.fillStyle = baseRough;
  rough.fillRect(0, 0, size, size);

  ao.fillStyle = '#ffffff';
  ao.fillRect(0, 0, size, size);

  // Subtle grain / asphalt aggregate
  for (let i = 0; i < 6500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1 + rand() * 2.5;
    const shade = Math.floor(rand() * 45 - 22);
    if (variant === 'snow') {
      diff.fillStyle = `rgba(${215 + shade}, ${225 + shade}, ${238 + shade}, 0.25)`;
    } else {
      const c = 52 + shade;
      diff.fillStyle = `rgba(${c}, ${c + 2}, ${c + 5}, 0.32)`;
    }
    diff.fillRect(x, y, r, r);

    const h = 128 + shade * 2;
    height.fillStyle = `rgb(${h},${h},${h})`;
    height.fillRect(x, y, r, r);
  }

  // Slight AO darkening near road edges
  const leftGrad = ao.createLinearGradient(0, 0, 70, 0);
  leftGrad.addColorStop(0, 'rgba(90,90,90,0.6)');
  leftGrad.addColorStop(1, 'rgba(255,255,255,0)');
  ao.fillStyle = leftGrad;
  ao.fillRect(0, 0, 70, size);

  const rightGrad = ao.createLinearGradient(size, 0, size - 70, 0);
  rightGrad.addColorStop(0, 'rgba(90,90,90,0.6)');
  rightGrad.addColorStop(1, 'rgba(255,255,255,0)');
  ao.fillStyle = rightGrad;
  ao.fillRect(size - 70, 0, 70, size);

  // Tire tracks in lanes
  diff.fillStyle = variant === 'snow' ? 'rgba(130, 145, 160, 0.28)' : 'rgba(15, 17, 20, 0.22)';
  rough.fillStyle = variant === 'wet' ? 'rgba(30,30,30,0.55)' : 'rgba(130,130,130,0.3)';
  for (const laneX of [size * 0.28, size * 0.36, size * 0.64, size * 0.72]) {
    diff.fillRect(laneX - 8, 0, 16, size);
    rough.fillRect(laneX - 8, 0, 16, size);
  }

  // Puddle sheen on wet road
  if (variant === 'wet') {
    for (let i = 0; i < 12; i++) {
      const px = 70 + rand() * (size - 140);
      const py = rand() * size;
      const rx = 25 + rand() * 55;
      const ry = 35 + rand() * 75;
      const grad = rough.createRadialGradient(px, py, 2, px, py, Math.max(rx, ry));
      grad.addColorStop(0, 'rgba(10,10,10,0.95)');
      grad.addColorStop(1, 'rgba(64,64,64,0)');
      rough.fillStyle = grad;
      rough.beginPath();
      rough.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      rough.fill();

      diff.fillStyle = 'rgba(20, 28, 38, 0.35)';
      diff.beginPath();
      diff.ellipse(px, py, rx * 0.9, ry * 0.9, 0, 0, Math.PI * 2);
      diff.fill();
    }
  }

  // Red & white (or icy blue/white) racing curbs on outer edges
  const stripeCount = 8;
  const stripeH = size / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    const isAlt = i % 2 === 0;
    const curbColor =
      variant === 'snow'
        ? isAlt ? '#3a86ff' : '#eef4fa'
        : variant === 'night'
          ? isAlt ? '#ff006e' : '#00f5d4'
          : isAlt ? '#d62828' : '#f1f5f9';
    diff.fillStyle = curbColor;
    diff.fillRect(0, i * stripeH, 26, stripeH);
    diff.fillRect(size - 26, i * stripeH, 26, stripeH);

    height.fillStyle = '#bcbcbc';
    height.fillRect(0, i * stripeH, 26, stripeH);
    height.fillRect(size - 26, i * stripeH, 26, stripeH);
  }

  // Solid white shoulder lines
  diff.fillStyle = 'rgba(245, 247, 250, 0.9)';
  diff.fillRect(34, 0, 8, size);
  diff.fillRect(size - 42, 0, 8, size);

  // Dashed center line
  diff.fillStyle = variant === 'night' ? '#ffbe0b' : variant === 'desert' ? '#f4c95d' : 'rgba(255, 255, 255, 0.92)';
  for (let y = 0; y < size; y += 128) {
    diff.fillRect(size / 2 - 5, y + 14, 10, 72);
  }

  // Subtle desert sand drifting on edges
  if (variant === 'desert') {
    const gL = diff.createLinearGradient(20, 0, 120, 0);
    gL.addColorStop(0, 'rgba(218, 175, 118, 0.55)');
    gL.addColorStop(1, 'rgba(218, 175, 118, 0)');
    diff.fillStyle = gL;
    diff.fillRect(20, 0, 100, size);

    const gR = diff.createLinearGradient(size - 20, 0, size - 120, 0);
    gR.addColorStop(0, 'rgba(218, 175, 118, 0.55)');
    gR.addColorStop(1, 'rgba(218, 175, 118, 0)');
    diff.fillStyle = gR;
    diff.fillRect(size - 120, 0, 100, size);
  }

  return {
    map: finalizeTexture(diffC, true),
    normalMap: heightToNormalTexture(heightC, variant === 'wet' ? 1.5 : 2.6),
    roughnessMap: finalizeTexture(roughC, false),
    aoMap: finalizeTexture(aoC, false),
  };
}

/**
 * Generates PBR textures for terrain (grass, sand, snow, city, storm).
 */
export function createTerrainTextures(
  kind: 'grass' | 'sand' | 'snow' | 'city' | 'storm',
): PBRTextureSet {
  const size = 256;
  const rand = seededRand(kind.charCodeAt(1) * 997);

  const [diffC, diff] = makeCanvas(size, size);
  const [heightC, height] = makeCanvas(size, size);
  const [roughC, rough] = makeCanvas(size, size);
  const [aoC, ao] = makeCanvas(size, size);

  const palette: Record<typeof kind, [number, number, number]> = {
    grass: [72, 124, 58],
    sand: [212, 170, 112],
    snow: [222, 232, 242],
    city: [30, 34, 42],
    storm: [48, 56, 54],
  };
  const [r0, g0, b0] = palette[kind];

  diff.fillStyle = `rgb(${r0},${g0},${b0})`;
  diff.fillRect(0, 0, size, size);
  height.fillStyle = '#808080';
  height.fillRect(0, 0, size, size);
  rough.fillStyle = kind === 'snow' ? '#cccccc' : kind === 'city' ? '#909090' : '#dcdcdc';
  rough.fillRect(0, 0, size, size);
  ao.fillStyle = '#f2f2f2';
  ao.fillRect(0, 0, size, size);

  for (let i = 0; i < 3500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 2 + rand() * 8;
    const h = kind === 'sand' ? 1 + rand() * 3 : 2 + rand() * 8;
    const d = Math.floor(rand() * 38 - 19);
    diff.fillStyle = `rgba(${Math.max(0, Math.min(255, r0 + d))},${Math.max(0, Math.min(255, g0 + d))},${Math.max(0, Math.min(255, b0 + d))},0.35)`;
    diff.fillRect(x, y, w, h);

    const hv = 128 + d * 2;
    height.fillStyle = `rgb(${hv},${hv},${hv})`;
    height.fillRect(x, y, w, h);
  }

  if (kind === 'city') {
    diff.strokeStyle = 'rgba(255,255,255,0.06)';
    diff.lineWidth = 2;
    for (let k = 0; k < size; k += 64) {
      diff.beginPath();
      diff.moveTo(k, 0);
      diff.lineTo(k, size);
      diff.stroke();
      diff.beginPath();
      diff.moveTo(0, k);
      diff.lineTo(size, k);
      diff.stroke();
    }
  }

  return {
    map: finalizeTexture(diffC, true),
    normalMap: heightToNormalTexture(heightC, kind === 'sand' ? 3.2 : 2.0),
    roughnessMap: finalizeTexture(roughC, false),
    aoMap: finalizeTexture(aoC, false),
  };
}

/** Checkered finish-line banner texture. */
export function createFinishBannerTexture(label = 'FINISH'): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 128);
  const sq = 32;
  for (let y = 0; y < 128; y += sq) {
    for (let x = 0; x < 512; x += sq) {
      const white = ((x / sq) + (y / sq)) % 2 === 0;
      ctx.fillStyle = white ? '#f8fafc' : '#0f172a';
      ctx.fillRect(x, y, sq, sq);
    }
  }
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.fillRect(140, 26, 232, 76);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 4;
  ctx.strokeRect(140, 26, 232, 76);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 48px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 65);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Window grid texture for city skyscrapers with emissive neon glow. */
export function createBuildingWindowTexture(seed = 1): THREE.CanvasTexture {
  const rand = seededRand(seed * 4129);
  const [canvas, ctx] = makeCanvas(128, 256);
  ctx.fillStyle = '#0e1320';
  ctx.fillRect(0, 0, 128, 256);

  const colors = ['#fef08a', '#38bdf8', '#f472b6', '#a78bfa', '#93c5fd'];
  for (let y = 8; y < 248; y += 16) {
    for (let x = 8; x < 120; x += 16) {
      if (rand() > 0.42) {
        ctx.fillStyle = colors[Math.floor(rand() * colors.length)];
        ctx.globalAlpha = 0.55 + rand() * 0.45;
        ctx.fillRect(x, y, 10, 10);
      } else {
        ctx.fillStyle = '#1e293b';
        ctx.globalAlpha = 0.6;
        ctx.fillRect(x, y, 10, 10);
      }
    }
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Procedural soft radial particle texture atlas (2x2: smoke, spark, rain, snow). */
export function createParticleAtlasTexture(): THREE.CanvasTexture {
  const size = 128;
  const half = size / 2;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  // Tile 0 (top-left): soft smoke puff
  const g0 = ctx.createRadialGradient(half / 2, half / 2, 2, half / 2, half / 2, half / 2);
  g0.addColorStop(0, 'rgba(255,255,255,1)');
  g0.addColorStop(0.5, 'rgba(255,255,255,0.5)');
  g0.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g0;
  ctx.fillRect(0, 0, half, half);

  // Tile 1 (top-right): sharp glowing spark
  const g1 = ctx.createRadialGradient(half * 1.5, half / 2, 1, half * 1.5, half / 2, half * 0.45);
  g1.addColorStop(0, 'rgba(255,255,240,1)');
  g1.addColorStop(0.3, 'rgba(255,180,60,0.9)');
  g1.addColorStop(1, 'rgba(255,80,0,0)');
  ctx.fillStyle = g1;
  ctx.fillRect(half, 0, half, half);

  // Tile 2 (bottom-left): rain streak
  const g2 = ctx.createLinearGradient(half / 2, half, half / 2, size);
  g2.addColorStop(0, 'rgba(220,235,255,0)');
  g2.addColorStop(0.5, 'rgba(220,235,255,0.9)');
  g2.addColorStop(1, 'rgba(220,235,255,0)');
  ctx.fillStyle = g2;
  ctx.fillRect(half * 0.44, half + 4, half * 0.12, half - 8);

  // Tile 3 (bottom-right): soft snowflake
  const g3 = ctx.createRadialGradient(half * 1.5, half * 1.5, 1, half * 1.5, half * 1.5, half * 0.35);
  g3.addColorStop(0, 'rgba(255,255,255,1)');
  g3.addColorStop(0.7, 'rgba(235,245,255,0.7)');
  g3.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g3;
  ctx.fillRect(half, half, half, half);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}
