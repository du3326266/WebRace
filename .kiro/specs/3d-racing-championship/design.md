# Design Document — 3D Racing Championship

## Overview

3D Racing Championship is a browser-based, single-player 3D car racing game built on **Three.js r165+ with WebGL2**. It delivers an arcade-simulation hybrid with five distinct racing environments, ten AI opponents, realistic vehicle physics, and a full post-processing pipeline — all shipped as a static web application with no backend.

The architecture is split into eight self-contained subsystems that communicate through a central **GameManager** event bus. This isolation lets each subsystem be developed, tested, and swapped independently.

**Key technology decisions:**

| Decision | Choice | Reason |
|---|---|---|
| Renderer | Three.js + WebGL2 | Mature ecosystem, PBR built-in, wide browser support |
| Physics | Custom arcade-simulation (no external engine) | Full control over feel; Cannon-es or Ammo.js add bundle weight for limited arcade benefit |
| AI navigation | Waypoint spline following + steering behaviours | Predictable, tuneable, works without physics engine coupling |
| Post-processing | Three.js `EffectComposer` + custom passes | Composable bloom, SSR, tone-mapping without external deps |
| Asset format | GLTF 2.0 / GLB | Blender native export, PBR material support |
| Build tool | Vite | Fast HMR, ESM output, static deploy |
| Language | TypeScript | Type safety across subsystems |

---

## Architecture

```mermaid
flowchart TD
    subgraph Entry
        HTML[index.html] --> Main[main.ts]
    end

    Main --> GM[GameManager]

    subgraph Core
        GM --> RM[RenderManager]
        GM --> PM[PhysicsManager]
        GM --> AI[AIManager]
        GM --> TM[TrackManager]
        GM --> AM[AudioManager]
        GM --> UM[UIManager]
        GM --> PS[ParticleSystem]
    end

    subgraph Assets
        AL[AssetLoader] --> GM
        GLTF[GLB Models] --> AL
        TEX[Textures / HDR] --> AL
        AUD[Audio Files] --> AL
    end

    subgraph PostProcess
        RM --> EC[EffectComposer]
        EC --> BP[BloomPass]
        EC --> SSR[SSRPass]
        EC --> TMP[ToneMappingPass]
    end

    subgraph UI
        UM --> Menu[MainMenu]
        UM --> HUD[RaceHUD]
        UM --> Pause[PauseMenu]
        UM --> Results[ResultsScreen]
        UM --> Loading[LoadingScreen]
    end
```

**Data flow per frame:**

1. `InputManager` polls keyboard state → feeds `PlayerController`.
2. `PhysicsManager.update(dt)` integrates all vehicle states.
3. `AIManager.update(dt)` steers each AI vehicle via its `PhysicsManager` interface.
4. `TrackManager.update()` checks checkpoint crossing and lap completion for every vehicle.
5. `ParticleSystem.update(dt)` ticks all active emitters.
6. `RenderManager.render()` draws the scene and runs post-processing passes.
7. `UIManager.update()` syncs HUD values from game state.

---

## Components and Interfaces

### GameManager

Central coordinator. Owns the game-state machine and event bus.

```typescript
type GameState = 'MENU' | 'LOADING' | 'COUNTDOWN' | 'RACING' | 'PAUSED' | 'RESULTS';

interface GameManager {
  state: GameState;
  emit(event: string, payload?: unknown): void;
  on(event: string, handler: (payload: unknown) => void): void;
  startRace(mapId: MapId, vehicleId: VehicleId): void;
  pauseRace(): void;
  resumeRace(): void;
  restartRace(): void;
  returnToMenu(): void;
}
```

### PhysicsManager / VehicleState

One `VehicleController` instance per competitor (11 total). Each controller updates a shared `VehicleState`.

