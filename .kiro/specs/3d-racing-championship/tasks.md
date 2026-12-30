# Implementation Plan

## Overview

The build proceeds in nine waves. Each wave unlocks the next. The first three waves establish the scaffold, core managers, and pure-logic subsystems that every later wave depends on. Waves 4–6 build all runtime systems in parallel (physics, AI, rendering, audio, particles, cameras, vehicles). Wave 7 wires everything together into the first end-to-end playable race loop. Wave 8 optimises performance. Wave 9 completes QA and documentation.

Property-based tests (fast-check, ≥100 iterations) are written alongside the modules they validate — tasks 3.7, 4.6, 5.7, and 13.4.

## Tasks

- [x] 1. Project scaffold and build pipeline
  - [x] 1.1. Initialise Vite + TypeScript project at workspace root; configure `vite.config.ts` with `assetsInclude: ['**/*.glb', '**/*.hdr']` and static output directory.
    _Requirements: 16.2, 16.4_
  - [x] 1.2. Install Three.js r165, `three/addons` (EffectComposer, passes), `@types/three`, `fast-check`, and `vitest`; pin versions in `package.json`.
    _Requirements: 11.1, 1.2_
  - [x] 1.3. Create folder structure: `src/core/`, `src/physics/`, `src/ai/`, `src/track/`, `src/rendering/`, `src/audio/`, `src/ui/`, `src/particles/`, `src/maps/`, `src/vehicles/`, `public/assets/models/`, `public/assets/textures/`, `public/assets/audio/`.
    _Requirements: 16.2_
  - [x] 1.4. Write `index.html` entry point with fullscreen `<canvas id="game">`, HUD overlay `<div id="hud">`, and UI root `<div id="ui">`; detect WebGL2 support and show upgrade message if absent.
    _Requirements: 1.1, 1.2_
  - [x] 1.5. Write `README.md` with local run instructions (`npm install && npm run dev`) and Vercel deploy instructions.
    _Requirements: 16.4_

- [x] 2. Core GameManager and input
  - [x] 2.1. Implement `GameManager` class with `GameState` enum (`MENU | LOADING | COUNTDOWN | RACING | PAUSED | RESULTS`), typed event bus (`emit` / `on`), and state-transition guard preventing illegal transitions.
    _Requirements: 1.3_
  - [x] 2.2. Implement `InputManager` polling `KeyboardEvent` listeners and exposing a snapshot `InputState` each frame; map W/S/A/D, ArrowUp/Down/Left/Right, Space, Shift, C, R, ESC.
    _Requirements: 6.1_
  - [x] 2.3. Write Vitest unit tests for `GameManager` state transitions (all valid and invalid paths).
    _Requirements: 1.3, 14.1_

- [ ] 3. Vehicle physics engine
  - [x] 3.1. Implement `VehicleController.update(dt, input)` integrating longitudinal force, drag, braking, speed-dependent steering; return updated `VehicleState`.
    _Requirements: 7.1, 7.2, 6.2, 6.3_
  - [x] 3.2. Add surface friction multipliers for `dry`, `wet`, and `snow` surface types wired to `MapDefinition.surfaceType`.
    _Requirements: 7.3, 7.4, 7.5_
  - [-] 3.3. Implement handbrake drift: when `input.handbrake === true`, sharply reduce rear lateral grip coefficient allowing rear-wheel slip angle to grow.
    _Requirements: 6.4_
  - [-] 3.4. Implement nitro: on activation deplete `nitroCharge` over `nitroDuration` seconds, multiply `maxForce` by `nitroBoostFactor`, recharge at `nitroRechargeRate` when inactive.
    _Requirements: 6.5_
  - [ ] 3.5. Implement ground-projection raycast (downward from vehicle centre); adjust vehicle Y position and pitch/roll to track slope.
    _Requirements: 7.7_
  - [ ] 3.6. Implement AABB + sphere collision detection between vehicles and static boundary meshes; apply impulse response and dt clamp (max 50 ms) to prevent tunnelling.
    _Requirements: 7.6, 7.7_
  - [ ] 3.7. Write property-based tests with fast-check (≥100 iterations each): Property 4 monotonic acceleration, Property 5 monotonic deceleration, Property 6 nitro charge round-trip, Property 7 speed-dependent steering monotonicity, Property 8 surface stopping-distance ordering (snow ≥ wet ≥ dry).
    _Requirements: 6.2, 6.3, 6.5, 7.2, 7.3, 7.4, 7.5_

