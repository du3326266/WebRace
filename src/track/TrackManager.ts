/**
 * TrackManager — owns the track spline, checkpoints, finish line, race
 * position logic, and per-frame checkpoint crossing detection.
 *
 * Requirements: 4.1, 4.2, 4.4, 4.6
 */

import * as THREE from 'three';
import { GameManager, GAME_EVENTS } from '../core/GameManager';

// ---------------------------------------------------------------------------
// Public interfaces
// ---------------------------------------------------------------------------

/** Input definition for a single checkpoint, supplied by a MapDefinition. */
export interface CheckpointDef {
  id: number;
  /** Centre position of the checkpoint gate in world space. */
  position: THREE.Vector3;
  /** Unit normal pointing in the direction of travel through the gate. */
  normal: THREE.Vector3;
  /** Half-width of the gate (metres). The vehicle must pass within
   *  `width * 2` of the centre to register a crossing. */
  width: number;
}

/** Resolved checkpoint with a pre-built THREE.Plane and cached world position. */
export interface Checkpoint {
  id: number;
  /** Signed-distance plane built from CheckpointDef.normal and .position. */
  plane: THREE.Plane;
  /** World-space centre of the gate. */
  worldPosition: THREE.Vector3;
  /** Half-width from the source definition. */
  width: number;
}

/** Map configuration passed into the TrackManager constructor. */
export interface MapDefinition {
  id: string;
  /** Control points used to build the closed CatmullRomCurve3. */
  trackSplinePoints: THREE.Vector3[];
  /** Ordered checkpoint definitions (index 0 → first gate the vehicle must
   *  pass after the start line). */
  checkpoints: CheckpointDef[];
  /** Optional dedicated finish-line definition. Defaults to the last checkpoint
   *  when omitted. */
  finishLine?: CheckpointDef;
  /** Number of waypoints to sample from the spline. Defaults to 100. */
  waypointCount?: number;
}

/** A sampled point on the track spline. */
export interface Waypoint {
  index: number;
  /** World-space position of the sample. */
  position: THREE.Vector3;
  /** Unit tangent of the spline at this sample. */
  tangent: THREE.Vector3;
}

/** Per-vehicle progress record. */
export interface LapState {
  /** Unique identifier matching the vehicle it belongs to. */
  vehicleId: string;
  /** Number of fully completed laps (incremented when finish line is crossed
   *  after all checkpoints have been passed this lap). */
  currentLap: number;
  /** Index of the next checkpoint the vehicle must cross. */
  nextCheckpointIndex: number;
  /** Cumulative arc-length parameter along the track spline, used as a
   *  tiebreaker within the same lap and checkpoint bucket. */
  trackDistanceCovered: number;
  /** Recorded time for each completed lap (seconds). */
  lapTimes: number[];
  /** Elapsed race time at the start of the current lap (seconds). */
  lapStartTime: number;
}

// ---------------------------------------------------------------------------
// TrackManager
// ---------------------------------------------------------------------------

export class TrackManager {
  // -------------------------------------------------------------------------
  // Private state
  // -------------------------------------------------------------------------

  private readonly _spline: THREE.CatmullRomCurve3;
  private readonly _waypoints: Waypoint[];
  private readonly _checkpoints: Checkpoint[];
  private readonly _finishLine: Checkpoint | null;

  /**
   * Stores the last-known position for each vehicle, keyed by vehicleId.
   * Used by updateCheckpoints to detect sign-change crossings each frame.
   */
  private readonly _previousPositions: Map<string, THREE.Vector3> = new Map();

  // -------------------------------------------------------------------------
  // Constructor
  // -------------------------------------------------------------------------

  constructor(mapDef?: MapDefinition) {
    if (mapDef) {
      // Build closed Catmull-Rom spline from track control points.
      this._spline = new THREE.CatmullRomCurve3(
        mapDef.trackSplinePoints,
        /* closed = */ true,
      );

      // Sample waypoints uniformly along the spline.
      const count = mapDef.waypointCount ?? 100;
      this._waypoints = this._buildWaypoints(count);

      // Build Checkpoint objects from the definitions.
      this._checkpoints = mapDef.checkpoints.map((def) => {
        const normalCopy = def.normal.clone().normalize();
        const plane = new THREE.Plane(normalCopy, -normalCopy.dot(def.position));
        return {
          id: def.id,
          plane,
          worldPosition: def.position.clone(),
          width: def.width,
        };
      });

      if (mapDef.finishLine) {
        const normalCopy = mapDef.finishLine.normal.clone().normalize();
        this._finishLine = {
          id: mapDef.finishLine.id,
          plane: new THREE.Plane(normalCopy, -normalCopy.dot(mapDef.finishLine.position)),
          worldPosition: mapDef.finishLine.position.clone(),
          width: mapDef.finishLine.width,
        };
      } else {
        this._finishLine = null;
      }
    } else {
      // No-arg construction: create empty / stub members so the race-position
      // helpers still work without a map loaded.
      this._spline = new THREE.CatmullRomCurve3([], true);
      this._waypoints = [];
      this._checkpoints = [];
      this._finishLine = null;
    }
  }

