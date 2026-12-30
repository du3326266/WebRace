/**
 * VehicleController — arcade-simulation vehicle physics step.
 *
 * Requirements: 7.1, 7.2, 6.2, 6.3, 7.3, 7.4, 7.5, 6.5
 */

import * as THREE from 'three';
import { GroundProjector } from './GroundProjection';
import { GameManager, GAME_EVENTS } from '../core/GameManager';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type SurfaceType = 'dry' | 'wet' | 'snow';

export interface VehicleInput {
  /** Acceleration pedal, 0–1. */
  throttle: number;
  /** Brake pedal, 0–1. */
  brake: number;
  /** Steering axis, −1 (full left) to 1 (full right). */
  steer: number;
  /** Hand-brake engaged. */
  handbrake: boolean;
  /** Nitro boost requested. */
  nitro: boolean;
}

export interface VehicleState {
  position: THREE.Vector3;
  rotation: THREE.Quaternion;
  /** World-space velocity vector, m/s. */
  velocity: THREE.Vector3;
  /** Scalar speed in km/h. */
  speed: number;
  /** Current steer angle in radians. */
  steerAngle: number;
  /** Cumulative wheel rotation in radians. */
  wheelRotation: number;
  /** Per-corner suspension compression [FL, FR, RL, RR]. */
  suspensionOffset: [number, number, number, number];
  surfaceType: SurfaceType;
  isGrounded: boolean;
  /** Nitro charge level, 0–1. */
  nitroCharge: number;
  /** Drift intensity, 0–1. */
  driftIntensity: number;
  /** Forward direction unit vector (world space). */
  heading: THREE.Vector3;
  /** Lateral (sideways) velocity in m/s — positive = right, negative = left. */
  lateralVelocity: number;
}

export interface VehicleDefinition {
  id: string;
  name: string;
  /** Vehicle mass in kg (e.g. 1200). */
  mass: number;
  /** Maximum traction force in N (e.g. 8000). */
  maxForce: number;
  /** Maximum braking force in N (e.g. 12000). */
  brakeForce: number;
  /** Top speed in km/h (e.g. 220). */
  maxSpeed: number;
  /** Maximum steer angle in radians (e.g. 0.6). */
  steerMax: number;
  /** Aerodynamic drag coefficient (e.g. 0.4). */
  dragCoefficient: number;
  /** Force multiplier while nitro is active (e.g. 1.5). */
  nitroBoostFactor: number;
  /** Nitro boost duration in seconds (e.g. 3). */
  nitroDuration: number;
  /** Time to fully recharge nitro in seconds (e.g. 8). */
  nitroRechargeTime: number;
  /** Grip factor on dry surface (e.g. 1.0). */
  gripDry: number;
  /** Grip factor on wet surface (e.g. 0.65). */
  gripWet: number;
  /** Grip factor on snowy surface (e.g. 0.4). */
  gripSnow: number;
  /** Local wheel-contact offsets [FL, FR, RL, RR]. */
  wheelPositions: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
}

/**
 * Locks out all driving inputs while the race countdown is active.
 *
 * Requirements: 3.2
 */
export function applyCountdownLockout(input: VehicleInput, isCountdown: boolean): VehicleInput {
  if (!isCountdown) return input;
  return {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    nitro: false,
  };
}

// ---------------------------------------------------------------------------
// Surface friction multipliers
// ---------------------------------------------------------------------------

/**
 * Per-surface multipliers applied to braking force, acceleration force,
 * and effective steering angle.
 *
 * Requirements: 7.3, 7.4, 7.5
 */
export const SURFACE_FRICTION: Record<
  SurfaceType,
  { brakeMultiplier: number; accelMultiplier: number; steerMultiplier: number }
> = {
  dry:  { brakeMultiplier: 1.0,  accelMultiplier: 1.0,  steerMultiplier: 1.0 },
  wet:  { brakeMultiplier: 0.65, accelMultiplier: 0.75, steerMultiplier: 0.8 },
  snow: { brakeMultiplier: 0.4,  accelMultiplier: 0.5,  steerMultiplier: 0.6 },
};

// ---------------------------------------------------------------------------
// Internal constants
// ---------------------------------------------------------------------------

/** Nominal wheelbase used for heading-rotation scaling (metres). */
const WHEELBASE = 2.5;

/** Assumed wheel radius for rotation accumulation (metres). */
const WHEEL_RADIUS = 0.35;