- [ ] 4. Track system and race logic
  - [x] 4.1. Implement `TrackManager` with `CatmullRomCurve3` spline built from `MapDefinition.trackSplinePoints`; expose `getWaypointSpline()` and `getNearestWaypoint(position)`.
    _Requirements: 4.1_
  - [x] 4.2. Implement checkpoint crossing detection using per-frame signed-distance sign-change across each `Checkpoint.plane`; update `LapState.nextCheckpointIndex` only when the correct sequential checkpoint is crossed.
    _Requirements: 4.1, 4.2_
  - [-] 4.3. Implement finish-line detection: increment `LapState.currentLap` and record lap time only when `nextCheckpointIndex === checkpoints.length` (all checkpoints passed this lap).
    _Requirements: 4.1, 4.2, 4.6_
  - [-] 4.4. Implement `getRacePosition(vehicleId)` comparator: sort by laps DESC → nextCheckpointIndex DESC → trackDistanceCovered DESC; ensure strict total order (no ties).
    _Requirements: 4.4_
  - [ ] 4.5. Implement race completion: when the player vehicle's `currentLap >= totalLaps` and finish line is crossed, emit `RACE_COMPLETE`; `GameManager` transitions to `RESULTS`.
    _Requirements: 4.5_
  - [ ] 4.6. Write property-based tests with fast-check (≥100 iterations each): Property 2 checkpoint ordering invariant (arbitrary visit permutations), Property 3 race position total order (arbitrary competitor state arrays).
    _Requirements: 4.1, 4.2, 4.4_

- [ ] 5. AI opponents
  - [ ] 5.1. Define 10 `DrivingProfile` presets spanning `topSpeedFactor` 0.70–1.00, `brakingEagerness` 0.4–1.0, `aggression` 0.2–0.9, `recoverySpeed` 0.5–1.0.
    _Requirements: 9.1, 9.2_
  - [ ] 5.2. Implement pure-pursuit `AIController.update(dt)`: sample lookahead point on waypoint spline, compute required steer angle, produce `VehicleInput`. Target must be drawn from `waypointSpline`, never from player position.
    _Requirements: 9.3, 9.7_
  - [ ] 5.3. Implement curvature-based braking: estimate spline curvature over `brakingLookahead` metres; set `brake` input when curvature exceeds profile threshold.
    _Requirements: 9.3_
  - [ ] 5.4. Implement proximity avoidance: scan nearby vehicles within `detectionRadius`, apply lateral waypoint offset as repulsion field.
    _Requirements: 9.4_
  - [ ] 5.5. Implement recovery mode: detect off-track condition; after `recoveryDelay` seconds call `resetToCheckpoint(nearestCheckpoint)`; after 3 consecutive recoveries within 10 s, teleport directly to next lap checkpoint.
    _Requirements: 9.5_
  - [ ] 5.6. Implement overtake logic: when a faster AI is behind a slower one and lateral space exists, temporarily widen the lookahead offset to pass.
    _Requirements: 9.6_
  - [ ] 5.7. Write property-based tests with fast-check (≥100 iterations each): Property 9 AI navigation source independence, Property 10 AI cornering speed bound.
    _Requirements: 9.7, 9.3_

