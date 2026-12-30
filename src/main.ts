/**
 * 3D Racing Championship — Main Entry Point & Race Session Controller.
 *
 * Wires together GameManager, InputManager, RenderManager, CameraManager,
 * TrackManager, VehicleController, AIManager, ParticleSystem, AudioManager,
 * MapBuilder, VehicleBuilder, and UIManager into a complete playable game.
 */

import './ui/styles.css';
import * as THREE from 'three';
import { GameManager, GameState, GAME_EVENTS } from './core/GameManager';
import { InputManager } from './core/InputManager';
import { RenderManager, QualityPreset } from './rendering/RenderManager';
import { CameraManager } from './rendering/CameraManager';
import { TrackManager, LapState } from './track/TrackManager';
import {
  VehicleController,
  VehicleInput,
  applyCountdownLockout,
} from './physics/VehicleController';
import { resolveTrackBoundaries, resolveVehicleCollisions } from './physics/Collision';
import { AIManager } from './ai/AIManager';
import { AI_DRIVING_PROFILES } from './ai/DrivingProfiles';
import { ParticleSystem } from './particles/ParticleSystem';
import { AudioManager } from './audio/AudioManager';
import { buildMapScene, BuiltMapScene } from './maps/MapBuilder';
import { buildMapTrackData, getMapSpec, MapId } from './maps/MapCatalog';
import { getVehicleEntry, VEHICLE_CATALOG, VehicleId } from './vehicles/VehicleCatalog';
import { buildVehicleMesh, syncVehicleRig, VehicleRig } from './vehicles/VehicleBuilder';
import { UIManager, RaceResultRow } from './ui/UIManager';

interface ActiveRace {
  mapId: MapId;
  vehicleId: VehicleId;
  totalLaps: number;
  elapsedTime: number;
  mapScene: BuiltMapScene;
  track: TrackManager;
  trackOutlinePoints: THREE.Vector3[];
  player: VehicleController;
  playerRig: VehicleRig;
  aiManager: AIManager;
  aiRigs: VehicleRig[];
  allControllers: VehicleController[];
  lapStates: Map<string, LapState>;
  driverNames: Map<string, string>;
  driverColors: Map<string, number>;
  countdownTimer: number;
  countdownStep: number;
  menuOrbitAngle: number;
}

class GameApp {
  private readonly _gm = GameManager.getInstance();
  private readonly _input = InputManager.getInstance();
  private readonly _render: RenderManager;
  private readonly _camera: CameraManager;
  private readonly _particles = new ParticleSystem();
  private readonly _audio = AudioManager.getInstance();
  private readonly _ui: UIManager;

  private _race: ActiveRace | null = null;
  private _lastTimestamp = 0;
  private _lastMapId: MapId = 'green-valley';
  private _lastVehicleId: VehicleId = 'apex-gt';
  private _lastTotalLaps = 3;
  private _rafId = 0;
  private _menuBackdrop: BuiltMapScene | null = null;
  private _menuOrbit = 0;

