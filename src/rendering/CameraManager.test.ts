/**
 * Unit tests for CameraManager.
 *
 * Requirements: 8.1, 8.2
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { CameraManager, type VehicleStateRef } from './CameraManager';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeCamera(): THREE.PerspectiveCamera {
  return new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 2000);
}

function makeVehicleState(overrides?: Partial<VehicleStateRef>): VehicleStateRef {
  return {
    position: new THREE.Vector3(0, 0, 0),
    rotation: new THREE.Quaternion(),
    heading: new THREE.Vector3(0, 0, 1),
    speed: 0,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Constructor
// ---------------------------------------------------------------------------

describe('CameraManager — constructor', () => {
  it('stores the provided camera', () => {
    const cam = makeCamera();
    const manager = new CameraManager(cam);
    expect(manager.camera).toBe(cam);
  });

  it('initialises mode to "chase"', () => {
    const manager = new CameraManager(makeCamera());
    expect(manager.mode).toBe('chase');
  });
});

// ---------------------------------------------------------------------------
// Mode accessors
// ---------------------------------------------------------------------------

describe('CameraManager — setMode / mode / getModeIndex', () => {
  it('setMode changes the active mode', () => {
    const manager = new CameraManager(makeCamera());
    manager.setMode('hood');
    expect(manager.mode).toBe('hood');
  });

  it('getModeIndex returns 0 for chase', () => {
    const manager = new CameraManager(makeCamera());
    manager.setMode('chase');
    expect(manager.getModeIndex()).toBe(0);
  });

  it('getModeIndex returns 1 for hood', () => {
    const manager = new CameraManager(makeCamera());
    manager.setMode('hood');
    expect(manager.getModeIndex()).toBe(1);
  });

  it('getModeIndex returns 2 for cockpit', () => {
    const manager = new CameraManager(makeCamera());
    manager.setMode('cockpit');
    expect(manager.getModeIndex()).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// cycle()
// ---------------------------------------------------------------------------

describe('CameraManager — cycle()', () => {
  it('advances from chase to hood', () => {
    const manager = new CameraManager(makeCamera());
    // Initial mode is 'chase'
    manager.cycle();
    expect(manager.mode).toBe('hood');
  });

  it('advances from hood to cockpit', () => {
    const manager = new CameraManager(makeCamera());
    manager.setMode('hood');
    manager.cycle();
    expect(manager.mode).toBe('cockpit');
  });

  it('wraps from cockpit back to chase', () => {
    const manager = new CameraManager(makeCamera());
    manager.setMode('cockpit');
    manager.cycle();
    expect(manager.mode).toBe('chase');
  });

  it('completes a full three-step cycle back to the starting mode', () => {
    const manager = new CameraManager(makeCamera());
    const start = manager.mode;
    manager.cycle();
    manager.cycle();
    manager.cycle();
    expect(manager.mode).toBe(start);
  });
});

// ---------------------------------------------------------------------------
// update() — dispatch to the correct sub-method
// ---------------------------------------------------------------------------

describe('CameraManager — update() dispatch', () => {
  let manager: CameraManager;

  beforeEach(() => {
    manager = new CameraManager(makeCamera());
  });

  it('calls updateChase when mode is "chase"', () => {
    const spy = vi.spyOn(manager, 'updateChase');
    manager.setMode('chase');
    const vs = makeVehicleState();
    manager.update(vs, 0.016);
    expect(spy).toHaveBeenCalledOnce();
    expect(spy).toHaveBeenCalledWith(vs, 0.016);
  });

  it('calls updateHood when mode is "hood"', () => {
    const spy = vi.spyOn(manager, 'updateHood');
    manager.setMode('hood');
    const vs = makeVehicleState();
    manager.update(vs, 0.016);
    expect(spy).toHaveBeenCalledOnce();
    expect(spy).toHaveBeenCalledWith(vs);
  });

  it('calls updateCockpit when mode is "cockpit"', () => {
    const spy = vi.spyOn(manager, 'updateCockpit');
    manager.setMode('cockpit');
    const vs = makeVehicleState();
    manager.update(vs, 0.016);
    expect(spy).toHaveBeenCalledOnce();
    expect(spy).toHaveBeenCalledWith(vs);
  });

  it('does not call updateHood or updateCockpit when in chase mode', () => {
    const hoodSpy = vi.spyOn(manager, 'updateHood');
    const cockpitSpy = vi.spyOn(manager, 'updateCockpit');
    manager.setMode('chase');
    manager.update(makeVehicleState(), 0.016);
    expect(hoodSpy).not.toHaveBeenCalled();
    expect(cockpitSpy).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// updateChase stub behaviour
// ---------------------------------------------------------------------------

describe('CameraManager — updateChase stub', () => {
  it('positions the camera behind and above the vehicle', () => {
    const manager = new CameraManager(makeCamera());
    // Vehicle at origin, heading +Z
    const vs = makeVehicleState({
      position: new THREE.Vector3(0, 0, 0),
      heading: new THREE.Vector3(0, 0, 1),
    });

    manager.updateChase(vs, 0.016);

    expect(manager.camera.position.x).toBeCloseTo(0);
    expect(manager.camera.position.y).toBeCloseTo(3.8);
    expect(manager.camera.position.z).toBeCloseTo(-8.2);
  });

  it('accounts for a non-origin vehicle position', () => {
    const manager = new CameraManager(makeCamera());
    const vs = makeVehicleState({
      position: new THREE.Vector3(100, 0, 50),
      heading: new THREE.Vector3(0, 0, 1),
    });

    manager.updateChase(vs, 0.016);

    expect(manager.camera.position.x).toBeCloseTo(100);
    expect(manager.camera.position.y).toBeCloseTo(3.8);
    expect(manager.camera.position.z).toBeCloseTo(41.8);
  });

  it('accounts for a vehicle heading along +X', () => {
    const manager = new CameraManager(makeCamera());
    const vs = makeVehicleState({
      position: new THREE.Vector3(0, 0, 0),
      heading: new THREE.Vector3(1, 0, 0),
    });

    manager.updateChase(vs, 0.016);

    expect(manager.camera.position.x).toBeCloseTo(-8.2);
    expect(manager.camera.position.y).toBeCloseTo(3.8);
    expect(manager.camera.position.z).toBeCloseTo(0);
  });
});