- [ ] 6. Rendering pipeline
  - [x] 6.1. Initialise `THREE.WebGLRenderer` with antialiasing, `powerPreference: 'high-performance'`, pixel ratio capped at 2, and `logarithmicDepthBuffer` enabled.
    _Requirements: 11.1_
  - [x] 6.2. Implement `AssetLoader` using `THREE.GLTFLoader` and `THREE.RGBELoader`; track per-asset load progress and emit aggregate percentage to `UIManager` for the loading screen.
    _Requirements: 16.1, 16.3_
  - [ ] 6.3. Apply PBR `MeshStandardMaterial` with metalness, roughness, and AO map textures from embedded GLB materials on all loaded meshes.
    _Requirements: 11.2_
  - [ ] 6.4. Apply normal map textures to vehicle, road, building, and terrain meshes loaded from GLB.
    _Requirements: 11.3_
  - [ ] 6.5. Implement `THREE.InstancedMesh` for repeated environmental objects (trees, rocks, streetlights, buildings); build instance matrices from `MapDefinition` placement data.
    _Requirements: 11.4_
  - [ ] 6.6. Implement directional `THREE.DirectionalLight` with `castShadow = true`; configure shadow camera frustum and `mapSize` per quality preset.
    _Requirements: 11.6_
  - [ ] 6.7. Implement GI approximation: bake ambient occlusion per map into a lightmap texture; add `THREE.LightProbe` sampled from the HDR sky for High/Ultra presets.
    _Requirements: 11.7_
  - [ ] 6.8. Set up `EffectComposer` with passes: `RenderPass` → `SSRPass` (High/Ultra only) → `UnrealBloomPass` → `OutputPass` (tone mapping + gamma).
    _Requirements: 11.8, 11.10_
  - [ ] 6.9. Implement volumetric-style clouds: layered `ShaderMaterial` on a large plane (High/Ultra) or billboard sprite (Low/Medium); vary density per map; add dense storm layer for Rainstorm Highway.
    _Requirements: 11.5_
  - [ ] 6.10. Implement LOD: attach `THREE.LOD` nodes to vehicle models and large environmental meshes with two LOD levels; frustum culling is handled by Three.js built-in.
    _Requirements: 11.11_
  - [ ] 6.11. Implement `setQualityPreset(preset)` on `RenderManager`: enable/disable passes, adjust shadow `mapSize`, particle count multiplier, and LOD bias per the quality preset matrix; apply without page reload.
    _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.6_

- [ ] 7. Camera system
  - [x] 7.1. Implement `CameraManager` with `chase`, `hood`, and `cockpit` modes; `cycle()` advances mode in that order on C keypress.
    _Requirements: 8.1, 8.2_
  - [ ] 7.2. Chase mode: lerp camera position toward `vehicle.position + chaseOffset`, slerp quaternion to face vehicle heading.
    _Requirements: 8.3_
  - [ ] 7.3. Hood mode: attach camera to vehicle transform at front-centre offset; orient along vehicle forward axis.
    _Requirements: 8.4_
  - [ ] 7.4. Cockpit mode: attach camera to vehicle cabin interior offset; include steering wheel mesh rotation in the view.
    _Requirements: 8.5_

- [ ] 8. Particle systems
  - [ ] 8.1. Build `ParticleSystem` class using `THREE.Points` + custom `ShaderMaterial` reading a texture atlas; implement object-pool of particle slots with per-slot lifetime and velocity integration.
    _Requirements: 12.1_
  - [ ] 8.2. Implement exhaust emitter: attach to each vehicle's exhaust bone; `spawnRate` proportional to `throttle`; colour shifts white to grey; intensify on nitro activation.
    _Requirements: 12.1, 12.7_
  - [ ] 8.3. Implement tire-smoke emitter: activate when `driftIntensity > 0.3`; spawn at rear-wheel positions; colour off-white.
    _Requirements: 12.2_
  - [ ] 8.4. Implement desert dust emitter: active only on Desert Circuit; `spawnRate` proportional to vehicle speed; spawn at wheel contact points.
    _Requirements: 12.3_
  - [ ] 8.5. Implement rain system for Rainstorm Highway: 10 000-particle angled rain sheet using wrap-around logic; splash emitters triggered when vehicles intersect puddle volumes.
    _Requirements: 12.4_
  - [ ] 8.6. Implement snow emitter for Snow Mountain: gentle downward drift with slight randomised horizontal spread.
    _Requirements: 12.5_
  - [ ] 8.7. Implement collision spark emitter: burst of 20–40 short-lifetime spark particles at impact point, triggered by `PhysicsManager` collision events.
    _Requirements: 12.6_