  constructor() {
    const canvas = document.getElementById('game') as HTMLCanvasElement;
    const uiRoot = document.getElementById('ui') as HTMLElement;
    const hudRoot = document.getElementById('hud') as HTMLElement;

    this._input.init();
    this._render = new RenderManager(canvas);
    this._camera = new CameraManager(this._render.camera);

    // Sync quality changes to particles and volumetric sky live
    this._render.onQualityChange((_preset, settings) => {
      this._particles.setQualityMultiplier(settings.particleMultiplier);
      if (this._race) {
        this._race.mapScene.sky.setUseShaderClouds(settings.shaderClouds);
      }
      if (this._menuBackdrop) {
        this._menuBackdrop.sky.setUseShaderClouds(settings.shaderClouds);
      }
    });

    // Global audio event wiring
    this._gm.on(GAME_EVENTS.NITRO_ACTIVATE, () => {
      if (this._gm.state === GameState.RACING) {
        this._audio.playNitro();
      }
    });

    this._gm.on(GAME_EVENTS.RACE_COMPLETE, () => {
      if (this._gm.state === GameState.RACING && this._race) {
        this._gm.endRace();
        this._showResults();
      }
    });

    this._ui = new UIManager(uiRoot, hudRoot, {
      onStartRace: (mapId, vehicleId, totalLaps) => {
        this._audio.unlock();
        void this._startRace(mapId, vehicleId, totalLaps);
      },
      onResume: () => {
        if (this._gm.state === GameState.PAUSED) {
          this._gm.resumeRace();
          this._ui.showRaceHUD();
          this._audio.resumeAudio();
        }
      },
      onRestart: () => {
        this._audio.unlock();
        void this._restartRace();
      },
      onReturnToMenu: () => {
        this._returnToMenu();
      },
      onQualityChange: (preset: QualityPreset) => {
        this._render.setQualityPreset(preset);
      },
      onMusicVolumeChange: (v: number) => {
        this._audio.setMusicVolume(v);
      },
      onSFXVolumeChange: (v: number) => {
        this._audio.setSFXVolume(v);
      },
      onSensitivityChange: () => {
        // Read live from ui.steeringSensitivity
      },
    });

    // Render an atmospheric live showcase track behind the Main Menu
    this._loadMenuBackdrop('green-valley');

    this._lastTimestamp = performance.now();
    this._rafId = requestAnimationFrame((ts) => this._loop(ts));
  }

  private _loadMenuBackdrop(mapId: MapId): void {
    this._clearMenuBackdrop();
    const spec = getMapSpec(mapId);
    const backdrop = buildMapScene(spec);
    this._render.scene.add(backdrop.group);
    this._render.scene.fog = new THREE.FogExp2(spec.fogColor, spec.fogDensity);
    this._render.setSunLight(backdrop.sunLight);
    backdrop.sky.setUseShaderClouds(this._render.getQualitySettings().shaderClouds);
    this._menuBackdrop = backdrop;
  }

  private _clearMenuBackdrop(): void {
    if (this._menuBackdrop) {
      this._render.scene.remove(this._menuBackdrop.group);
      this._menuBackdrop.dispose();
      this._menuBackdrop = null;
    }
  }

  private _disposeRace(): void {
    if (!this._race) return;
    this._audio.stopRaceAudio();
    this._particles.clear();
    this._particles.setWeatherMode('none');
    this._render.scene.remove(this._particles.group);
    this._render.scene.remove(this._race.mapScene.group);
    this._race.mapScene.dispose();
    this._render.scene.remove(this._race.playerRig.root);
    this._race.playerRig.dispose();
    for (const rig of this._race.aiRigs) {
      this._render.scene.remove(rig.root);
      rig.dispose();
    }
    this._race = null;
  }

