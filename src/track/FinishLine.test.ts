/**
 * Unit tests for TrackManager.updateFinishLine.
 *
 * Requirements: 4.1, 4.2, 4.6
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as THREE from 'three';
import {
  TrackManager,
  type MapDefinition,
  type CheckpointDef,
  type LapState,
} from './TrackManager';
import { GameManager, GAME_EVENTS } from '../core/GameManager';

// ---------------------------------------------------------------------------
// Track setup helpers
// ---------------------------------------------------------------------------

/**
 * Build a minimal map with `checkpointCount` checkpoints.
 *
 * Layout (top view):
 *   - Track is a simple square: (0,0,0) → (10,0,0) → (10,0,10) → (0,0,10)
 *   - Checkpoints are spread around the square.
 *   - Finish line = last checkpoint, placed at (0, 0, 5) facing +X.
 *
 * The finish-line plane normal is +X (1,0,0) with the plane at x = 0.
 * A vehicle approaching from x > 0 heading toward x < 0 will cross it.
 */
function makeMapDef(checkpointCount: number): MapDefinition {
  const checkpoints: CheckpointDef[] = [];
  for (let i = 0; i < checkpointCount; i++) {
    if (i < checkpointCount - 1) {
      // Interior checkpoints placed along the top edge.
      checkpoints.push({
        id: i,
        position: new THREE.Vector3(5, 0, i + 1),
        normal: new THREE.Vector3(0, 0, 1),
        width: 10,
      });
    } else {
      // Last checkpoint IS the finish line: x = 0, normal = +X, width = 5.
      checkpoints.push({
        id: i,
        position: new THREE.Vector3(0, 0, 5),
        normal: new THREE.Vector3(1, 0, 0),
        width: 5,
      });
    }
  }

  return {
    id: 'test',
    trackSplinePoints: [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(10, 0, 0),
      new THREE.Vector3(10, 0, 10),
      new THREE.Vector3(0, 0, 10),
    ],
    checkpoints,
    waypointCount: 20,
  };
}

/**
 * Build a LapState that has already passed all checkpoints (nextCheckpointIndex
 * equals the total number of checkpoints).
 */
function makeAllPassedLapState(tm: TrackManager, vehicleId = 'car'): LapState {
  const ls = tm.initLapState(vehicleId);
  ls.nextCheckpointIndex = tm.checkpoints.length; // all checkpoints passed
  return ls;
}

/**
 * Simulate crossing the finish line by giving the vehicle a previous position
 * on one side of the plane and a current position on the other side.
 *
 * The finish-line plane in our fixture is at x = 0, normal = +X.
 * - prevPos at x = +1  → positive signed distance
 * - currentPos at x = -1 → negative signed distance
 * Both points are within width * 2 = 10 of worldPosition (0, 0, 5).
 */
