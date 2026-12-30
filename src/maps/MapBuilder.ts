/**
 * Procedural 3D Map Builder — constructs complete racing environments for all
 * 5 maps with PBR road ribbons, guardrails, finish gantry, checkpoint arches,
 * instanced trees/rocks/streetlights/buildings, puddle meshes, volumetric sky,
 * directional shadows, and lightning flash hook.
 *
 * Requirements: 10.1–10.7, 11.2–11.9
 */

import * as THREE from 'three';
import { FullMapSpec } from './MapCatalog';
import {
  createBuildingWindowTexture,
  createFinishBannerTexture,
  createRoadTextures,
  createTerrainTextures,
} from '../rendering/ProceduralTextures';
import { VolumetricSky } from '../rendering/VolumetricClouds';
import { buildTrackBoundarySpec, TrackBoundarySpec } from '../physics/Collision';

export interface BuiltMapScene {
  group: THREE.Group;
  sky: VolumetricSky;
  sunLight: THREE.DirectionalLight;
  groundMeshes: THREE.Mesh[];
  reflectiveMeshes: THREE.Object3D[];
  boundary: TrackBoundarySpec;
  updateAtmosphere: (dt: number, anchor: THREE.Vector3) => void;
  dispose: () => void;
}

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Builds a flat UV-mapped ribbon mesh along a closed spline. */
function buildRoadRibbon(
  curve: THREE.CatmullRomCurve3,
  halfWidth: number,
  segments: number,
  yOffset = 0.08,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const length = curve.getLength();
  const tileLen = 18;

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const pt = curve.getPointAt(t % 1);
    const tangent = curve.getTangentAt(t % 1).normalize();
    const right = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();

    const left = pt.clone().addScaledVector(right, -halfWidth);
    const rgt = pt.clone().addScaledVector(right, halfWidth);

    positions.push(left.x, left.y + yOffset, left.z);
    positions.push(rgt.x, rgt.y + yOffset, rgt.z);

    normals.push(0, 1, 0, 0, 1, 0);

    const v = (t * length) / tileLen;
    uvs.push(0, v, 1, v);

    if (i < segments) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      // CCW winding when viewed from +Y so front face points upward (+Y)
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('uv2', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/** Builds continuous metallic guardrail ribbons on both sides of the track. */
function buildGuardrails(
  curve: THREE.CatmullRomCurve3,
  halfWidth: number,
  segments: number,
  color: number,
  emissive = 0x000000,
): THREE.Group {
  const grp = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity: emissive ? 0.65 : 0,
    metalness: 0.55,
    roughness: 0.4,
    side: THREE.DoubleSide,
  });

  const postGeo = new THREE.BoxGeometry(0.28, 1.0, 0.28);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.6 });
  const postCount = Math.floor(segments / 3) * 2;
  const posts = new THREE.InstancedMesh(postGeo, postMat, postCount);
  const dummy = new THREE.Object3D();
  let pIdx = 0;

  for (const side of [-1, 1]) {
    const positions: number[] = [];
    const indices: number[] = [];
    const dist = halfWidth + 0.5;

    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const pt = curve.getPointAt(t % 1);
      const tangent = curve.getTangentAt(t % 1).normalize();
      const right = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
      const edge = pt.clone().addScaledVector(right, side * dist);

      positions.push(edge.x, 0.35, edge.z);
      positions.push(edge.x, 0.95, edge.z);

      if (i < segments) {
        const a = i * 2;
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        if (i % 3 === 0 && pIdx < postCount) {
          dummy.position.set(edge.x, 0.5, edge.z);
          dummy.rotation.set(0, Math.atan2(tangent.x, tangent.z), 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          posts.setMatrixAt(pIdx++, dummy.matrix);
        }
      }
    }

    const railGeo = new THREE.BufferGeometry();
    railGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    railGeo.setIndex(indices);
    railGeo.computeVertexNormals();
    const rail = new THREE.Mesh(railGeo, mat);
    rail.castShadow = true;
    rail.receiveShadow = true;
    grp.add(rail);
  }

  posts.count = pIdx;
  posts.instanceMatrix.needsUpdate = true;
  grp.add(posts);
  return grp;
}

