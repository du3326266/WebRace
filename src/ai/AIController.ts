/**
 * AIController — pure-pursuit waypoint follower with curvature-based braking,
 * proximity avoidance, overtake offset, and off-track recovery.
 *
 * Strictly navigates from the track waypoint spline — never reads player
 * position as a navigation target (Requirement 9.7).
 *
 * Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7
 */

import * as THREE from 'three';
import { DrivingProfile } from './DrivingProfiles';
import { VehicleController, VehicleInput, VehicleState } from '../physics/VehicleController';
import { TrackManager } from '../track/TrackManager';

export interface AIUpdateResult {
  input: VehicleInput;
  /** The base waypoint drawn from the track spline (for navigation invariant verification). */
  targetWaypoint: THREE.Vector3;
  /** Estimated local spline curvature (rad/m or normalized heading change). */
  curvature: number;
  /** Whether the controller is currently in recovery countdown. */
  isRecovering: boolean;
}

const DETECTION_RADIUS = 10.0;
const OVERTAKE_RADIUS = 18.0;
const OFF_TRACK_THRESHOLD = 15.0;
const RECOVERY_DELAY = 2.0;
const RECOVERY_WINDOW = 10.0;
const MAX_CONSECUTIVE_RECOVERIES = 3;

export function cornerSpeedLimit(maxSpeedKmh: number, curvature: number, brakingEagerness: number): number {
  const safeCurvature = Math.max(0, curvature);
  return maxSpeedKmh * (1 / (1 + safeCurvature * brakingEagerness));
}

export class AIController {
  readonly profile: DrivingProfile;
  readonly vehicle: VehicleController;
  currentWaypointIndex: number = 0;

  private _offTrackTimer: number = 0;
  private _recoveryTimestamps: number[] = [];
  private _elapsedTime: number = 0;
  private _overtakeOffset: number = 0;
  private _lastBaseWaypoint: THREE.Vector3 = new THREE.Vector3();

  constructor(profile: DrivingProfile, vehicle: VehicleController) {
    this.profile = profile;
    this.vehicle = vehicle;
  }

  /** Resets internal recovery and overtake state (used on race restart). */
  reset(): void {
    this.currentWaypointIndex = 0;
    this._offTrackTimer = 0;
    this._recoveryTimestamps = [];
    this._elapsedTime = 0;
    this._overtakeOffset = 0;
  }

  get lastTargetWaypoint(): THREE.Vector3 {
    return this._lastBaseWaypoint.clone();
  }

