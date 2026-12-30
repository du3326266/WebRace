/**
 * GroundProjector — downward raycast to keep vehicles on the track surface.
 *
 * Casts a ray from (position.x, position.y + 5, position.z) downward.
 * On hit it snaps the vehicle Y to the ground, aligns pitch/roll with the
 * ground normal, and sets `isGrounded`.  When airborne it applies a simple
 * gravity step so the vehicle falls back toward the surface.
 *
 * Requirements: 7.7
 */

import * as THREE from 'three';
import { VehicleState } from './VehicleController';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface GroundSample {
  hit: boolean;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  distance: number;
}

// ---------------------------------------------------------------------------
// Module-level constants / reusable objects
// ---------------------------------------------------------------------------

/** Half-height of the vehicle bounding box — lifts the chassis off the surface. */
const VEHICLE_HALF_HEIGHT = 0.5;

/** Maximum raycast search distance (metres above cast origin to below position). */
const MAX_RAY_DISTANCE = 10;

/** Distance below which the vehicle is considered grounded. */
const GROUNDED_THRESHOLD = 2.0;

/** Upward offset from which the ray originates relative to the vehicle centre. */
const RAY_ORIGIN_OFFSET = 5;

/** World up vector — shared, never mutated. */
const WORLD_UP = new THREE.Vector3(0, 1, 0);

/** Downward ray direction — shared, never mutated. */
const RAY_DOWN = new THREE.Vector3(0, -1, 0);

// ---------------------------------------------------------------------------
// GroundProjector
// ---------------------------------------------------------------------------

export class GroundProjector {
  private _raycaster: THREE.Raycaster;
  private _groundMeshes: THREE.Mesh[];

  constructor() {
    this._raycaster = new THREE.Raycaster();
    this._groundMeshes = [];
  }

  // -------------------------------------------------------------------------
  // setGroundMeshes
  // -------------------------------------------------------------------------

  /**
   * Replaces the set of meshes to raycast against.
   */
  setGroundMeshes(meshes: THREE.Mesh[]): void {
    this._groundMeshes = meshes;
  }

  // -------------------------------------------------------------------------
  // sample
  // -------------------------------------------------------------------------

  /**
   * Cast a ray from (position.x, position.y + RAY_ORIGIN_OFFSET, position.z)
   * downward.  Returns the first intersection within MAX_RAY_DISTANCE, or a
   * no-hit result if the mesh list is empty or nothing is hit.
   */
  sample(position: THREE.Vector3): GroundSample {
    if (this._groundMeshes.length === 0) {
      return {
        hit: false,
        point: position.clone(),
        normal: WORLD_UP.clone(),
        distance: 0,
      };
    }

    const origin = new THREE.Vector3(
      position.x,
      position.y + RAY_ORIGIN_OFFSET,
      position.z,
    );

    this._raycaster.set(origin, RAY_DOWN);
    this._raycaster.far = MAX_RAY_DISTANCE;

    const intersections = this._raycaster.intersectObjects(this._groundMeshes, false);

    if (intersections.length === 0) {
      return {
        hit: false,
        point: position.clone(),
        normal: WORLD_UP.clone(),
        distance: 0,
      };
    }

    const hit = intersections[0];
    const normal = hit.face
      ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize()
      : WORLD_UP.clone();

    return {
      hit: true,
      point: hit.point.clone(),
      normal,
      distance: hit.distance - RAY_ORIGIN_OFFSET, // distance from vehicle centre downward
    };
  }

  // -------------------------------------------------------------------------
  // applyToState
  // -------------------------------------------------------------------------

  /**
   * Applies ground projection to `state` for one physics tick of `dt` seconds.
   *
   * Steps:
   * 1. Sample ground at state.position.
   * 2. If hit: lerp state.position.y toward (sample.point.y + VEHICLE_HALF_HEIGHT).
   * 3. Set state.isGrounded = (hit && distance < GROUNDED_THRESHOLD).
   * 4. Align vehicle rotation to match ground normal while preserving heading.
   * 5. If not grounded: apply gravity to position.y.
   */
  applyToState(state: VehicleState, dt: number): void {
    const groundSample = this.sample(state.position);

    if (groundSample.hit) {
      // 2. Smooth Y snap.
      const targetY = groundSample.point.y + VEHICLE_HALF_HEIGHT;
      const lerpFactor = Math.min(1, dt * 15);
      state.position.y += (targetY - state.position.y) * lerpFactor;

      // 3. Grounded flag.
      state.isGrounded = groundSample.distance < GROUNDED_THRESHOLD;

      // 4. Align rotation to ground normal while preserving heading.
      //    Build a quaternion that rotates WORLD_UP to the ground normal, then
      //    combine with the existing heading (yaw-only) quaternion so we keep
      //    the vehicle pointed in the right direction.
      const tiltQuat = new THREE.Quaternion().setFromUnitVectors(
        WORLD_UP,
        groundSample.normal,
      );

      // Reconstruct the heading-only (yaw) quaternion.
      const headingQuat = new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 0, -1),
        state.heading,
      );

      // Compose: first yaw, then tilt.
      const targetQuat = tiltQuat.multiply(headingQuat);

      // Slerp toward the target.
      const slerpFactor = Math.min(1, dt * 10);
      state.rotation.slerp(targetQuat, slerpFactor);
    } else {
      // 3. Not grounded when no hit.
      state.isGrounded = false;

      // 5. Gravity: Δy = −½ g dt²  (simple Euler step, g = 9.8 m/s²).
      state.position.y -= 9.8 * dt * dt * 0.5;
    }
  }
}
