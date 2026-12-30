/**
 * Unit tests for surface friction multipliers and their effect on vehicle behaviour.
 *
 * Verifies:
 *  - dry stopping distance < wet stopping distance (Requirement 7.4)
 *  - wet stopping distance < snow stopping distance (Requirement 7.5)
 *  - dry acceleration > wet > snow from rest (Requirement 7.3)
 */

import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  VehicleController,
  VehicleDefinition,
  SURFACE_FRICTION,
  SurfaceType,
} from './VehicleController';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeDef(): VehicleDefinition {
  return {
    id:               'test-car',
    name:             'Test Car',
    mass:             1200,
    maxForce:         8000,
    brakeForce:       12000,
    maxSpeed:         220,
    steerMax:         0.6,
    dragCoefficient:  0.4,
    nitroBoostFactor: 1.5,
    nitroDuration:    3,
    nitroRechargeTime: 8,
    gripDry:          1.0,
    gripWet:          0.65,
    gripSnow:         0.4,
    wheelPositions: [
      new THREE.Vector3(-0.8,  0, -1.2),
      new THREE.Vector3( 0.8,  0, -1.2),
      new THREE.Vector3(-0.8,  0,  1.2),
      new THREE.Vector3( 0.8,  0,  1.2),
    ],
  };
}

/**
 * Simulates braking from `initialSpeedKmh` on a given surface until the
 * vehicle stops (speed ≈ 0) or a tick limit is reached.
 * Returns the total distance covered (metres) during the stop.
 */
function stoppingDistance(initialSpeedKmh: number, surface: SurfaceType): number {
  const vc = new VehicleController(makeDef(), {
    speed: initialSpeedKmh,
    surfaceType: surface,
  });

  let distance = 0;
  const dt = 0.01; // 10 ms ticks for precision
  const maxTicks = 10_000; // safety ceiling (~100 s)

  for (let tick = 0; tick < maxTicks; tick++) {
    const before = vc.state.position.clone();
    vc.update(dt, { throttle: 0, brake: 1, steer: 0, handbrake: false, nitro: false });
    distance += vc.state.position.distanceTo(before);

    // Stopped when speed drops to essentially zero or flips to reverse.
    if (vc.state.speed <= 0) break;
  }

  return distance;
}

/**
 * Simulates full-throttle acceleration from rest on a given surface for
 * exactly `durationSeconds`, returning the final speed in km/h.
 */
function speedAfterAcceleration(durationSeconds: number, surface: SurfaceType): number {
  const vc = new VehicleController(makeDef(), {
    speed: 0,
    surfaceType: surface,
  });

  const dt = 0.01;
  const ticks = Math.round(durationSeconds / dt);

  for (let tick = 0; tick < ticks; tick++) {
    vc.update(dt, { throttle: 1, brake: 0, steer: 0, handbrake: false, nitro: false });
  }

  return vc.state.speed;
}

// ---------------------------------------------------------------------------
// SURFACE_FRICTION constant shape
// ---------------------------------------------------------------------------

describe('SURFACE_FRICTION constant', () => {
  it('exports entries for dry, wet, and snow', () => {
    expect(SURFACE_FRICTION).toHaveProperty('dry');
    expect(SURFACE_FRICTION).toHaveProperty('wet');
    expect(SURFACE_FRICTION).toHaveProperty('snow');
  });

  it('dry has all multipliers equal to 1.0', () => {
    expect(SURFACE_FRICTION.dry.brakeMultiplier).toBe(1.0);
    expect(SURFACE_FRICTION.dry.accelMultiplier).toBe(1.0);
    expect(SURFACE_FRICTION.dry.steerMultiplier).toBe(1.0);
  });

  it('wet multipliers are strictly between 0 and 1 (exclusive)', () => {
    const w = SURFACE_FRICTION.wet;
    expect(w.brakeMultiplier).toBeGreaterThan(0);
    expect(w.brakeMultiplier).toBeLessThan(1);
    expect(w.accelMultiplier).toBeGreaterThan(0);
    expect(w.accelMultiplier).toBeLessThan(1);
    expect(w.steerMultiplier).toBeGreaterThan(0);
    expect(w.steerMultiplier).toBeLessThan(1);
  });

  it('snow multipliers are strictly less than wet multipliers', () => {
    expect(SURFACE_FRICTION.snow.brakeMultiplier).toBeLessThan(SURFACE_FRICTION.wet.brakeMultiplier);
    expect(SURFACE_FRICTION.snow.accelMultiplier).toBeLessThan(SURFACE_FRICTION.wet.accelMultiplier);
    expect(SURFACE_FRICTION.snow.steerMultiplier).toBeLessThan(SURFACE_FRICTION.wet.steerMultiplier);
  });
});

