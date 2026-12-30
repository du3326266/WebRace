/**
 * Property-based tests for TrackManager (fast-check, ≥100 iterations).
 *
 * Covers:
 *   - Property 2: Checkpoint ordering invariant (Req 4.1, 4.2)
 *   - Property 3: Race position strict total order (Req 4.4)
 */

import { describe, it, expect, beforeEach } from 'vitest';
import * as fc from 'fast-check';
import * as THREE from 'three';
import { TrackManager, type CheckpointDef, type LapState } from './TrackManager';
import { GameManager } from '../core/GameManager';

function makeTrack(cpCount: number): TrackManager {
  const checkpoints: CheckpointDef[] = [];
  for (let i = 0; i < cpCount; i++) {
    checkpoints.push({
      id: i,
      position: new THREE.Vector3(i * 20, 0, 0),
      normal: new THREE.Vector3(1, 0, 0),
      width: 10,
    });
  }
  return new TrackManager({
    id: 'prop-track',
    trackSplinePoints: [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(cpCount * 20, 0, 0),
      new THREE.Vector3(cpCount * 20, 0, 40),
      new THREE.Vector3(0, 0, 40),
    ],
    checkpoints,
    finishLine: {
      id: cpCount,
      position: new THREE.Vector3(cpCount * 20, 0, 0),
      normal: new THREE.Vector3(1, 0, 0),
      width: 10,
    },
    waypointCount: 40,
  });
}

describe('TrackManager property-based tests (fast-check)', () => {
  beforeEach(() => {
    GameManager._resetInstance();
  });

  it('Property 2: lap counts if and only if checkpoints 0..N-1 are crossed strictly in order', () => {
    const N = 4;
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: N - 1 }), { minLength: 0, maxLength: 14 }),
        (visits) => {
          const tm = makeTrack(N);
          const ls = tm.initLapState('car');

          for (let step = 0; step < visits.length; step++) {
            const idx = visits[step];
            const cp = tm.checkpoints[idx];
            tm.setPreviousPosition('car', cp.worldPosition.clone().add(new THREE.Vector3(-1, 0, 0)));
            tm.updateCheckpoints('car', cp.worldPosition.clone().add(new THREE.Vector3(1, 0, 0)), ls, step);
          }

          // Expected: nextCheckpointIndex equals the longest prefix of [0,1,...,N-1]
          // appearing as a subsequence of `visits`.
          let expectedNext = 0;
          for (const idx of visits) {
            if (idx === expectedNext && expectedNext < N) {
              expectedNext++;
            }
          }
          expect(ls.nextCheckpointIndex).toBe(expectedNext);

          // Attempt finish-line crossing.
          const fl = tm.finishLine;
          tm.setPreviousPosition('car', fl.worldPosition.clone().add(new THREE.Vector3(-1, 0, 0)));
          const completed = tm.updateFinishLine(
            'car',
            fl.worldPosition.clone().add(new THREE.Vector3(1, 0, 0)),
            ls,
            visits.length + 1,
          );
          expect(completed).toBe(expectedNext === N);
          expect(ls.currentLap).toBe(expectedNext === N ? 1 : 0);
        },
      ),
      { numRuns: 150 },
    );
  });

  it('Property 3: race positions always form a strict total order (unique 1..K permutation)', () => {
    const tm = new TrackManager();
    const stateArb = fc.record({
      currentLap: fc.integer({ min: 0, max: 5 }),
      nextCheckpointIndex: fc.integer({ min: 0, max: 10 }),
      trackDistanceCovered: fc.double({ min: 0, max: 1, noNaN: true }),
    });

    fc.assert(
      fc.property(
        fc.array(stateArb, { minLength: 1, maxLength: 11 }),
        (arr) => {
          const map = new Map<string, LapState>();
          arr.forEach((item, idx) => {
            const id = `v-${idx}`;
            map.set(id, {
              vehicleId: id,
              currentLap: item.currentLap,
              nextCheckpointIndex: item.nextCheckpointIndex,
              trackDistanceCovered: item.trackDistanceCovered,
              lapTimes: [],
              lapStartTime: 0,
            });
          });

          const positions = tm.getAllRacePositions(map);
          const posValues = Array.from(positions.values()).sort((a, b) => a - b);
          const expected = Array.from({ length: arr.length }, (_, i) => i + 1);
          expect(posValues).toEqual(expected);

          // Verify pairwise ordering consistency with getRacePosition
          for (const [idA, rankA] of positions.entries()) {
            expect(tm.getRacePosition(idA, map)).toBe(rankA);
            for (const [idB, rankB] of positions.entries()) {
              if (idA === idB) continue;
              expect(rankA).not.toBe(rankB);
              const a = map.get(idA)!;
              const b = map.get(idB)!;
              if (rankA < rankB) {
                if (a.currentLap !== b.currentLap) {
                  expect(a.currentLap).toBeGreaterThan(b.currentLap);
                } else if (a.nextCheckpointIndex !== b.nextCheckpointIndex) {
                  expect(a.nextCheckpointIndex).toBeGreaterThan(b.nextCheckpointIndex);
                } else if (a.trackDistanceCovered !== b.trackDistanceCovered) {
                  expect(a.trackDistanceCovered).toBeGreaterThan(b.trackDistanceCovered);
                }
              }
            }
          }
        },
      ),
      { numRuns: 150 },
    );
  });
});