  private async _startRace(mapId: MapId, vehicleId: VehicleId, totalLaps: number): Promise<void> {
    this._lastMapId = mapId;
    this._lastVehicleId = vehicleId;
    this._lastTotalLaps = totalLaps;

    const spec = getMapSpec(mapId);

    // Ensure valid GameManager transition into LOADING
    if (this._gm.state === GameState.MENU) {
      this._gm.startLoading();
    } else if (this._gm.state === GameState.RESULTS) {
      this._gm.restartRace();
    }

    this._ui.showLoading(spec.name);
    this._clearMenuBackdrop();
    this._disposeRace();
    this._render.clearScene();

    // Progressive yield frames so the loading progress bar visibly animates
    const tick = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
    this._ui.setLoadingProgress(15);
    await tick();

    // 1. Build map scene & sky
    const mapScene = buildMapScene(spec);
    this._render.scene.add(mapScene.group);
    this._render.scene.fog = new THREE.FogExp2(spec.fogColor, spec.fogDensity);
    this._render.setSunLight(mapScene.sunLight);
    mapScene.sky.setUseShaderClouds(this._render.getQualitySettings().shaderClouds);
    this._render.setReflectiveMeshes(
      mapScene.reflectiveMeshes,
      spec.id === 'rainstorm-highway' ? 0.55 : 0.35,
    );
    this._ui.setLoadingProgress(45);
    await tick();

    // 2. Build TrackManager with checkpoints, finish line & starting grid
    const trackData = buildMapTrackData(spec);
    const track = new TrackManager({
      id: spec.id,
      trackSplinePoints: trackData.splinePoints,
      checkpoints: trackData.checkpoints,
      finishLine: trackData.finishLine,
      waypointCount: 160,
    });
    const trackOutlinePoints = track.getWaypointSpline().getPoints(120);
    this._ui.setLoadingProgress(65);
    await tick();

    // 3. Spawn Player vehicle (starts in row 6 — slot 10 or slot 8 for exciting overtakes!)
    const playerEntry = getVehicleEntry(vehicleId);
    const player = new VehicleController(
      { ...playerEntry.def, id: 'player', name: playerEntry.def.name },
      {
        position: trackData.startPositions[10].clone(),
        heading: trackData.startHeadings[10].clone(),
        surfaceType: spec.surfaceType,
      },
    );
    player.setGroundMeshes(mapScene.groundMeshes);

    const playerRig = buildVehicleMesh(playerEntry, {
      isPlayer: true,
      castLights: spec.id === 'city-night' || spec.id === 'rainstorm-highway',
    });
    syncVehicleRig(playerRig, player.state);
    this._render.scene.add(playerRig.root);

    // 4. Spawn 10 AI Opponents on grid slots 0..9
    const aiDefs = VEHICLE_CATALOG.map((v) => v.def);
    const aiManager = AIManager.createDefault(aiDefs);
    const aiRigs: VehicleRig[] = [];

    aiManager.controllers.forEach((ai, i) => {
      const profile = AI_DRIVING_PROFILES[i];
      ai.vehicle.state.position.copy(trackData.startPositions[i]);
      ai.vehicle.state.heading.copy(trackData.startHeadings[i]).normalize();
      ai.vehicle.state.rotation.setFromUnitVectors(
        new THREE.Vector3(0, 0, -1),
        ai.vehicle.state.heading,
      );
      ai.vehicle.setSurfaceType(spec.surfaceType);
      ai.vehicle.setGroundMeshes(mapScene.groundMeshes);

      const modelEntry = VEHICLE_CATALOG[i % VEHICLE_CATALOG.length];
      const rig = buildVehicleMesh(modelEntry, {
        colorOverride: profile.color,
        isPlayer: false,
      });
      syncVehicleRig(rig, ai.vehicle.state);
      this._render.scene.add(rig.root);
      aiRigs.push(rig);
    });
    this._ui.setLoadingProgress(85);
    await tick();

    // 5. Lap states & driver metadata
    const allControllers: VehicleController[] = [
      player,
      ...aiManager.controllers.map((ai) => ai.vehicle),
    ];
    const lapStates = new Map<string, LapState>();
    const driverNames = new Map<string, string>();
    const driverColors = new Map<string, number>();

    lapStates.set('player', track.initLapState('player'));
    driverNames.set('player', playerEntry.def.name);
    driverColors.set('player', playerEntry.primaryColor);
    track.setPreviousPosition('player', player.state.position);

    aiManager.controllers.forEach((ai, i) => {
      const id = ai.vehicle.def.id;
      lapStates.set(id, track.initLapState(id));
      driverNames.set(id, AI_DRIVING_PROFILES[i].driverName);
      driverColors.set(id, AI_DRIVING_PROFILES[i].color);
      track.setPreviousPosition(id, ai.vehicle.state.position);
    });

    // 6. Particle system & map weather
    this._particles.setQualityMultiplier(this._render.getQualitySettings().particleMultiplier);
    this._particles.setWeatherMode(spec.weatherMode);
    this._render.scene.add(this._particles.group);

    this._race = {
      mapId,
      vehicleId,
      totalLaps,
      elapsedTime: 0,
      mapScene,
      track,
      trackOutlinePoints,
      player,
      playerRig,
      aiManager,
      aiRigs,
      allControllers,
      lapStates,
      driverNames,
      driverColors,
      countdownTimer: 3.0,
      countdownStep: 3,
      menuOrbitAngle: 0,
    };

    // Snap camera behind player on starting grid
    this._camera.setMode('chase');
    this._camera.snap({
      position: player.state.position,
      rotation: player.state.rotation,
      heading: player.state.heading,
      speed: 0,
    });

    this._ui.setLoadingProgress(100);
    await tick();

    // Begin COUNTDOWN
    this._gm.startCountdown();
    this._ui.showCountdown();
    this._ui.setCountdownText('3');
    this._audio.playCountdownBeep(false);
    this._audio.startRaceAudio(mapId);
    this._updateHUD(0);
  }