  // -------------------------------------------------------------------------
  // Spline helpers
  // -------------------------------------------------------------------------

  /** Returns the closed CatmullRomCurve3 for this track. */
  getWaypointSpline(): THREE.CatmullRomCurve3 {
    return this._spline;
  }

  /** Returns all pre-sampled waypoints. */
  getWaypoints(): Waypoint[] {
    return this._waypoints;
  }

  /**
   * Returns the Waypoint whose position is closest to `position`.
   * Performs a linear scan over the pre-sampled waypoints array.
   */
  getNearestWaypoint(position: THREE.Vector3): Waypoint {
    let best = this._waypoints[0];
    let bestDist = Infinity;

    for (const wp of this._waypoints) {
      const d = wp.position.distanceToSquared(position);
      if (d < bestDist) {
        bestDist = d;
        best = wp;
      }
    }

    return best;
  }

  /**
   * Estimates the spline parameter `t ∈ [0, 1)` for the waypoint nearest to
   * `position`, then refines using Three.js `getUtoTmapping` to convert from
   * the arc-length fraction to the curve parameter.
   *
   * The returned value is used as `trackDistanceCovered` in LapState.
   */
  getSplineParameter(position: THREE.Vector3): number {
    if (this._waypoints.length === 0) return 0;

    const nearest = this.getNearestWaypoint(position);
    const count = this._waypoints.length;

    // The waypoint at index i was sampled at t = i / count.
    return nearest.index / count;
  }

  // -------------------------------------------------------------------------
  // Checkpoint / LapState accessors
  // -------------------------------------------------------------------------

  /** Ordered array of resolved checkpoints. */
  get checkpoints(): Checkpoint[] {
    return this._checkpoints;
  }

  /**
   * The finish line. Uses the dedicated `finishLine` definition when supplied
   * in MapDefinition, otherwise falls back to the last checkpoint.
   */
  get finishLine(): Checkpoint {
    return this._finishLine ?? this._checkpoints[this._checkpoints.length - 1];
  }

  /** Creates a fresh LapState for the given vehicle. */
  initLapState(vehicleId: string): LapState {
    return {
      vehicleId,
      currentLap: 0,
      nextCheckpointIndex: 0,
      trackDistanceCovered: 0,
      lapTimes: [],
      lapStartTime: 0,
    };
  }

  // -------------------------------------------------------------------------
  // Task 4.2 — per-frame checkpoint crossing detection
  // -------------------------------------------------------------------------

  /**
   * Stores a copy of `position` as the previous-frame position for
   * `vehicleId`.  Call this once after the vehicle has been repositioned
   * (e.g. after a reset) so that the sign-change detector starts from a
   * known baseline.
   */
  setPreviousPosition(vehicleId: string, position: THREE.Vector3): void {
    this._previousPositions.set(vehicleId, position.clone());
  }

