/**
 * Shared types for the track system.
 *
 * Requirements: 4.1, 4.2, 4.4
 */

import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Checkpoint types
// ---------------------------------------------------------------------------

/**
 * Raw checkpoint definition supplied in a MapDefinition.
 * Describes where a checkpoint gate sits and how wide it is.
 */
export interface CheckpointDef {
  /** Unique sequential identifier (0-based). */
  id: number;
  /** Centre of the checkpoint gate in world space. */
  position: THREE.Vector3;
  /** Unit normal of the gate plane (points in the direction of travel). */
  normal: THREE.Vector3;
  /** Half-width of the gate in metres — used for lateral proximity checks. */
  width: number;
}

/**
 * Runtime checkpoint produced by TrackManager from a CheckpointDef.
 */
export interface Checkpoint {
  /** Matches CheckpointDef.id. */
  id: number;
  /** Infinite plane at the checkpoint gate, used for sign-change detection. */
  plane: THREE.Plane;
  /** Gate centre in world space. */
  worldPosition: THREE.Vector3;
  /** Half-width in metres — mirrors CheckpointDef.width. */
  width: number;
}

// ---------------------------------------------------------------------------
// Waypoint
// ---------------------------------------------------------------------------

/**
 * A single sampled point on the track centre-line spline.
 */
export interface Waypoint {
  /** Sequential index within the sampled waypoint array (0-based). */
  index: number;
  /** Position on the spline in world space. */
  position: THREE.Vector3;
  /** Unit tangent of the spline at this point (direction of travel). */
  tangent: THREE.Vector3;
}

// ---------------------------------------------------------------------------
// LapState
// ---------------------------------------------------------------------------

/**
 * Per-vehicle mutable record of lap progress.
 */
export interface LapState {
  /** Unique identifier matching the owning vehicle. */
  vehicleId: string;
  /** Number of fully completed laps. */
  currentLap: number;
  /** Index of the next checkpoint the vehicle must cross (0 = none yet). */
  nextCheckpointIndex: number;
  /** Cumulative arc-length along the track spline in metres — tiebreaker
   *  within the same lap and checkpoint bucket. */
  trackDistanceCovered: number;
  /** Elapsed time for each completed lap in seconds (optional for backwards
   *  compatibility with tests that construct partial LapState objects). */
  lapTimes?: number[];
  /** Timestamp (seconds) at which the current lap started (optional). */
  lapStartTime?: number;
}

// ---------------------------------------------------------------------------
// MapDefinition
// ---------------------------------------------------------------------------

/**
 * Complete description of a racing map, authored per-map and consumed by
 * TrackManager, RenderManager, AudioManager, and ParticleSystem.
 */
export interface MapDefinition {
  /** Unique identifier — matches MapId. */
  id: string;
  /** Display name. */
  name?: string;
  /** Road friction classification. */
  surfaceType?: 'dry' | 'wet' | 'snow';
  /**
   * Ordered control points used to construct the closed CatmullRomCurve3
   * track centre-line spline.
   */
  trackSplinePoints: THREE.Vector3[];
  /** Raw checkpoint definitions. */
  checkpoints: CheckpointDef[];
  /**
   * Number of evenly-spaced Waypoints to sample from the spline.
   * Defaults to 100 when omitted.
   */
  waypointCount?: number;
  /** 11 world-space starting positions for competitors. */
  startPositions?: THREE.Vector3[];
  /** Matching Euler rotations for each start position. */
  startRotations?: THREE.Euler[];
  /** Asset path for ambient audio loop. */
  ambientAudio?: string;
  /** Asset path for the scene GLB model. */
  sceneGLB?: string;
  /** Asset path for the HDR sky texture. */
  skyboxHDR?: string;
  /** Scene ambient light colour. */
  ambientColor?: THREE.Color;
  /** Fog colour. */
  fogColor?: THREE.Color;
  /** Exponential fog density. */
  fogDensity?: number;
  /** Direction toward the sun (normalised). */
  sunDirection?: THREE.Vector3;
}
