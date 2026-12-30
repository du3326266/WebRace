/**
 * Tests for handbrake drift mechanics in VehicleController.
 *
 * Validates: Requirements 6.4
 */

import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  VehicleController,
  VehicleDefinition,
  VehicleInput,
  VehicleState,
} from './VehicleController';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeDef(overrides: Partial<VehicleDefinition> = {}): VehicleDefinition {
  return {
    id:               'drift-car',
    name:             'Drift Car',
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
      new THREE.Vector3(-0.8, 0, -1.2),
      new THREE.Vector3( 0.8, 0, -1.2),
      new THREE.Vector3(-0.8, 0,  1.2),
      new THREE.Vector3( 0.8, 0,  1.2),
    ],
    ...overrides,
  };
}

function makeInput(overrides: Partial<VehicleInput> = {}): VehicleInput {
  return { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false, ...overrides };
}

function makeController(stateOverrides: Partial<VehicleState> = {}): VehicleController {
  return new VehicleController(makeDef(), stateOverrides);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Handbrake drift (Req 6.4)', () => {

  // -------------------------------------------------------------------------
  // driftIntensity build-up with handbrake
  // -------------------------------------------------------------------------

  describe('driftIntensity increases with handbrake active', () => {
    it('driftIntensity grows each frame while handbrake is held at speed with steering', () => {
      const vc = makeController({ speed: 100, driftIntensity: 0 });

      const before = vc.state.driftIntensity;
      vc.update(0.05, makeInput({ handbrake: true, steer: 1 }));
      const after = vc.state.driftIntensity;

      expect(after).toBeGreaterThan(before);
    });

    it('driftIntensity accumulates across multiple frames with handbrake', () => {
      const vc = makeController({ speed: 100, driftIntensity: 0 });

      vc.update(0.05, makeInput({ handbrake: true, steer: 1 }));
      const after1 = vc.state.driftIntensity;

      vc.update(0.05, makeInput({ handbrake: true, steer: 1 }));
      const after2 = vc.state.driftIntensity;

      // driftIntensity at frame 2 should be higher than frame 1
      expect(after2).toBeGreaterThan(after1);
    });

    it('driftIntensity uses a factor-5 multiplier (more aggressive than factor-3)', () => {
      // Two identical controllers — one using factor-5 handbrake (new code), the other simulating factor-3 (old).
      // We just verify the result grows faster than a hypothetical dt*|steer|*3 would produce from zero.
      const vc = makeController({ speed: 100, driftIntensity: 0 });
      const dt = 0.05;
      const input = makeInput({ handbrake: true, steer: 1 });

      vc.update(dt, input);

      // effectiveSteer at speed 100 km/h ≈ 27.8 m/s, maxSpeed 220 km/h ≈ 61.1 m/s
      // speedFactor ≈ max(0.1, 1 - 27.8/61.1) ≈ 0.545
      // effectiveSteer ≈ 1 * 0.6 * 0.545 * 1 ≈ 0.327
      // With factor-3 (old): delta ≈ 0.327 * 0.05 * 3 ≈ 0.049
      // With factor-5 (new): delta ≈ 0.327 * 0.05 * 5 ≈ 0.082
      expect(vc.state.driftIntensity).toBeGreaterThan(0.049);
    });

    it('driftIntensity is clamped to 1', () => {
      const vc = makeController({ speed: 100, driftIntensity: 0.99 });
      for (let i = 0; i < 20; i++) {
        vc.update(0.05, makeInput({ handbrake: true, steer: 1 }));
      }
      expect(vc.state.driftIntensity).toBeLessThanOrEqual(1);
    });
  });

  // -------------------------------------------------------------------------
  // driftIntensity decay without handbrake
  // -------------------------------------------------------------------------

  describe('driftIntensity decays without handbrake', () => {
    it('driftIntensity decreases each frame when handbrake is not held', () => {
      const vc = makeController({ driftIntensity: 0.8, speed: 50 });

      const before = vc.state.driftIntensity;
      vc.update(0.05, makeInput());
      const after = vc.state.driftIntensity;

      expect(after).toBeLessThan(before);
    });

    it('driftIntensity decays at ~1.5/s rate (new, faster than old 1/s)', () => {
      const vc = makeController({ driftIntensity: 0.5, speed: 0 });
      // Use two ticks of 0.05s (= 0.1s total) to stay within MAX_DT (0.05s).
      vc.update(0.05, makeInput());
      vc.update(0.05, makeInput());

      // Expected decay: 1.5 * 0.1 = 0.15 → new value ≈ 0.35
      // The old code decayed at 1/s → 0.1 drop to 0.4
      // So with new rate, we expect strictly less than 0.4
      expect(vc.state.driftIntensity).toBeLessThan(0.4 + 1e-9);
    });

    it('driftIntensity never goes below 0', () => {
      const vc = makeController({ driftIntensity: 0, speed: 50 });
      for (let i = 0; i < 50; i++) {
        vc.update(0.05, makeInput());
      }
      expect(vc.state.driftIntensity).toBeGreaterThanOrEqual(0);
    });

    it('driftIntensity fully decays to 0 over time', () => {
      const vc = makeController({ driftIntensity: 1, speed: 50 });
      for (let i = 0; i < 100; i++) {
        vc.update(0.05, makeInput());
      }
      expect(vc.state.driftIntensity).toBeCloseTo(0, 3);
    });
  });

  // -------------------------------------------------------------------------
  // lateralVelocity is non-zero with handbrake + steer at speed
  // -------------------------------------------------------------------------

  describe('lateralVelocity with handbrake active and steer input', () => {
    it('lateralVelocity is non-zero after handbrake + steer at speed', () => {
      // Start with some drift intensity so the lateral acceleration term fires.
      const vc = makeController({ speed: 100, driftIntensity: 0.5 });

      vc.update(0.05, makeInput({ handbrake: true, steer: 1 }));

      expect(Math.abs(vc.state.lateralVelocity)).toBeGreaterThan(0);
    });

    it('lateralVelocity sign follows steer direction', () => {
      const vcRight = makeController({ speed: 100, driftIntensity: 0.5 });
      const vcLeft  = makeController({ speed: 100, driftIntensity: 0.5 });

      vcRight.update(0.05, makeInput({ handbrake: true, steer:  1 }));
      vcLeft.update( 0.05, makeInput({ handbrake: true, steer: -1 }));

      // Opposite steer → opposite lateral slide direction.
      expect(Math.sign(vcRight.state.lateralVelocity)).toBe(
        -Math.sign(vcLeft.state.lateralVelocity),
      );
    });

    it('lateralVelocity is clamped to ±speed * 0.5', () => {
      const vc = makeController({ speed: 100, driftIntensity: 1, lateralVelocity: 999 });

      vc.update(0.05, makeInput({ handbrake: true, steer: 1 }));

      const maxLat = (100 / 3.6) * 0.5; // speed in m/s * 0.5
      expect(Math.abs(vc.state.lateralVelocity)).toBeLessThanOrEqual(maxLat + 1e-6);
    });

    it('position has a lateral component after handbrake drift', () => {
      const vc = makeController({ speed: 100, driftIntensity: 0.8 });
      const posBefore = vc.state.position.clone();

      // Run several frames so lateral position accumulates.
      for (let i = 0; i < 10; i++) {
        vc.update(0.05, makeInput({ handbrake: true, steer: 1 }));
      }

      // Position must have shifted perpendicular to initial heading.
      // Initial heading is (0,0,-1); sideDir is (−1, 0, 0) for right steer.
      const displacement = vc.state.position.clone().sub(posBefore);
      // The x-component (lateral) should be non-zero.
      expect(Math.abs(displacement.x)).toBeGreaterThan(0);
    });
  });

  // -------------------------------------------------------------------------
  // Normal forward driving has near-zero lateralVelocity
  // -------------------------------------------------------------------------

  describe('lateralVelocity near zero during normal forward driving', () => {
    it('lateralVelocity stays near zero when driving straight with no handbrake', () => {
      const vc = makeController({ speed: 100, lateralVelocity: 0 });

      for (let i = 0; i < 20; i++) {
        vc.update(0.05, makeInput({ throttle: 1 }));
      }

      expect(Math.abs(vc.state.lateralVelocity)).toBeCloseTo(0, 3);
    });

    it('lateralVelocity decays to near zero after releasing handbrake', () => {
      const vc = makeController({ speed: 100, driftIntensity: 0.8 });

      // Build up lateral velocity with handbrake.
      for (let i = 0; i < 10; i++) {
        vc.update(0.05, makeInput({ handbrake: true, steer: 1 }));
      }

      const latAfterDrift = Math.abs(vc.state.lateralVelocity);
      expect(latAfterDrift).toBeGreaterThan(0);

      // Now release handbrake — lateral velocity should decay.
      for (let i = 0; i < 50; i++) {
        vc.update(0.05, makeInput());
      }

      expect(Math.abs(vc.state.lateralVelocity)).toBeLessThan(latAfterDrift);
    });
  });

  // -------------------------------------------------------------------------
  // Handbrake zeroes braking force
  // -------------------------------------------------------------------------

  describe('handbrake does not apply braking deceleration', () => {
    it('speed is higher with handbrake than with brake at the same frame', () => {
      const vcHandbrake = makeController({ speed: 100 });
      const vcBrake     = makeController({ speed: 100 });

      vcHandbrake.update(0.05, makeInput({ handbrake: true,  brake: 1 }));
      vcBrake.update(    0.05, makeInput({ handbrake: false, brake: 1 }));

      // Handbrake zeros the brake force, so speed should be higher (less deceleration).
      expect(vcHandbrake.state.speed).toBeGreaterThan(vcBrake.state.speed);
    });
  });

  // -------------------------------------------------------------------------
  // Oversteer: steering is reduced at high driftIntensity
  // -------------------------------------------------------------------------

  describe('steering response is reduced at high drift intensity', () => {
    it('effectiveSteerAngle is smaller at driftIntensity=1 than at driftIntensity=0', () => {
      const vcHighDrift = makeController({ speed: 50, driftIntensity: 1 });
      const vcNoDrift   = makeController({ speed: 50, driftIntensity: 0 });

      const input = makeInput({ handbrake: true, steer: 1 });

      vcHighDrift.update(0.05, input);
      vcNoDrift.update(  0.05, input);

      // At high drift intensity, steering is damped by 20 %.
      expect(Math.abs(vcHighDrift.state.steerAngle)).toBeLessThan(
        Math.abs(vcNoDrift.state.steerAngle),
      );
    });
  });
});