  /**
   * Per-frame checkpoint crossing detection.
   *
   * Algorithm:
   *   1. If no previous position is stored, record the current position and
   *      return — there is nothing to compare yet.
   *   2. If `lapState.nextCheckpointIndex >= checkpoints.length`, all
   *      checkpoints have been passed this lap; finish-line detection is
   *      handled by task 4.3.  Return immediately.
   *   3. Compute the signed distance from both the previous and current
   *      positions to the target checkpoint's plane.
   *   4. A sign change (product of signed distances < 0, or either == 0)
   *      means the vehicle crossed the plane this frame.
   *   5. Additionally, the current position must be within `checkpoint.width
   *      * 2` of the checkpoint's world position to reject lateral misses.
   *   6. On a valid crossing: advance `nextCheckpointIndex` and update
   *      `trackDistanceCovered` using the spline parameter.
   *   7. Store the current position as the new previous position.
   *
   * Requirements: 4.1, 4.2
   */
  updateCheckpoints(
    vehicleId: string,
    currentPosition: THREE.Vector3,
    lapState: LapState,
    _elapsedTime: number,
  ): void {
    const prevPos = this._previousPositions.get(vehicleId);

    if (!prevPos) {
      // First call for this vehicle: seed the previous-position store.
      this._previousPositions.set(vehicleId, currentPosition.clone());
      return;
    }

    // All checkpoints already crossed — finish-line detection is task 4.3.
    if (lapState.nextCheckpointIndex >= this._checkpoints.length) {
      this._previousPositions.set(vehicleId, currentPosition.clone());
      return;
    }

    const checkpoint = this._checkpoints[lapState.nextCheckpointIndex];

    const distCurrent = checkpoint.plane.distanceToPoint(currentPosition);
    const distPrev = checkpoint.plane.distanceToPoint(prevPos);

    // Sign change: the product is negative when the signs differ, or one of
    // the distances is exactly zero (the vehicle is on the plane boundary).
    const crossed =
      distCurrent * distPrev < 0 ||
      distCurrent === 0 ||
      distPrev === 0;

    if (crossed) {
      // Lateral proximity check: reject passes that are too far from the gate
      // centre in the directions perpendicular to the checkpoint's normal.
      //
      // We measure the distance from the current position to the checkpoint
      // world position, then subtract the component along the plane normal
      // (the "forward" component through the gate).  What remains is the
      // purely lateral displacement within the gate plane.
      //
      //   offset = currentPosition − checkpoint.worldPosition
      //   forwardComponent = dot(offset, normal) * normal
      //   lateralOffset = offset − forwardComponent
      //   lateralDist = |lateralOffset|
      //
      // This ensures that a fast vehicle that has overshot the checkpoint
      // along the normal direction (but was well within the gate width) is
      // correctly counted.
      const offset = currentPosition.clone().sub(checkpoint.worldPosition);
      const forwardLength = offset.dot(checkpoint.plane.normal);
      const forwardComponent = checkpoint.plane.normal
        .clone()
        .multiplyScalar(forwardLength);
      const lateralOffset = offset.clone().sub(forwardComponent);
      const lateralDist = lateralOffset.length();

      if (lateralDist <= checkpoint.width * 2) {
        lapState.nextCheckpointIndex += 1;
        lapState.trackDistanceCovered = this.getSplineParameter(currentPosition);
      }
    }

    // Always update previous position for the next frame.
    this._previousPositions.set(vehicleId, currentPosition.clone());
  }

  // -------------------------------------------------------------------------
  // Task 4.3 — finish-line crossing detection
  // -------------------------------------------------------------------------

  /**
   * Per-frame finish-line crossing detection.
   *
   * Returns `true` if a lap was completed on this call, `false` otherwise.
   *
   * Algorithm:
   *   1. If `lapState.nextCheckpointIndex < checkpoints.length`, the vehicle
   *      has not yet passed all checkpoints this lap — return `false`.
   *   2. Use signed-distance sign-change detection against `finishLine.plane`
   *      (same approach as `updateCheckpoints`).
   *   3. Additionally require `currentPosition.distanceTo(finishLine.worldPosition)
   *      <= finishLine.width * 2` to reject lateral misses.
   *   4. On a valid crossing:
   *      a. Push `elapsedTime - lapState.lapStartTime` onto `lapState.lapTimes`.
   *      b. Set `lapState.lapStartTime = elapsedTime`.
   *      c. Increment `lapState.currentLap`.
   *      d. Reset `lapState.nextCheckpointIndex = 0`.
   *      e. Emit `GAME_EVENTS.LAP_COMPLETE` via `GameManager`.
   *      f. Update the stored previous position.
   *      g. Return `true`.
   *   5. Always update previous position and return `false` if no crossing.
   *
   * Requirements: 4.1, 4.2, 4.6
   */
  updateFinishLine(
    vehicleId: string,
    currentPosition: THREE.Vector3,
    lapState: LapState,
    elapsedTime: number,
  ): boolean {
    // Guard: all checkpoints must have been crossed first.
    if (lapState.nextCheckpointIndex < this._checkpoints.length) {
      this._previousPositions.set(vehicleId, currentPosition.clone());
      return false;
    }

    const prevPos = this._previousPositions.get(vehicleId);

    if (!prevPos) {
      // No previous position yet — seed and bail.
      this._previousPositions.set(vehicleId, currentPosition.clone());
      return false;
    }

    const fl = this.finishLine;

    const distCurrent = fl.plane.distanceToPoint(currentPosition);
    const distPrev    = fl.plane.distanceToPoint(prevPos);

    const crossed =
      distCurrent * distPrev < 0 ||
      distCurrent === 0 ||
      distPrev === 0;

    if (crossed && currentPosition.distanceTo(fl.worldPosition) <= fl.width * 2) {
      // Record the lap time.
      const lapTime = elapsedTime - lapState.lapStartTime;
      lapState.lapTimes.push(lapTime);

      // Reset lap timing.
      lapState.lapStartTime = elapsedTime;

      // Advance lap counter.
      lapState.currentLap += 1;

      // Reset checkpoint sequence for the next lap.
      lapState.nextCheckpointIndex = 0;

      // Notify the rest of the game.
      GameManager.getInstance().emit(GAME_EVENTS.LAP_COMPLETE, {
        vehicleId,
        lap: lapState.currentLap,
        lapTime,
      });

      this._previousPositions.set(vehicleId, currentPosition.clone());
      return true;
    }

    // No crossing detected this frame.
    this._previousPositions.set(vehicleId, currentPosition.clone());
    return false;
  }

