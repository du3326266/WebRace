/**
 * Nitro system tests for VehicleController.
 *
 * Validates: Requirements 6.5
 */

import { describe, it, expect, beforeEach } from 'vitest';
import * as THREE from 'three';
import { VehicleController, VehicleDefinition, VehicleInput, VehicleState } from './VehicleController';
import { GameManager } from '../core/GameManager';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeDef(overrides: Partial<VehicleDefinition> = {}): VehicleDefinition {
  return {
    id:               'nitro-test-car',
    name:             'Nitro Test Car',
    mass:             1200,
    maxForce:         8000,
    brakeForce:       12000,
    maxSpeed:         220,
    steerMax:         0.6,
    dragCoefficient:  0.0,          // zero drag for clean numerical tests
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

function makeController(
  defOverrides: Partial<VehicleDefinition> = {},
  stateOverrides: Partial<VehicleState> = {},
): VehicleController {
  GameManager._resetInstance(); // fresh singleton per test
  return new VehicleController(makeDef(defOverrides), stateOverrides);
}

/** Simulate exactly `totalTime` seconds in fixed `dt` steps, returning the controller. */
function simulate(
  vc: VehicleController,
  totalTime: number,
  input: VehicleInput,
  dt = 0.01,
): VehicleController {
  let elapsed = 0;
  while (elapsed < totalTime - 1e-9) {
    const step = Math.min(dt, totalTime - elapsed);
    vc.update(step, input);
    elapsed += step;
  }
  return vc;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Nitro system (Req 6.5)', () => {

  beforeEach(() => {
    GameManager._resetInstance();
  });

  // -------------------------------------------------------------------------
  // 1. Activating nitro sets _nitroActive and starts depleting nitroCharge
  // -------------------------------------------------------------------------

  it('activating nitro sets isNitroActive to true and begins charge depletion', () => {
    const vc = makeController({}, { nitroCharge: 1 });

    // Before activation
    expect(vc.isNitroActive).toBe(false);
    expect(vc.state.nitroCharge).toBe(1);

    // Single tick with nitro pressed
    vc.update(0.05, makeInput({ nitro: true }));

    expect(vc.isNitroActive).toBe(true);
    expect(vc.state.nitroCharge).toBeLessThan(1);
  });

  it('nitroCharge decreases monotonically while nitro is active', () => {
    const vc = makeController({}, { nitroCharge: 1 });

    vc.update(0.05, makeInput({ nitro: true })); // activate
    const after1 = vc.state.nitroCharge;

    vc.update(0.05, makeInput({ nitro: true })); // still active
    const after2 = vc.state.nitroCharge;

    expect(after2).toBeLessThan(after1);
  });

  // -------------------------------------------------------------------------
  // 2. Charge reaches 0 after exactly nitroDuration seconds
  // -------------------------------------------------------------------------

  it('charge reaches 0 after nitroDuration seconds of continuous nitro use', () => {
    const nitroDuration = 3;
    const vc = makeController({ nitroDuration }, { nitroCharge: 1 });

    // Simulate exactly nitroDuration seconds with nitro held down
    simulate(vc, nitroDuration, makeInput({ nitro: true }), 0.01);

    expect(vc.state.nitroCharge).toBeCloseTo(0, 3);
    expect(vc.isNitroActive).toBe(false);
  });

  // -------------------------------------------------------------------------
  // 3. After deactivation, charge recharges linearly back to 1 after nitroRechargeTime
  // -------------------------------------------------------------------------

  it('charge recharges linearly back to 1.0 after nitroRechargeTime seconds without nitro', () => {
    const nitroDuration    = 3;
    const nitroRechargeTime = 8;
    const vc = makeController({ nitroDuration, nitroRechargeTime }, { nitroCharge: 1 });

    // Fully deplete
    simulate(vc, nitroDuration, makeInput({ nitro: true }), 0.01);
    expect(vc.state.nitroCharge).toBeCloseTo(0, 3);

    // Recharge for the full recharge time
    simulate(vc, nitroRechargeTime, makeInput({ nitro: false }), 0.01);

    expect(vc.state.nitroCharge).toBeCloseTo(1, 2);
  });

  it('charge recharges at a linear rate proportional to 1/nitroRechargeTime per second', () => {
    const nitroRechargeTime = 8;
    const vc = makeController({ nitroRechargeTime }, { nitroCharge: 0 }); // start empty

    const halfTime = nitroRechargeTime / 2;
    simulate(vc, halfTime, makeInput({ nitro: false }), 0.01);

    // After half the recharge time, charge should be ~0.5
    expect(vc.state.nitroCharge).toBeCloseTo(0.5, 1);
  });

  // -------------------------------------------------------------------------
  // 4. Nitro cannot be re-activated with zero charge
  // -------------------------------------------------------------------------

  it('nitro cannot be activated when charge is 0', () => {
    const vc = makeController({}, { nitroCharge: 0 });

    vc.update(0.05, makeInput({ nitro: true }));

    expect(vc.isNitroActive).toBe(false);
  });

  it('nitro deactivates when charge hits 0 and cannot immediately re-activate', () => {
    const nitroDuration = 3;
    const vc = makeController({ nitroDuration }, { nitroCharge: 1 });

    // Fully deplete
    simulate(vc, nitroDuration, makeInput({ nitro: true }), 0.01);
    expect(vc.state.nitroCharge).toBeCloseTo(0, 3);
    expect(vc.isNitroActive).toBe(false);

    // Try to re-activate immediately — should fail (charge is 0)
    vc.update(0.01, makeInput({ nitro: true }));
    expect(vc.isNitroActive).toBe(false);
  });

  // -------------------------------------------------------------------------
  // 5. Round-trip: activate → deplete → recharge back to 1.0  (Property 6)
  //
  // Validates: Requirements 6.5
  // -------------------------------------------------------------------------

  it('Property 6 — charge after full activate→deplete→recharge cycle equals 1.0', () => {
    const nitroDuration     = 3;
    const nitroRechargeTime = 8;
    const vc = makeController({ nitroDuration, nitroRechargeTime }, { nitroCharge: 1 });

    // Phase 1: deplete completely
    simulate(vc, nitroDuration, makeInput({ nitro: true }), 0.01);
    expect(vc.state.nitroCharge).toBeCloseTo(0, 3);

    // Phase 2: recharge completely
    simulate(vc, nitroRechargeTime, makeInput({ nitro: false }), 0.01);

    expect(vc.state.nitroCharge).toBeCloseTo(1, 2);
  });

  // -------------------------------------------------------------------------
  // 6. Boost force is higher than base force during nitro activation
  // -------------------------------------------------------------------------

  it('vehicle reaches higher speed with nitro active than without', () => {
    // Baseline: throttle for 0.5 s, no nitro
    const vcBase = makeController();
    simulate(vcBase, 0.5, makeInput({ throttle: 1, nitro: false }), 0.01);
    const speedBase = vcBase.state.speed;

    // Nitro: throttle for 0.5 s, with nitro held
    const vcNitro = makeController();
    simulate(vcNitro, 0.5, makeInput({ throttle: 1, nitro: true }), 0.01);
    const speedNitro = vcNitro.state.speed;

    expect(speedNitro).toBeGreaterThan(speedBase);
  });

  it('effective force is multiplied by nitroBoostFactor during nitro — single tick comparison', () => {
    const nitroBoostFactor = 2.0; // clearly separable
    const def = makeDef({ nitroBoostFactor, dragCoefficient: 0 });

    // One tick from rest, full throttle, no nitro
    const vcBase = new VehicleController(def, { nitroCharge: 1 });
    vcBase.update(0.05, makeInput({ throttle: 1, nitro: false }));
    const speedBase = vcBase.state.speed;

    // One tick from rest, full throttle, nitro active
    GameManager._resetInstance();
    const vcNitro = new VehicleController(def, { nitroCharge: 1 });
    vcNitro.update(0.05, makeInput({ throttle: 1, nitro: true }));
    const speedNitro = vcNitro.state.speed;

    // With factor=2, force doubles → acceleration doubles → speed doubles in one tick from rest
    expect(speedNitro).toBeCloseTo(speedBase * nitroBoostFactor, 3);
  });

  // -------------------------------------------------------------------------
  // 7. NITRO_ACTIVATE event is emitted on activation
  // -------------------------------------------------------------------------

  it('emits NITRO_ACTIVATE event when nitro is first activated', () => {
    const vc = makeController({}, { nitroCharge: 1 });
    const gm = GameManager.getInstance();
    let eventFired = false;
    gm.on('NITRO_ACTIVATE', () => { eventFired = true; });

    vc.update(0.05, makeInput({ nitro: true }));

    expect(eventFired).toBe(true);
  });

  it('NITRO_ACTIVATE event is NOT emitted when charge is 0', () => {
    const gm = GameManager.getInstance();
    let count = 0;
    gm.on('NITRO_ACTIVATE', () => { count++; });

    const vc = makeController({}, { nitroCharge: 0 });
    vc.update(0.05, makeInput({ nitro: true }));

    expect(count).toBe(0);
  });

  // -------------------------------------------------------------------------
  // 8. Charge stays clamped at 1.0 — does not exceed full
  // -------------------------------------------------------------------------

  it('charge never exceeds 1.0 during recharge', () => {
    const vc = makeController({}, { nitroCharge: 0.9 });

    // Recharge well past the full level
    simulate(vc, 10, makeInput({ nitro: false }), 0.05);

    expect(vc.state.nitroCharge).toBeLessThanOrEqual(1);
  });
});