```typescript
interface VehicleState {
  position: THREE.Vector3;
  rotation: THREE.Quaternion;
  velocity: THREE.Vector3;          // world-space m/s
  speed: number;                    // scalar km/h
  steerAngle: number;               // radians
  wheelRotation: number;            // cumulative radians
  suspensionOffset: number[];       // [FL, FR, RL, RR]
  surfaceType: SurfaceType;
  isGrounded: boolean;
  nitroCharge: number;              // 0–1
  driftIntensity: number;           // 0–1
}

type SurfaceType = 'dry' | 'wet' | 'snow';

interface VehicleController {
  update(dt: number, input: VehicleInput): void;
  applyCollisionImpulse(normal: THREE.Vector3, magnitude: number): void;
  resetToCheckpoint(cp: Checkpoint): void;
  state: VehicleState;
}

interface VehicleInput {
  throttle: number;   // 0–1
  brake: number;      // 0–1
  steer: number;      // -1 to 1
  handbrake: boolean;
  nitro: boolean;
}
```

**Physics integration (per dt):**

1. Compute longitudinal force: `F_long = throttle * maxForce - brake * brakeForce - drag(speed²)`.
2. Apply surface friction multiplier from `SurfaceType`.
3. Compute lateral slip: when handbrake or high lateral velocity, reduce rear grip → drift.
4. Integrate velocity: `v += (F / mass) * dt`.
5. Apply speed-dependent steering: `effectiveSteer = steer * clamp(1 - speed / maxSpeed, 0.1, 1.0)`.
6. Update position and heading.
7. Project position onto ground plane (raycast down); adjust for slope.
8. Tick nitro: deplete on use, recharge at `nitroRechargeRate` when inactive.

### TrackManager

Owns the closed spline representing the track centre line, all Checkpoint planes, and the Finish Line plane.

```typescript
interface Checkpoint {
  id: number;
  plane: THREE.Plane;
  worldPosition: THREE.Vector3;
}

interface LapState {
  vehicleId: string;
  currentLap: number;
  nextCheckpointIndex: number;
  trackDistanceCovered: number;   // for position ranking within same lap/cp
  lapTimes: number[];
}

interface TrackManager {
  checkpoints: Checkpoint[];
  finishLine: Checkpoint;
  update(vehicles: VehicleState[], lapStates: LapState[]): void;
  getRacePosition(vehicleId: string): number;   // 1-based
  getNearestWaypoint(position: THREE.Vector3): Waypoint;
  getWaypointSpline(): THREE.CatmullRomCurve3;
}
```

Checkpoint crossing is detected by signed-distance sign-change across the checkpoint plane per frame.

### AIManager

Manages 10 `AIController` instances, each holding a `DrivingProfile`.

```typescript
interface DrivingProfile {
  topSpeedFactor: number;      // 0.7–1.0 × vehicle max speed
  brakingEagerness: number;    // 0–1; higher = brakes earlier at corners
  aggression: number;          // 0–1; influences overtake gap tolerance
  recoverySpeed: number;       // how quickly it re-joins after going off-track
}

interface AIController {
  profile: DrivingProfile;
  currentWaypointIndex: number;
  update(dt: number, track: TrackManager, allVehicles: VehicleState[]): VehicleInput;
}
```

**Steering law:** Pure-pursuit algorithm. The AI looks ahead on the waypoint spline by `lookaheadDistance` (scaled with current speed), computes the steering angle required to reach that point, and applies it. Braking is triggered when the spline curvature within `brakingLookahead` metres exceeds `curvatureThreshold / brakingEagerness`.

**Avoidance:** Each frame, the AI samples nearby vehicles within a `detectionRadius`. If a blocking vehicle is found, it applies a lateral offset to the target waypoint using a potential-field repulsion term.

**Recovery:** When `isGrounded == false` or distance to nearest waypoint exceeds `offTrackThreshold`, the controller enters `RECOVERY` mode: vehicle is teleported to the nearest waypoint after `recoveryDelay` seconds (simulating reversing back on-track).

### RenderManager

Owns the Three.js `WebGLRenderer`, main `Scene`, and `EffectComposer`.

```typescript
interface RenderManager {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  composer: EffectComposer;
  setQualityPreset(preset: QualityPreset): void;
  render(camera: THREE.Camera): void;
}

type QualityPreset = 'low' | 'medium' | 'high' | 'ultra';
```

**Quality preset matrix:**