- [ ] 9. Audio system
  - [ ] 9.1. Initialise Web Audio API `AudioContext` deferred to first user gesture; load all audio assets for the active map using `fetch` + `decodeAudioData`.
    _Requirements: 13.1_
  - [ ] 9.2. Implement per-vehicle engine loop: looping `AudioBufferSourceNode`, `playbackRate` mapped to `speed/maxSpeed` on [0.5, 2.0], `gainNode` tracking `throttle`.
    _Requirements: 13.1_
  - [ ] 9.3. Implement tire screech: looping screech sample gated by `driftIntensity > 0.3`, gain proportional to drift intensity.
    _Requirements: 13.2_
  - [ ] 9.4. Implement collision sound: one-shot impact sample with positional `PannerNode` based on impact world position.
    _Requirements: 13.3_
  - [ ] 9.5. Implement gear-shift click: one-shot sample played when vehicle speed crosses each gear threshold.
    _Requirements: 13.4_
  - [ ] 9.6. Implement nitro sound: distinct activation burst sample played on nitro start.
    _Requirements: 13.5_
  - [ ] 9.7. Implement ambient audio loop per map (`MapDefinition.ambientAudio`); for Rainstorm Highway, add layered rain and thunder samples with random thunder delay.
    _Requirements: 13.6, 13.7_
  - [ ] 9.8. Implement background music loop; expose `setMusicVolume` and `setSFXVolume` methods wired to settings controls.
    _Requirements: 13.8, 13.9_

- [ ] 10. UI — menus, HUD, loading, pause, results
  - [ ] 10.1. Build Main Menu DOM: title, logo, Play button, Map Selection carousel (5 maps with names and preview images), Vehicle Selection viewer, Settings panel, Credits screen.
    _Requirements: 2.1, 2.2, 2.4_
  - [ ] 10.2. Implement Vehicle Selection 3D preview: small dedicated `THREE.WebGLRenderer` on a `<canvas>` element with orbit controls for rotation; show spec table alongside.
    _Requirements: 2.3_
  - [ ] 10.3. Build Loading Screen with animated progress bar; `AssetLoader` progress events update the bar percentage.
    _Requirements: 16.3, 10.8_
  - [ ] 10.4. Build race HUD overlay: speedometer (km/h), lap counter, position indicator (N/11), race timer (MM:SS.mmm), nitro bar; update each from `GameManager` state each frame.
    _Requirements: 5.1, 5.2, 5.3, 5.4, 5.6_
  - [ ] 10.5. Build minimap: each frame draw track outline, player dot, and 10 AI dots on a `<canvas>` via 2D context; map world-space positions to minimap-space.
    _Requirements: 5.5_
  - [ ] 10.6. Implement countdown overlay: display "3", "2", "1", "GO!" as large centred text at 1-second intervals; dismiss on GO; wire to `COUNTDOWN` game state.
    _Requirements: 3.1, 3.2, 3.3, 5.7_
  - [ ] 10.7. Build Pause Menu: shown on ESC; Resume, Restart Race, Return to Main Menu buttons; volume sliders duplicated here.
    _Requirements: 14.1, 14.2, 13.9_
  - [ ] 10.8. Build Results Screen: final ranking table (position, driver name, total time, best lap); Play Again and Return to Main Menu buttons.
    _Requirements: 4.5, 14.6_
  - [ ] 10.9. Implement Settings panel: graphics quality dropdown, music volume slider, SFX volume slider; changes applied live via `RenderManager.setQualityPreset` and `AudioManager`.
    _Requirements: 2.4, 15.6, 13.9_