  /**
   * Computes steering, throttle, brake, and nitro inputs for one tick based
   * solely on `track` waypoints and proximity repulsion from nearby vehicles.
   */
  update(
    dt: number,
    track: TrackManager,
    allVehicles: VehicleState[],
    trackHalfWidth: number = 10,
  ): AIUpdateResult {
    this._elapsedTime += dt;
    const waypoints = track.getWaypoints();
    if (waypoints.length === 0) {
      return {
        input: { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false },
        targetWaypoint: new THREE.Vector3(),
        curvature: 0,
        isRecovering: false,
      };
    }

    const s = this.vehicle.state;
    const nearest = track.getNearestWaypoint(s.position);
    this.currentWaypointIndex = nearest.index;

    const distToTrack = Math.hypot(
      s.position.x - nearest.position.x,
      s.position.z - nearest.position.z,
    );

    // -----------------------------------------------------------------------
    // Recovery mode (Requirement 9.5)
    // -----------------------------------------------------------------------
    let isRecovering = false;
    if (!s.isGrounded || distToTrack > Math.max(OFF_TRACK_THRESHOLD, trackHalfWidth + 6)) {
      isRecovering = true;
      this._offTrackTimer += dt;
      if (this._offTrackTimer >= RECOVERY_DELAY) {
        this._performRecovery(track, nearest.index);
      }
    } else {
      this._offTrackTimer = 0;
    }

    // -----------------------------------------------------------------------
    // Pure-pursuit lookahead waypoint selection (Requirements 9.3, 9.7)
    // -----------------------------------------------------------------------
    const speedMs = Math.max(0, s.speed) / 3.6;
    const lookaheadMeters = THREE.MathUtils.clamp(8 + speedMs * 0.45, 8, 28);
    const totalWaypoints = waypoints.length;
    const approxSpacing = Math.max(
      1,
      track.getWaypointSpline().getLength() / totalWaypoints,
    );
    const lookaheadSteps = Math.max(1, Math.round(lookaheadMeters / approxSpacing));
    const targetIdx = (nearest.index + lookaheadSteps) % totalWaypoints;
    const baseWaypoint = waypoints[targetIdx].position.clone();
    this._lastBaseWaypoint.copy(baseWaypoint);

    // Lateral right vector of track tangent at target
    const targetTangent = waypoints[targetIdx].tangent;
    const trackRight = new THREE.Vector3(-targetTangent.z, 0, targetTangent.x).normalize();

    // -----------------------------------------------------------------------
    // Proximity avoidance & overtake logic (Requirements 9.4, 9.6)
    // -----------------------------------------------------------------------
    let avoidanceOffset = this.profile.preferredLane;
    let shouldSlowForTraffic = false;
    let overtakeTarget = 0;

    for (const other of allVehicles) {
      if (other === s) continue;
      const toOther = new THREE.Vector3().subVectors(other.position, s.position);
      toOther.y = 0;
      const dist = toOther.length();
      if (dist < 1e-3 || dist > OVERTAKE_RADIUS) continue;

      const forwardProj = toOther.dot(s.heading);
      if (forwardProj <= 0) continue; // behind us

      const rightVec = new THREE.Vector3(-s.heading.z, 0, s.heading.x).normalize();
      const lateralProj = toOther.dot(rightVec);

      // Overtake check: slower vehicle ahead within overtake zone
      if (dist < OVERTAKE_RADIUS && other.speed < s.speed - 5 && Math.abs(lateralProj) < 4.5) {
        const passDir = lateralProj >= 0 ? -1 : 1;
        const maxLane = Math.max(2.5, trackHalfWidth - 2.8);
        overtakeTarget = THREE.MathUtils.clamp(
          passDir * (3.5 + this.profile.aggression * 2.0),
          -maxLane,
          maxLane,
        );
      }

      // Close avoidance repulsion field
      if (dist < DETECTION_RADIUS && Math.abs(lateralProj) < 3.6) {
        const weight = (DETECTION_RADIUS - dist) / DETECTION_RADIUS;
        const pushDir = lateralProj >= 0 ? -1 : 1;
        avoidanceOffset += pushDir * weight * (3.0 + this.profile.aggression * 1.5);
        if (dist < 5.5 && Math.abs(lateralProj) < 2.2 && other.speed < s.speed) {
          shouldSlowForTraffic = true;
        }
      }
    }

    this._overtakeOffset = THREE.MathUtils.lerp(
      this._overtakeOffset,
      overtakeTarget,
      Math.min(1, dt * 3.5),
    );
    const maxOffset = Math.max(1.5, trackHalfWidth - 2.6);
    const totalOffset = THREE.MathUtils.clamp(
      avoidanceOffset + this._overtakeOffset,
      -maxOffset,
      maxOffset,
    );

    const aimPoint = baseWaypoint.clone().addScaledVector(trackRight, totalOffset);

    // Compute signed steering angle from vehicle heading to aimPoint
    const toAim = new THREE.Vector3().subVectors(aimPoint, s.position);
    toAim.y = 0;
    let steer = 0;
    if (toAim.lengthSq() > 1e-4) {
      toAim.normalize();
      const crossY = s.heading.x * toAim.z - s.heading.z * toAim.x;
      const dot = THREE.MathUtils.clamp(s.heading.dot(toAim), -1, 1);
      // Note: VehicleController rotates heading around +Y by positive yawDelta when steer > 0,
      // which rotates (0, 0, -1) toward (-1, 0, 0) (left). So invert crossY sign carefully:
      // cross((hx,0,hz), (ax,0,az)).y = hz*ax - hx*az; positive means aim is CW (right).
      const angle = Math.atan2(s.heading.z * toAim.x - s.heading.x * toAim.z, dot);
      // Use positive yaw when crossY < 0 (aim is CCW/left of heading)
      const signedYaw = Math.atan2(-crossY, dot);
      steer = THREE.MathUtils.clamp(
        signedYaw / Math.max(0.25, this.vehicle.def.steerMax),
        -1,
        1,
      );
      void angle;
    }

    // -----------------------------------------------------------------------
    // Curvature-based braking (Requirement 9.3)
    // -----------------------------------------------------------------------
    const curvature = this._estimateCurvature(waypoints, nearest.index, approxSpacing);
    const profileMaxSpeed = this.vehicle.def.maxSpeed * this.profile.topSpeedFactor;
    const targetCornerSpeed = cornerSpeedLimit(
      profileMaxSpeed,
      curvature,
      this.profile.brakingEagerness,
    );

    let throttle = 1;
    let brake = 0;

    if (s.speed > targetCornerSpeed + 3) {
      throttle = 0;
      const excess = (s.speed - targetCornerSpeed) / Math.max(20, profileMaxSpeed);
      brake = THREE.MathUtils.clamp(excess * (1.2 + this.profile.brakingEagerness), 0.25, 1);
    } else if (s.speed > profileMaxSpeed) {
      throttle = 0.15;
    } else if (shouldSlowForTraffic) {
      throttle = 0.2;
      brake = 0.35;
    } else if (curvature > 0.25 && s.speed > targetCornerSpeed * 0.85) {
      throttle = 0.55;
    }

    // Occasional nitro on long straightaways when trailing
    const useNitro =
      curvature < 0.08 &&
      s.speed > profileMaxSpeed * 0.55 &&
      s.speed < profileMaxSpeed * 0.96 &&
      s.nitroCharge > 0.85 &&
      this.profile.aggression > 0.55 &&
      !isRecovering;

    return {
      input: {
        throttle,
        brake,
        steer,
        handbrake: false,
        nitro: useNitro,
      },
      targetWaypoint: baseWaypoint,
      curvature,
      isRecovering,
    };
  }

