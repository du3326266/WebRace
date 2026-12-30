/**
 * CameraManager — manages three camera modes for the player vehicle.
 *
 * Modes cycle in order: chase → hood → cockpit → chase (C keypress).
 *
 * Requirements: 8.1, 8.2, 8.3, 8.4, 8.5
 */

import * as THREE from 'three';

export type CameraMode = 'chase' | 'hood' | 'cockpit';

/** Minimal vehicle state required by all camera update methods. */
export interface VehicleStateRef {
  /** World-space position of the vehicle. */
  position: THREE.Vector3;
  /** World-space orientation of the vehicle. */
  rotation: THREE.Quaternion;
  /** Normalised forward heading vector of the vehicle. */
  heading: THREE.Vector3;
  /** Current vehicle speed in km/h. */
  speed: number;
  /** Optional current steer angle (rad) for cockpit tilt/feedback. */
  steerAngle?: number;
  /** Optional nitro active hint for dynamic FOV boost. */
  nitroActive?: boolean;
}

const MODE_CYCLE: readonly CameraMode[] = ['chase', 'hood', 'cockpit'];
const WORLD_UP = new THREE.Vector3(0, 1, 0);

export class CameraManager {
  readonly camera: THREE.PerspectiveCamera;
  private _mode: CameraMode;
  private _initialized = false;
  private _currentLookAt = new THREE.Vector3();
  private _baseFov = 70;

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
    this._mode = 'chase';
    this._baseFov = camera.fov || 70;
  }

  get mode(): CameraMode {
    return this._mode;
  }

  setMode(mode: CameraMode): void {
    this._mode = mode;
    this._initialized = false;
  }

  getModeIndex(): number {
    return MODE_CYCLE.indexOf(this._mode);
  }

  cycle(): void {
    const nextIndex = (this.getModeIndex() + 1) % MODE_CYCLE.length;
    this._mode = MODE_CYCLE[nextIndex];
    this._initialized = false;
  }

  /** Snaps chase camera directly behind the vehicle (used on race start/reset). */
  snap(vehicleState: VehicleStateRef): void {
    this._initialized = false;
    this.update(vehicleState, 1);
  }

  update(vehicleState: VehicleStateRef, dt: number): void {
    // Dynamic speed-based FOV for visceral sense of velocity
    const speedRatio = THREE.MathUtils.clamp(Math.abs(vehicleState.speed) / 240, 0, 1);
    const targetFov = this._baseFov + speedRatio * 14 + (vehicleState.nitroActive ? 8 : 0);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 6));
      this.camera.updateProjectionMatrix();
    }

    switch (this._mode) {
      case 'chase':
        this.updateChase(vehicleState, dt);
        break;
      case 'hood':
        this.updateHood(vehicleState);
        break;
      case 'cockpit':
        this.updateCockpit(vehicleState);
        break;
    }
  }

  /**
   * Chase mode: smoothly lerp camera behind and above vehicle heading,
   * looking slightly ahead of the car.
   *
   * Requirements: 8.3
   */
  updateChase(vehicleState: VehicleStateRef, dt: number): void {
    const heading = vehicleState.heading.clone();
    heading.y = 0;
    if (heading.lengthSq() < 1e-6) heading.set(0, 0, -1);
    heading.normalize();

    const backward = heading.clone().negate();
    const speedBack = THREE.MathUtils.clamp(Math.abs(vehicleState.speed) * 0.012, 0, 2.2);
    const targetPos = vehicleState.position
      .clone()
      .addScaledVector(backward, 8.2 + speedBack)
      .add(new THREE.Vector3(0, 3.8, 0));

    const lookTarget = vehicleState.position
      .clone()
      .addScaledVector(heading, 5.5)
      .add(new THREE.Vector3(0, 1.1, 0));

    if (!this._initialized) {
      this.camera.position.copy(targetPos);
      this._currentLookAt.copy(lookTarget);
      this._initialized = true;
    } else {
      const lerpAlpha = 1 - Math.exp(-Math.max(0.001, dt) * 8.5);
      this.camera.position.lerp(targetPos, lerpAlpha);
      this._currentLookAt.lerp(lookTarget, 1 - Math.exp(-Math.max(0.001, dt) * 12));
    }

    this.camera.up.copy(WORLD_UP);
    this.camera.lookAt(this._currentLookAt);
  }

  /**
   * Hood mode: attached to front-center of vehicle hood, looking straight ahead.
   *
   * Requirements: 8.4
   */
  updateHood(vehicleState: VehicleStateRef): void {
    const heading = vehicleState.heading.clone().normalize();
    const camPos = vehicleState.position
      .clone()
      .addScaledVector(heading, 1.05)
      .add(new THREE.Vector3(0, 1.25, 0));
    const lookTarget = camPos.clone().addScaledVector(heading, 24).add(new THREE.Vector3(0, -0.35, 0));

    this.camera.position.copy(camPos);
    this.camera.up.copy(WORLD_UP);
    this.camera.lookAt(lookTarget);
    this._initialized = true;
  }

  /**
   * Cockpit mode: inside cabin behind dashboard/steering wheel.
   *
   * Requirements: 8.5
   */
  updateCockpit(vehicleState: VehicleStateRef): void {
    const heading = vehicleState.heading.clone().normalize();
    const right = new THREE.Vector3(-heading.z, 0, heading.x).normalize();
    const camPos = vehicleState.position
      .clone()
      .addScaledVector(heading, -0.05)
      .addScaledVector(right, -0.32)
      .add(new THREE.Vector3(0, 1.18, 0));
    const lookTarget = camPos.clone().addScaledVector(heading, 20).add(new THREE.Vector3(0, -0.2, 0));

    this.camera.position.copy(camPos);
    this.camera.up.copy(WORLD_UP);
    this.camera.lookAt(lookTarget);
    this._initialized = true;
  }
}
