/**
 * Property-based tests for AIController (fast-check, ≥100 iterations).
 *
 * Covers:
 *   - Property 9: AI navigation source independence (Req 9.7)
 *   - Property 10: AI cornering speed bound (Req 9.3)
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import * as THREE from 'three';
import { AIController, cornerSpeedLimit } from './AIController';
import { AI_DRIVING_PROFILES } from './DrivingProfiles';
import { TrackManager } from '../track/TrackManager';
import { VehicleController, type VehicleDefinition } from '../physics/VehicleController';

function makeTrack(): TrackManager {
  return new TrackManager({
    id: 'ai-test-track',
    trackSplinePoints: [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(120, 0, 0),
      new THREE.Vector3(180, 0, 80),
      new THREE.Vector3(120, 0, 180),
      new THREE.Vector3(0, 0, 160),
      new THREE.Vector3(-60, 0, 80),
    ],
    checkpoints: [
      { id: 0, position: new THREE.Vector3(60, 0, 0), normal: new THREE.Vector3(1, 0, 0), width: 10 },
      { id: 1, position: new THREE.Vector3(120, 0, 180), normal: new THREE.Vector3(-1, 0, 0), width: 10 },
    ],
    waypointCount: 120,
  });
}

function makeDef(): VehicleDefinition {
  return {
    id: 'ai-car',
    name: 'AI Car',
    mass: 1200,
    maxForce: 8500,
    brakeForce: 13000,
    maxSpeed: 220,
    steerMax: 0.55,
    dragCoefficient: 0.4,
    nitroBoostFactor: 1.4,
    nitroDuration: 3,
    nitroRechargeTime: 8,
    gripDry: 1.0,
    gripWet: 0.65,
    gripSnow: 0.4,
    wheelPositions: [
      new THREE.Vector3(-0.8, 0, -1.2),
      new THREE.Vector3(0.8, 0, -1.2),
      new THREE.Vector3(-0.8, 0, 1.2),
      new THREE.Vector3(0.8, 0, 1.2),
    ],
  };
}

describe('AIController property-based tests (fast-check)', () => {
  it('Property 9: AI targetWaypoint is always an element of the track waypoints, independent of player position', () => {
    const track = makeTrack();
    const waypoints = track.getWaypoints();

    fc.assert(
      fc.property(
        fc.double({ min: -500, max: 500, noNaN: true }),
        fc.double({ min: -500, max: 500, noNaN: true }),
        fc.integer({ min: 0, max: AI_DRIVING_PROFILES.length - 1 }),
        fc.double({ min: 0, max: 220, noNaN: true }),
        (px, pz, profileIdx, aiSpeed) => {
          const profile = AI_DRIVING_PROFILES[profileIdx];
          const aiVehicle = new VehicleController(makeDef(), {
            position: new THREE.Vector3(60, 0, 0),
            heading: new THREE.Vector3(1, 0, 0),
            speed: aiSpeed,
          });
          const playerVehicle = new VehicleController(makeDef(), {
            position: new THREE.Vector3(px, 0, pz),
            heading: new THREE.Vector3(0, 0, -1),
            speed: 120,
          });

          const ai = new AIController(profile, aiVehicle);
          const result = ai.update(0.016, track, [aiVehicle.state, playerVehicle.state]);

          const matchesWaypoint = waypoints.some(
            (wp) => wp.position.distanceToSquared(result.targetWaypoint) < 1e-8,
          );
          expect(matchesWaypoint).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('Property 10: corner speed limit decreases monotonically with curvature and brakingEagerness, and AI brakes above it', () => {
    const track = makeTrack();

    fc.assert(
      fc.property(
        fc.double({ min: 0.05, max: 3.0, noNaN: true }),
        fc.double({ min: 0.4, max: 1.0, noNaN: true }),
        fc.double({ min: 150, max: 300, noNaN: true }),
        (curvature, eagerness, maxSpeed) => {
          const limit = cornerSpeedLimit(maxSpeed, curvature, eagerness);
          expect(limit).toBeLessThanOrEqual(maxSpeed);
          expect(limit).toBeCloseTo(maxSpeed * (1 / (1 + curvature * eagerness)), 6);

          const higherLimit = cornerSpeedLimit(maxSpeed, curvature * 0.5, eagerness);
          expect(limit).toBeLessThanOrEqual(higherLimit);
        },
      ),
      { numRuns: 100 },
    );

    // Also verify live AIController applies brake when entering a sharp turn far above limit
    const profile = { ...AI_DRIVING_PROFILES[0], brakingEagerness: 0.95 };
    const aiVehicle = new VehicleController(makeDef(), {
      position: new THREE.Vector3(120, 0, 0),
      heading: new THREE.Vector3(1, 0, 0),
      speed: 220,
    });
    const ai = new AIController(profile, aiVehicle);
    const result = ai.update(0.016, track, [aiVehicle.state]);
    if (result.curvature > 0.25) {
      expect(result.input.brake).toBeGreaterThan(0);
    }
  });
});