  private async _restartRace(): Promise<void> {
    if (this._gm.state === GameState.PAUSED) {
      this._gm.returnToMenu();
    }
    await this._startRace(this._lastMapId, this._lastVehicleId, this._lastTotalLaps);
  }

  private _returnToMenu(): void {
    this._disposeRace();
    this._render.clearScene();
    if (this._gm.state === GameState.PAUSED || this._gm.state === GameState.RESULTS) {
      this._gm.returnToMenu();
    }
    this._loadMenuBackdrop(this._ui.selectedMap);
    this._ui.showMainMenu();
  }

  private _showResults(): void {
    if (!this._race) return;
    const spec = getMapSpec(this._race.mapId);
    const positions = this._race.track.getAllRacePositions(this._race.lapStates);
    const rows: RaceResultRow[] = [];

    for (const [id, lapState] of this._race.lapStates.entries()) {
      const bestLap =
        lapState.lapTimes.length > 0 ? Math.min(...lapState.lapTimes) : null;
      const totalTime =
        lapState.lapTimes.length > 0
          ? lapState.lapTimes.reduce((a, b) => a + b, 0)
          : this._race.elapsedTime;

      rows.push({
        position: positions.get(id) ?? 11,
        vehicleId: id,
        driverName: this._race.driverNames.get(id) ?? id,
        isPlayer: id === 'player',
        lapsCompleted: lapState.currentLap,
        totalTime,
        bestLap,
      });
    }

    rows.sort((a, b) => a.position - b.position);
    this._ui.showResults(spec.name, rows);
  }

  private _loop(timestamp: number): void {
    this._rafId = requestAnimationFrame((ts) => this._loop(ts));
    const rawDt = (timestamp - this._lastTimestamp) / 1000;
    this._lastTimestamp = timestamp;
    // Clamp dt to 50 ms max to prevent physics tunnelling (Requirement 7.7)
    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    const inputState = this._input.getState();

    // Global one-shot ESC pause / resume toggle
    if (inputState.pause) {
      if (this._gm.state === GameState.RACING) {
        this._gm.pauseRace();
        this._audio.pauseAudio();
        this._ui.showPauseMenu();
      } else if (this._gm.state === GameState.PAUSED) {
        this._gm.resumeRace();
        this._audio.resumeAudio();
        this._ui.showRaceHUD();
      }
    }

    // Menu backdrop orbit animation
    if (this._gm.state === GameState.MENU && this._menuBackdrop) {
      this._menuOrbit += dt * 0.14;
      const cx = 140;
      const cz = -30;
      this._render.camera.position.set(
        cx + Math.cos(this._menuOrbit) * 260,
        92,
        cz + Math.sin(this._menuOrbit) * 260,
      );
      this._render.camera.lookAt(cx, 0, cz);
      this._menuBackdrop.updateAtmosphere(dt, new THREE.Vector3(cx, 0, cz));
      this._render.render();
      this._input.update();
      return;
    }

    if (this._race) {
      if (this._gm.state === GameState.COUNTDOWN) {
        this._stepCountdown(dt);
      } else if (this._gm.state === GameState.RACING) {
        this._stepRace(dt, inputState);
      }
      this._render.render();
    }

    this._input.update();
  }

