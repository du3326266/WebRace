/**
 * Procedural 3D PBR Vehicle Builder & Renderer.
 *
 * Constructs high-detail multi-part racing cars with metallic paint, tinted
 * glass cabin, cockpit steering wheel, rubber tires, chrome rims, spoiler,
 * dual exhausts, emissive headlights/taillights, and real-time wheel/body
 * animation tied to VehicleState.
 *
 * Requirements: 7.1, 8.5, 11.2, 11.10, 12.1–12.3
 */

import * as THREE from 'three';
import { VehicleCatalogEntry } from './VehicleCatalog';
import { VehicleState } from '../physics/VehicleController';

export interface VehicleRig {
  root: THREE.Group;
  body: THREE.Group;
  wheels: THREE.Group[];
  frontWheelPivots: THREE.Group[];
  steeringWheel: THREE.Group;
  headlightMeshes: THREE.Mesh[];
  taillightMeshes: THREE.Mesh[];
  headlightSpot: THREE.SpotLight | null;
  dispose: () => void;
}

const FORWARD_REF = new THREE.Vector3(0, 0, -1);

export function buildVehicleMesh(
  entry: VehicleCatalogEntry,
  options: { colorOverride?: number; isPlayer?: boolean; castLights?: boolean } = {},
): VehicleRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const primaryHex = options.colorOverride ?? entry.primaryColor;
  const paintMat = new THREE.MeshStandardMaterial({
    color: primaryHex,
    metalness: 0.72,
    roughness: 0.24,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: entry.accentColor,
    metalness: 0.35,
    roughness: 0.45,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0b1320,
    metalness: 0.9,
    roughness: 0.08,
    transparent: true,
    opacity: 0.78,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x16181c,
    metalness: 0.05,
    roughness: 0.88,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.92,
    roughness: 0.18,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff8dc,
    emissiveIntensity: 3.2,
    roughness: 0.1,
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0xff1e42,
    emissive: 0xff1e42,
    emissiveIntensity: 2.8,
    roughness: 0.2,
  });
  const dashMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    metalness: 0.2,
    roughness: 0.75,
  });

  const isHyper = entry.style === 'hyper';
  const isMuscle = entry.style === 'muscle';
  const isRally = entry.style === 'rally';

  const bodyLen = isHyper ? 4.3 : isMuscle ? 4.4 : 4.15;
  const bodyWid = isHyper ? 1.96 : 1.88;
  const chassisH = isRally ? 0.56 : isHyper ? 0.42 : 0.48;

  // Lower chassis skirt
  const lowerChassis = new THREE.Mesh(
    new THREE.BoxGeometry(bodyWid, chassisH, bodyLen),
    paintMat,
  );
  lowerChassis.position.set(0, isRally ? 0.56 : 0.48, 0);
  lowerChassis.castShadow = true;
  lowerChassis.receiveShadow = true;
  body.add(lowerChassis);

  // Racing stripe along hood & roof
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, chassisH + 0.02, bodyLen - 0.1),
    accentMat,
  );
  stripe.position.set(0, isRally ? 0.565 : 0.485, 0);
  body.add(stripe);

  // Front splitter / bumper
  const splitter = new THREE.Mesh(
    new THREE.BoxGeometry(bodyWid + 0.08, 0.12, 0.55),
    accentMat,
  );
  splitter.position.set(0, 0.28, -bodyLen * 0.5 + 0.18);
  splitter.castShadow = true;
  body.add(splitter);

  // Hood slope
  const hood = new THREE.Mesh(
    new THREE.BoxGeometry(bodyWid - 0.18, 0.16, 1.35),
    paintMat,
  );
  hood.position.set(0, isRally ? 0.85 : 0.72, -bodyLen * 0.25);
  hood.rotation.x = 0.09;
  hood.castShadow = true;
  body.add(hood);

  // Cabin greenhouse
  const cabinLen = isHyper ? 1.65 : isMuscle ? 1.75 : 1.85;
  const cabinH = isHyper ? 0.42 : isRally ? 0.58 : 0.50;
  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(bodyWid - 0.34, cabinH, cabinLen),
    glassMat,
  );
  cabin.position.set(0, (isRally ? 0.84 : 0.72) + cabinH * 0.5, isHyper ? 0.08 : 0.2);
  cabin.castShadow = true;
  body.add(cabin);

  // Roof cap
  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(bodyWid - 0.42, 0.08, cabinLen - 0.38),
    paintMat,
  );
  roof.position.set(0, (isRally ? 0.84 : 0.72) + cabinH + 0.02, isHyper ? 0.12 : 0.24);
  roof.castShadow = true;
  body.add(roof);

  // Dashboard & steering wheel (visible in cockpit mode)
  const dash = new THREE.Mesh(
    new THREE.BoxGeometry(bodyWid - 0.46, 0.24, 0.32),
    dashMat,
  );
  dash.position.set(0, 0.88, -0.45);
  body.add(dash);

  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(-0.32, 0.94, -0.28);
  const wheelRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.14, 0.022, 8, 18),
    dashMat,
  );
  const wheelSpoke = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.03, 0.03), rimMat);
  steeringWheel.add(wheelRing, wheelSpoke);
  body.add(steeringWheel);

  // Rear spoiler / wing
  const wingH = isHyper ? 1.18 : isRally ? 1.24 : 1.05;
  const wing = new THREE.Mesh(
    new THREE.BoxGeometry(bodyWid + 0.06, 0.07, 0.34),
    accentMat,
  );
  wing.position.set(0, wingH, bodyLen * 0.44);
  wing.rotation.x = 0.14;
  wing.castShadow = true;
  body.add(wing);

  for (const sx of [-0.58, 0.58]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.08, wingH - 0.72, 0.2), accentMat);
    strut.position.set(sx, 0.72 + (wingH - 0.72) * 0.5, bodyLen * 0.42);
    body.add(strut);
  }

  // Dual exhaust pipes at rear
  for (const ex of [-0.45, 0.45]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.32, 10), rimMat);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(ex, 0.31, bodyLen * 0.5 + 0.05);
    body.add(pipe);
  }

  // Emissive headlights & taillights
  const headlightMeshes: THREE.Mesh[] = [];
  const taillightMeshes: THREE.Mesh[] = [];
  for (const hx of [-0.62, 0.62]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.11, 0.08), headlightMat);
    hl.position.set(hx, 0.56, -bodyLen * 0.5 - 0.01);
    body.add(hl);
    headlightMeshes.push(hl);

    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.08), taillightMat);
    tl.position.set(hx, 0.58, bodyLen * 0.5 + 0.01);
    body.add(tl);
    taillightMeshes.push(tl);
  }

  // Optional real headlight SpotLight for player vehicle (especially awesome at night/rain!)
  let headlightSpot: THREE.SpotLight | null = null;
  if (options.isPlayer || options.castLights) {
    headlightSpot = new THREE.SpotLight(0xfff4d6, 18, 95, Math.PI / 5, 0.45, 1.1);
    headlightSpot.position.set(0, 0.85, -bodyLen * 0.5);
    const target = new THREE.Object3D();
    target.position.set(0, 0.1, -30);
    body.add(target);
    headlightSpot.target = target;
    body.add(headlightSpot);
  }

  // 4 rigged wheels with pivot nodes for front steering
  const wheels: THREE.Group[] = [];
  const frontWheelPivots: THREE.Group[] = [];
  const tireGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.28, 18);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.30, 12);
  rimGeo.rotateZ(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(0.31, 0.05, 0.36);

  entry.def.wheelPositions.forEach((wp, idx) => {
    const pivot = new THREE.Group();
    pivot.position.copy(wp);

    const spinGroup = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    const rim = new THREE.Mesh(rimGeo, rimMat);
    const spoke1 = new THREE.Mesh(spokeGeo, accentMat);
    const spoke2 = new THREE.Mesh(spokeGeo, accentMat);
    spoke2.rotation.x = Math.PI / 2;

    spinGroup.add(tire, rim, spoke1, spoke2);
    pivot.add(spinGroup);
    root.add(pivot);

    wheels.push(spinGroup);
    if (idx < 2) frontWheelPivots.push(pivot);
  });

  const dispose = () => {
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry?.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.dispose();
      }
    });
  };

  return {
    root,
    body,
    wheels,
    frontWheelPivots,
    steeringWheel,
    headlightMeshes,
    taillightMeshes,
    headlightSpot,
    dispose,
  };
}