| Feature | Low | Medium | High | Ultra |
|---|---|---|---|---|
| Shadow map | Off | 512 px | 2048 px | 4096 px + cascade |
| SSR | Off | Off | On | On |
| Bloom | Off | Basic | Full | Full |
| Particle count | 25% | 50% | 75% | 100% |
| Volumetric clouds | Billboard | Billboard | Shader | Shader |
| LOD bias | Aggressive | Normal | Normal | Low |
| GI | Off | Baked only | Baked + probes | Baked + probes + SSAO |

### CameraManager

```typescript
type CameraMode = 'chase' | 'hood' | 'cockpit';

interface CameraManager {
  mode: CameraMode;
  cycle(): void;
  update(vehicleState: VehicleState, dt: number): void;
  camera: THREE.PerspectiveCamera;
}
```

- **Chase:** lerp position to `vehicle.position + offset_back_up`; slerp quaternion toward vehicle heading.
- **Hood:** fixed offset at vehicle front, parented to vehicle transform.
- **Cockpit:** fixed offset inside cabin, parented to vehicle transform with steering wheel rotation.

### AudioManager

Uses Web Audio API. Pools `AudioBuffer` instances loaded at race start.

```typescript
interface AudioManager {
  setMusicVolume(v: number): void;
  setSFXVolume(v: number): void;
  playEngineLoop(vehicleId: string, speed: number, throttle: number): void;
  playDriftScratch(vehicleId: string, driftIntensity: number): void;
  playCollision(position: THREE.Vector3): void;
  playNitro(vehicleId: string): void;
  setAmbience(mapId: MapId): void;
}
```

Engine sound is modelled as a single looping sample whose `playbackRate` is mapped to `speed / maxSpeed` on a [0.5, 2.0] curve, and whose gain tracks `throttle`.

### ParticleSystem

GPU-accelerated via `THREE.Points` with custom `ShaderMaterial`. Each emitter type has a typed config.

```typescript
interface EmitterConfig {
  type: 'exhaust' | 'tiresmoke' | 'dust' | 'rain' | 'snow' | 'spark' | 'splash';
  maxParticles: number;
  spawnRate: number;
  lifetime: [number, number];   // [min, max] seconds
  initialVelocity: THREE.Vector3;
  spread: number;
  gravity: number;
  color: THREE.Color;
  opacity: [number, number];
  textureAtlasIndex: number;
}
```

All emitters share a single particle texture atlas to minimise draw calls.

### UIManager / HUD

React-free — pure DOM with CSS transitions for menu screens. HUD is rendered as an HTML overlay above the canvas (position: fixed). The minimap is drawn each frame on a small `<canvas>` element via 2D context.

---

## Data Models

### Map Definition

```typescript
interface MapDefinition {
  id: MapId;
  name: string;
  surfaceType: SurfaceType;
  ambientColor: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  sunDirection: THREE.Vector3;
  skyboxHDR: string;            // asset path
  sceneGLB: string;             // asset path
  trackSplinePoints: THREE.Vector3[];
  checkpoints: CheckpointDef[];
  startPositions: THREE.Vector3[];  // 11 entries
  startRotations: THREE.Euler[];
  waypointSpline: THREE.Vector3[];
  particleOverrides: Partial<EmitterConfig>[];
  ambientAudio: string;
}

type MapId = 'green-valley' | 'desert-circuit' | 'city-night' | 'snow-mountain' | 'rainstorm-highway';
```

### Vehicle Definition

```typescript
interface VehicleDefinition {
  id: VehicleId;
  name: string;
  glbPath: string;
  mass: number;               // kg
  maxForce: number;           // N
  brakeForce: number;         // N
  maxSpeed: number;           // km/h
  steerMax: number;           // radians
  dragCoefficient: number;
  nitroBoostFactor: number;   // multiplier on maxForce
  nitroDuration: number;      // seconds
  nitroRechargeTime: number;  // seconds
  gripDry: number;
  gripWet: number;
  gripSnow: number;
  wheelPositions: THREE.Vector3[];  // local offsets [FL, FR, RL, RR]
}
```

### Race Session