/** Physics dt cap in seconds — prevents tunnelling on frame spikes. */
const MAX_DT = 0.05;

// ---------------------------------------------------------------------------
// VehicleController
// ---------------------------------------------------------------------------

export class VehicleController {
  readonly def: VehicleDefinition;
  state: VehicleState;
  readonly groundProjector: GroundProjector;

  /** Whether the nitro boost is currently active. */
  private _nitroActive: boolean = false;

  /** Seconds remaining in the current boost (tracks depletion alongside nitroCharge). */
  private _nitroTimer: number = 0;

  /**
   * @param def          Vehicle specification (mass, forces, grip, etc.)
   * @param initialState Partial state; unspecified fields receive safe defaults.
   */
  constructor(def: VehicleDefinition, initialState: Partial<VehicleState> = {}) {
    this.def = def;
    this.groundProjector = new GroundProjector();

    this.state = {
      position:         initialState.position        ?? new THREE.Vector3(0, 0, 0),
      rotation:         initialState.rotation        ?? new THREE.Quaternion(),
      velocity:         initialState.velocity        ?? new THREE.Vector3(0, 0, 0),
      speed:            initialState.speed           ?? 0,
      steerAngle:       initialState.steerAngle      ?? 0,
      wheelRotation:    initialState.wheelRotation   ?? 0,
      suspensionOffset: initialState.suspensionOffset ?? [0, 0, 0, 0],
      surfaceType:      initialState.surfaceType     ?? 'dry',
      isGrounded:       initialState.isGrounded      ?? true,
      nitroCharge:      initialState.nitroCharge     ?? 1,
      driftIntensity:   initialState.driftIntensity  ?? 0,
      heading:          initialState.heading         ?? new THREE.Vector3(0, 0, -1),
      lateralVelocity:  initialState.lateralVelocity ?? 0,
    };
  }

  // -------------------------------------------------------------------------
  // Nitro accessor
  // -------------------------------------------------------------------------

  /** Whether the nitro boost is currently active. */
  get isNitroActive(): boolean {
    return this._nitroActive;
  }

  // -------------------------------------------------------------------------
  // Core physics step
  // -------------------------------------------------------------------------

