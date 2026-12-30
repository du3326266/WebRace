/**
 * Map catalog — metadata and track spline definitions for all 5 racing maps.
 *
 * Maps:
 *   1. Green Valley       (dry, daytime mountain loop)
 *   2. Desert Circuit     (dry, fast wide canyon oval with sweepers)
 *   3. City Night Racing  (dry, neon skyscraper circuit)
 *   4. Snow Mountain      (snow, slippery alpine pass)
 *   5. Rainstorm Highway  (wet, stormy high-speed reflective highway)
 *
 * Requirements: 10.1–10.7, 4.1, 4.6
 */

import * as THREE from 'three';
import { SurfaceType } from '../physics/VehicleController';
import { CheckpointDef } from '../track/TrackManager';

export type MapId =
  | 'green-valley'
  | 'desert-circuit'
  | 'city-night'
  | 'snow-mountain'
  | 'rainstorm-highway';

export interface FullMapSpec {
  id: MapId;
  name: string;
  description: string;
  lengthLabel: string;
  difficulty: 'Easy' | 'Medium' | 'Hard' | 'Extreme';
  surfaceType: SurfaceType;
  roadHalfWidth: number;
  defaultLaps: number;
  previewGradient: string;
  accentColor: string;
  ambientColor: number;
  fogColor: number;
  fogDensity: number;
  sunColor: number;
  sunIntensity: number;
  sunDirection: THREE.Vector3;
  skyTopColor: number;
  skyHorizonColor: number;
  cloudColor: number;
  cloudDensity: number;
  stormy?: boolean;
  stars?: boolean;
  terrainKind: 'grass' | 'sand' | 'snow' | 'city' | 'storm';
  roadVariant: 'dry' | 'wet' | 'snow' | 'night' | 'desert';
  weatherMode: 'none' | 'rain' | 'snow' | 'dust';
  splinePoints: [number, number, number][];
  checkpointCount: number;
}

export const MAP_CATALOG: readonly FullMapSpec[] = [
  {
    id: 'green-valley',
    name: 'Green Valley',
    description: 'Flowing daytime mountain loop lined with pine forests and rolling hills.',
    lengthLabel: '2.4 km',
    difficulty: 'Easy',
    surfaceType: 'dry',
    roadHalfWidth: 11.5,
    defaultLaps: 3,
    previewGradient: 'linear-gradient(135deg, #0ea5e9 0%, #22c55e 58%, #14532d 100%)',
    accentColor: '#22c55e',
    ambientColor: 0x9cd3ec,
    fogColor: 0xbde0f4,
    fogDensity: 0.0014,
    sunColor: 0xfff7e6,
    sunIntensity: 2.3,
    sunDirection: new THREE.Vector3(80, 110, 60),
    skyTopColor: 0x1d70c8,
    skyHorizonColor: 0xb8e0f8,
    cloudColor: 0xffffff,
    cloudDensity: 0.42,
    terrainKind: 'grass',
    roadVariant: 'dry',
    weatherMode: 'none',
    splinePoints: [
      [0, 0, 0],
      [0, 0, -140],
      [50, 0, -250],
      [170, 0, -270],
      [260, 0, -190],
      [240, 0, -70],
      [300, 0, 40],
      [250, 0, 170],
      [110, 0, 200],
      [10, 0, 130],
    ],
    checkpointCount: 8,
  },
  {
    id: 'desert-circuit',
    name: 'Desert Circuit',
    description: 'High-speed canyon sweepers flanked by sandstone mesas and swirling dust.',
    lengthLabel: '3.1 km',
    difficulty: 'Medium',
    surfaceType: 'dry',
    roadHalfWidth: 13.0,
    defaultLaps: 3,
    previewGradient: 'linear-gradient(135deg, #f97316 0%, #eab308 55%, #78350f 100%)',
    accentColor: '#f59e0b',
    ambientColor: 0xf4c992,
    fogColor: 0xe6b984,
    fogDensity: 0.0018,
    sunColor: 0xffe4b5,
    sunIntensity: 2.7,
    sunDirection: new THREE.Vector3(120, 95, -40),
    skyTopColor: 0xd97706,
    skyHorizonColor: 0xfde68a,
    cloudColor: 0xffe8c2,
    cloudDensity: 0.25,
    terrainKind: 'sand',
    roadVariant: 'desert',
    weatherMode: 'dust',
    splinePoints: [
      [0, 0, 0],
      [0, 0, -210],
      [120, 0, -320],
      [300, 0, -290],
      [390, 0, -140],
      [350, 0, 70],
      [260, 0, 210],
      [90, 0, 240],
      [-20, 0, 130],
    ],
    checkpointCount: 6,
  },
  {
    id: 'city-night',
    name: 'City Night Racing',
    description: 'Midnight urban circuit blazing with neon signs, streetlights, and skyscrapers.',
    lengthLabel: '2.8 km',
    difficulty: 'Hard',
    surfaceType: 'dry',
    roadHalfWidth: 11.0,
    defaultLaps: 3,
    previewGradient: 'linear-gradient(135deg, #0f172a 0%, #7c3aed 55%, #ec4899 100%)',
    accentColor: '#ec4899',
    ambientColor: 0x3b3f73,
    fogColor: 0x0b0f1e,
    fogDensity: 0.0024,
    sunColor: 0x7dd3fc,
    sunIntensity: 0.65,
    sunDirection: new THREE.Vector3(-40, 100, 30),
    skyTopColor: 0x040712,
    skyHorizonColor: 0x1e1b4b,
    cloudColor: 0x312e81,
    cloudDensity: 0.35,
    stars: true,
    terrainKind: 'city',
    roadVariant: 'night',
    weatherMode: 'none',
    splinePoints: [
      [0, 0, 0],
      [0, 0, -180],
      [110, 0, -220],
      [220, 0, -170],
      [220, 0, -30],
      [330, 0, 20],
      [330, 0, 190],
      [190, 0, 230],
      [60, 0, 180],
      [-10, 0, 120],
    ],
    checkpointCount: 10,
  },
  {
    id: 'snow-mountain',
    name: 'Snow Mountain',
    description: 'Slippery alpine pass with reduced snow traction and icy drifts.',
    lengthLabel: '2.2 km',
    difficulty: 'Hard',
    surfaceType: 'snow',
    roadHalfWidth: 10.5,
    defaultLaps: 3,
    previewGradient: 'linear-gradient(135deg, #64748b 0%, #bae6fd 55%, #f8fafc 100%)',
    accentColor: '#38bdf8',
    ambientColor: 0xcde0f2,
    fogColor: 0xdbeafe,
    fogDensity: 0.0022,
    sunColor: 0xe6f2ff,
    sunIntensity: 1.9,
    sunDirection: new THREE.Vector3(-90, 65, 80),
    skyTopColor: 0x4b749f,
    skyHorizonColor: 0xdcebf7,
    cloudColor: 0xeff6ff,
    cloudDensity: 0.62,
    terrainKind: 'snow',
    roadVariant: 'snow',
    weatherMode: 'snow',
    splinePoints: [
      [0, 0, 0],
      [0, 0, -130],
      [85, 0, -220],
      [200, 0, -170],
      [140, 0, -60],
      [260, 0, 50],
      [190, 0, 170],
      [50, 0, 180],
      [-20, 0, 95],
    ],
    checkpointCount: 7,
  },
  {
    id: 'rainstorm-highway',
    name: 'Rainstorm Highway',
    description: 'Torrential night storm with reflective wet asphalt, lightning, and puddles.',
    lengthLabel: '3.5 km',
    difficulty: 'Extreme',
    surfaceType: 'wet',
    roadHalfWidth: 13.5,
    defaultLaps: 3,
    previewGradient: 'linear-gradient(135deg, #0f172a 0%, #334155 55%, #0ea5e9 100%)',
    accentColor: '#0ea5e9',
    ambientColor: 0x4b5563,
    fogColor: 0x1e293b,
    fogDensity: 0.0032,
    sunColor: 0x94a3b8,
    sunIntensity: 0.85,
    sunDirection: new THREE.Vector3(40, 120, 40),
    skyTopColor: 0x0f172a,
    skyHorizonColor: 0x334155,
    cloudColor: 0x475569,
    cloudDensity: 0.88,
    stormy: true,
    terrainKind: 'storm',
    roadVariant: 'wet',
    weatherMode: 'rain',
    splinePoints: [
      [0, 0, 0],
      [0, 0, -260],
      [90, 0, -370],
      [270, 0, -370],
      [380, 0, -230],
      [360, 0, 10],
      [320, 0, 210],
      [170, 0, 270],
      [20, 0, 190],
    ],
    checkpointCount: 8,
  },
] as const;