  /**
   * Unified per-frame progress updater for live races: advances sequential
   * checkpoints or checks the finish line (without losing prevPos between them).
   * Returns `true` if a lap was completed this frame.
   */
  updateVehicleProgress(
    vehicleId: string,
    currentPosition: THREE.Vector3,
    lapState: LapState,
    elapsedTime: number,
    totalLaps?: number,
    isPlayer: boolean = false,
  ): boolean {
    let lapCompleted = false;
    if (lapState.nextCheckpointIndex < this._checkpoints.length) {
      this.updateCheckpoints(vehicleId, currentPosition, lapState, elapsedTime);
    } else {
      lapCompleted = this.updateFinishLine(vehicleId, currentPosition, lapState, elapsedTime);
    }

    // Update continuous distance along spline for fine-grained race position.
    if (this._waypoints.length > 0) {
      const t = this.getSplineParameter(currentPosition);
      // Avoid wrap-around jumps from 0.99 to 0.01 right before the finish line.
      if (lapState.nextCheckpointIndex === 0 && t > 0.75) {
        lapState.trackDistanceCovered = 0;
      } else {
        lapState.trackDistanceCovered = t;
      }
    }

    if (lapCompleted && isPlayer && totalLaps !== undefined && lapState.currentLap >= totalLaps) {
      GameManager.getInstance().emit(GAME_EVENTS.RACE_COMPLETE, {
        vehicleId,
        lapTimes: lapState.lapTimes,
        totalTime: elapsedTime,
      });
    }

    return lapCompleted;
  }

  // -------------------------------------------------------------------------
  // Race position helpers
  // -------------------------------------------------------------------------

  /**
   * Compares two LapState records.  Returns negative when `a` is ahead of
   * `b`, positive when `b` is ahead, zero only when vehicleIds are identical.
   *
   * Sort order (descending = further ahead):
   *   1. currentLap              DESC
   *   2. nextCheckpointIndex     DESC
   *   3. trackDistanceCovered    DESC
   *   4. vehicleId               ASC  (lexicographic tie-breaker)
   */
  private static compareProgress(a: LapState, b: LapState): number {
    if (b.currentLap !== a.currentLap) {
      return b.currentLap - a.currentLap;
    }
    if (b.nextCheckpointIndex !== a.nextCheckpointIndex) {
      return b.nextCheckpointIndex - a.nextCheckpointIndex;
    }
    if (b.trackDistanceCovered !== a.trackDistanceCovered) {
      return b.trackDistanceCovered - a.trackDistanceCovered;
    }
    if (a.vehicleId < b.vehicleId) return -1;
    if (a.vehicleId > b.vehicleId) return 1;
    return 0;
  }

  /**
   * Returns the 1-based race position of `vehicleId` given the current
   * `lapStates` for all competitors.
   *
   * Requirements: 4.4
   */
  getRacePosition(vehicleId: string, lapStates: Map<string, LapState>): number {
    const sorted = Array.from(lapStates.values()).sort(
      TrackManager.compareProgress,
    );

    const index = sorted.findIndex((s) => s.vehicleId === vehicleId);
    if (index === -1) {
      return lapStates.size + 1;
    }

    return index + 1;
  }

  /**
   * Returns a Map of vehicleId → 1-based position for every competitor in
   * `lapStates`.
   *
   * Requirements: 4.4
   */
  getAllRacePositions(lapStates: Map<string, LapState>): Map<string, number> {
    const sorted = Array.from(lapStates.values()).sort(
      TrackManager.compareProgress,
    );

    const result = new Map<string, number>();
    sorted.forEach((state, index) => {
      result.set(state.vehicleId, index + 1);
    });

    return result;
  }

  // -------------------------------------------------------------------------
  // Private helpers
  // -------------------------------------------------------------------------

  private _buildWaypoints(count: number): Waypoint[] {
    const waypoints: Waypoint[] = [];
    for (let i = 0; i < count; i++) {
      const t = i / count; // excludes t = 1 on a closed curve
      const position = this._spline.getPoint(t);
      const tangent = this._spline.getTangent(t).normalize();
      waypoints.push({ index: i, position, tangent });
    }
    return waypoints;
  }
}
