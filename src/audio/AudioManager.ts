/**
 * AudioManager — Web Audio API procedural sound engine.
 *
 * Synthesizes:
 *   - Engine harmonic oscillator loop mapped to speed/maxSpeed & throttle
 *   - Tire screech filtered-noise loop gated by driftIntensity > 0.3
 *   - Collision impact burst
 *   - Gear-shift mechanical click
 *   - Nitro boost whoosh/ignition burst
 *   - Map-specific ambient loops (wind, desert breeze, city hum, snow wind, rain + thunder)
 *   - Upbeat electronic racing music loop
 *   - Independent music and SFX volume controls
 *
 * Requirements: 13.1–13.9
 */

import { MapId } from '../maps/MapCatalog';

export class AudioManager {
  private static _instance: AudioManager | null = null;

  private _ctx: AudioContext | null = null;
  private _musicGain: GainNode | null = null;
  private _sfxGain: GainNode | null = null;
  private _ambienceGain: GainNode | null = null;

  private _musicVolume = 0.4;
  private _sfxVolume = 0.7;

  // Engine synth nodes
  private _engineOsc1: OscillatorNode | null = null;
  private _engineOsc2: OscillatorNode | null = null;
  private _engineGain: GainNode | null = null;
  private _engineFilter: BiquadFilterNode | null = null;
  private _lastGear = 1;

  // Drift screech nodes
  private _screechGain: GainNode | null = null;
  private _screechSrc: AudioBufferSourceNode | null = null;

  // Ambience
  private _ambienceSrc: AudioBufferSourceNode | null = null;
  private _thunderTimer: number | null = null;
  private _activeMap: MapId | null = null;

  // Music sequencer
  private _musicTimer: number | null = null;
  private _musicStep = 0;
  private _musicPlaying = false;

  // Reusable noise buffer
  private _noiseBuffer: AudioBuffer | null = null;

  private constructor() {}

  static getInstance(): AudioManager {
    if (!AudioManager._instance) {
      AudioManager._instance = new AudioManager();
    }
    return AudioManager._instance;
  }

  /** Deferred AudioContext initialisation — call on first user gesture. */
  unlock(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this._ctx) {
      this._ctx = new AudioCtx();
      this._musicGain = this._ctx.createGain();
      this._sfxGain = this._ctx.createGain();
      this._ambienceGain = this._ctx.createGain();

      this._musicGain.gain.value = this._musicVolume;
      this._sfxGain.gain.value = this._sfxVolume;
      this._ambienceGain.gain.value = 0.25;

      this._musicGain.connect(this._ctx.destination);
      this._sfxGain.connect(this._ctx.destination);
      this._ambienceGain.connect(this._sfxGain);

      this._noiseBuffer = this._createNoiseBuffer(2.0);
      this._initEngineNodes();
      this._initScreechNodes();
    }