  /**
   * Integrates one physics tick and returns the mutated `VehicleState`.
   *
   * Algorithm (per task spec):
   *  1. Clamp dt to MAX_DT to prevent tunnelling.
   *  2. Resolve grip from surface type.
   *  3. Compute net force (throttle − brake).
   *  4. Compute aerodynamic drag (proportional to speed²).
   *  5. Net acceleration → integrate longitudinal speed.
   *  6. Clamp speed to [−maxSpeed * 0.3, maxSpeed] in m/s.
   *  7. Speed-dependent steering reduction.
   *  8. Rotate heading vector by steer × angular rate.
   *  9a. Handbrake drift — lateral slide and drift intensity build-up.
   *  9b. Normal lateral friction dampening.
   * 10. Advance position along heading + lateral slide.
   * 11. Update scalar speed (km/h).
   * 12. Store steer angle.
   * 13. Accumulate wheel rotation.
   * 14. Decay lateralVelocity.
   */
  update(dt: number, input: VehicleInput): VehicleState {
    const s = this.state;
    const d = this.def;

    // 1. Clamp dt.
    const safeDt = Math.min(dt, MAX_DT);

    // 2. Surface friction multipliers.
    const friction = SURFACE_FRICTION[s.surfaceType];
    const frictionMultiplier = friction.brakeMultiplier; // general grip scalar

    // --- Nitro system (Requirement 6.5) ---
    if (input.nitro && s.nitroCharge >= 0.25 && !this._nitroActive) {
      // Activate nitro boost.
      this._nitroActive = true;
      this._nitroTimer  = d.nitroDuration;
      GameManager.getInstance().emit(GAME_EVENTS.NITRO_ACTIVATE);
    }

    let effectiveMaxForce = d.maxForce;
    if (this._nitroActive) {
      // Apply boost multiplier for this frame.
      effectiveMaxForce *= d.nitroBoostFactor;
      // Deplete charge linearly over nitroDuration seconds.
      s.nitroCharge -= safeDt / d.nitroDuration;
      this._nitroTimer -= safeDt;
      if (s.nitroCharge <= 1e-6) {
        s.nitroCharge    = 0;
        this._nitroActive = false;
        this._nitroTimer  = 0;
      }
    } else {
      // Recharge linearly over nitroRechargeTime seconds while inactive.
      s.nitroCharge = Math.min(1, s.nitroCharge + safeDt / d.nitroRechargeTime);
    }
    // --- End nitro system ---

    // 3. Effective driving force (N).
    //    When handbrake is active, braking force is zeroed — the handbrake locks the
    //    rear wheels for drift rather than providing deceleration.
    const handbrakeActive = input.handbrake;
    const brakeForce = handbrakeActive ? 0 : input.brake * d.brakeForce * friction.brakeMultiplier;
    const force = input.throttle * effectiveMaxForce * friction.accelMultiplier - brakeForce;

    // 4. Aerodynamic drag (N).
    const speedMs = s.speed / 3.6;
    const drag = d.dragCoefficient * speedMs * speedMs * Math.sign(speedMs);

    // 5. Net acceleration (m/s²).
    const accel = (force - drag) / d.mass;

    // 6. Integrate speed, then clamp.
    const maxSpeedMs = d.maxSpeed / 3.6;
    const minSpeedMs = -maxSpeedMs * 0.3;
    let newSpeedMs = speedMs + accel * safeDt;
    newSpeedMs = Math.max(minSpeedMs, Math.min(maxSpeedMs, newSpeedMs));

    // 7. Speed-dependent steering: less authority at high speed.
    const speedFactor = Math.max(0.1, 1 - Math.abs(newSpeedMs) / maxSpeedMs);

    // Reduce steering response by 20 % at high drift intensity (oversteer simulation).
    const driftSteerReduction = handbrakeActive ? 1 - 0.2 * s.driftIntensity : 1;
    const effectiveSteer =
      input.steer * d.steerMax * speedFactor * friction.steerMultiplier * driftSteerReduction;

    // 8. Rotate heading around world Y.
    if (Math.abs(newSpeedMs) > 1e-4) {
      const yawDelta = effectiveSteer * newSpeedMs * safeDt / WHEELBASE;
      const yawQuat  = new THREE.Quaternion();
      yawQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawDelta);
      s.heading.applyQuaternion(yawQuat).normalize();
      s.rotation.setFromUnitVectors(new THREE.Vector3(0, 0, -1), s.heading);
    }

    // Compute sideDir — right vector of current heading in the XZ plane (perpendicular, normalised).
    // heading is (hx, 0, hz), so right = (hz, 0, -hx) gives a 90° CW rotation around Y.
    const sideDir = new THREE.Vector3(s.heading.z, 0, -s.heading.x).normalize();

    // 9a / 9b. Lateral friction and drift intensity.
    if (handbrakeActive) {
      // Handbrake: apply only 30 % lateral friction dampening (rear grip reduced → slide).
      const lateralDamp = 0.30;
      s.lateralVelocity *= lateralDamp;

      // Lateral acceleration from drift — scales with driftIntensity × speed.
      const sideAccel = s.driftIntensity * Math.abs(newSpeedMs) / 50;
      s.lateralVelocity += sideAccel * Math.sign(input.steer || effectiveSteer) * safeDt;

      // Drift intensity builds more aggressively under handbrake (factor 5 vs 3).
      s.driftIntensity = Math.min(
        1,
        s.driftIntensity + Math.abs(effectiveSteer) * safeDt * 5,
      );
    } else {
      // Normal: 90 % lateral friction dampening.
      const lateralDamp = 0.90;
      s.lateralVelocity *= lateralDamp;

      // Drift intensity decays at 1.5 /s.
      s.driftIntensity = Math.max(0, s.driftIntensity - safeDt * 1.5);
    }

    // Clamp lateral velocity to ±speed * 0.5.
    const latMax = Math.abs(newSpeedMs) * 0.5;
    s.lateralVelocity = Math.max(-latMax, Math.min(latMax, s.lateralVelocity));

    // 10. Advance position along heading and lateral direction.
    s.position.addScaledVector(s.heading, newSpeedMs * safeDt);
    s.position.addScaledVector(sideDir, s.lateralVelocity * safeDt);

    // 11. Update scalar speed (km/h).
    s.speed = newSpeedMs * 3.6;

    // 12. Store steer angle.
    s.steerAngle = effectiveSteer;

    // 13. Accumulate wheel rotation.
    s.wheelRotation += (newSpeedMs * safeDt) / WHEEL_RADIUS;

