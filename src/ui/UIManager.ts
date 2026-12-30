/**
 * UIManager — pure DOM UI for Main Menu, 3D Vehicle Selection preview,
 * Map Selection, Settings, Credits, Loading Screen, Countdown, Race HUD,
 * 2D Canvas Minimap, Pause Menu, and Results Screen.
 *
 * Requirements: 2.1–2.5, 3.1, 5.1–5.7, 10.8, 13.9, 14.1–14.6, 15.6, 16.3
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MAP_CATALOG, MapId, getMapSpec } from '../maps/MapCatalog';
import { VEHICLE_CATALOG, VehicleId, getVehicleEntry } from '../vehicles/VehicleCatalog';
import { buildVehicleMesh, VehicleRig } from '../vehicles/VehicleBuilder';
import { QualityPreset } from '../rendering/RenderManager';
import { CameraMode } from '../rendering/CameraManager';

export interface RaceResultRow {
  position: number;
  vehicleId: string;
  driverName: string;
  isPlayer: boolean;
  lapsCompleted: number;
  totalTime: number;
  bestLap: number | null;
}

export interface HUDUpdate {
  speedKmh: number;
  maxSpeedKmh: number;
  lap: number;
  totalLaps: number;
  position: number;
  totalCompetitors: number;
  elapsedTime: number;
  nitroCharge: number;
  nitroActive: boolean;
  cameraMode: CameraMode;
  trackPoints: THREE.Vector3[];
  playerPos: THREE.Vector3;
  aiPositions: { pos: THREE.Vector3; color: number }[];
}

export interface UIActions {
  onStartRace: (mapId: MapId, vehicleId: VehicleId, totalLaps: number) => void;
  onResume: () => void;
  onRestart: () => void;
  onReturnToMenu: () => void;
  onQualityChange: (preset: QualityPreset) => void;
  onMusicVolumeChange: (v: number) => void;
  onSFXVolumeChange: (v: number) => void;
  onSensitivityChange: (v: number) => void;
}

export function formatRaceTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.floor((safe - Math.floor(safe)) * 1000);
  return (
    String(mins).padStart(2, '0') +
    ':' +
    String(secs).padStart(2, '0') +
    '.' +
    String(ms).padStart(3, '0')
  );
}

type MenuTab = 'home' | 'maps' | 'vehicles' | 'settings' | 'credits';

export class UIManager {
  private readonly _uiRoot: HTMLElement;
  private readonly _hudRoot: HTMLElement;
  private readonly _actions: UIActions;

  private _selectedMap: MapId = 'green-valley';
  private _selectedVehicle: VehicleId = 'apex-gt';
  private _selectedLaps = 3;
  private _activeTab: MenuTab = 'home';

  private _quality: QualityPreset = 'high';
  private _musicVol = 0.4;
  private _sfxVol = 0.7;
  private _sensitivity = 1.0;

  // Screens
  private _menuScreen!: HTMLElement;
  private _loadingScreen!: HTMLElement;
  private _pauseScreen!: HTMLElement;
  private _resultsScreen!: HTMLElement;
  private _countdownOverlay!: HTMLElement;

  // HUD refs
  private _hudSpeed!: HTMLElement;
  private _hudGear!: HTMLElement;
  private _hudLap!: HTMLElement;
  private _hudPos!: HTMLElement;
  private _hudTimer!: HTMLElement;
  private _hudNitroFill!: HTMLElement;
  private _hudNitroPct!: HTMLElement;
  private _hudCam!: HTMLElement;
  private _minimapCanvas!: HTMLCanvasElement;
  private _minimapCtx!: CanvasRenderingContext2D;

  // Loading refs
  private _loadingFill!: HTMLElement;
  private _loadingPct!: HTMLElement;
  private _loadingTitle!: HTMLElement;

  // 3D vehicle preview state
  private _previewRenderer: THREE.WebGLRenderer | null = null;
  private _previewScene: THREE.Scene | null = null;
  private _previewCamera: THREE.PerspectiveCamera | null = null;
  private _previewControls: OrbitControls | null = null;
  private _previewRig: VehicleRig | null = null;
  private _previewRaf: number | null = null;

  constructor(uiRoot: HTMLElement, hudRoot: HTMLElement, actions: UIActions) {
    this._uiRoot = uiRoot;
    this._hudRoot = hudRoot;
    this._actions = actions;

    this._buildScreens();
    this._buildHUD();
    this.showMainMenu();
  }

  get selectedMap(): MapId {
    return this._selectedMap;
  }

  get selectedVehicle(): VehicleId {
    return this._selectedVehicle;
  }

  get selectedLaps(): number {
    return this._selectedLaps;
  }

  get steeringSensitivity(): number {
    return this._sensitivity;
  }

  // -------------------------------------------------------------------------
  // Screen visibility
  // -------------------------------------------------------------------------

  showMainMenu(): void {
    this._hideAllScreens();
    this._hudRoot.classList.add('hidden');
    this._menuScreen.classList.remove('hidden');
    this._renderMenuContent();
  }

  showLoading(mapName: string): void {
    this._disposePreview();
    this._hideAllScreens();
    this._hudRoot.classList.add('hidden');
    this._loadingTitle.textContent = `Loading ${mapName}`;
    this.setLoadingProgress(0);
    this._loadingScreen.classList.remove('hidden');
  }

  setLoadingProgress(pct: number): void {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    this._loadingFill.style.width = `${clamped}%`;
    this._loadingPct.textContent = `${clamped}%`;
  }

  showCountdown(): void {
    this._hideAllScreens();
    this._hudRoot.classList.remove('hidden');
    this._countdownOverlay.classList.remove('hidden');
  }

  setCountdownText(text: string, isGo = false): void {
    this._countdownOverlay.innerHTML = `<div class="countdown-text ${isGo ? 'go' : ''}">${text}</div>`;
  }

  hideCountdown(): void {
    this._countdownOverlay.classList.add('hidden');
    this._countdownOverlay.innerHTML = '';
  }

  showRaceHUD(): void {
    this._hideAllScreens();
    this._hudRoot.classList.remove('hidden');
  }

  showPauseMenu(): void {
    this._hideAllScreens();
    this._renderPauseContent();
    this._pauseScreen.classList.remove('hidden');
  }

  showResults(mapName: string, rows: RaceResultRow[]): void {
    this._hideAllScreens();
    this._hudRoot.classList.add('hidden');
    this._renderResultsContent(mapName, rows);
    this._resultsScreen.classList.remove('hidden');
  }

  private _hideAllScreens(): void {
    this._menuScreen.classList.add('hidden');
    this._loadingScreen.classList.add('hidden');
    this._pauseScreen.classList.add('hidden');
    this._resultsScreen.classList.add('hidden');
    this._countdownOverlay.classList.add('hidden');
  }

  // -------------------------------------------------------------------------
  // HUD updates
  // -------------------------------------------------------------------------

  updateHUD(data: HUDUpdate): void {
    this._hudSpeed.textContent = String(Math.round(Math.abs(data.speedKmh)));
    const ratio = Math.max(0, Math.min(1, Math.abs(data.speedKmh) / Math.max(1, data.maxSpeedKmh)));
    const gear = data.speedKmh < -1 ? 'R' : String(Math.min(6, Math.max(1, Math.floor(ratio * 6) + 1)));
    this._hudGear.textContent = gear;

    const displayLap = Math.min(data.totalLaps, data.lap + 1);
    this._hudLap.textContent = `${displayLap} / ${data.totalLaps}`;
    this._hudPos.textContent = `${data.position} / ${data.totalCompetitors}`;
    this._hudTimer.textContent = formatRaceTime(data.elapsedTime);

    const nPct = Math.round(Math.max(0, Math.min(1, data.nitroCharge)) * 100);
    this._hudNitroFill.style.width = `${nPct}%`;
    this._hudNitroPct.textContent = `${nPct}%`;
    this._hudNitroFill.classList.toggle('active', data.nitroActive);

    this._hudCam.textContent = data.cameraMode.toUpperCase();

    this._drawMinimap(data.trackPoints, data.playerPos, data.aiPositions);
  }

  private _drawMinimap(
    trackPoints: THREE.Vector3[],
    playerPos: THREE.Vector3,
    aiPositions: { pos: THREE.Vector3; color: number }[],
  ): void {
    const ctx = this._minimapCtx;
    const w = this._minimapCanvas.width;
    const h = this._minimapCanvas.height;
    ctx.clearRect(0, 0, w, h);

    if (trackPoints.length < 2) return;

    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of trackPoints) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }

    const pad = 16;
    const spanX = Math.max(1, maxX - minX);
    const spanZ = Math.max(1, maxZ - minZ);
    const scale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanZ);
    const offX = (w - spanX * scale) * 0.5 - minX * scale;
    const offZ = (h - spanZ * scale) * 0.5 - minZ * scale;

    const mapPt = (p: THREE.Vector3): [number, number] => [p.x * scale + offX, p.z * scale + offZ];

    // Track loop outline
    ctx.beginPath();
    trackPoints.forEach((p, idx) => {
      const [x, y] = mapPt(p);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.85)';
    ctx.lineWidth = 6;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(30, 41, 59, 0.9)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Start/finish marker
    const [sx, sy] = mapPt(trackPoints[0]);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(sx - 3, sy - 3, 6, 6);

    // AI opponent dots
    for (const ai of aiPositions) {
      const [ax, ay] = mapPt(ai.pos);
      ctx.beginPath();
      ctx.arc(ax, ay, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = `#${ai.color.toString(16).padStart(6, '0')}`;
      ctx.fill();
    }

    // Player marker (bright ring on top)
    const [px, py] = mapPt(playerPos);
    ctx.beginPath();
    ctx.arc(px, py, 5.2, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#38bdf8';
    ctx.stroke();
  }

  // -------------------------------------------------------------------------
  // DOM builders
  // -------------------------------------------------------------------------

  private _buildScreens(): void {
    this._uiRoot.innerHTML = '';

    this._menuScreen = document.createElement('div');
    this._menuScreen.className = 'screen';

    this._loadingScreen = document.createElement('div');
    this._loadingScreen.className = 'screen hidden';
    this._loadingScreen.innerHTML = `
      <div class="loading-card">
        <h2 id="loading-title">Loading Track...</h2>
        <p>Preparing vehicles, shaders, lighting, and AI opponents</p>
        <div class="progress-track"><div id="loading-fill" class="progress-fill"></div></div>
        <div id="loading-pct" class="progress-label">0%</div>
      </div>
    `;

    this._pauseScreen = document.createElement('div');
    this._pauseScreen.className = 'screen hidden';

    this._resultsScreen = document.createElement('div');
    this._resultsScreen.className = 'screen hidden';

    this._countdownOverlay = document.createElement('div');
    this._countdownOverlay.id = 'countdown-overlay';
    this._countdownOverlay.className = 'hidden';

    this._uiRoot.append(
      this._menuScreen,
      this._loadingScreen,
      this._pauseScreen,
      this._resultsScreen,
      this._countdownOverlay,
    );

    this._loadingTitle = this._loadingScreen.querySelector('#loading-title')!;
    this._loadingFill = this._loadingScreen.querySelector('#loading-fill')!;
    this._loadingPct = this._loadingScreen.querySelector('#loading-pct')!;
  }

  private _buildHUD(): void {
    this._hudRoot.innerHTML = `
      <div class="hud-top-left">
        <div class="hud-chip">
          <span class="hud-label">Position</span>
          <span class="hud-value" id="hud-pos">1 / 11</span>
        </div>
        <div class="hud-chip">
          <span class="hud-label">Lap</span>
          <span class="hud-value" id="hud-lap">1 / 3</span>
        </div>
        <div class="hud-chip">
          <span class="hud-label">Time</span>
          <span class="hud-value" id="hud-timer">00:00.000</span>
        </div>
        <div class="hud-chip" style="min-width: 78px;">
          <span class="hud-label">Camera</span>
          <span class="hud-value" id="hud-cam" style="font-size: 1rem; margin-top: 4px;">CHASE</span>
        </div>
      </div>

      <div class="hud-top-right">
        <canvas id="minimap" width="170" height="170"></canvas>
      </div>

      <div class="hud-bottom-left">
        <span><b>WASD/↑↓←→</b> Drive</span>
        <span><b>Space</b> Drift</span>
        <span><b>Shift</b> Nitro</span>
        <span><b>C</b> Camera</span>
        <span><b>R</b> Reset</span>
        <span><b>ESC</b> Pause</span>
      </div>

      <div class="hud-bottom-right">
        <div class="nitro-wrap">
          <div class="nitro-head"><span>NITRO</span><span id="hud-nitro-pct">100%</span></div>
          <div class="nitro-track"><div class="nitro-fill" id="hud-nitro-fill"></div></div>
        </div>
        <div class="speed-cluster">
          <span class="speed-num" id="hud-speed">0</span>
          <span class="speed-unit">KM/H</span>
          <span class="gear-badge" id="hud-gear">1</span>
        </div>
      </div>
    `;
    this._hudRoot.classList.add('hidden');

    this._hudPos = this._hudRoot.querySelector('#hud-pos')!;
    this._hudLap = this._hudRoot.querySelector('#hud-lap')!;
    this._hudTimer = this._hudRoot.querySelector('#hud-timer')!;
    this._hudCam = this._hudRoot.querySelector('#hud-cam')!;
    this._hudSpeed = this._hudRoot.querySelector('#hud-speed')!;
    this._hudGear = this._hudRoot.querySelector('#hud-gear')!;
    this._hudNitroFill = this._hudRoot.querySelector('#hud-nitro-fill')!;
    this._hudNitroPct = this._hudRoot.querySelector('#hud-nitro-pct')!;
    this._minimapCanvas = this._hudRoot.querySelector('#minimap')!;
    this._minimapCtx = this._minimapCanvas.getContext('2d')!;
  }

  private _renderMenuContent(): void {
    this._disposePreview();
    const mapSpec = getMapSpec(this._selectedMap);
    const vehicle = getVehicleEntry(this._selectedVehicle);

    const tabs: { id: MenuTab; label: string }[] = [
      { id: 'home', label: 'Race' },
      { id: 'maps', label: 'Maps (5)' },
      { id: 'vehicles', label: 'Garage' },
      { id: 'settings', label: 'Settings' },
      { id: 'credits', label: 'Credits' },
    ];

    this._menuScreen.innerHTML = `
      <div class="menu-shell">
        <div class="menu-header">
          <div class="brand">
            <div class="brand-logo">R</div>
            <div>
              <h1>3D Racing Championship</h1>
              <p>Single-player WebGL2 Grand Prix · 5 Tracks · 10 AI Rivals</p>
            </div>
          </div>
          <nav class="menu-nav">
            ${tabs
              .map(
                (t) =>
                  `<button class="tab-btn ${this._activeTab === t.id ? 'active' : ''}" data-tab="${t.id}">${t.label}</button>`,
              )
              .join('')}
          </nav>
        </div>
        <div class="menu-body" id="menu-tab-body"></div>
      </div>
    `;

    this._menuScreen.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._activeTab = btn.dataset.tab as MenuTab;
        this._renderMenuContent();
      });
    });

    const body = this._menuScreen.querySelector('#menu-tab-body')!;

    if (this._activeTab === 'home') {
      body.innerHTML = `
        <div class="hero-grid">
          <div class="hero-summary">
            <h2>Ready on the Grid</h2>
            <p>${mapSpec.description}</p>
            <div class="selected-pills">
              <span class="pill">Track: <b>${mapSpec.name}</b></span>
              <span class="pill">Surface: <b>${mapSpec.surfaceType.toUpperCase()}</b></span>
              <span class="pill">Car: <b>${vehicle.def.name}</b></span>
            </div>
            <div class="lap-picker">
              <label for="lap-select">Race Length:</label>
              <select id="lap-select">
                <option value="3" ${this._selectedLaps === 3 ? 'selected' : ''}>3 Laps</option>
                <option value="4" ${this._selectedLaps === 4 ? 'selected' : ''}>4 Laps</option>
                <option value="5" ${this._selectedLaps === 5 ? 'selected' : ''}>5 Laps</option>
              </select>
            </div>
            <div class="cta-row">
              <button class="btn btn-primary" id="btn-play">Play Race</button>
              <button class="btn btn-secondary" id="btn-goto-maps">Change Map</button>
              <button class="btn btn-secondary" id="btn-goto-garage">Garage</button>
            </div>
            <div class="controls-grid">
              <div class="ctrl-chip"><span>Accelerate / Brake</span><kbd>W / S</kbd></div>
              <div class="ctrl-chip"><span>Steer</span><kbd>A / D</kbd></div>
              <div class="ctrl-chip"><span>Handbrake Drift</span><kbd>Space</kbd></div>
              <div class="ctrl-chip"><span>Nitro Boost</span><kbd>Shift</kbd></div>
              <div class="ctrl-chip"><span>Cycle Camera</span><kbd>C</kbd></div>
              <div class="ctrl-chip"><span>Reset / Pause</span><kbd>R / ESC</kbd></div>
            </div>
          </div>
          <div class="map-card selected" style="cursor: default;">
            <div class="map-preview" style="height: 210px; background: ${mapSpec.previewGradient};">
              <span class="map-badge">${mapSpec.difficulty}</span>
              <span class="map-badge">${mapSpec.lengthLabel}</span>
            </div>
            <div class="map-info">
              <h3>${mapSpec.name}</h3>
              <p>Selected car: ${vehicle.def.name} · Top speed ${vehicle.def.maxSpeed} km/h</p>
              <div class="map-meta">
                <span>${mapSpec.checkpointCount} Checkpoints</span>
                <span>11 Racers</span>
              </div>
            </div>
          </div>
        </div>
      `;

      body.querySelector<HTMLSelectElement>('#lap-select')!.addEventListener('change', (e) => {
        this._selectedLaps = Number((e.target as HTMLSelectElement).value);
      });
      body.querySelector('#btn-play')!.addEventListener('click', () => {
        this._actions.onStartRace(this._selectedMap, this._selectedVehicle, this._selectedLaps);
      });
      body.querySelector('#btn-goto-maps')!.addEventListener('click', () => {
        this._activeTab = 'maps';
        this._renderMenuContent();
      });
      body.querySelector('#btn-goto-garage')!.addEventListener('click', () => {
        this._activeTab = 'vehicles';
        this._renderMenuContent();
      });
    } else if (this._activeTab === 'maps') {
      body.innerHTML = `
        <div class="maps-grid">
          ${MAP_CATALOG.map(
            (m) => `
            <div class="map-card ${m.id === this._selectedMap ? 'selected' : ''}" data-map="${m.id}">
              <div class="map-preview" style="background: ${m.previewGradient};">
                <span class="map-badge">${m.surfaceType}</span>
                <span class="map-badge">${m.difficulty}</span>
              </div>
              <div class="map-info">
                <h3>${m.name}</h3>
                <p>${m.description}</p>
                <div class="map-meta">
                  <span>${m.lengthLabel}</span>
                  <span>${m.checkpointCount} CPs</span>
                </div>
              </div>
            </div>
          `,
          ).join('')}
        </div>
        <div class="cta-row" style="margin-top: 18px; justify-content: flex-end;">
          <button class="btn btn-primary" id="btn-play-maps">Race ${mapSpec.name}</button>
        </div>
      `;
      body.querySelectorAll<HTMLElement>('[data-map]').forEach((card) => {
        card.addEventListener('click', () => {
          this._selectedMap = card.dataset.map as MapId;
          this._renderMenuContent();
        });
      });
      body.querySelector('#btn-play-maps')!.addEventListener('click', () => {
        this._actions.onStartRace(this._selectedMap, this._selectedVehicle, this._selectedLaps);
      });
    } else if (this._activeTab === 'vehicles') {
      body.innerHTML = `
        <div class="vehicle-layout">
          <div class="vehicle-preview-wrap">
            <canvas id="vehicle-preview-canvas"></canvas>
            <div class="preview-hint">Drag to rotate · Scroll to zoom</div>
          </div>
          <div class="vehicle-list">
            ${VEHICLE_CATALOG.map((v) => {
              const speedPct = Math.round((v.def.maxSpeed / 290) * 100);
              const accelPct = Math.round((v.def.maxForce / v.def.mass / 9.8) * 100);
              const gripPct = Math.round(((v.def.gripDry + v.def.gripWet + v.def.gripSnow) / 2.6) * 100);
              const nitroPct = Math.round((v.def.nitroBoostFactor / 1.75) * 100);
              return `
                <div class="vehicle-item ${v.def.id === this._selectedVehicle ? 'selected' : ''}" data-veh="${v.def.id}">
                  <div class="vehicle-item-head">
                    <strong>${v.def.name}</strong>
                    <span class="vehicle-swatch" style="background: #${v.primaryColor.toString(16).padStart(6, '0')}"></span>
                  </div>
                  <p>${v.description}</p>
                  <div class="stat-bars">
                    <div class="stat-row"><span>Top Speed (${v.def.maxSpeed} km/h)</span><div class="stat-track"><div class="stat-fill" style="width:${Math.min(100, speedPct)}%"></div></div></div>
                    <div class="stat-row"><span>Acceleration</span><div class="stat-track"><div class="stat-fill" style="width:${Math.min(100, accelPct)}%"></div></div></div>
                    <div class="stat-row"><span>All-Weather Grip</span><div class="stat-track"><div class="stat-fill" style="width:${Math.min(100, gripPct)}%"></div></div></div>
                    <div class="stat-row"><span>Nitro Boost</span><div class="stat-track"><div class="stat-fill" style="width:${Math.min(100, nitroPct)}%"></div></div></div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;

      const canvas = body.querySelector<HTMLCanvasElement>('#vehicle-preview-canvas')!;
      this._initPreview(canvas, this._selectedVehicle);

      body.querySelectorAll<HTMLElement>('[data-veh]').forEach((item) => {
        item.addEventListener('click', () => {
          this._selectedVehicle = item.dataset.veh as VehicleId;
          this._renderMenuContent();
        });
      });
    } else if (this._activeTab === 'settings') {
      body.innerHTML = `
        <div class="settings-grid">
          <div class="setting-row">
            <label for="set-quality">Graphics Quality</label>
            <select id="set-quality">
              <option value="low" ${this._quality === 'low' ? 'selected' : ''}>Low (Best FPS)</option>
              <option value="medium" ${this._quality === 'medium' ? 'selected' : ''}>Medium</option>
              <option value="high" ${this._quality === 'high' ? 'selected' : ''}>High (Recommended)</option>
              <option value="ultra" ${this._quality === 'ultra' ? 'selected' : ''}>Ultra (Max Visuals)</option>
            </select>
          </div>
          <div class="setting-row">
            <label for="set-music">Music Volume (<span id="val-music">${Math.round(this._musicVol * 100)}%</span>)</label>
            <input id="set-music" type="range" min="0" max="100" value="${Math.round(this._musicVol * 100)}" />
          </div>
          <div class="setting-row">
            <label for="set-sfx">SFX Volume (<span id="val-sfx">${Math.round(this._sfxVol * 100)}%</span>)</label>
            <input id="set-sfx" type="range" min="0" max="100" value="${Math.round(this._sfxVol * 100)}" />
          </div>
          <div class="setting-row">
            <label for="set-sens">Steering Sensitivity (<span id="val-sens">${this._sensitivity.toFixed(1)}x</span>)</label>
            <input id="set-sens" type="range" min="50" max="160" value="${Math.round(this._sensitivity * 100)}" />
          </div>
        </div>
      `;
      body.querySelector<HTMLSelectElement>('#set-quality')!.addEventListener('change', (e) => {
        this._quality = (e.target as HTMLSelectElement).value as QualityPreset;
        this._actions.onQualityChange(this._quality);
      });
      body.querySelector<HTMLInputElement>('#set-music')!.addEventListener('input', (e) => {
        const val = Number((e.target as HTMLInputElement).value) / 100;
        this._musicVol = val;
        body.querySelector('#val-music')!.textContent = `${Math.round(val * 100)}%`;
        this._actions.onMusicVolumeChange(val);
      });
      body.querySelector<HTMLInputElement>('#set-sfx')!.addEventListener('input', (e) => {
        const val = Number((e.target as HTMLInputElement).value) / 100;
        this._sfxVol = val;
        body.querySelector('#val-sfx')!.textContent = `${Math.round(val * 100)}%`;
        this._actions.onSFXVolumeChange(val);
      });
      body.querySelector<HTMLInputElement>('#set-sens')!.addEventListener('input', (e) => {
        const val = Number((e.target as HTMLInputElement).value) / 100;
        this._sensitivity = val;
        body.querySelector('#val-sens')!.textContent = `${val.toFixed(1)}x`;
        this._actions.onSensitivityChange(val);
      });
    } else if (this._activeTab === 'credits') {
      body.innerHTML = `
        <div class="credits-box">
          <h3>3D Racing Championship</h3>
          <p>A fully browser-based WebGL2 racing experience crafted with <b>Three.js</b>, <b>TypeScript</b>, and <b>Vite</b>.</p>
          <p>All 3D vehicles, environments, PBR normal/roughness/AO textures, particle atlases, volumetric sky shaders, and Web Audio synthesizer effects are generated procedurally right in your browser with zero backend or external account requirements.</p>
          <p><b>Physics & AI:</b> Custom arcade-simulation vehicle physics with surface friction (dry, wet, snow), handbrake drifting, nitro boost, raycast ground projection, and 10 independent pure-pursuit AI rivals.</p>
        </div>
      `;
    }
  }

  private _renderPauseContent(): void {
    this._pauseScreen.innerHTML = `
      <div class="modal-card">
        <h2>Paused</h2>
        <div class="setting-row">
          <label for="pause-quality">Quality</label>
          <select id="pause-quality">
            <option value="low" ${this._quality === 'low' ? 'selected' : ''}>Low</option>
            <option value="medium" ${this._quality === 'medium' ? 'selected' : ''}>Medium</option>
            <option value="high" ${this._quality === 'high' ? 'selected' : ''}>High</option>
            <option value="ultra" ${this._quality === 'ultra' ? 'selected' : ''}>Ultra</option>
          </select>
        </div>
        <div class="setting-row">
          <label for="pause-music">Music</label>
          <input id="pause-music" type="range" min="0" max="100" value="${Math.round(this._musicVol * 100)}" />
        </div>
        <div class="setting-row">
          <label for="pause-sfx">SFX</label>
          <input id="pause-sfx" type="range" min="0" max="100" value="${Math.round(this._sfxVol * 100)}" />
        </div>
        <div class="cta-row" style="justify-content: center;">
          <button class="btn btn-primary" id="btn-resume">Resume</button>
          <button class="btn btn-secondary" id="btn-restart">Restart Race</button>
          <button class="btn btn-secondary" id="btn-menu">Main Menu</button>
        </div>
      </div>
    `;

    this._pauseScreen.querySelector('#btn-resume')!.addEventListener('click', () => this._actions.onResume());
    this._pauseScreen.querySelector('#btn-restart')!.addEventListener('click', () => this._actions.onRestart());
    this._pauseScreen.querySelector('#btn-menu')!.addEventListener('click', () => this._actions.onReturnToMenu());
    this._pauseScreen.querySelector<HTMLSelectElement>('#pause-quality')!.addEventListener('change', (e) => {
      this._quality = (e.target as HTMLSelectElement).value as QualityPreset;
      this._actions.onQualityChange(this._quality);
    });
    this._pauseScreen.querySelector<HTMLInputElement>('#pause-music')!.addEventListener('input', (e) => {
      this._musicVol = Number((e.target as HTMLInputElement).value) / 100;
      this._actions.onMusicVolumeChange(this._musicVol);
    });
    this._pauseScreen.querySelector<HTMLInputElement>('#pause-sfx')!.addEventListener('input', (e) => {
      this._sfxVol = Number((e.target as HTMLInputElement).value) / 100;
      this._actions.onSFXVolumeChange(this._sfxVol);
    });
  }

  private _renderResultsContent(mapName: string, rows: RaceResultRow[]): void {
    const playerRow = rows.find((r) => r.isPlayer);
    const headline = playerRow
      ? playerRow.position === 1
        ? 'Victory! 1st Place'
        : `Finished ${playerRow.position} / ${rows.length}`
      : 'Race Complete';

    this._resultsScreen.innerHTML = `
      <div class="modal-card results-card">
        <h2>${headline}</h2>
        <div style="text-align:center; color: var(--text-muted); margin-top: -10px;">${mapName}</div>
        <table class="results-table">
          <thead>
            <tr>
              <th>Pos</th>
              <th>Driver</th>
              <th>Laps</th>
              <th>Best Lap</th>
              <th>Time</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map(
                (r) => `
              <tr class="${r.isPlayer ? 'is-player' : ''} ${r.position === 1 ? 'podium-1' : ''}">
                <td>#${r.position}</td>
                <td>${r.driverName}${r.isPlayer ? ' (You)' : ''}</td>
                <td>${r.lapsCompleted}</td>
                <td>${r.bestLap !== null ? formatRaceTime(r.bestLap) : '--:--.---'}</td>
                <td>${formatRaceTime(r.totalTime)}</td>
              </tr>
            `,
              )
              .join('')}
          </tbody>
        </table>
        <div class="cta-row" style="justify-content: center;">
          <button class="btn btn-primary" id="btn-play-again">Play Again</button>
          <button class="btn btn-secondary" id="btn-results-menu">Main Menu</button>
        </div>
      </div>
    `;

    this._resultsScreen.querySelector('#btn-play-again')!.addEventListener('click', () => this._actions.onRestart());
    this._resultsScreen.querySelector('#btn-results-menu')!.addEventListener('click', () => this._actions.onReturnToMenu());
  }

  // -------------------------------------------------------------------------
  // Interactive 3D Vehicle Preview Viewer (Task 10.2)
  // -------------------------------------------------------------------------

  private _initPreview(canvas: HTMLCanvasElement, vehicleId: VehicleId): void {
    try {
      const rect = canvas.parentElement?.getBoundingClientRect();
      const width = Math.max(260, rect?.width || 460);
      const height = Math.max(260, rect?.height || 320);

      this._previewRenderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
      this._previewRenderer.setSize(width, height);
      this._previewRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      this._previewRenderer.toneMapping = THREE.ACESFilmicToneMapping;

      this._previewScene = new THREE.Scene();
      this._previewCamera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
      this._previewCamera.position.set(4.5, 2.2, 5.2);

      this._previewControls = new OrbitControls(this._previewCamera, canvas);
      this._previewControls.enableDamping = true;
      this._previewControls.enablePan = false;
      this._previewControls.minDistance = 3.6;
      this._previewControls.maxDistance = 10;
      this._previewControls.maxPolarAngle = Math.PI * 0.48;
      this._previewControls.target.set(0, 0.65, 0);

      this._previewScene.add(new THREE.HemisphereLight(0xcfe8ff, 0x1e293b, 1.3));
      const key = new THREE.DirectionalLight(0xffffff, 2.2);
      key.position.set(6, 10, 6);
      this._previewScene.add(key);
      const rim = new THREE.DirectionalLight(0x38bdf8, 1.2);
      rim.position.set(-6, 4, -6);
      this._previewScene.add(rim);

      // Turntable pedestal
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(3.1, 3.3, 0.18, 48),
        new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.75, roughness: 0.28 }),
      );
      disc.position.y = -0.09;
      this._previewScene.add(disc);

      const entry = getVehicleEntry(vehicleId);
      this._previewRig = buildVehicleMesh(entry, { isPlayer: false });
      this._previewScene.add(this._previewRig.root);

      const animate = () => {
        if (!this._previewRenderer || !this._previewScene || !this._previewCamera) return;
        if (this._previewRig) {
          this._previewRig.root.rotation.y += 0.006;
        }
        this._previewControls?.update();
        this._previewRenderer.render(this._previewScene, this._previewCamera);
        this._previewRaf = requestAnimationFrame(animate);
      };
      this._previewRaf = requestAnimationFrame(animate);
    } catch {
      // Gracefully skip 3D preview if context creation fails
    }
  }

  private _disposePreview(): void {
    if (this._previewRaf !== null) {
      cancelAnimationFrame(this._previewRaf);
      this._previewRaf = null;
    }
    this._previewControls?.dispose();
    this._previewControls = null;
    this._previewRig?.dispose();
    this._previewRig = null;
    this._previewRenderer?.dispose();
    this._previewRenderer = null;
    this._previewScene = null;
    this._previewCamera = null;
  }

  dispose(): void {
    this._disposePreview();
  }
}