  private _stepCountdown(dt: number): void {
    const r = this._race!;
    r.countdownTimer -= dt;

    // Keep all vehicles strictly locked during countdown (Requirement 3.2, Property 1)
    const lockedInput = applyCountdownLockout(
      { throttle: 1, brake: 0, steer: 0, handbrake: true, nitro: true },
      true,
    );
    r.player.update(dt, lockedInput);
    r.aiManager.update(dt, r.track, [], getMapSpec(r.mapId).roadHalfWidth, true);

    syncVehicleRig(r.playerRig, r.player.state);
    r.aiManager.controllers.forEach((ai, i) => syncVehicleRig(r.aiRigs[i], ai.vehicle.state));

    if (r.countdownTimer <= 2 && r.countdownStep > 2) {
      r.countdownStep = 2;
      this._ui.setCountdownText('2');
      this._audio.playCountdownBeep(false);
    } else if (r.countdownTimer <= 1 && r.countdownStep > 1) {
      r.countdownStep = 1;
      this._ui.setCountdownText('1');
      this._audio.playCountdownBeep(false);
    } else if (r.countdownTimer <= 0) {
      this._ui.setCountdownText('GO!', true);
      this._audio.playCountdownBeep(true);
      this._gm.startRacing();
      window.setTimeout(() => {
        if (this._gm.state === GameState.RACING) {
          this._ui.hideCountdown();
        }
      }, 650);
    }

    this._camera.update(
      {
        position: r.player.state.position,
        rotation: r.player.state.rotation,
        heading: r.player.state.heading,
        speed: 0,
      },
      dt,
    );
    r.mapScene.updateAtmosphere(dt, r.player.state.position);
    this._particles.update(dt, r.player.state.position);
    this._updateHUD(dt);
  }