    // 14. Decay lateralVelocity by friction.
    s.lateralVelocity *= (1 - frictionMultiplier * safeDt * 5);

    // Update velocity vector to match heading × speed (for downstream consumers).
    s.velocity.copy(s.heading).multiplyScalar(newSpeedMs);

    // Ground projection: adjust Y position, pitch/roll, and isGrounded flag.
    this.groundProjector.applyToState(s, safeDt);

    return s;
  }

  // -------------------------------------------------------------------------
  // Surface type
  // -------------------------------------------------------------------------

  /**
   * Updates the surface type the vehicle is currently driving on.
   * The track/map layer calls this whenever the vehicle moves onto a
   * different surface segment.
   *
   * Requirements: 7.3, 7.4, 7.5
   */
  setSurfaceType(type: SurfaceType): void {
    this.state.surfaceType = type;
  }

  // -------------------------------------------------------------------------
  // Ground meshes
  // -------------------------------------------------------------------------

  /**
   * Passes a new set of ground meshes to the internal GroundProjector.
   * The track/map layer calls this after scene geometry is loaded so the
   * raycast has actual geometry to test against.
   *
   * Requirements: 7.7
   */
  setGroundMeshes(meshes: THREE.Mesh[]): void {
    this.groundProjector.setGroundMeshes(meshes);
  }

  /**
   * Computes speed-dependent effective steering angle (radians) without
   * mutating state. Useful for tests and UI feedback.
   *
   * Requirements: 7.2
   */
  getEffectiveSteer(steer: number, speedKmh: number = this.state.speed): number {
    const friction = SURFACE_FRICTION[this.state.surfaceType];
    const speedMs = Math.abs(speedKmh) / 3.6;
    const maxSpeedMs = this.def.maxSpeed / 3.6;
    const speedFactor = Math.max(0.1, 1 - speedMs / maxSpeedMs);
    return steer * this.def.steerMax * speedFactor * friction.steerMultiplier;
  }

  // -------------------------------------------------------------------------
  // Collision impulse
  // -------------------------------------------------------------------------

  /**
   * Applies a collision impulse along `normal` (unit vector pointing away from
   * obstacle into the vehicle) with the given scalar magnitude (m/s delta).
   * Reduces forward speed proportionally to head-on alignment and nudges
   * position out of overlap.
   *
   * Requirements: 7.6, 7.7
   */
  applyCollisionImpulse(normal: THREE.Vector3, magnitude: number): void {
    const n = normal.clone().setY(0);
    if (n.lengthSq() < 1e-8) return;
    n.normalize();

    const s = this.state;
    const speedMs = s.speed / 3.6;
    const vel = s.heading.clone().multiplyScalar(speedMs);

    // Apply impulse velocity change.
    vel.addScaledVector(n, magnitude);

    // Project onto current heading so forward/backward speed reacts naturally.
    const dot = vel.dot(s.heading);
    const maxSpeedMs = this.def.maxSpeed / 3.6;
    const clampedMs = Math.max(-maxSpeedMs * 0.3, Math.min(maxSpeedMs, dot));
    s.speed = clampedMs * 3.6;
    s.velocity.copy(s.heading).multiplyScalar(clampedMs);

    // Apply lateral impulse component.
    const sideDir = new THREE.Vector3(s.heading.z, 0, -s.heading.x).normalize();
    s.lateralVelocity += vel.dot(sideDir) * 0.6;

    // Emit collision event for sparks and audio.
    GameManager.getInstance().emit(GAME_EVENTS.VEHICLE_COLLISION, {
      position: s.position.clone(),
      normal: n,
      magnitude,
    });
  }

  // -------------------------------------------------------------------------
  // Checkpoint reset
  // -------------------------------------------------------------------------

  /**
   * Teleports the vehicle to a checkpoint position and facing direction,
   * zeroing velocity and speed (e.g. on R-key press).
   *
   * Requirements: 6.6
   */
  resetToCheckpoint(position: THREE.Vector3, heading: THREE.Vector3): void {
    this.state.position.copy(position);
    this.state.heading.copy(heading).normalize();
    this.state.velocity.set(0, 0, 0);
    this.state.speed = 0;
    this.state.lateralVelocity = 0;
    this.state.driftIntensity = 0;
    this.state.rotation.setFromUnitVectors(new THREE.Vector3(0, 0, -1), this.state.heading);
  }

}
