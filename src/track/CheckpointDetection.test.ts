/**
 * Tests for per-frame checkpoint crossing detection (task 4.2).
 *
 * Validates: Requirements 4.1, 4.2
 *
 * Each test sets up a TrackManager with a simple linear track and one or more
 * checkpoints, then calls updateCheckpoints with crafted positions to exercise
 * the sign-change detection logic.
 *
 * Checkpoint layout used in most tests:
 *   - Checkpoint 0: plane z = 10, normal (0,0,1), centre (0,0,10), width 5
 *   - Checkpoint 1: plane z = 20, normal (0,0,1), centre (0,0,20), width 5
 *   Vehicle starts at z = 0 and travels in the +z direction.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import * as THREE from 'three';
import { TrackManager, type MapDefinition, type LapState } from './TrackManager';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Builds a straight-line track from z=0 to z=30, two checkpoints. */
function makeStraightMapDef(): MapDefinition {
  return {
    id: 'test-straight',
    trackSplinePoints: [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, 10),
      new THREE.Vector3(0, 0, 20),
      new THREE.Vector3(0, 0, 30),
    ],
    checkpoints: [
      {
        id: 0,
        position: new THREE.Vector3(0, 0, 10),
        normal: new THREE.Vector3(0, 0, 1),
        width: 5,
      },
      {
        id: 1,
        position: new THREE.Vector3(0, 0, 20),
        normal: new THREE.Vector3(0, 0, 1),
        width: 5,
      },
    ],
    waypointCount: 40,
  };
}

/** Returns a LapState at index 0 for the given vehicleId. */
function makeLapState(vehicleId: string, nextCheckpointIndex = 0): LapState {
  return {
    vehicleId,
    currentLap: 0,
    nextCheckpointIndex,
    trackDistanceCovered: 0,
    lapTimes: [],
    lapStartTime: 0,
  };
}

// ---------------------------------------------------------------------------
// Suite 1 — No previous position stored
// ---------------------------------------------------------------------------