  private _estimateCurvature(
    waypoints: { position: THREE.Vector3; tangent: THREE.Vector3 }[],
    startIdx: number,
    spacing: number,
  ): number {
    const n = waypoints.length;
    const lookSteps = Math.max(3, Math.min(18, Math.round(35 / Math.max(1, spacing))));
    let maxAngleDiff = 0;
    const t0 = waypoints[startIdx % n].tangent;
    for (let step = 1; step <= lookSteps; step++) {
      const ti = waypoints[(startIdx + step) % n].tangent;
      const dot = THREE.MathUtils.clamp(t0.dot(ti), -1, 1);
      const angle = Math.acos(dot);
      if (angle > maxAngleDiff) maxAngleDiff = angle;
    }
    return maxAngleDiff * 1.4;
  }

  private _performRecovery(track: TrackManager, nearestIdx: number): void {
    this._offTrackTimer = 0;
    // Track timestamps within the last 10 seconds
    this._recoveryTimestamps = this._recoveryTimestamps.filter(
      (t) => this._elapsedTime - t <= RECOVERY_WINDOW,
    );
    this._recoveryTimestamps.push(this._elapsedTime);

    const waypoints = track.getWaypoints();
    if (this._recoveryTimestamps.length >= MAX_CONSECUTIVE_RECOVERIES && track.checkpoints.length > 0) {
      // Teleport directly to the next checkpoint ahead along the spline
      const cp = track.checkpoints[Math.floor((nearestIdx / Math.max(1, waypoints.length)) * track.checkpoints.length) % track.checkpoints.length];
      const heading = cp.plane.normal.clone().normalize();
      this.vehicle.resetToCheckpoint(cp.worldPosition, heading);
      this._recoveryTimestamps = [];
    } else if (waypoints.length > 0) {
      const wp = waypoints[nearestIdx % waypoints.length];
      this.vehicle.resetToCheckpoint(wp.position.clone().add(new THREE.Vector3(0, 0.5, 0)), wp.tangent);
    }
  }
}