    if (this._ctx.state === 'suspended') {
      this._ctx.resume().catch(() => {});
    }
  }

  get musicVolume(): number {
    return this._musicVolume;
  }

  get sfxVolume(): number {
    return this._sfxVolume;
  }

  setMusicVolume(v: number): void {
    this._musicVolume = Math.max(0, Math.min(1, v));
    if (this._musicGain && this._ctx) {
      this._musicGain.gain.setTargetAtTime(this._musicVolume, this._ctx.currentTime, 0.03);
    }
  }

  setSFXVolume(v: number): void {
    this._sfxVolume = Math.max(0, Math.min(1, v));
    if (this._sfxGain && this._ctx) {
      this._sfxGain.gain.setTargetAtTime(this._sfxVolume, this._ctx.currentTime, 0.03);
    }
  }

  /** Starts engine, ambience, and racing music for the active map. */
  startRaceAudio(mapId: MapId): void {
    this.unlock();
    this.setAmbience(mapId);
    this._startMusicLoop();
    if (this._engineGain && this._ctx) {
      this._engineGain.gain.setTargetAtTime(0.08, this._ctx.currentTime, 0.1);
    }
  }

  /** Smoothly silences active race loops (e.g. pause or return to menu). */
  stopRaceAudio(): void {
    this._stopMusicLoop();
    this._stopAmbience();
    if (this._engineGain && this._ctx) {
      this._engineGain.gain.setTargetAtTime(0, this._ctx.currentTime, 0.08);
    }
    if (this._screechGain && this._ctx) {
      this._screechGain.gain.setTargetAtTime(0, this._ctx.currentTime, 0.05);
    }
  }

  pauseAudio(): void {
    if (this._engineGain && this._ctx) {
      this._engineGain.gain.setTargetAtTime(0, this._ctx.currentTime, 0.05);
    }
    if (this._screechGain && this._ctx) {
      this._screechGain.gain.setTargetAtTime(0, this._ctx.currentTime, 0.05);
    }
    this._stopMusicLoop();
  }

  resumeAudio(): void {
    this.unlock();
    if (this._activeMap) this._startMusicLoop();
  }

  /** Updates engine pitch, gear-shift click, and volume from player vehicle telemetry. */
  updateEngine(speedKmh: number, maxSpeedKmh: number, throttle: number, nitroActive: boolean): void {
    if (!this._ctx || !this._engineOsc1 || !this._engineOsc2 || !this._engineGain || !this._engineFilter) return;
    const now = this._ctx.currentTime;
    const ratio = Math.max(0, Math.min(1.25, Math.abs(speedKmh) / Math.max(1, maxSpeedKmh)));

    // 6-speed gearbox simulation
    const gear = Math.min(6, Math.max(1, Math.floor(ratio * 6) + 1));
    if (gear > this._lastGear && speedKmh > 15) {
      this.playGearShift();
    }
    this._lastGear = gear;

    const gearLocal = ((ratio * 6) % 1) * 0.55 + 0.45;
    const baseFreq = (48 + gearLocal * 135 + (nitroActive ? 35 : 0)) * (0.75 + ratio * 0.45);
    this._engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.04);
    this._engineOsc2.frequency.setTargetAtTime(baseFreq * 1.995, now, 0.04);
    this._engineFilter.frequency.setTargetAtTime(320 + ratio * 1600 + throttle * 600, now, 0.05);

    const targetGain = 0.05 + throttle * 0.14 + ratio * 0.06 + (nitroActive ? 0.06 : 0);
    this._engineGain.gain.setTargetAtTime(targetGain, now, 0.05);
  }

  /** Updates tire screech gain when drifting. */
  updateDriftScreech(driftIntensity: number): void {
    if (!this._ctx || !this._screechGain) return;
    const now = this._ctx.currentTime;
    const target = driftIntensity > 0.3 ? Math.min(0.18, (driftIntensity - 0.3) * 0.25) : 0;
    this._screechGain.gain.setTargetAtTime(target, now, 0.04);
  }

  playGearShift(): void {
    if (!this._ctx || !this._sfxGain) return;
    const now = this._ctx.currentTime;
    const osc = this._ctx.createOscillator();
    const g = this._ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.065);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(g);
    g.connect(this._sfxGain);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  playNitro(): void {
    if (!this._ctx || !this._sfxGain || !this._noiseBuffer) return;
    const now = this._ctx.currentTime;

    // Whoosh noise burst
    const src = this._ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    const filter = this._ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(400, now);
    filter.frequency.exponentialRampToValueAtTime(2400, now + 0.35);
    filter.Q.value = 1.6;
    const g = this._ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.32, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
    src.connect(filter);
    filter.connect(g);
    g.connect(this._sfxGain);
    src.start(now);
    src.stop(now + 0.95);

    // Rising synth tone
    const osc = this._ctx.createOscillator();
    const og = this._ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(680, now + 0.35);
    og.gain.setValueAtTime(0.12, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.connect(og);
    og.connect(this._sfxGain);
    osc.start(now);
    osc.stop(now + 0.48);
  }

  playCollision(intensity = 1): void {
    if (!this._ctx || !this._sfxGain || !this._noiseBuffer) return;
    const now = this._ctx.currentTime;
    const vol = Math.min(0.45, 0.14 + intensity * 0.04);

    // Low impact thud
    const osc = this._ctx.createOscillator();
    const og = this._ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(130, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.18);
    og.gain.setValueAtTime(vol, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(og);
    og.connect(this._sfxGain);
    osc.start(now);
    osc.stop(now + 0.24);

    // Metallic crunch burst
    const src = this._ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    const f = this._ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(1800, now);
    const ng = this._ctx.createGain();
    ng.gain.setValueAtTime(vol * 0.7, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    src.connect(f);
    f.connect(ng);
    ng.connect(this._sfxGain);
    src.start(now);
    src.stop(now + 0.22);
  }

  playCountdownBeep(go = false): void {
    if (!this._ctx || !this._sfxGain) return;
    const now = this._ctx.currentTime;
    const osc = this._ctx.createOscillator();
    const g = this._ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(go ? 880 : 440, now);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (go ? 0.55 : 0.22));
    osc.connect(g);
    g.connect(this._sfxGain);
    osc.start(now);
    osc.stop(now + (go ? 0.58 : 0.25));
  }

  playThunder(): void {
    if (!this._ctx || !this._ambienceGain || !this._noiseBuffer) return;
    const now = this._ctx.currentTime;
    const src = this._ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    const filter = this._ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(220, now);
    filter.frequency.exponentialRampToValueAtTime(55, now + 1.8);
    const g = this._ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.95, now + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.9);
    src.connect(filter);
    filter.connect(g);
    g.connect(this._ambienceGain);
    src.start(now);
    src.stop(now + 2.0);
  }

  setAmbience(mapId: MapId): void {
    this._stopAmbience();
    this._activeMap = mapId;
    if (!this._ctx || !this._ambienceGain || !this._noiseBuffer) return;

    const src = this._ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    src.loop = true;

    const filter = this._ctx.createBiquadFilter();
    if (mapId === 'rainstorm-highway') {
      filter.type = 'bandpass';
      filter.frequency.value = 1400;
      filter.Q.value = 0.4;
      this._ambienceGain.gain.value = 0.34;
      this._scheduleThunder();
    } else if (mapId === 'snow-mountain') {
      filter.type = 'bandpass';
      filter.frequency.value = 620;
      filter.Q.value = 1.4;
      this._ambienceGain.gain.value = 0.22;
    } else if (mapId === 'city-night') {
      filter.type = 'lowpass';
      filter.frequency.value = 280;
      this._ambienceGain.gain.value = 0.18;
    } else if (mapId === 'desert-circuit') {
      filter.type = 'bandpass';
      filter.frequency.value = 460;
      filter.Q.value = 0.9;
      this._ambienceGain.gain.value = 0.18;
    } else {
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      this._ambienceGain.gain.value = 0.12;
    }

    src.connect(filter);
    filter.connect(this._ambienceGain);
    src.start();
    this._ambienceSrc = src;
  }

  private _stopAmbience(): void {
    if (this._ambienceSrc) {
      try {
        this._ambienceSrc.stop();
      } catch {
        // ignore already stopped
      }
      this._ambienceSrc.disconnect();
      this._ambienceSrc = null;
    }
    if (this._thunderTimer !== null) {
      window.clearTimeout(this._thunderTimer);
      this._thunderTimer = null;
    }
  }

  private _scheduleThunder(): void {
    const delay = 7000 + Math.random() * 11000;
    this._thunderTimer = window.setTimeout(() => {
      if (this._activeMap === 'rainstorm-highway') {
        this.playThunder();
        this._scheduleThunder();
      }
    }, delay);
  }

  private _initEngineNodes(): void {
    if (!this._ctx || !this._sfxGain) return;
    this._engineOsc1 = this._ctx.createOscillator();
    this._engineOsc2 = this._ctx.createOscillator();
    this._engineFilter = this._ctx.createBiquadFilter();
    this._engineGain = this._ctx.createGain();

    this._engineOsc1.type = 'sawtooth';
    this._engineOsc2.type = 'triangle';
    this._engineOsc1.frequency.value = 60;
    this._engineOsc2.frequency.value = 120;

    this._engineFilter.type = 'lowpass';
    this._engineFilter.frequency.value = 450;
    this._engineFilter.Q.value = 2.0;

    this._engineGain.gain.value = 0;

    this._engineOsc1.connect(this._engineFilter);
    this._engineOsc2.connect(this._engineFilter);
    this._engineFilter.connect(this._engineGain);
    this._engineGain.connect(this._sfxGain);

    this._engineOsc1.start();
    this._engineOsc2.start();
  }

  private _initScreechNodes(): void {
    if (!this._ctx || !this._sfxGain || !this._noiseBuffer) return;
    const src = this._ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    src.loop = true;
    const filter = this._ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1950;
    filter.Q.value = 6.5;
    this._screechGain = this._ctx.createGain();
    this._screechGain.gain.value = 0;
    src.connect(filter);
    filter.connect(this._screechGain);
    this._screechGain.connect(this._sfxGain);
    src.start();
    this._screechSrc = src;
  }

  private _startMusicLoop(): void {
    if (this._musicPlaying || !this._ctx || !this._musicGain) return;
    this._musicPlaying = true;
    const bassNotes = [55, 55, 65.41, 73.42, 55, 55, 82.41, 73.42];
    const arpNotes = [220, 261.63, 329.63, 392, 329.63, 261.63, 293.66, 392];

    const tick = () => {
      if (!this._musicPlaying || !this._ctx || !this._musicGain) return;
      const now = this._ctx.currentTime;
      const step = this._musicStep++;

      // Bass pulse
      const bass = this._ctx.createOscillator();
      const bg = this._ctx.createGain();
      bass.type = 'sawtooth';
      bass.frequency.value = bassNotes[step % bassNotes.length];
      const bf = this._ctx.createBiquadFilter();
      bf.type = 'lowpass';
      bf.frequency.setValueAtTime(340, now);
      bf.frequency.exponentialRampToValueAtTime(110, now + 0.22);
      bg.gain.setValueAtTime(0.22, now);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      bass.connect(bf);
      bf.connect(bg);
      bg.connect(this._musicGain);
      bass.start(now);
      bass.stop(now + 0.25);

      // Driving arp synth
      const arp = this._ctx.createOscillator();
      const ag = this._ctx.createGain();
      arp.type = 'square';
      arp.frequency.value = arpNotes[step % arpNotes.length] * (step % 16 >= 8 ? 1.122 : 1.0);
      const af = this._ctx.createBiquadFilter();
      af.type = 'lowpass';
      af.frequency.value = 1100;
      ag.gain.setValueAtTime(0.055, now);
      ag.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      arp.connect(af);
      af.connect(ag);
      ag.connect(this._musicGain);
      arp.start(now);
      arp.stop(now + 0.18);

      // Kick drum on even beats
      if (step % 2 === 0) {
        const kick = this._ctx.createOscillator();
        const kg = this._ctx.createGain();
        kick.type = 'sine';
        kick.frequency.setValueAtTime(125, now);
        kick.frequency.exponentialRampToValueAtTime(42, now + 0.12);
        kg.gain.setValueAtTime(0.32, now);
        kg.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        kick.connect(kg);
        kg.connect(this._musicGain);
        kick.start(now);
        kick.stop(now + 0.16);
      }

      this._musicTimer = window.setTimeout(tick, 185);
    };

    tick();
  }

  private _stopMusicLoop(): void {
    this._musicPlaying = false;
    if (this._musicTimer !== null) {
      window.clearTimeout(this._musicTimer);
      this._musicTimer = null;
    }
  }

  private _createNoiseBuffer(seconds: number): AudioBuffer {
    const ctx = this._ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  dispose(): void {
    this.stopRaceAudio();
    try {
      this._engineOsc1?.stop();
      this._engineOsc2?.stop();
      this._screechSrc?.stop();
    } catch {
      // ignore
    }
    this._ctx?.close().catch(() => {});
    this._ctx = null;
  }
}