describe('updateCheckpoints — no previous position stored', () => {
  let tm: TrackManager;
  let lapState: LapState;

  beforeEach(() => {
    tm = new TrackManager(makeStraightMapDef());
    lapState = makeLapState('v1');
  });

  it('does not advance nextCheckpointIndex on the first call', () => {
    // Even if the position is right on the checkpoint plane, the first call
    // should only seed the previous position and return without advancing.
    tm.updateCheckpoints('v1', new THREE.Vector3(0, 0, 10), lapState, 0);
    expect(lapState.nextCheckpointIndex).toBe(0);
  });

  it('stores the position so the second call can detect a crossing', () => {
    // First call seeds position at z=5 (before checkpoint 0 at z=10).
    tm.updateCheckpoints('v1', new THREE.Vector3(0, 0, 5), lapState, 0);
    // Second call: now at z=15 (past checkpoint 0).
    tm.updateCheckpoints('v1', new THREE.Vector3(0, 0, 15), lapState, 1 / 60);
    // Index should have advanced to 1.
    expect(lapState.nextCheckpointIndex).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Suite 2 — Crossing the correct (next sequential) checkpoint
// ---------------------------------------------------------------------------

describe('updateCheckpoints — crossing the correct next checkpoint', () => {
  let tm: TrackManager;
  let lapState: LapState;

  beforeEach(() => {
    tm = new TrackManager(makeStraightMapDef());
    lapState = makeLapState('v2');
  });

  it('advances nextCheckpointIndex when vehicle crosses checkpoint 0', () => {
    // Seed previous position before checkpoint 0 (z < 10).
    tm.setPreviousPosition('v2', new THREE.Vector3(0, 0, 5));

    // Current position is past checkpoint 0 (z > 10), still before cp1.
    tm.updateCheckpoints('v2', new THREE.Vector3(0, 0, 15), lapState, 0);

    expect(lapState.nextCheckpointIndex).toBe(1);
  });

  it('advances from index 1 to 2 when vehicle crosses checkpoint 1', () => {
    // Vehicle has already passed checkpoint 0.
    lapState.nextCheckpointIndex = 1;

    // Seed previous position before checkpoint 1 (z < 20).
    tm.setPreviousPosition('v2', new THREE.Vector3(0, 0, 15));

    // Current position is past checkpoint 1 (z > 20).
    tm.updateCheckpoints('v2', new THREE.Vector3(0, 0, 25), lapState, 0);

    expect(lapState.nextCheckpointIndex).toBe(2);
  });

  it('updates trackDistanceCovered after a valid crossing', () => {
    tm.setPreviousPosition('v2', new THREE.Vector3(0, 0, 5));
    tm.updateCheckpoints('v2', new THREE.Vector3(0, 0, 15), lapState, 0);

    // Should be a value in [0, 1).
    expect(lapState.trackDistanceCovered).toBeGreaterThanOrEqual(0);
    expect(lapState.trackDistanceCovered).toBeLessThan(1);
  });

  it('detects crossing when vehicle lands exactly on the plane', () => {
    // distCurrent === 0 triggers the "distCurrent === 0" branch.
    tm.setPreviousPosition('v2', new THREE.Vector3(0, 0, 5));
    tm.updateCheckpoints('v2', new THREE.Vector3(0, 0, 10), lapState, 0);
    expect(lapState.nextCheckpointIndex).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Suite 3 — Out-of-order crossing is ignored (skipping ahead)
// ---------------------------------------------------------------------------

describe('updateCheckpoints — out-of-order crossing ignored', () => {
  let tm: TrackManager;
  let lapState: LapState;

  beforeEach(() => {
    tm = new TrackManager(makeStraightMapDef());
    lapState = makeLapState('v3');
    // nextCheckpointIndex is 0 — checkpoint 0 must be crossed first.
  });

  it('does NOT advance nextCheckpointIndex when vehicle skips to checkpoint 1', () => {
    // Vehicle jumps from z=5 all the way past checkpoint 1 (z>20), skipping
    // checkpoint 0.  The target checkpoint is still 0, whose plane is at z=10.
    // Signed distances for cp0: prev=5-10=-5, current=25-10=15 → sign change
    // should detect this, and it WILL count because we are checking cp0 first.
    // This test verifies sequential enforcement: the ONLY checkpoint checked
    // is `nextCheckpointIndex`, so crossing cp1 when cp0 is still pending
    // is irrelevant — but crossing cp0 (even by jumping) still advances cp0.
    //
    // For a true "skip" test we seed a position already past cp0 and try to
    // cross cp1 while nextCheckpointIndex is still 0.
    tm.setPreviousPosition('v3', new THREE.Vector3(0, 0, 15)); // already past cp0 plane

    // Current position crosses cp1 (z=25, was 15).
    tm.updateCheckpoints('v3', new THREE.Vector3(0, 0, 25), lapState, 0);

    // nextCheckpointIndex should still be 0 because the previous and current
    // positions are both on the same side of cp0's plane (z=10).
    // prev: 15-10=+5, current: 25-10=+15 → both positive → no sign change.
    expect(lapState.nextCheckpointIndex).toBe(0);
  });

  it('vehicle must cross checkpoint 0 before checkpoint 1 is ever checked', () => {
    // Start from behind cp0, skip to beyond cp1 in one frame.
    // Use x=0 so lateral distance is 0 (well within width*2=10).
    tm.setPreviousPosition('v3', new THREE.Vector3(0, 0, 5));

    // Position jumps past both checkpoints (z=25), still at x=0 (gate centre).
    // Lateral distance from cp0 centre (0,0,10): only the x component matters
    // (perpendicular to normal (0,0,1)); that is 0, which is ≤ width*2=10.
    tm.updateCheckpoints('v3', new THREE.Vector3(0, 0, 25), lapState, 0);

    // Only cp0 is checked; sign change detected (prev: 5-10=-5, cur: 25-10=+15)
    // and lateral dist = 0 ≤ 10. Index advances to 1.
    // cp1 is NOT checked in the same call.
    expect(lapState.nextCheckpointIndex).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Suite 4 — Lateral miss: vehicle crosses plane but is too far from centre
// ---------------------------------------------------------------------------

describe('updateCheckpoints — lateral miss rejected', () => {
  let tm: TrackManager;
  let lapState: LapState;

  beforeEach(() => {
    tm = new TrackManager(makeStraightMapDef());
    lapState = makeLapState('v4');
  });

  it('does NOT advance index when vehicle crosses the plane far from gate centre', () => {
    // Checkpoint 0 is at (0,0,10) with width=5. Allowed lateral radius = 10.
    // Vehicle crosses the z=10 plane but is at x=50 — far outside the gate.
    tm.setPreviousPosition('v4', new THREE.Vector3(50, 0, 5));
    tm.updateCheckpoints('v4', new THREE.Vector3(50, 0, 15), lapState, 0);

    // The plane crossing is detected but the lateral distance (50 m) exceeds
    // width*2 (10 m), so the index must NOT advance.
    expect(lapState.nextCheckpointIndex).toBe(0);
  });

  it('advances index when vehicle crosses the plane inside the gate', () => {
    // Lateral offset is 3, within width*2=10.
    tm.setPreviousPosition('v4', new THREE.Vector3(3, 0, 5));
    tm.updateCheckpoints('v4', new THREE.Vector3(3, 0, 15), lapState, 0);

    expect(lapState.nextCheckpointIndex).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Suite 5 — All checkpoints already crossed (index >= checkpoints.length)
// ---------------------------------------------------------------------------

describe('updateCheckpoints — all checkpoints passed', () => {
  let tm: TrackManager;
  let lapState: LapState;

  beforeEach(() => {
    tm = new TrackManager(makeStraightMapDef());
    // 2 checkpoints; set index to 2 → all passed.
    lapState = makeLapState('v5', 2);
  });

  it('is a no-op when nextCheckpointIndex equals checkpoints.length', () => {
    tm.setPreviousPosition('v5', new THREE.Vector3(0, 0, 5));
    const prevIndex = lapState.nextCheckpointIndex;

    // Drive past both checkpoint planes.
    tm.updateCheckpoints('v5', new THREE.Vector3(0, 0, 25), lapState, 0);

    expect(lapState.nextCheckpointIndex).toBe(prevIndex);
  });

  it('trackDistanceCovered is unchanged when all checkpoints are crossed', () => {
    lapState.trackDistanceCovered = 0.75;
    tm.setPreviousPosition('v5', new THREE.Vector3(0, 0, 5));
    tm.updateCheckpoints('v5', new THREE.Vector3(0, 0, 25), lapState, 0);
    expect(lapState.trackDistanceCovered).toBe(0.75);
  });
});

// ---------------------------------------------------------------------------
// Suite 6 — Sequential multi-frame crossing
// ---------------------------------------------------------------------------

describe('updateCheckpoints — sequential multi-frame crossing', () => {
  it('advances through all checkpoints over multiple frames', () => {
    const tm = new TrackManager(makeStraightMapDef());
    const lapState = makeLapState('v6');

    // Frame 0: seed position before cp0.
    tm.updateCheckpoints('v6', new THREE.Vector3(0, 0, 5), lapState, 0);
    expect(lapState.nextCheckpointIndex).toBe(0); // first call → no advance

    // Frame 1: cross cp0.
    tm.updateCheckpoints('v6', new THREE.Vector3(0, 0, 15), lapState, 1 / 60);
    expect(lapState.nextCheckpointIndex).toBe(1);

    // Frame 2: approach cp1 without crossing it yet.
    tm.updateCheckpoints('v6', new THREE.Vector3(0, 0, 18), lapState, 2 / 60);
    expect(lapState.nextCheckpointIndex).toBe(1);

    // Frame 3: cross cp1.
    tm.updateCheckpoints('v6', new THREE.Vector3(0, 0, 22), lapState, 3 / 60);
    expect(lapState.nextCheckpointIndex).toBe(2);

    // Frame 4: further movement — no more checkpoints to cross.
    tm.updateCheckpoints('v6', new THREE.Vector3(0, 0, 28), lapState, 4 / 60);
    expect(lapState.nextCheckpointIndex).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Suite 7 — setPreviousPosition
// ---------------------------------------------------------------------------

describe('setPreviousPosition', () => {
  it('stores a copy, not a reference', () => {
    const tm = new TrackManager(makeStraightMapDef());
    const pos = new THREE.Vector3(0, 0, 5);
    tm.setPreviousPosition('v7', pos);

    // Mutate the original vector.
    pos.z = 999;

    // Create lapState at cp0 and cross it.
    const lapState = makeLapState('v7');
    // Current position is z=15 — crossing cp0 from stored z=5.
    tm.updateCheckpoints('v7', new THREE.Vector3(0, 0, 15), lapState, 0);

    // If a copy was stored (z=5), sign change is detected → index advances.
    // If a reference was stored (z=999), both would be on the same side → no advance.
    expect(lapState.nextCheckpointIndex).toBe(1);
  });
});