/** Builds a glowing start/finish gantry arch with checkered banner. */
function buildFinishGantry(
  position: THREE.Vector3,
  tangent: THREE.Vector3,
  halfWidth: number,
  accentHex: string,
): THREE.Group {
  const g = new THREE.Group();
  g.position.copy(position);
  g.rotation.y = Math.atan2(tangent.x, tangent.z);

  const pillarMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.7,
    roughness: 0.3,
  });
  const span = halfWidth * 2 + 2.4;

  for (const sx of [-span / 2, span / 2]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(1.1, 8.5, 1.1), pillarMat);
    p.position.set(sx, 4.25, 0);
    p.castShadow = true;
    g.add(p);
  }

  const bannerTex = createFinishBannerTexture('START / FINISH');
  const banner = new THREE.Mesh(
    new THREE.BoxGeometry(span + 0.4, 2.2, 0.7),
    new THREE.MeshStandardMaterial({
      map: bannerTex,
      emissive: new THREE.Color(accentHex),
      emissiveIntensity: 0.08,
      roughness: 0.45,
    }),
  );
  banner.position.set(0, 7.2, 0);
  banner.castShadow = true;
  g.add(banner);

  // Checkered strip painted right on the road surface
  const stripTex = createFinishBannerTexture('');
  const strip = new THREE.Mesh(
    new THREE.PlaneGeometry(halfWidth * 1.9, 2.6),
    new THREE.MeshStandardMaterial({
      map: stripTex,
      roughness: 0.8,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  strip.rotation.x = -Math.PI / 2;
  strip.position.y = 0.12;
  g.add(strip);

  return g;
}

/** Checks minimum distance from a point to sampled track points (avoid spawning props on road). */
function minDistToTrack(x: number, z: number, samples: THREE.Vector3[]): number {
  let best = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const dx = x - samples[i].x;
    const dz = z - samples[i].z;
    const d2 = dx * dx + dz * dz;
    if (d2 < best) best = d2;
  }
  return Math.sqrt(best);
}

export function buildMapScene(spec: FullMapSpec): BuiltMapScene {
  const group = new THREE.Group();
  const rand = seededRand(spec.id.charCodeAt(0) * 919 + spec.id.length * 37);
  const groundMeshes: THREE.Mesh[] = [];
  const reflectiveMeshes: THREE.Object3D[] = [];

  // Build curve and dense track samples
  const controlPoints = spec.splinePoints.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(controlPoints, true);
  const samples = curve.getPoints(220);
  const boundary = buildTrackBoundarySpec(curve, spec.roadHalfWidth, 240);

  // -------------------------------------------------------------------------
  // Sky & Fog & Lighting
  // -------------------------------------------------------------------------
  const sky = new VolumetricSky({
    topColor: spec.skyTopColor,
    horizonColor: spec.skyHorizonColor,
    cloudColor: spec.cloudColor,
    cloudDensity: spec.cloudDensity,
    stormy: spec.stormy,
    stars: spec.stars,
  });
  group.add(sky.group);

  const hemi = new THREE.HemisphereLight(spec.ambientColor, spec.fogColor, spec.id === 'city-night' ? 0.85 : 1.05);
  group.add(hemi);

  const sunLight = new THREE.DirectionalLight(spec.sunColor, spec.sunIntensity);
  sunLight.position.copy(spec.sunDirection);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 650;
  const d = 140;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0005;
  group.add(sunLight);
  group.add(sunLight.target);

  // -------------------------------------------------------------------------
  // Terrain plane with PBR maps
  // -------------------------------------------------------------------------
  const terrainTex = createTerrainTextures(spec.terrainKind);
  for (const t of [terrainTex.map, terrainTex.normalMap, terrainTex.roughnessMap, terrainTex.aoMap]) {
    t.repeat.set(42, 42);
  }
  const terrainGeo = new THREE.PlaneGeometry(1800, 1800, 1, 1);
  terrainGeo.rotateX(-Math.PI / 2);
  terrainGeo.setAttribute('uv2', terrainGeo.attributes.uv);
  const terrainMat = new THREE.MeshStandardMaterial({
    map: terrainTex.map,
    normalMap: terrainTex.normalMap,
    roughnessMap: terrainTex.roughnessMap,
    aoMap: terrainTex.aoMap,
    roughness: 0.92,
    metalness: 0.04,
  });
  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.position.set(160, 0, -40);
  terrain.receiveShadow = true;
  group.add(terrain);
  groundMeshes.push(terrain);

  // -------------------------------------------------------------------------
  // Road Ribbon with PBR textures
  // -------------------------------------------------------------------------
  const roadTex = createRoadTextures(spec.roadVariant);
  const roadGeo = buildRoadRibbon(curve, spec.roadHalfWidth, 260, 0.08);
  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTex.map,
    normalMap: roadTex.normalMap,
    roughnessMap: roadTex.roughnessMap,
    aoMap: roadTex.aoMap,
    roughness: spec.surfaceType === 'wet' ? 0.22 : spec.id === 'city-night' ? 0.34 : 0.78,
    metalness: spec.surfaceType === 'wet' ? 0.45 : spec.id === 'city-night' ? 0.22 : 0.05,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);
  groundMeshes.push(roadMesh);

  if (spec.surfaceType === 'wet' || spec.id === 'city-night') {
    reflectiveMeshes.push(roadMesh);
  }

  // Guardrails
  const railColor = spec.id === 'city-night' ? 0x334155 : spec.id === 'snow-mountain' ? 0xdbeafe : 0x94a3b8;
  const railEmissive = spec.id === 'city-night' ? 0x0ea5e9 : 0x000000;
  group.add(buildGuardrails(curve, spec.roadHalfWidth, 200, railColor, railEmissive));

  // Start / Finish Gantry
  const flPos = curve.getPoint(0);
  const flTan = curve.getTangent(0).normalize();
  group.add(buildFinishGantry(flPos, flTan, spec.roadHalfWidth, spec.accentColor));

  // Subtle checkpoint beacon arches (visual racing line guidance!)
  const cpMat = new THREE.MeshStandardMaterial({
    color: spec.accentColor,
    emissive: new THREE.Color(spec.accentColor),
    emissiveIntensity: spec.id === 'city-night' ? 2.2 : 0.7,
    transparent: true,
    opacity: 0.72,
  });
  for (let i = 0; i < spec.checkpointCount; i++) {
    const t = (i + 1) / (spec.checkpointCount + 1);
    const pt = curve.getPoint(t);
    const tan = curve.getTangent(t).normalize();
    const right = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
    for (const side of [-1, 1]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 4.2, 8), cpMat);
      pole.position.copy(pt).addScaledVector(right, side * (spec.roadHalfWidth + 1.2));
      pole.position.y = 2.1;
      group.add(pole);
    }
  }

  // -------------------------------------------------------------------------
  // Map-specific Instanced Environment Props (Requirement 11.4)
  // -------------------------------------------------------------------------
  const dummy = new THREE.Object3D();

  if (spec.id === 'green-valley' || spec.id === 'snow-mountain') {
    // Instanced pine trees (trunks + cones)
    const count = 260;
    const trunkGeo = new THREE.CylinderGeometry(0.45, 0.65, 5, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c3d2e, roughness: 0.9 });
    const leafGeo = new THREE.ConeGeometry(3.2, 10, 7);
    const leafMat = new THREE.MeshStandardMaterial({
      color: spec.id === 'snow-mountain' ? 0xcfe2ec : 0x2d6a4f,
      roughness: 0.85,
    });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
    const leaves = new THREE.InstancedMesh(leafGeo, leafMat, count);
    trunks.castShadow = true;
    leaves.castShadow = true;

    let placed = 0;
    let attempts = 0;
    while (placed < count && attempts < 2200) {
      attempts++;
      const x = -220 + rand() * 760;
      const z = -420 + rand() * 780;
      if (minDistToTrack(x, z, samples) < spec.roadHalfWidth + 10) continue;

      const s = 0.75 + rand() * 1.15;
      dummy.position.set(x, 2.5 * s, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      trunks.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(x, 8.2 * s, z);
      dummy.updateMatrix();
      leaves.setMatrixAt(placed, dummy.matrix);
      placed++;
    }
    trunks.count = placed;
    leaves.count = placed;
    trunks.instanceMatrix.needsUpdate = true;
    leaves.instanceMatrix.needsUpdate = true;
    group.add(trunks, leaves);

    // Distant mountain ring
    const mGeo = new THREE.ConeGeometry(75, 115, 7);
    const mMat = new THREE.MeshStandardMaterial({
      color: spec.id === 'snow-mountain' ? 0xdbeafe : 0x4b6a58,
      roughness: 0.95,
    });
    const mountains = new THREE.InstancedMesh(mGeo, mMat, 22);
    for (let i = 0; i < 22; i++) {
      const ang = (i / 22) * Math.PI * 2;
      const dist = 460 + rand() * 160;
      dummy.position.set(160 + Math.cos(ang) * dist, 50, -40 + Math.sin(ang) * dist);
      dummy.rotation.set(0, rand() * Math.PI, 0);
      const sc = 0.85 + rand() * 1.1;
      dummy.scale.set(sc * 1.3, sc, sc * 1.1);
      dummy.updateMatrix();
      mountains.setMatrixAt(i, dummy.matrix);
    }
    mountains.instanceMatrix.needsUpdate = true;
    group.add(mountains);
  } else if (spec.id === 'desert-circuit') {
    // Instanced sandstone rocks & canyon mesas
    const rockGeo = new THREE.DodecahedronGeometry(4.5, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xc27d48, roughness: 0.92 });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 140);
    rocks.castShadow = true;

    let placed = 0;
    let attempts = 0;
    while (placed < 140 && attempts < 1400) {
      attempts++;
      const x = -220 + rand() * 820;
      const z = -470 + rand() * 880;
      if (minDistToTrack(x, z, samples) < spec.roadHalfWidth + 12) continue;

      const s = 0.6 + rand() * 2.2;
      dummy.position.set(x, s * 1.6, z);
      dummy.rotation.set(rand(), rand() * Math.PI, rand());
      dummy.scale.set(s * (0.9 + rand() * 0.8), s * 0.75, s);
      dummy.updateMatrix();
      rocks.setMatrixAt(placed++, dummy.matrix);
    }
    rocks.count = placed;
    rocks.instanceMatrix.needsUpdate = true;
    group.add(rocks);

    // Tall mesas around horizon
    const mesaGeo = new THREE.CylinderGeometry(28, 52, 65, 8);
    const mesaMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.95 });
    const mesas = new THREE.InstancedMesh(mesaGeo, mesaMat, 14);
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2;
      const dist = 480 + rand() * 140;
      dummy.position.set(180 + Math.cos(ang) * dist, 30, -30 + Math.sin(ang) * dist);
      dummy.scale.set(1 + rand() * 0.8, 0.8 + rand() * 1.0, 1 + rand() * 0.6);
      dummy.updateMatrix();
      mesas.setMatrixAt(i, dummy.matrix);
    }
    mesas.instanceMatrix.needsUpdate = true;
    group.add(mesas);
  } else if (spec.id === 'city-night') {
    // Instanced skyscrapers with glowing window texture
    const winTex = createBuildingWindowTexture(7);
    const bGeo = new THREE.BoxGeometry(22, 1, 22);
    const bMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      map: winTex,
      emissive: 0xffffff,
      emissiveMap: winTex,
      emissiveIntensity: 0.95,
      roughness: 0.4,
      metalness: 0.6,
    });
    const bCount = 130;
    const buildings = new THREE.InstancedMesh(bGeo, bMat, bCount);
    let placed = 0;
    let attempts = 0;
    while (placed < bCount && attempts < 1800) {
      attempts++;
      const x = -220 + rand() * 760;
      const z = -420 + rand() * 780;
      if (minDistToTrack(x, z, samples) < spec.roadHalfWidth + 24) continue;

      const h = 28 + rand() * 98;
      dummy.position.set(x, h * 0.5, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(0.75 + rand() * 1.1, h, 0.75 + rand() * 1.1);
      dummy.updateMatrix();
      buildings.setMatrixAt(placed++, dummy.matrix);
    }
    buildings.count = placed;
    buildings.instanceMatrix.needsUpdate = true;
    group.add(buildings);

    // Neon overhead accent strips along track
    const neonColors = [0xff006e, 0x00f5d4, 0x8338ec, 0xffbe0b];
    for (let i = 0; i < 16; i++) {
      const t = i / 16;
      const pt = curve.getPoint(t);
      const tan = curve.getTangent(t).normalize();
      const col = neonColors[i % neonColors.length];
      const neonBar = new THREE.Mesh(
        new THREE.BoxGeometry(spec.roadHalfWidth * 2 + 3, 0.45, 0.45),
        new THREE.MeshStandardMaterial({
          color: col,
          emissive: col,
          emissiveIntensity: 4.5,
        }),
      );
      neonBar.position.set(pt.x, 8.8, pt.z);
      neonBar.rotation.y = Math.atan2(tan.x, tan.z);
      group.add(neonBar);
    }
  } else if (spec.id === 'rainstorm-highway') {
    // Reflective puddle decals & highway gantries / streetlights
    const puddleMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.05,
      metalness: 0.92,
      transparent: true,
      opacity: 0.55,
    });
    const puddleGeo = new THREE.CircleGeometry(4.5, 18);
    puddleGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 18; i++) {
      const t = (i + 0.3) / 18;
      const pt = curve.getPoint(t);
      const p = new THREE.Mesh(puddleGeo, puddleMat);
      p.position.set(pt.x + (rand() - 0.5) * 6, 0.11, pt.z + (rand() - 0.5) * 6);
      p.scale.set(0.8 + rand() * 1.1, 1, 0.9 + rand() * 1.4);
      group.add(p);
      reflectiveMeshes.push(p);
    }
  }

  // Instanced streetlights along city-night & rainstorm-highway (and subtle poles on others)
  if (spec.id === 'city-night' || spec.id === 'rainstorm-highway') {
    const lampCount = 44;
    const poleGeo = new THREE.CylinderGeometry(0.14, 0.2, 8.5, 6);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.4 });
    const bulbGeo = new THREE.BoxGeometry(1.4, 0.25, 0.5);
    const bulbMat = new THREE.MeshStandardMaterial({
      color: spec.id === 'city-night' ? 0x38bdf8 : 0xfff3c4,
      emissive: spec.id === 'city-night' ? 0x38bdf8 : 0xffdf9e,
      emissiveIntensity: 3.8,
    });

    const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampCount);
    const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, lampCount);
    for (let i = 0; i < lampCount; i++) {
      const t = i / lampCount;
      const side = i % 2 === 0 ? -1 : 1;
      const pt = curve.getPoint(t);
      const tan = curve.getTangent(t).normalize();
      const right = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
      const px = pt.x + right.x * side * (spec.roadHalfWidth + 1.8);
      const pz = pt.z + right.z * side * (spec.roadHalfWidth + 1.8);

      dummy.position.set(px, 4.25, pz);
      dummy.rotation.set(0, Math.atan2(tan.x, tan.z), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      dummy.position.set(
        px - right.x * side * 0.9,
        8.5,
        pz - right.z * side * 0.9,
      );
      dummy.updateMatrix();
      bulbs.setMatrixAt(i, dummy.matrix);
    }
    poles.instanceMatrix.needsUpdate = true;
    bulbs.instanceMatrix.needsUpdate = true;
    group.add(poles, bulbs);
  }

  // Lightning flash timer for Rainstorm Highway
  let lightningTimer = 6.5;
  let flashTimeLeft = 0;

  const updateAtmosphere = (dt: number, anchor: THREE.Vector3) => {
    sky.update(dt, anchor);
    // Keep directional shadow frustum centered around the player vehicle for crisp shadows
    sunLight.position.set(
      anchor.x + spec.sunDirection.x,
      spec.sunDirection.y,
      anchor.z + spec.sunDirection.z,
    );
    sunLight.target.position.set(anchor.x, 0, anchor.z);
    sunLight.target.updateMatrixWorld();

    if (spec.stormy) {
      if (flashTimeLeft > 0) {
        flashTimeLeft -= dt;
        sunLight.intensity = flashTimeLeft > 0 ? 6.5 : spec.sunIntensity;
      } else {
        lightningTimer -= dt;
        if (lightningTimer <= 0) {
          flashTimeLeft = 0.16;
          lightningTimer = 7 + Math.random() * 10;
        }
      }
    }
  };

  const dispose = () => {
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
        obj.geometry?.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m?.dispose?.();
      }
    });
  };

  return {
    group,
    sky,
    sunLight,
    groundMeshes,
    reflectiveMeshes,
    boundary,
    updateAtmosphere,
    dispose,
  };
}