- [ ] 11. Map implementations
  - [ ] 11.1. Author Green Valley `MapDefinition`: 2.4 km track spline, 8 checkpoints, 11 start positions, `surfaceType: 'dry'`; integrate scene GLB with mountain terrain, forest instancing, and daytime sky HDR.
    _Requirements: 10.1, 10.2, 10.3_
  - [ ] 11.2. Author Desert Circuit `MapDefinition`: 3.1 km spline, 6 checkpoints, `surfaceType: 'dry'`; integrate desert terrain GLB, rock instancing, dust particles, heat-haze UV distortion shader.
    _Requirements: 10.1, 10.2, 10.4_
  - [ ] 11.3. Author City Night Racing `MapDefinition`: 2.8 km urban spline, 10 checkpoints, `surfaceType: 'dry'`; integrate city scene GLB with emissive neon materials, streetlight point lights, nighttime ambient.
    _Requirements: 10.1, 10.2, 10.5_
  - [ ] 11.4. Author Snow Mountain `MapDefinition`: 2.2 km mountain-pass spline, 7 checkpoints, `surfaceType: 'snow'`; integrate snow terrain GLB, pine instancing, snow particle system, cold sky HDR.
    _Requirements: 10.1, 10.2, 10.6_
  - [ ] 11.5. Author Rainstorm Highway `MapDefinition`: 3.5 km highway spline, 8 checkpoints, `surfaceType: 'wet'`; integrate wet highway GLB with high-reflectivity SSR, puddle meshes, rain + lightning system, storm audio.
    _Requirements: 10.1, 10.2, 10.7, 11.9_
  - [ ] 11.6. For each map, place invisible collision boundary meshes aligned to road edges; verify no vehicle exits the track without a physics interaction.
    _Requirements: 7.6, 7.7_

- [ ] 12. Vehicle model integration
  - [ ] 12.1. Import or author 3–5 vehicle GLB models with PBR materials (body paint, glass, rubber, chrome); rig wheel bones for rotation and suspension offsets.
    _Requirements: 16.1, 11.2, 11.3_
  - [ ] 12.2. Write `VehicleRenderer` applying per-frame: wheel-bone rotation from `wheelRotation`, suspension-bone offset from `suspensionOffset[i]`, body lean from lateral acceleration.
    _Requirements: 7.1_
  - [ ] 12.3. Attach headlight and taillight `THREE.SpotLight` / `THREE.PointLight` nodes to vehicle model; enable bloom response from emissive headlight mesh.
    _Requirements: 11.10_
  - [ ] 12.4. Define 3–5 `VehicleDefinition` presets with distinct `mass`, `maxForce`, `maxSpeed`, `gripDry/Wet/Snow` values; expose specs in Vehicle Selection UI.
    _Requirements: 2.3_

- [ ] 13. Race session integration — end-to-end playable loop
  - [ ] 13.1. Wire `GameManager.startRace(mapId, vehicleId)`: load map assets → show loading screen → place vehicles on grid → run countdown → start race timer → enable controls.
    _Requirements: 3.1, 3.2, 3.3, 3.4, 10.8_
  - [ ] 13.2. Wire `PlayerController` to `InputManager` snapshot; ensure all key bindings produce correct `VehicleInput` values; wire R key to `VehicleController.resetToCheckpoint`.
    _Requirements: 6.1, 6.6_
  - [ ] 13.3. Wire countdown lockout: during `COUNTDOWN` state, force `VehicleInput.throttle = 0`, `steer = 0`, `handbrake = false` for all vehicles.
    _Requirements: 3.2, 3.3_
  - [ ] 13.4. Write property-based test with fast-check (≥100 iterations): Property 1 — any input during countdown leaves vehicle speed and position unchanged.
    _Requirements: 3.2_
  - [ ] 13.5. Wire ESC → pause, resume, restart, return-to-menu through `GameManager`; freeze/restore physics and AI state correctly.
    _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5_
  - [ ] 13.6. Wire race-complete event to Results Screen; populate ranking table from final `LapState` records for all 11 vehicles.
    _Requirements: 4.5, 14.6_