```typescript
interface RaceSession {
  mapId: MapId;
  vehicleId: VehicleId;
  totalLaps: number;
  elapsedTime: number;
  lapStates: Map<string, LapState>;   // keyed by vehicleId
  state: GameState;
  startTimestamp: number;
}
```

---

## Map Designs

### Map 1 — Green Valley
- **Track:** 2.4 km loop through mountain switchbacks with 8 checkpoints.
- **Terrain:** Heightmap-driven mesh, grass/rock PBR textures, instanced pine/oak trees.
- **Lighting:** Directional sun at 45°, ambient sky colour `#8ecae6`, lens flare on sun.
- **Special:** Rolling hills cause elevation changes affecting vehicle pitch.

### Map 2 — Desert Circuit
- **Track:** 3.1 km wide oval with two long straights and sweeping bends, 6 checkpoints.
- **Terrain:** Sand texture with normal-mapped dunes, instanced rock formations.
- **Lighting:** High-contrast sun, warm `#f4a261` sky, heat-haze post-process (screen-space UV distortion).
- **Special:** Dust particle emitters triggered by vehicle proximity.

### Map 3 — City Night Racing
- **Track:** 2.8 km urban circuit through city blocks, 10 checkpoints.
- **Terrain:** Flat asphalt with reflective SSR surfaces, instanced streetlights with bloom point lights.
- **Lighting:** No directional sun; ambient `#1a1a2e`; neon signs as emissive meshes with strong bloom.
- **Special:** Dynamic point lights from street lamps cast per-object shadows.

### Map 4 — Snow Mountain
- **Track:** 2.2 km mountain pass, 7 checkpoints, narrow sections.
- **Terrain:** Snow PBR with displacement mapping, instanced snow-dusted pines.
- **Lighting:** Cool blue-white sun at low angle, `#c8d8e8` ambient.
- **Special:** Surface type `snow`; reduced grip constants applied to all vehicles.

### Map 5 — Rainstorm Highway
- **Track:** 3.5 km highway loop, 8 checkpoints, long straights.
- **Terrain:** Wet asphalt with high-reflectivity SSR, puddle geometry with normal-mapped ripples.
- **Lighting:** Overcast `#4a4a5a` sky, no direct sun, lightning flashes as random intensity spikes on directional light.
- **Special:** Rain particle system (10 000 droplets), splash emitters at puddles, thunder audio, surface type `wet`.

---

## Error Handling

| Scenario | Handling |
|---|---|
| GLB asset fails to load | Show error overlay with retry button; log to console. |
| Audio context blocked by browser autoplay policy | Show "click to enable audio" prompt; defer AudioContext.resume() to first user gesture. |
| WebGL2 not supported | Show browser-upgrade message before attempting renderer init. |
| Vehicle falls below track (y < trackFloorY) | Auto-trigger reset to nearest checkpoint (same as R key). |
| AI gets stuck in recovery loop | After 3 consecutive recovery triggers within 10 s, teleport directly to current lap's next checkpoint. |
| Frame time spike (dt > 200 ms) | Clamp dt to 50 ms to prevent physics tunnelling. |

---

## Testing Strategy

Given the prework analysis, the following test categories apply:

**Unit tests (Vitest):** Pure logic modules — `TrackManager` checkpoint validation, `PhysicsManager` force calculations, position ranking comparator, nitro charge cycle, AI steering law.

**Integration tests (Vitest + jsdom):** Game state machine transitions (MENU → LOADING → COUNTDOWN → RACING → PAUSED → RESULTS), input binding correctness, map loading pipeline.

**Property-based tests (fast-check, ≥100 iterations each):** See Correctness Properties below.

**Smoke tests (Playwright):** Page load, main menu renders, race start sequence, ESC pause, restart, return to menu.

**Manual QA checklist:** All five maps completable, 60 FPS on High preset, all HUD elements visible, all camera modes functional.

---

## Correctness Properties

### Property 1: Input Lockout During Countdown

For any sequence of vehicle input events (throttle, steer, handbrake, nitro) generated while `gameState === 'COUNTDOWN'`, the vehicle's speed and position must remain at their initial values after processing those inputs.

