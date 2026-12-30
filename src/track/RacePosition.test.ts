/**
 * Unit tests for getRacePosition and getAllRacePositions in TrackManager.
 *
 * Requirements: 4.4
 */

import { describe, it, expect } from 'vitest';
import { TrackManager, LapState } from './TrackManager';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeState(
  vehicleId: string,
  currentLap: number,
  nextCheckpointIndex: number,
  trackDistanceCovered: number,
): LapState {
  return {
    vehicleId,
    currentLap,
    nextCheckpointIndex,
    trackDistanceCovered,
    lapTimes: [],
    lapStartTime: 0,
  };
}

function buildMap(states: LapState[]): Map<string, LapState> {
  const m = new Map<string, LapState>();
  for (const s of states) {
    m.set(s.vehicleId, s);
  }
  return m;
}

// ---------------------------------------------------------------------------
// Fixture — 3-vehicle field with clearly different lap counts
// ---------------------------------------------------------------------------

describe('getRacePosition — distinct laps', () => {
  const manager = new TrackManager();

  const states = [
    makeState('v-c', 1, 3, 500),   // 3rd — fewest laps
    makeState('v-a', 3, 2, 800),   // 1st — most laps
    makeState('v-b', 2, 5, 200),   // 2nd — middle
  ];
  const lapStates = buildMap(states);

  it('assigns 1st to the vehicle with the most laps', () => {
    expect(manager.getRacePosition('v-a', lapStates)).toBe(1);
  });

  it('assigns 2nd to the vehicle with the second-most laps', () => {
    expect(manager.getRacePosition('v-b', lapStates)).toBe(2);
  });

  it('assigns 3rd to the vehicle with the fewest laps', () => {
    expect(manager.getRacePosition('v-c', lapStates)).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// Fixture — equal laps, different checkpoint indices
// ---------------------------------------------------------------------------

describe('getRacePosition — equal laps, different checkpoints', () => {
  const manager = new TrackManager();

  const states = [
    makeState('v-x', 2, 4, 300),   // 1st — most checkpoints
    makeState('v-y', 2, 2, 600),   // 2nd
    makeState('v-z', 2, 1, 900),   // 3rd — fewest checkpoints
  ];
  const lapStates = buildMap(states);

  it('assigns 1st to the vehicle that has passed more checkpoints', () => {
    expect(manager.getRacePosition('v-x', lapStates)).toBe(1);
  });

  it('assigns 2nd correctly when laps are equal', () => {
    expect(manager.getRacePosition('v-y', lapStates)).toBe(2);
  });

  it('assigns 3rd correctly when laps are equal', () => {
    expect(manager.getRacePosition('v-z', lapStates)).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// Fixture — equal laps and checkpoints, different trackDistanceCovered
// ---------------------------------------------------------------------------

describe('getRacePosition — equal laps and checkpoints, different distance', () => {
  const manager = new TrackManager();

  const states = [
    makeState('v-1', 1, 3, 1200),  // 1st — furthest along
    makeState('v-2', 1, 3,  800),  // 2nd
    makeState('v-3', 1, 3,  400),  // 3rd — least distance
  ];
  const lapStates = buildMap(states);

  it('assigns 1st to the vehicle with the most spline distance', () => {
    expect(manager.getRacePosition('v-1', lapStates)).toBe(1);
  });

  it('assigns 2nd for middle distance', () => {
    expect(manager.getRacePosition('v-2', lapStates)).toBe(2);
  });

  it('assigns 3rd for least distance', () => {
    expect(manager.getRacePosition('v-3', lapStates)).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// Fallback — unknown vehicleId
// ---------------------------------------------------------------------------

describe('getRacePosition — unknown vehicleId fallback', () => {
  const manager = new TrackManager();

  const states = [
    makeState('v-a', 2, 3, 500),
    makeState('v-b', 1, 7, 900),
  ];
  const lapStates = buildMap(states);

  it('returns size + 1 when vehicleId is not in lapStates', () => {
    expect(manager.getRacePosition('ghost', lapStates)).toBe(lapStates.size + 1);
  });
});

// ---------------------------------------------------------------------------
// Strict total order — 11-vehicle field
// ---------------------------------------------------------------------------

describe('getAllRacePositions — strict total order in 11-vehicle field', () => {
  const manager = new TrackManager();

  // Build 11 vehicles with deliberately varied states covering all comparator
  // levels: some share laps, some share laps+checkpoints, some share all
  // numeric fields (must differ only by vehicleId).
  const states: LapState[] = [
    makeState('vehicle-01', 3, 5, 1500),
    makeState('vehicle-02', 3, 5,  900),
    makeState('vehicle-03', 3, 4, 1200),
    makeState('vehicle-04', 2, 8,  600),
    makeState('vehicle-05', 2, 8,  600),  // same numerics as vehicle-04 → tie-break by id
    makeState('vehicle-06', 2, 6, 1100),
    makeState('vehicle-07', 2, 6, 1100),  // same as vehicle-06 → tie-break by id
    makeState('vehicle-08', 1, 9,  300),
    makeState('vehicle-09', 1, 7,  800),
    makeState('vehicle-10', 1, 7,  800),  // same as vehicle-09 → tie-break by id
    makeState('vehicle-11', 0, 0,    0),
  ];
  const lapStates = buildMap(states);
  const positions = manager.getAllRacePositions(lapStates);

  it('assigns a position to every vehicle', () => {
    expect(positions.size).toBe(11);
  });

  it('no two vehicles share the same position', () => {
    const posValues = Array.from(positions.values());
    const unique = new Set(posValues);
    expect(unique.size).toBe(11);
  });

  it('positions span 1 through 11 with no gaps', () => {
    const posValues = Array.from(positions.values()).sort((a, b) => a - b);
    expect(posValues).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });

  it('vehicle with 3 laps is ahead of vehicles with 2 laps', () => {
    const pos01 = positions.get('vehicle-01')!;
    const pos04 = positions.get('vehicle-04')!;
    expect(pos01).toBeLessThan(pos04);
  });

  it('vehicle with 0 laps is last', () => {
    expect(positions.get('vehicle-11')).toBe(11);
  });
});

// ---------------------------------------------------------------------------
// vehicleId tie-breaker — deterministic order
// ---------------------------------------------------------------------------

describe('vehicleId tie-breaker produces deterministic order', () => {
  const manager = new TrackManager();

  // All three vehicles are numerically identical — only vehicleId differs.
  const states: LapState[] = [
    makeState('charlie', 2, 4, 1000),
    makeState('alpha',   2, 4, 1000),
    makeState('bravo',   2, 4, 1000),
  ];
  const lapStates = buildMap(states);

  it('orders vehicles alphabetically by vehicleId when all other fields are equal', () => {
    expect(manager.getRacePosition('alpha',   lapStates)).toBe(1);
    expect(manager.getRacePosition('bravo',   lapStates)).toBe(2);
    expect(manager.getRacePosition('charlie', lapStates)).toBe(3);
  });

  it('getAllRacePositions produces the same deterministic order', () => {
    const positions = manager.getAllRacePositions(lapStates);
    expect(positions.get('alpha')).toBe(1);
    expect(positions.get('bravo')).toBe(2);
    expect(positions.get('charlie')).toBe(3);
  });

  it('running getAllRacePositions twice returns the same result', () => {
    const first  = manager.getAllRacePositions(lapStates);
    const second = manager.getAllRacePositions(lapStates);
    for (const [id, pos] of first) {
      expect(second.get(id)).toBe(pos);
    }
  });
});

// ---------------------------------------------------------------------------
// getAllRacePositions consistency with getRacePosition
// ---------------------------------------------------------------------------

describe('getAllRacePositions is consistent with getRacePosition', () => {
  const manager = new TrackManager();

  const states: LapState[] = [
    makeState('p',  2, 3, 700),
    makeState('q',  2, 3, 500),
    makeState('r',  1, 8, 900),
  ];
  const lapStates = buildMap(states);

  it('each individual getRacePosition matches the batch result', () => {
    const batch = manager.getAllRacePositions(lapStates);
    for (const id of ['p', 'q', 'r']) {
      expect(manager.getRacePosition(id, lapStates)).toBe(batch.get(id));
    }
  });
});