// ---------------------------------------------------------------------------
// setSurfaceType()
// ---------------------------------------------------------------------------

describe('setSurfaceType()', () => {
  it('updates state.surfaceType to the provided value', () => {
    const vc = new VehicleController(makeDef());
    expect(vc.state.surfaceType).toBe('dry');
    vc.setSurfaceType('wet');
    expect(vc.state.surfaceType).toBe('wet');
    vc.setSurfaceType('snow');
    expect(vc.state.surfaceType).toBe('snow');
  });

  it('surface change takes effect on the very next update() tick', () => {
    const vcDry  = new VehicleController(makeDef(), { speed: 0, surfaceType: 'dry' });
    const vcSnow = new VehicleController(makeDef(), { speed: 0, surfaceType: 'dry' });
    vcSnow.setSurfaceType('snow');

    const inp = { throttle: 1, brake: 0, steer: 0, handbrake: false, nitro: false };
    vcDry.update(0.05, inp);
    vcSnow.update(0.05, inp);

    // Dry should have accelerated more than snow after the surface change.
    expect(vcDry.state.speed).toBeGreaterThan(vcSnow.state.speed);
  });
});

// ---------------------------------------------------------------------------
// Stopping distance ordering (Requirements 7.4, 7.5)
// ---------------------------------------------------------------------------

describe('stopping distance ordering', () => {
  const INITIAL_SPEED = 100; // km/h

  it('dry stopping distance < wet stopping distance', () => {
    const dDry = stoppingDistance(INITIAL_SPEED, 'dry');
    const dWet = stoppingDistance(INITIAL_SPEED, 'wet');
    expect(dDry).toBeLessThan(dWet);
  });

  it('wet stopping distance < snow stopping distance', () => {
    const dWet  = stoppingDistance(INITIAL_SPEED, 'wet');
    const dSnow = stoppingDistance(INITIAL_SPEED, 'snow');
    expect(dWet).toBeLessThan(dSnow);
  });

  it('dry stopping distance < snow stopping distance (transitive)', () => {
    const dDry  = stoppingDistance(INITIAL_SPEED, 'dry');
    const dSnow = stoppingDistance(INITIAL_SPEED, 'snow');
    expect(dDry).toBeLessThan(dSnow);
  });
});

// ---------------------------------------------------------------------------
// Acceleration ordering (Requirement 7.3)
// ---------------------------------------------------------------------------

describe('acceleration ordering (1 second of full throttle from rest)', () => {
  it('dry acceleration > wet acceleration', () => {
    const speedDry = speedAfterAcceleration(1, 'dry');
    const speedWet = speedAfterAcceleration(1, 'wet');
    expect(speedDry).toBeGreaterThan(speedWet);
  });

  it('wet acceleration > snow acceleration', () => {
    const speedWet  = speedAfterAcceleration(1, 'wet');
    const speedSnow = speedAfterAcceleration(1, 'snow');
    expect(speedWet).toBeGreaterThan(speedSnow);
  });

  it('dry acceleration > snow acceleration (transitive)', () => {
    const speedDry  = speedAfterAcceleration(1, 'dry');
    const speedSnow = speedAfterAcceleration(1, 'snow');
    expect(speedDry).toBeGreaterThan(speedSnow);
  });
});
