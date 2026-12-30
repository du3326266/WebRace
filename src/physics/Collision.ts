/**
 * Collision system — AABB + sphere collision detection and impulse resolution
 * between vehicles, static boundary obstacles, and track edges.
 *
 * Requirements: 7.6, 7.7
 */

import * as THREE from 'three';
import { VehicleController } from './VehicleController';

export interface StaticCollider {
  box: THREE.Box3;
  label?: string;
}

export interface TrackBoundarySpec {
  spline: THREE.CatmullRomCurve3;
  halfWidth: number;
  samples?: THREE.Vector3[];
  tangents?: THREE.Vector3[];
}

export interface CollisionEvent {
  position: THREE.Vector3;
  normal: THREE.Vector3;
  magnitude: number;
  type: 'vehicle' | 'boundary' | 'obstacle';
}

const VEHICLE_RADIUS = 1.65;
const MIN_IMPULSE_SPEED = 2.0; // m/s threshold to emit collision sparks/audio

/**
 * Resolves pairwise sphere collisions between all vehicles.
 */
export function resolveVehicleCollisions(
  controllers: VehicleController[],
  onCollision?: (event: CollisionEvent) => void,
): void {
  const minDist = VEHICLE_RADIUS * 2;
  const minDistSq = minDist * minDist;
  const delta = new THREE.Vector3();

  for (let i = 0; i < controllers.length; i++) {
    for (let j = i + 1; j < controllers.length; j++) {
      const a = controllers[i];
      const b = controllers[j];

      delta.subVectors(b.state.position, a.state.position);
      delta.y = 0;
      const distSq = delta.lengthSq();

      if (distSq < minDistSq && distSq > 1e-6) {
        const dist = Math.sqrt(distSq);
        const normal = delta.divideScalar(dist); // points A → B
        const overlap = minDist - dist;

        // Push both vehicles apart symmetrically.
        a.state.position.addScaledVector(normal, -overlap * 0.5);
        b.state.position.addScaledVector(normal, overlap * 0.5);

        // Compute relative velocity along collision normal.
        const relVel = new THREE.Vector3().subVectors(a.state.velocity, b.state.velocity);
        const relSpeed = relVel.dot(normal);

        if (relSpeed > 0) {
          const impulse = Math.max(1.2, relSpeed * 0.55);
          a.applyCollisionImpulse(normal.clone().negate(), impulse);
          b.applyCollisionImpulse(normal, impulse);

          if (relSpeed >= MIN_IMPULSE_SPEED && onCollision) {
            const midpoint = new THREE.Vector3()
              .addVectors(a.state.position, b.state.position)
              .multiplyScalar(0.5);
            midpoint.y += 0.6;
            onCollision({
              position: midpoint,
              normal: normal.clone(),
              magnitude: relSpeed,
              type: 'vehicle',
            });
          }
        }
      }
    }
  }
}

/**
 * Resolves vehicle sphere vs static AABB colliders.
 */
export function resolveStaticCollisions(
  controllers: VehicleController[],
  colliders: StaticCollider[],
  onCollision?: (event: CollisionEvent) => void,
): void {
  const closest = new THREE.Vector3();
  const normal = new THREE.Vector3();

  for (const vc of controllers) {
    const pos = vc.state.position;
    for (const col of colliders) {
      col.box.clampPoint(pos, closest);
      normal.subVectors(pos, closest);
      normal.y = 0;
      const distSq = normal.lengthSq();

      if (distSq < VEHICLE_RADIUS * VEHICLE_RADIUS) {
        const dist = Math.sqrt(distSq);
        if (dist > 1e-5) {
          normal.divideScalar(dist);
        } else {
          normal.copy(vc.state.heading).negate();
        }
        const overlap = VEHICLE_RADIUS - dist;
        pos.addScaledVector(normal, overlap);

        const speedMs = Math.abs(vc.state.speed) / 3.6;
        if (speedMs > 0.5) {
          const impactMag = Math.max(1.0, speedMs * 0.5);
          vc.applyCollisionImpulse(normal, impactMag);
          if (speedMs >= MIN_IMPULSE_SPEED && onCollision) {
            onCollision({
              position: closest.clone().setY(pos.y + 0.5),
              normal: normal.clone(),
              magnitude: speedMs,
              type: 'obstacle',
            });
          }
        }
      }
    }
  }
}

/**
 * Precomputes dense samples around a closed spline for fast boundary clamping.
 */
export function buildTrackBoundarySpec(
  spline: THREE.CatmullRomCurve3,
  halfWidth: number,
  sampleCount: number = 200,
): TrackBoundarySpec {
  const samples: THREE.Vector3[] = [];
  const tangents: THREE.Vector3[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const t = i / sampleCount;
    samples.push(spline.getPoint(t));
    tangents.push(spline.getTangent(t).normalize());
  }
  return { spline, halfWidth, samples, tangents };
}

/**
 * Keeps vehicles within track barrier boundaries (`halfWidth - VEHICLE_RADIUS`).
 * Emits a boundary collision event when scraping/hitting the guardrail.
 */
export function resolveTrackBoundaries(
  controllers: VehicleController[],
  boundary: TrackBoundarySpec,
  onCollision?: (event: CollisionEvent) => void,
): void {
  const samples = boundary.samples;
  if (!samples || samples.length === 0) return;

  const limit = Math.max(2.0, boundary.halfWidth - VEHICLE_RADIUS * 0.6);
  const limitSq = limit * limit;
  const offset = new THREE.Vector3();

  for (const vc of controllers) {
    const pos = vc.state.position;

    let bestIdx = 0;
    let bestDistSq = Infinity;
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const dx = pos.x - s.x;
      const dz = pos.z - s.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }

    if (bestDistSq > limitSq) {
      const center = samples[bestIdx];
      offset.set(pos.x - center.x, 0, pos.z - center.z);
      const dist = offset.length();
      if (dist > 1e-4) {
        const inward = offset.divideScalar(dist).negate(); // points toward track center
        const overshoot = dist - limit;
        pos.addScaledVector(inward, overshoot);

        const speedMs = Math.abs(vc.state.speed) / 3.6;
        // Check if moving outward against barrier
        const outwardDot = -vc.state.velocity.dot(inward);
        if (outwardDot > 0.3) {
          // Slide smoothly along the guardrail rather than dead-stopping
          vc.state.speed *= 0.92;
          vc.state.lateralVelocity *= -0.25;

          if (outwardDot >= 3.0 && onCollision) {
            onCollision({
              position: pos.clone().addScaledVector(inward, -VEHICLE_RADIUS * 0.7),
              normal: inward.clone(),
              magnitude: Math.min(20, outwardDot + speedMs * 0.2),
              type: 'boundary',
            });
          }
        }
      }
    }
  }
}

/**
 * Helper to create a StaticCollider from a mesh after updating its world matrix.
 */
export function colliderFromObject(object: THREE.Object3D, label?: string): StaticCollider {
  object.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(object);
  return { box, label };
}
