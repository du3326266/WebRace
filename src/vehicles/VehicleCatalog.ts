/**
 * Vehicle catalog — 4 distinct racing machines with varied physics specs,
 * body silhouettes, and colorways.
 *
 * Requirements: 2.3, 12.1–12.4
 */

import * as THREE from 'three';
import { VehicleDefinition } from '../physics/VehicleController';

export type VehicleId = 'apex-gt' | 'desert-rally' | 'phantom-hyper' | 'vortex-muscle';

export interface VehicleCatalogEntry {
  def: VehicleDefinition;
  primaryColor: number;
  accentColor: number;
  style: 'gt' | 'rally' | 'hyper' | 'muscle';
  description: string;
}

const DEFAULT_WHEELS: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3] = [
  new THREE.Vector3(-0.92, 0.34, -1.32),
  new THREE.Vector3(0.92, 0.34, -1.32),
  new THREE.Vector3(-0.95, 0.36, 1.32),
  new THREE.Vector3(0.95, 0.36, 1.32),
];

export const VEHICLE_CATALOG: readonly VehicleCatalogEntry[] = [
  {
    def: {
      id: 'apex-gt',
      name: 'Apex GT-R',
      mass: 1220,
      maxForce: 9400,
      brakeForce: 14500,
      maxSpeed: 245,
      steerMax: 0.56,
      dragCoefficient: 0.36,
      nitroBoostFactor: 1.55,
      nitroDuration: 3.0,
      nitroRechargeTime: 7.5,
      gripDry: 1.0,
      gripWet: 0.68,
      gripSnow: 0.44,
      wheelPositions: DEFAULT_WHEELS,
    },
    primaryColor: 0xe63946,
    accentColor: 0x1e293b,
    style: 'gt',
    description: 'Balanced grand tourer with crisp cornering and dependable wet grip.',
  },
  {
    def: {
      id: 'phantom-hyper',
      name: 'Phantom V12',
      mass: 1080,
      maxForce: 10600,
      brakeForce: 15800,
      maxSpeed: 280,
      steerMax: 0.52,
      dragCoefficient: 0.31,
      nitroBoostFactor: 1.65,
      nitroDuration: 2.8,
      nitroRechargeTime: 8.5,
      gripDry: 1.05,
      gripWet: 0.62,
      gripSnow: 0.36,
      wheelPositions: DEFAULT_WHEELS,
    },
    primaryColor: 0x00b4d8,
    accentColor: 0xf8fafc,
    style: 'hyper',
    description: 'Ultra-low aerodynamic hypercar built for blistering top speed.',
  },
  {
    def: {
      id: 'desert-rally',
      name: 'Nomad RS',
      mass: 1320,
      maxForce: 9600,
      brakeForce: 13500,
      maxSpeed: 225,
      steerMax: 0.62,
      dragCoefficient: 0.42,
      nitroBoostFactor: 1.5,
      nitroDuration: 3.5,
      nitroRechargeTime: 6.5,
      gripDry: 0.94,
      gripWet: 0.78,
      gripSnow: 0.62,
      wheelPositions: DEFAULT_WHEELS,
    },
    primaryColor: 0xf59e0b,
    accentColor: 0x0f172a,
    style: 'rally',
    description: 'All-terrain rally racer that shines on snow and rain-soaked asphalt.',
  },
  {
    def: {
      id: 'vortex-muscle',
      name: 'Vortex 700',
      mass: 1460,
      maxForce: 11200,
      brakeForce: 13800,
      maxSpeed: 255,
      steerMax: 0.50,
      dragCoefficient: 0.40,
      nitroBoostFactor: 1.7,
      nitroDuration: 3.2,
      nitroRechargeTime: 7.0,
      gripDry: 0.96,
      gripWet: 0.58,
      gripSnow: 0.35,
      wheelPositions: DEFAULT_WHEELS,
    },
    primaryColor: 0x8b5cf6,
    accentColor: 0xfacc15,
    style: 'muscle',
    description: 'Heavyweight torque monster engineered for explosive nitro drifts.',
  },
] as const;

export function getVehicleEntry(id: string): VehicleCatalogEntry {
  return VEHICLE_CATALOG.find((v) => v.def.id === id) ?? VEHICLE_CATALOG[0];
}
