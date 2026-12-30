/**
 * Property-based tests for VehicleController physics (fast-check, ≥100 iterations).
 *
 * Covers:
 *   - Property 1: Input lockout during countdown (Req 3.2)
 *   - Property 4: Monotonic acceleration (Req 6.2)
 *   - Property 5: Monotonic deceleration (Req 6.3)
 *   - Property 6: Nitro charge round-trip (Req 6.5)
 *   - Property 7: Speed-dependent steering monotonicity (Req 7.2)
 *   - Property 8: Surface stopping-distance ordering: snow ≥ wet ≥ dry (Req 7.3–7.5)
 */

import { describe, it, expect, beforeEach } from 'vitest';
import * as fc from 'fast-check';
import * as THREE from 'three';
import {
  VehicleController,
  applyCountdownLockout,
  type SurfaceType,
  type VehicleDefinition,
} from './VehicleController';
import { GameManager } from '../core/GameManager';

function makeDef(overrides: Partial<VehicleDefinition> = {}): VehicleDefinition {
  return {
    id: 'prop-car',
    name: 'Property Car',
    mass: 1200,
    maxForce: 9000,
    brakeForce: 14000,
    maxSpeed: 240,
    steerMax: 0.55,
    dragCoefficient: 0.38,
    nitroBoostFactor: 1.5,
    nitroDuration: 3,
    nitroRechargeTime: 8,
    gripDry: 1.0,
    gripWet: 0.65,
    gripSnow: 0.4,
    wheelPositions: [
      new THREE.Vector3(-0.85, 0, -1.3),
      new THREE.Vector3(0.85, 0, -1.3),
      new THREE.Vector3(-0.85, 0, 1.3),
      new THREE.Vector3(0.85, 0, 1.3),
    ],
    ...overrides,
  };
}

function stoppingDistance(initialSpeedKmh: number, surface: SurfaceType): number {
  const vc = new VehicleController(makeDef(), {
    speed: initialSpeedKmh,
    surfaceType: surface,
    position: new THREE.Vector3(0, 0, 0),
  });
  const dt = 0.01;
  for (let i = 0; i < 3000 && vc.state.speed > 0.1; i++) {
    vc.update(dt, { throttle: 0, brake: 1, steer: 0, handbrake: false, nitro: false });
  }
  return vc.state.position.length();
}

describe('VehicleController property-based tests (fast-check)', () => {
  beforeEach(() => {
    GameManager._resetInstance();
  });

  it('Property 1: any input during countdown leaves speed and position unchanged', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.double({ min: -1, max: 1, noNaN: true }),
        fc.boolean(),
        fc.boolean(),
        fc.double({ min: 0.005, max: 0.05, noNaN: true }),
        (throttle, brake, steer, handbrake, nitro, dt) => {
          const initialPos = new THREE.Vector3(10, 0.5, -20);
          const vc = new VehicleController(makeDef(), {
            position: initialPos.clone(),
            speed: 0,
          });
          const locked = applyCountdownLockout(
            { throttle, brake, steer, handbrake, nitro },
            true,
          );
          vc.update(dt, locked);
          expect(vc.state.speed).toBe(0);
          expect(vc.state.position.x).toBe(initialPos.x);
          expect(vc.state.position.z).toBe(initialPos.z);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('Property 4: monotonic acceleration with full throttle below maxSpeed', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 200, noNaN: true }),
        fc.double({ min: 0.005, max: 0.05, noNaN: true }),
        fc.constantFrom<SurfaceType>('dry', 'wet', 'snow'),
        (speed, dt, surfaceType) => {
          const vc = new VehicleController(makeDef(), { speed, surfaceType });
          const next = vc.update(dt, {
            throttle: 1,
            brake: 0,
            steer: 0,
            handbrake: false,
            nitro: false,
          });
          expect(next.speed).toBeGreaterThan(speed);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('Property 5: monotonic deceleration with zero inputs when moving forward', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 1, max: 240, noNaN: true }),
        fc.double({ min: 0.005, max: 0.05, noNaN: true }),
        fc.constantFrom<SurfaceType>('dry', 'wet', 'snow'),
        (speed, dt, surfaceType) => {
          const vc = new VehicleController(makeDef(), { speed, surfaceType });
          const next = vc.update(dt, {
            throttle: 0,
            brake: 0,
            steer: 0,
            handbrake: false,
            nitro: false,
          });
          expect(next.speed).toBeLessThan(speed);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('Property 6: nitro charge round-trip (activate → deplete → recharge = 1.0)', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 1.0, max: 5.0, noNaN: true }),
        fc.double({ min: 2.0, max: 12.0, noNaN: true }),
        (nitroDuration, nitroRechargeTime) => {
          GameManager._resetInstance();
          const vc = new VehicleController(
            makeDef({ nitroDuration, nitroRechargeTime }),
            { nitroCharge: 1 },
          );
          const dt = 0.02;
          const depleteSteps = Math.ceil(nitroDuration / dt) + 5;
          for (let i = 0; i < depleteSteps; i++) {
            vc.update(dt, { throttle: 1, brake: 0, steer: 0, handbrake: false, nitro: true });
            if (!vc.isNitroActive) break;
          }
          expect(vc.state.nitroCharge).toBe(0);
          expect(vc.isNitroActive).toBe(false);

          const rechargeSteps = Math.ceil(nitroRechargeTime / dt) + 2;
          for (let i = 0; i < rechargeSteps; i++) {
            vc.update(dt, { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false });
          }
          expect(vc.state.nitroCharge).toBe(1);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('Property 7: speed-dependent steering magnitude is monotonically non-increasing', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.01, max: 1, noNaN: true }),
        fc.double({ min: 0, max: 240, noNaN: true }),
        fc.double({ min: 0, max: 240, noNaN: true }),
        fc.constantFrom<SurfaceType>('dry', 'wet', 'snow'),
        (steer, sA, sB, surfaceType) => {
          const s1 = Math.min(sA, sB);
          const s2 = Math.max(sA, sB);
          const vc = new VehicleController(makeDef(), { surfaceType });
          const e1 = Math.abs(vc.getEffectiveSteer(steer, s1));
          const e2 = Math.abs(vc.getEffectiveSteer(steer, s2));
          expect(e1).toBeGreaterThanOrEqual(e2 - 1e-12);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('Property 8: surface stopping-distance ordering snow >= wet >= dry', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 20, max: 220, noNaN: true }),
        (initialSpeed) => {
          const dDry = stoppingDistance(initialSpeed, 'dry');
          const dWet = stoppingDistance(initialSpeed, 'wet');
          const dSnow = stoppingDistance(initialSpeed, 'snow');
          expect(dSnow).toBeGreaterThanOrEqual(dWet - 1e-6);
          expect(dWet).toBeGreaterThanOrEqual(dDry - 1e-6);
        },
      ),
      { numRuns: 100 },
    );
  });
});