export function getMapSpec(id: string): FullMapSpec {
  return MAP_CATALOG.find((m) => m.id === id) ?? MAP_CATALOG[0];
}

/**
 * Generates evenly spaced sequential checkpoints and a dedicated finish line
 * along the closed CatmullRomCurve3 spline.
 */
export function buildMapTrackData(spec: FullMapSpec): {
  splinePoints: THREE.Vector3[];
  checkpoints: CheckpointDef[];
  finishLine: CheckpointDef;
  startPositions: THREE.Vector3[];
  startHeadings: THREE.Vector3[];
} {
  const splinePoints = spec.splinePoints.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(splinePoints, true);

  const checkpoints: CheckpointDef[] = [];
  for (let i = 0; i < spec.checkpointCount; i++) {
    const t = (i + 1) / (spec.checkpointCount + 1);
    const pos = curve.getPoint(t);
    const tangent = curve.getTangent(t).normalize();
    checkpoints.push({
      id: i,
      position: pos,
      normal: tangent,
      width: spec.roadHalfWidth + 1.5,
    });
  }

  // Dedicated finish line right at t = 0
  const flPos = curve.getPoint(0);
  const flTangent = curve.getTangent(0).normalize();
  const finishLine: CheckpointDef = {
    id: spec.checkpointCount,
    position: flPos,
    normal: flTangent,
    width: spec.roadHalfWidth + 2,
  };

  // Staggered 11-car starting grid behind t = 0
  const startPositions: THREE.Vector3[] = [];
  const startHeadings: THREE.Vector3[] = [];
  const len = curve.getLength();
  for (let slot = 0; slot < 11; slot++) {
    const row = Math.floor(slot / 2);
    const col = slot % 2 === 0 ? -1 : 1;
    const distBack = 12 + row * 7.5;
    const t = (1 - (distBack / len) % 1) % 1;
    const center = curve.getPoint(t);
    const tangent = curve.getTangent(t).normalize();
    const right = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
    const lateral = slot === 10 ? 0 : col * 2.8;
    const pos = center.clone().addScaledVector(right, lateral);
    pos.y = 0.5;
    startPositions.push(pos);
    startHeadings.push(tangent);
  }

  return { splinePoints, checkpoints, finishLine, startPositions, startHeadings };
}