```
∀ input ∈ VehicleInput, ∀ t ∈ countdown_duration:
  applyInput(state₀, input, t).speed === 0 ∧
  applyInput(state₀, input, t).position === state₀.position
```

**Validates: Requirements 3.2**

### Property 2: Checkpoint Ordering Invariant

For any permutation of checkpoint visit events, a lap is counted if and only if all checkpoint indices 0…N−1 were visited in strictly ascending order before the finish-line crossing.

```
∀ visits: CheckpointVisit[]:
  lapCounted(visits) ⟺
    visits.map(v => v.index) forms a prefix of [0,1,…,N-1,finish]
    with no gaps and no out-of-order entries
```

**Validates: Requirements 4.1, 4.2**

### Property 3: Race Position Total Order

For any set of competitor `LapState` records, the `getRacePosition` comparator must produce a strict total order: irreflexive, asymmetric, and transitive. No two competitors can share the same position.

```
∀ a, b, c ∈ competitors where a ≠ b ≠ c:
  rank(a) ≠ rank(b)                           // unique positions
  rank(a) < rank(b) ∧ rank(b) < rank(c) ⟹ rank(a) < rank(c)  // transitive
```

**Validates: Requirements 4.4**

### Property 4: Monotonic Acceleration

When throttle = 1, brake = 0, handbrake = false, and speed < maxSpeed, integrating the physics model for any dt > 0 must produce a strictly higher speed.

```
∀ state where state.speed < maxSpeed, ∀ dt ∈ (0, 0.1]:
  update(state, {throttle:1, brake:0, steer:0, handbrake:false}, dt).speed > state.speed
```

**Validates: Requirements 6.2**

### Property 5: Momentum — Monotonic Deceleration

When all inputs are zero and speed > 0, integrating the physics model for any dt > 0 must produce a lower (or equal at zero) speed.

```
∀ state where state.speed > 0, ∀ dt ∈ (0, 0.1]:
  update(state, {throttle:0, brake:0, steer:0, handbrake:false}, dt).speed < state.speed
```

**Validates: Requirements 6.3**

### Property 6: Nitro Charge Round-Trip

After a full nitro activation cycle (activate → deplete → recharge until full), the final charge must equal the initial charge.

```
∀ initialCharge = 1.0:
  let depleted = activateNitro(initialCharge)      // charge after full use
  let recharged = recharge(depleted, rechargeTime)
  recharged === 1.0
```

**Validates: Requirements 6.5**

### Property 7: Speed-Dependent Steering Monotonicity

The effective steer magnitude must be a monotonically decreasing function of speed for any fixed steer input magnitude > 0.

```
∀ steer ∈ (0, 1], ∀ s1 < s2 where s1,s2 ∈ [0, maxSpeed]:
  effectiveSteer(steer, s1) ≥ effectiveSteer(steer, s2)
```

**Validates: Requirements 7.2**

### Property 8: Surface Friction Ordering

Stopping distance on wet surface must exceed stopping distance on dry, and stopping distance on snow must exceed wet, for any initial speed.

```
∀ speed ∈ (0, maxSpeed]:
  stoppingDistance(speed, 'snow') ≥ stoppingDistance(speed, 'wet') ≥ stoppingDistance(speed, 'dry')
```

**Validates: Requirements 7.3, 7.4, 7.5**

### Property 9: AI Navigation Source Independence

For any AI controller update call, the waypoint target selected must be an element of the track's `waypointSpline` array, never equal to the player vehicle's current position.

```
∀ aiState, ∀ playerState, ∀ dt:
  let target = aiController.update(dt, track, allVehicles).targetWaypoint
  target ∈ track.waypointSpline ∧ target ≠ playerState.position
```

**Validates: Requirements 9.7**

### Property 10: AI Cornering Speed Bound

For any waypoint segment with curvature κ > 0, the AI's speed at that waypoint must not exceed `cornerSpeedLimit(κ, profile)`.

```
∀ waypoint w with curvature κ > 0:
  aiSpeedAt(w) ≤ maxSpeed × (1 / (1 + κ × brakingEagerness))
```

**Validates: Requirements 9.3**
