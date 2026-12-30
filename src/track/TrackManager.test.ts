/**
 * Unit tests for TrackManager.
 * Requirements: 4.1
 */

import { describe, it, expect, beforeEach } from 'vitest';
import * as THREE from 'three';
import {
  TrackManager,
  type MapDefinition,
  type CheckpointDef,
} from './TrackManager';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Build a simple square track (4 control points). */
function makeSquareMapDef(waypointCount = 20): MapDefinition {
  return {
    id: 'test-track',
    trackSplinePoints: [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(10, 0, 0),
      new THREE.Vector3(10, 0, 10),
      new THREE.Vector3(0, 0, 10),
    ],
    checkpoints: makeCheckpoints(),
    waypointCount,
  };
}

/** Four checkpoints placed around the square. */
function makeCheckpoints(): CheckpointDef[] {
  return [
    {
      id: 0,
      position: new THREE.Vector3(5, 0, 0),
      normal: new THREE.Vector3(0, 0, 1),
      width: 5,
    },
    {
      id: 1,
      position: new THREE.Vector3(10, 0, 5),
      normal: new THREE.Vector3(-1, 0, 0),
      width: 5,
    },
    {
      id: 2,
      position: new THREE.Vector3(5, 0, 10),
      normal: new THREE.Vector3(0, 0, -1),
      width: 5,
    },
    {
      id: 3,
      position: new THREE.Vector3(0, 0, 5),
      normal: new THREE.Vector3(1, 0, 0),
      width: 5,
    },
  ];
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('TrackManager', () => {
  let tm: TrackManager;

  beforeEach(() => {
    tm = new TrackManager(makeSquareMapDef(20));
  });

  // ---- Construction -------------------------------------------------------

  it('constructs without throwing', () => {
    expect(() => new TrackManager(makeSquareMapDef())).not.toThrow();
  });

  // ---- getWaypointSpline() ------------------------------------------------

  it('getWaypointSpline returns a CatmullRomCurve3', () => {
    const spline = tm.getWaypointSpline();
    expect(spline).toBeInstanceOf(THREE.CatmullRomCurve3);
  });

  it('the spline is closed', () => {
    const spline = tm.getWaypointSpline();
    expect(spline.closed).toBe(true);
  });

  it('getWaypointSpline returns the same instance on repeated calls', () => {
    expect(tm.getWaypointSpline()).toBe(tm.getWaypointSpline());
  });

  // ---- getWaypoints() -----------------------------------------------------

  it('getWaypoints returns the requested number of waypoints', () => {
    const tm20 = new TrackManager(makeSquareMapDef(20));
    expect(tm20.getWaypoints()).toHaveLength(20);

    const tm50 = new TrackManager(makeSquareMapDef(50));
    expect(tm50.getWaypoints()).toHaveLength(50);
  });

  it('each waypoint has the correct sequential index', () => {
    const waypoints = tm.getWaypoints();
    waypoints.forEach((wp, i) => {
      expect(wp.index).toBe(i);
    });
  });

  it('each waypoint has a non-zero tangent (closed spline always has tangent)', () => {
    const waypoints = tm.getWaypoints();
    for (const wp of waypoints) {
      const length = wp.tangent.length();
      expect(length).toBeGreaterThan(0);
    }
  });

  it('waypoint positions span the full curve (first ≠ last in parameter space)', () => {
    const waypoints = tm.getWaypoints();
    const first = waypoints[0].position;
    const last = waypoints[waypoints.length - 1].position;
    // On a closed curve with ≥2 waypoints the last t < 1, so position differs.
    expect(first.distanceTo(last)).toBeGreaterThan(0);
  });

  it('waypoints do not include t=1 (endpoint equals t=0 on closed curve)', () => {
    // The first waypoint samples t=0; if any waypoint were at t=1 it would
    // coincide with it. We check that all pairwise distances are > 0 when
    // waypointCount is small and the track has distinct points.
    const waypoints = tm.getWaypoints();
    for (let i = 1; i < waypoints.length; i++) {
      const d = waypoints[i].position.distanceTo(waypoints[0].position);
      expect(d).toBeGreaterThan(0);
    }
  });

  // ---- getNearestWaypoint() -----------------------------------------------

  it('getNearestWaypoint returns a Waypoint', () => {
    const result = tm.getNearestWaypoint(new THREE.Vector3(5, 0, 5));
    expect(result).toHaveProperty('index');
    expect(result).toHaveProperty('position');
    expect(result).toHaveProperty('tangent');
  });

  it('getNearestWaypoint with a position on a waypoint returns that waypoint', () => {
    const waypoints = tm.getWaypoints();
    const target = waypoints[3];
    const result = tm.getNearestWaypoint(target.position.clone());
    expect(result.index).toBe(target.index);
  });

  it('getNearestWaypoint result is from the waypoints array', () => {
    const waypoints = tm.getWaypoints();
    const result = tm.getNearestWaypoint(new THREE.Vector3(2, 0, 2));
    expect(waypoints.some((wp) => wp.index === result.index)).toBe(true);
  });

  it('getNearestWaypoint finds closer of two candidates', () => {
    const waypoints = tm.getWaypoints();
    // Query a position very close to waypoint[0]
    const near0 = waypoints[0].position.clone().addScalar(0.01);
    const r = tm.getNearestWaypoint(near0);
    expect(r.index).toBe(0);
  });

  // ---- getSplineParameter() -----------------------------------------------

  it('getSplineParameter returns a value in [0, 1)', () => {
    const t = tm.getSplineParameter(new THREE.Vector3(5, 0, 0));
    expect(t).toBeGreaterThanOrEqual(0);
    expect(t).toBeLessThan(1);
  });

  it('getSplineParameter for position near t=0 returns small t', () => {
    const spline = tm.getWaypointSpline();
    const pointAtZero = spline.getPoint(0);
    const t = tm.getSplineParameter(pointAtZero);
    // Should be close to 0 (or close to 1 for a closed curve, so handle both)
    const delta = Math.min(t, 1 - t);
    expect(delta).toBeLessThan(0.05);
  });

  it('getSplineParameter for a point near t=0.5 returns approximately 0.5', () => {
    const spline = tm.getWaypointSpline();
    const midPoint = spline.getPoint(0.5);
    const t = tm.getSplineParameter(midPoint);
    expect(t).toBeGreaterThan(0.4);
    expect(t).toBeLessThan(0.6);
  });

  // ---- initLapState() -----------------------------------------------------

  it('initLapState returns a LapState with correct defaults', () => {
    const ls = tm.initLapState('player');
    expect(ls.vehicleId).toBe('player');
    expect(ls.currentLap).toBe(0);
    expect(ls.nextCheckpointIndex).toBe(0);
    expect(ls.trackDistanceCovered).toBe(0);
    expect(ls.lapTimes).toEqual([]);
    expect(ls.lapStartTime).toBe(0);
  });

  it('initLapState returns independent objects for different vehicleIds', () => {
    const a = tm.initLapState('a');
    const b = tm.initLapState('b');
    a.currentLap = 5;
    expect(b.currentLap).toBe(0);
  });

  // ---- checkpoints getter -------------------------------------------------

  it('checkpoints returns the correct count', () => {
    expect(tm.checkpoints).toHaveLength(4);
  });

  it('each Checkpoint has an id, plane, and worldPosition', () => {
    for (const cp of tm.checkpoints) {
      expect(cp).toHaveProperty('id');
      expect(cp.plane).toBeInstanceOf(THREE.Plane);
      expect(cp.worldPosition).toBeInstanceOf(THREE.Vector3);
    }
  });

  it('checkpoint planes have unit normals', () => {
    for (const cp of tm.checkpoints) {
      expect(cp.plane.normal.length()).toBeCloseTo(1, 5);
    }
  });

  it('checkpoint worldPosition matches the source position', () => {
    const defs = makeCheckpoints();
    const checkpoints = tm.checkpoints;
    for (let i = 0; i < defs.length; i++) {
      expect(checkpoints[i].worldPosition.distanceTo(defs[i].position)).toBeCloseTo(0, 5);
    }
  });

  it('checkpoint ids match the source def ids', () => {
    const defs = makeCheckpoints();
    for (let i = 0; i < defs.length; i++) {
      expect(tm.checkpoints[i].id).toBe(defs[i].id);
    }
  });

  it('checkpoint planes contain their world positions (signed distance ≈ 0)', () => {
    for (const cp of tm.checkpoints) {
      const dist = cp.plane.distanceToPoint(cp.worldPosition);
      expect(Math.abs(dist)).toBeCloseTo(0, 4);
    }
  });

  // ---- finishLine getter --------------------------------------------------

  it('finishLine returns the last checkpoint', () => {
    const checkpoints = tm.checkpoints;
    expect(tm.finishLine).toBe(checkpoints[checkpoints.length - 1]);
  });

  it('finishLine has the same id as the last CheckpointDef', () => {
    const defs = makeCheckpoints();
    expect(tm.finishLine.id).toBe(defs[defs.length - 1].id);
  });

  // ---- Edge cases ---------------------------------------------------------

  it('works with a single waypoint', () => {
    const tm1 = new TrackManager(makeSquareMapDef(1));
    expect(tm1.getWaypoints()).toHaveLength(1);
    expect(tm1.getWaypoints()[0].index).toBe(0);
  });

  it('works with a single checkpoint', () => {
    const def: MapDefinition = {
      ...makeSquareMapDef(),
      checkpoints: [
        {
          id: 0,
          position: new THREE.Vector3(5, 0, 0),
          normal: new THREE.Vector3(0, 0, 1),
          width: 5,
        },
      ],
    };
    const tm1 = new TrackManager(def);
    expect(tm1.checkpoints).toHaveLength(1);
    expect(tm1.finishLine).toBe(tm1.checkpoints[0]);
  });
});