const _tmpHeading = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();

/** Synchronises a VehicleRig's transform, wheels, steering wheel, and body lean. */
export function syncVehicleRig(rig: VehicleRig, state: VehicleState, braking = false): void {
  rig.root.position.copy(state.position);
  // Align visual bottom flush with road (VehicleState.position.y ~ 0.5 above surface)
  rig.root.position.y = Math.max(0, state.position.y - 0.5);

  _tmpHeading.copy(state.heading);
  if (_tmpHeading.lengthSq() > 1e-6) {
    _tmpHeading.normalize();
    _tmpQuat.setFromUnitVectors(FORWARD_REF, _tmpHeading);
    rig.root.quaternion.copy(_tmpQuat);
  }

  // Body roll from steering/drift + subtle pitch under speed
  const targetRoll = THREE.MathUtils.clamp(state.steerAngle * 0.16 * (state.speed / 120), -0.1, 0.1);
  rig.body.rotation.z = THREE.MathUtils.lerp(rig.body.rotation.z, targetRoll, 0.18);
  const targetPitch = braking ? 0.035 : -0.008;
  rig.body.rotation.x = THREE.MathUtils.lerp(rig.body.rotation.x, targetPitch, 0.14);

  // Wheel rotation & front wheel steering pivot
  for (let i = 0; i < rig.wheels.length; i++) {
    rig.wheels[i].rotation.x = -state.wheelRotation;
  }
  for (const pivot of rig.frontWheelPivots) {
    pivot.rotation.y = state.steerAngle * 0.9;
  }
  rig.steeringWheel.rotation.z = state.steerAngle * 2.2;

  // Brighten taillights when braking
  for (const tl of rig.taillightMeshes) {
    const mat = tl.material as THREE.MeshStandardMaterial;
    mat.emissiveIntensity = braking ? 6.0 : 2.2;
  }
}