function crossFinishLine(
  tm: TrackManager,
  ls: LapState,
  elapsedTime: number,
  vehicleId = 'car',
): boolean {
  const prevPos    = new THREE.Vector3(1, 0, 5);   // +X side of finish plane
  const currentPos = new THREE.Vector3(-1, 0, 5);  // −X side

  tm.setPreviousPosition(vehicleId, prevPos);
  return tm.updateFinishLine(vehicleId, currentPos, ls, elapsedTime);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('updateFinishLine — guard: not all checkpoints passed', () => {
  let tm: TrackManager;

  beforeEach(() => {
    GameManager._resetInstance();
    tm = new TrackManager(makeMapDef(3)); // 3 checkpoints, finish is index 2
  });

  afterEach(() => {
    GameManager._resetInstance();
  });

  it('returns false when nextCheckpointIndex is 0 (no checkpoints passed)', () => {
    const ls = tm.initLapState('car'); // nextCheckpointIndex = 0
    // Position the vehicle on the negative side — but guard should prevent counting.
    tm.setPreviousPosition('car', new THREE.Vector3(1, 0, 5));
    const result = tm.updateFinishLine('car', new THREE.Vector3(-1, 0, 5), ls, 10);
    expect(result).toBe(false);
  });

  it('does not increment currentLap when checkpoints are incomplete', () => {
    const ls = tm.initLapState('car');
    ls.nextCheckpointIndex = 1; // only 1 of 3 checkpoints passed
    tm.setPreviousPosition('car', new THREE.Vector3(1, 0, 5));
    tm.updateFinishLine('car', new THREE.Vector3(-1, 0, 5), ls, 10);
    expect(ls.currentLap).toBe(0);
  });

  it('does not record a lap time when checkpoints are incomplete', () => {
    const ls = tm.initLapState('car');
    ls.nextCheckpointIndex = 2; // one short — finish is index 3 (checkpoints.length = 3)
    tm.setPreviousPosition('car', new THREE.Vector3(1, 0, 5));
    tm.updateFinishLine('car', new THREE.Vector3(-1, 0, 5), ls, 10);
    expect(ls.lapTimes).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------

describe('updateFinishLine — valid lap completion', () => {
  let tm: TrackManager;

  beforeEach(() => {
    GameManager._resetInstance();
    tm = new TrackManager(makeMapDef(3));
  });

  afterEach(() => {
    GameManager._resetInstance();
  });

  it('returns true when all checkpoints are passed and finish line is crossed', () => {
    const ls = makeAllPassedLapState(tm);
    const result = crossFinishLine(tm, ls, 42);
    expect(result).toBe(true);
  });

  it('increments currentLap by 1 on a valid crossing', () => {
    const ls = makeAllPassedLapState(tm);
    crossFinishLine(tm, ls, 42);
    expect(ls.currentLap).toBe(1);
  });

  it('resets nextCheckpointIndex to 0 after a lap is counted', () => {
    const ls = makeAllPassedLapState(tm);
    crossFinishLine(tm, ls, 42);
    expect(ls.nextCheckpointIndex).toBe(0);
  });

  it('records exactly one lap time per crossing', () => {
    const ls = makeAllPassedLapState(tm);
    crossFinishLine(tm, ls, 42);
    expect(ls.lapTimes).toHaveLength(1);
  });

  it('records the correct lap time (elapsedTime - lapStartTime)', () => {
    const ls = makeAllPassedLapState(tm);
    ls.lapStartTime = 10;
    crossFinishLine(tm, ls, 42);
    expect(ls.lapTimes[0]).toBe(32); // 42 - 10
  });

  it('updates lapStartTime to elapsedTime after the lap', () => {
    const ls = makeAllPassedLapState(tm);
    crossFinishLine(tm, ls, 42);
    expect(ls.lapStartTime).toBe(42);
  });
});

// ---------------------------------------------------------------------------

describe('updateFinishLine — multiple lap completions', () => {
  let tm: TrackManager;

  beforeEach(() => {
    GameManager._resetInstance();
    tm = new TrackManager(makeMapDef(2)); // 2 checkpoints; finish is index 1
  });

  afterEach(() => {
    GameManager._resetInstance();
  });

  /**
   * Helper to advance through a full lap cycle:
   *   1. Cross all interior checkpoints (index 0).
   *   2. Cross the finish line.
   */
  function completeLap(ls: LapState, elapsedTime: number): void {
    // Pass interior checkpoint (index 0).
    // Checkpoint 0 is at z = 1, normal = +Z (0,0,1). Cross it along Z.
    const cpPrev    = new THREE.Vector3(5, 0, 0);   // z < 1 → negative side
    const cpCurrent = new THREE.Vector3(5, 0, 2);   // z > 1 → positive side
    tm.setPreviousPosition(ls.vehicleId, cpPrev);
    tm.updateCheckpoints(ls.vehicleId, cpCurrent, ls, elapsedTime);

    // Pass checkpoint 1 (the finish-line checkpoint) so nextCheckpointIndex === checkpoints.length.
    tm.setPreviousPosition(ls.vehicleId, new THREE.Vector3(1, 0, 5));
    tm.updateCheckpoints(ls.vehicleId, new THREE.Vector3(-1, 0, 5), ls, elapsedTime);

    // Now cross the finish line (nextCheckpointIndex equals checkpoints.length).
    crossFinishLine(tm, ls, elapsedTime);
  }

  it('lapTimes grows by one entry per completed lap', () => {
    const ls = tm.initLapState('car');

    completeLap(ls, 30);
    expect(ls.lapTimes).toHaveLength(1);

    completeLap(ls, 65);
    expect(ls.lapTimes).toHaveLength(2);

    completeLap(ls, 100);
    expect(ls.lapTimes).toHaveLength(3);
  });

  it('currentLap increments by 1 per crossing', () => {
    const ls = tm.initLapState('car');

    completeLap(ls, 30);
    expect(ls.currentLap).toBe(1);

    completeLap(ls, 65);
    expect(ls.currentLap).toBe(2);
  });

  it('each lap time is correct relative to the previous lapStartTime', () => {
    const ls = tm.initLapState('car');

    completeLap(ls, 30);  // lap 1: 30 - 0 = 30
    completeLap(ls, 65);  // lap 2: 65 - 30 = 35

    expect(ls.lapTimes[0]).toBe(30);
    expect(ls.lapTimes[1]).toBe(35);
  });
});

// ---------------------------------------------------------------------------

describe('updateFinishLine — no crossing when vehicle stays on same side', () => {
  let tm: TrackManager;

  beforeEach(() => {
    GameManager._resetInstance();
    tm = new TrackManager(makeMapDef(1)); // single checkpoint = finish line
  });

  afterEach(() => {
    GameManager._resetInstance();
  });

  it('returns false when vehicle does not cross the finish plane', () => {
    const ls = makeAllPassedLapState(tm);
    // Both positions on the +X side (positive signed distance).
    tm.setPreviousPosition('car', new THREE.Vector3(1, 0, 5));
    const result = tm.updateFinishLine('car', new THREE.Vector3(2, 0, 5), ls, 10);
    expect(result).toBe(false);
  });

  it('does not count a lap when the vehicle is too far laterally from the gate', () => {
    const ls = makeAllPassedLapState(tm);
    // The finish-line worldPosition is (0, 0, 5) with width = 5.
    // width * 2 = 10. Place the vehicle at z = 50 — far outside the gate.
    tm.setPreviousPosition('car', new THREE.Vector3(1, 0, 50));
    const result = tm.updateFinishLine('car', new THREE.Vector3(-1, 0, 50), ls, 10);
    expect(result).toBe(false);
    expect(ls.lapTimes).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------

describe('updateFinishLine — LAP_COMPLETE event', () => {
  let tm: TrackManager;
  let emittedPayloads: unknown[];

  beforeEach(() => {
    GameManager._resetInstance();
    tm = new TrackManager(makeMapDef(2));
    emittedPayloads = [];
    GameManager.getInstance().on(GAME_EVENTS.LAP_COMPLETE, (p) => {
      emittedPayloads.push(p);
    });
  });

  afterEach(() => {
    GameManager._resetInstance();
  });

  it('emits LAP_COMPLETE when a lap is completed', () => {
    const ls = makeAllPassedLapState(tm);
    crossFinishLine(tm, ls, 50);
    expect(emittedPayloads).toHaveLength(1);
  });

  it('LAP_COMPLETE payload contains vehicleId, lap, and lapTime', () => {
    const ls = makeAllPassedLapState(tm, 'racer');
    ls.lapStartTime = 10;
    crossFinishLine(tm, ls, 50, 'racer');
    const payload = emittedPayloads[0] as { vehicleId: string; lap: number; lapTime: number };
    expect(payload.vehicleId).toBe('racer');
    expect(payload.lap).toBe(1);
    expect(payload.lapTime).toBe(40); // 50 - 10
  });

  it('does not emit LAP_COMPLETE when checkpoints are incomplete', () => {
    const ls = tm.initLapState('car'); // nextCheckpointIndex = 0
    tm.setPreviousPosition('car', new THREE.Vector3(1, 0, 5));
    tm.updateFinishLine('car', new THREE.Vector3(-1, 0, 5), ls, 50);
    expect(emittedPayloads).toHaveLength(0);
  });
});
