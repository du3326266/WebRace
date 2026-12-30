/**
 * Unit tests for VehicleController.update(dt, input).
 *
 * Requirements covered: 7.1, 7.2, 6.2, 6.3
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
    ...overrides,
  };
}

function makeInput(overrides: Partial<VehicleInput> = {}): VehicleInput {
  return { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false, ...overrides };
}

function makeController(
  defOverrides: Partial<VehicleDefinition> = {},
  stateOverrides: Partial<VehicleState> = {},
): VehicleController {
  return new VehicleController(makeDef(defOverrides), stateOverrides);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('VehicleController', () => {

  // -------------------------------------------------------------------------
  // Constructor / defaults
  // -------------------------------------------------------------------------

  describe('constructor defaults', () => {
    it('initialises speed to 0 when no initial state is given', () => {
      const vc = makeController();
      expect(vc.state.speed).toBe(0);
    });

    it('initialises heading to (0, 0, −1) when not specified', () => {
      const vc = makeController();
      expect(vc.state.heading.z).toBeCloseTo(-1);
    });

    it('initialises nitroCharge to 1', () => {
      const vc = makeController();
      expect(vc.state.nitroCharge).toBe(1);
    });

    it('respects partial initial state overrides', () => {
      const pos = new THREE.Vector3(10, 0, 20);
      const vc  = makeController({}, { position: pos, speed: 50 });
      expect(vc.state.position.x).toBe(10);
      expect(vc.state.speed).toBe(50);
    });
  });

  // -------------------------------------------------------------------------
  // dt clamping
  // -------------------------------------------------------------------------

  describe('dt clamping', () => {
    it('a 1-second dt behaves identically to 0.05 s dt (capped)', () => {
      const vc1 = makeController();
      const vc2 = makeController();
      const inp = makeInput({ throttle: 1 });

      vc1.update(1.0,  inp);
      vc2.update(0.05, inp);

      // Both should have the same speed because 1 s is clamped to 0.05 s.
      expect(vc1.state.speed).toBeCloseTo(vc2.state.speed, 5);
    });
  });

  // -------------------------------------------------------------------------
  // Acceleration (Requirement 6.2)
  // -------------------------------------------------------------------------

  describe('acceleration (Req 6.2)', () => {
    it('increases speed from rest when full throttle is applied', () => {
      const vc = makeController();
      vc.update(0.05, makeInput({ throttle: 1 }));
      expect(vc.state.speed).toBeGreaterThan(0);
    });

    it('does not exceed maxSpeed (km/h)', () => {
      const def = makeDef({ maxSpeed: 100 });
      const vc  = new VehicleController(def, { speed: 99.9 });
      // Clamp kick-in: even with large force the speed cannot exceed maxSpeed.
      for (let i = 0; i < 200; i++) {
        vc.update(0.05, makeInput({ throttle: 1 }));
      }
      expect(vc.state.speed).toBeLessThanOrEqual(def.maxSpeed + 1e-6);
    });

    it('velocity vector aligns with heading after acceleration', () => {
      const vc = makeController();
      vc.update(0.05, makeInput({ throttle: 1 }));
      const headingNorm = vc.state.heading.clone().normalize();
      const velNorm     = vc.state.velocity.clone().normalize();
      // Dot product should be ~1 (parallel).
      expect(headingNorm.dot(velNorm)).toBeCloseTo(1, 5);
    });
  });

  // -------------------------------------------------------------------------
  // Deceleration / momentum (Requirement 6.3)
  // -------------------------------------------------------------------------

  describe('deceleration / momentum (Req 6.3)', () => {
    it('speed decreases over time when no input is applied and vehicle is moving', () => {
      const vc = makeController({}, { speed: 100 });  // start at 100 km/h
      const before = vc.state.speed;
      vc.update(0.05, makeInput());
      expect(vc.state.speed).toBeLessThan(before);
    });

    it('vehicle does not stop instantly when input is released', () => {
      const vc = makeController({}, { speed: 72 }); // 20 m/s
      vc.update(0.05, makeInput()); // one tick with no input
      // Should still be moving after a single dt.
      expect(vc.state.speed).toBeGreaterThan(0);
    });

    it('reverse clamped to 30 % of maxSpeed', () => {
      const def = makeDef({ maxSpeed: 100 });
      const vc  = new VehicleController(def, { speed: 0 });
      // Apply maximum braking force continuously — speed should not go below −30 km/h.
      for (let i = 0; i < 500; i++) {
        vc.update(0.05, makeInput({ brake: 1 }));
      }
      expect(vc.state.speed).toBeGreaterThanOrEqual(-def.maxSpeed * 0.3 - 1e-6);
    });
  });

  // -------------------------------------------------------------------------
  // Speed-dependent steering (Requirement 7.2)
  // -------------------------------------------------------------------------

  describe('speed-dependent steering (Req 7.2)', () => {
    it('effectiveSteer is smaller at high speed than at low speed for same steer input', () => {
      const defLow  = makeDef();
      const defHigh = makeDef();

      const vcLow  = new VehicleController(defLow,  { speed: 10  });
      const vcHigh = new VehicleController(defHigh, { speed: 180 });

      const inp = makeInput({ steer: 1 });

      vcLow.update(0.05, inp);
      vcHigh.update(0.05, inp);

      expect(Math.abs(vcLow.state.steerAngle)).toBeGreaterThan(Math.abs(vcHigh.state.steerAngle));
    });

    it('steerAngle has the same sign as the steer input', () => {
      const vc = makeController({}, { speed: 50 });
      vc.update(0.05, makeInput({ steer: -1 }));
      expect(vc.state.steerAngle).toBeLessThan(0);
    });
  });

  // -------------------------------------------------------------------------
  // Surface grip (Requirement 7.3)
  // -------------------------------------------------------------------------

  describe('surface grip (Req 7.3)', () => {
    it('acceleration is lower on wet than on dry', () => {
      const vcDry = makeController({}, { surfaceType: 'dry' });
      const vcWet = makeController({}, { surfaceType: 'wet' });

      const inp = makeInput({ throttle: 1 });

      vcDry.update(0.05, inp);
      vcWet.update(0.05, inp);

      expect(vcDry.state.speed).toBeGreaterThan(vcWet.state.speed);
    });

    it('acceleration is lower on snow than on wet', () => {
      const vcWet  = makeController({}, { surfaceType: 'wet' });
      const vcSnow = makeController({}, { surfaceType: 'snow' });

      const inp = makeInput({ throttle: 1 });

      vcWet.update(0.05, inp);
      vcSnow.update(0.05, inp);

      expect(vcWet.state.speed).toBeGreaterThan(vcSnow.state.speed);
    });
  });

  // -------------------------------------------------------------------------
  // Heading and position update (Requirement 7.1)
  // -------------------------------------------------------------------------

  describe('heading and position (Req 7.1)', () => {
    it('position advances along heading when moving forward', () => {
      const vc = makeController({}, { speed: 72 }); // 20 m/s
      const before = vc.state.position.clone();
      vc.update(0.05, makeInput());
      // Dot of displacement with heading must be positive (moved forward).
      const displacement = vc.state.position.clone().sub(before);
      expect(displacement.dot(vc.state.heading)).toBeGreaterThan(0);
    });

    it('heading rotates when steer is applied at speed', () => {
      const vc = makeController({}, { speed: 72 });
      const headingBefore = vc.state.heading.clone();
      vc.update(0.05, makeInput({ steer: 1 }));
      // Heading should have changed.
      expect(vc.state.heading.angleTo(headingBefore)).toBeGreaterThan(0);
    });

    it('wheel rotation accumulates proportionally to distance', () => {
      const vc = makeController({}, { speed: 36 }); // 10 m/s
      const dt  = 0.05;
      const expectedDistance = 10 * dt; // metres
      const expectedWheelRot = expectedDistance / 0.35; // wheel radius = 0.35 m

      const before = vc.state.wheelRotation;
      vc.update(dt, makeInput());
      const delta = vc.state.wheelRotation - before;

      // Allow for the slight speed change due to drag, so check order-of-magnitude.
      expect(delta).toBeCloseTo(expectedWheelRot, 1);
    });
  });

  // -------------------------------------------------------------------------
  // Drift intensity (Requirement 6.4)
  // -------------------------------------------------------------------------

  describe('drift intensity', () => {
    it('drift decays each tick when handbrake is not held', () => {
      const vc = makeController({}, { driftIntensity: 0.8 });
      vc.update(0.05, makeInput());
      expect(vc.state.driftIntensity).toBeLessThan(0.8);
    });

    it('drift does not go below 0', () => {
      const vc = makeController({}, { driftIntensity: 0 });
      vc.update(0.05, makeInput());
      expect(vc.state.driftIntensity).toBeGreaterThanOrEqual(0);
    });

    it('handbrake increases drift intensity when steering', () => {
      const vc = makeController({}, { driftIntensity: 0, speed: 72 });
      vc.update(0.05, makeInput({ handbrake: true, steer: 1 }));
      expect(vc.state.driftIntensity).toBeGreaterThan(0);
    });

    it('drift intensity is clamped to 1', () => {
      const vc = makeController({}, { driftIntensity: 1 });
      vc.update(0.05, makeInput({ handbrake: true, steer: 1 }));
      expect(vc.state.driftIntensity).toBeLessThanOrEqual(1);
    });
  });

  // -------------------------------------------------------------------------
  // resetToCheckpoint (Requirement 6.6)
  // -------------------------------------------------------------------------

  describe('resetToCheckpoint', () => {
    it('positions the vehicle at the given location', () => {
      const vc  = makeController({}, { speed: 100 });
      const cp  = new THREE.Vector3(50, 0, 100);
      const fwd = new THREE.Vector3(0, 0, -1);
      vc.resetToCheckpoint(cp, fwd);
      expect(vc.state.position.distanceTo(cp)).toBeCloseTo(0);
    });

    it('zeroes speed after reset', () => {
      const vc = makeController({}, { speed: 100 });
      vc.resetToCheckpoint(new THREE.Vector3(), new THREE.Vector3(0, 0, -1));
      expect(vc.state.speed).toBe(0);
    });

    it('zeroes velocity vector after reset', () => {
      const vc = makeController({}, { speed: 100 });
      vc.resetToCheckpoint(new THREE.Vector3(), new THREE.Vector3(0, 0, -1));
      expect(vc.state.velocity.length()).toBeCloseTo(0);
    });

    it('sets heading to the provided direction', () => {
      const vc  = makeController();
      const dir = new THREE.Vector3(1, 0, 0);
      vc.resetToCheckpoint(new THREE.Vector3(), dir);
      expect(vc.state.heading.dot(dir)).toBeCloseTo(1);
    });
  });

  // -------------------------------------------------------------------------
  // Return value
  // -------------------------------------------------------------------------

  describe('update return value', () => {
    it('returns the same state object (mutated in-place)', () => {
      const vc     = makeController();
      const result = vc.update(0.05, makeInput({ throttle: 1 }));
      expect(result).toBe(vc.state);
    });
  });
});