- [ ] 14. Performance optimisation
  - [ ] 14.1. Profile render loop; identify draw-call hotspots; merge static geometry where possible using `THREE.BufferGeometryUtils.mergeGeometries`.
    _Requirements: 16.5_
  - [ ] 14.2. Verify instanced meshes are used for all repeated environment objects on all five maps.
    _Requirements: 11.4_
  - [ ] 14.3. Tune LOD distances per object category so the frame budget stays within 16.7 ms (60 FPS) on the High preset.
    _Requirements: 11.11, 16.5_
  - [ ] 14.4. Apply texture compression where the browser supports it (`KTX2` via `KTX2Loader`); fall back to PNG/JPEG.
    _Requirements: 16.5_
  - [ ] 14.5. Verify physics dt clamp (max 50 ms) prevents tunnelling during frame spikes on all maps.
    _Requirements: 7.7_

- [ ] 15. Final QA and documentation
  - [ ] 15.1. Run Playwright smoke tests: page load → main menu → start race (each map) → complete one lap → pause → restart → return to menu.
    _Requirements: 1.3, 2.5, 4.5, 14.1, 14.4, 14.5_
  - [ ] 15.2. Manually verify all five maps are completable end-to-end with all 10 AI opponents finishing.
    _Requirements: 9.1, 10.1_
  - [ ] 15.3. Verify all HUD elements are visible and accurate during a race; verify minimap updates.
    _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6_
  - [ ] 15.4. Verify all three camera modes work and C cycles correctly.
    _Requirements: 8.1, 8.2_
  - [ ] 15.5. Verify graphics quality preset switching applies changes without page reload.
    _Requirements: 15.6_
  - [ ] 15.6. Verify audio: engine pitch changes, drift screech, nitro sound, map ambience, music, volume controls.
    _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.9_
  - [ ] 15.7. Verify WebGL2 unsupported message appears in a WebGL1-only test browser profile.
    _Requirements: 1.1_

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "1.4", "1.5"] },
    { "id": 1, "tasks": ["2.1", "2.2", "2.3", "6.1", "6.2"] },
    { "id": 2, "tasks": ["3.1", "3.2", "3.3", "3.4", "3.5", "3.6", "4.1", "4.2", "4.3", "4.4", "4.5", "7.1", "7.2", "7.3", "7.4"] },
    { "id": 3, "tasks": ["3.7", "4.6", "5.1", "5.2", "5.3", "5.4", "5.5", "5.6", "6.3", "6.4", "6.5", "6.6", "6.7", "6.8", "6.9", "6.10"] },
    { "id": 4, "tasks": ["5.7", "6.11", "8.1", "8.2", "8.3", "8.4", "8.5", "8.6", "8.7", "9.1", "9.2", "9.3", "9.4", "9.5", "9.6", "9.7", "9.8", "12.1", "12.2", "12.3", "12.4"] },
    { "id": 5, "tasks": ["10.1", "10.2", "10.3", "10.4", "10.5", "10.6", "10.7", "10.8", "10.9", "11.1", "11.2", "11.3", "11.4", "11.5", "11.6"] },
    { "id": 6, "tasks": ["13.1", "13.2", "13.3", "13.4", "13.5", "13.6"] },
    { "id": 7, "tasks": ["14.1", "14.2", "14.3", "14.4", "14.5"] },
    { "id": 8, "tasks": ["15.1", "15.2", "15.3", "15.4", "15.5", "15.6", "15.7"] }
  ]
}
```

## Notes

- All property-based tests use **fast-check** at ≥100 iterations. They live alongside the module they test in `src/**/*.test.ts`.
- Vehicle and environment 3D assets are authored in Blender and exported as GLB. Placeholder procedural geometry may be used in early waves so the physics and AI subsystems can be developed without waiting for final art.
- The rain particle system (Rainstorm Highway, 10 000 particles) is the most GPU-intensive particle emitter; profile it early at the High quality preset.
- Audio assets should be licensed CC0 or created procedurally; sources must be documented in the README.
- The SSR pass (task 6.8) is the most expensive post-processing pass. Ensure it is correctly gated to High/Ultra only by `setQualityPreset`.