  private _stepRace(
    dt: number,
    inputState: ReturnType<InputManager['getState']>,
  ): void {
    const r = this._race!;
    const spec = getMapSpec(r.mapId);
    r.elapsedTime += dt;

    // Camera cycle (C)
    if (inputState.cameraChange) {
      this._camera.cycle();
    }

    // Reset player to nearest checkpoint/waypoint (R)
    if (inputState.resetVehicle) {
      const wp = r.track.getNearestWaypoint(r.player.state.position);
      r.player.resetToCheckpoint(
        wp.position.clone().add(new THREE.Vector3(0, 0.5, 0)),
        wp.tangent,
      );
      r.track.setPreviousPosition('player', r.player.state.position);
    }

    // Player physics input
    const steerAxis = (inputState.steerLeft - inputState.steerRight) * this._ui.steeringSensitivity;
    const playerInput: VehicleInput = {
      throttle: inputState.throttle,
      brake: inputState.brake,
      steer: THREE.MathUtils.clamp(steerAxis, -1, 1),
      handbrake: inputState.handbrake,
      nitro: inputState.nitro,
    };
    r.player.update(dt, playerInput);

    // AI opponents (pure-pursuit spline navigation)
    const allStates = r.allControllers.map((vc) => vc.state);
    r.aiManager.update(dt, r.track, allStates, spec.roadHalfWidth, false);

    // Auto-reset if a vehicle falls beneath track floor
    for (const vc of r.allControllers) {
      if (vc.state.position.y < -6) {
        const wp = r.track.getNearestWaypoint(vc.state.position);
        vc.resetToCheckpoint(wp.position.clone().add(new THREE.Vector3(0, 0.5, 0)), wp.tangent);
      }
    }

    // Vehicle-to-vehicle and track guardrail collisions (with sparks & audio)
    const handleCollision = (ev: { position: THREE.Vector3; normal: THREE.Vector3; magnitude: number }) => {
      this._particles.emitSparks(ev.position, ev.normal);
      if (ev.position.distanceTo(r.player.state.position) < 28) {
        this._audio.playCollision(ev.magnitude);
      }
    };
    resolveVehicleCollisions(r.allControllers, handleCollision);
    resolveTrackBoundaries(r.allControllers, r.mapScene.boundary, handleCollision);

    // Track progress & lap completion
    for (const vc of r.allControllers) {
      const id = vc.def.id;
      const ls = r.lapStates.get(id)!;
      r.track.updateVehicleProgress(
        id,
        vc.state.position,
        ls,
        r.elapsedTime,
        r.totalLaps,
        id === 'player',
      );
      if (this._gm.state !== GameState.RACING) return;
    }

    // Sync 3D vehicle meshes
    syncVehicleRig(r.playerRig, r.player.state, inputState.brake > 0 || inputState.handbrake);
    r.aiManager.controllers.forEach((ai, i) => {
      syncVehicleRig(r.aiRigs[i], ai.vehicle.state, false);
    });

    // Particle emitters (exhaust, tire smoke, desert dust, snow spray, rain splash)
    this._particles.emitExhaust(
      r.player.state.position,
      r.player.state.heading,
      playerInput.throttle,
      r.player.isNitroActive,
    );
    this._particles.emitTireSmoke(
      r.player.state.position,
      r.player.state.heading,
      r.player.state.driftIntensity,
      spec.surfaceType,
    );
    if (spec.id === 'desert-circuit') {
      this._particles.emitWheelSurfaceSpray(r.player.state.position, r.player.state.heading, r.player.state.speed, 'dust');
    } else if (spec.id === 'snow-mountain') {
      this._particles.emitWheelSurfaceSpray(r.player.state.position, r.player.state.heading, r.player.state.speed, 'snow');
    } else if (spec.id === 'rainstorm-highway') {
      this._particles.emitWheelSurfaceSpray(r.player.state.position, r.player.state.heading, r.player.state.speed, 'splash');
    }
    this._particles.update(dt, r.player.state.position);

    // Audio telemetry
    this._audio.updateEngine(
      r.player.state.speed,
      r.player.def.maxSpeed,
      playerInput.throttle,
      r.player.isNitroActive,
    );
    this._audio.updateDriftScreech(r.player.state.driftIntensity);

    // Camera & atmosphere
    this._camera.update(
      {
        position: r.player.state.position,
        rotation: r.player.state.rotation,
        heading: r.player.state.heading,
        speed: r.player.state.speed,
        steerAngle: r.player.state.steerAngle,
        nitroActive: r.player.isNitroActive,
      },
      dt,
    );
    r.mapScene.updateAtmosphere(dt, r.player.state.position);

    this._updateHUD(dt);
  }

  private _updateHUD(_dt: number): void {
    const r = this._race;
    if (!r) return;
    const playerLap = r.lapStates.get('player')!;
    const pos = r.track.getRacePosition('player', r.lapStates);
    const aiPositions = r.aiManager.controllers.map((ai, i) => ({
      pos: ai.vehicle.state.position,
      color: AI_DRIVING_PROFILES[i].color,
    }));

    this._ui.updateHUD({
      speedKmh: r.player.state.speed,
      maxSpeedKmh: r.player.def.maxSpeed,
      lap: playerLap.currentLap,
      totalLaps: r.totalLaps,
      position: pos,
      totalCompetitors: r.allControllers.length,
      elapsedTime: r.elapsedTime,
      nitroCharge: r.player.state.nitroCharge,
      nitroActive: r.player.isNitroActive,
      cameraMode: this._camera.mode,
      trackPoints: r.trackOutlinePoints,
      playerPos: r.player.state.position,
      aiPositions,
    });
  }

  dispose(): void {
    cancelAnimationFrame(this._rafId);
    this._disposeRace();
    this._clearMenuBackdrop();
    this._particles.dispose();
    this._audio.dispose();
    this._ui.dispose();
    this._input.dispose();
    this._render.dispose();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  const app = new GameApp();
  window.addEventListener('beforeunload', () => app.dispose());
});
