import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  fatigueMultiplier,
  gradeMultiplier,
  parseAndPreprocessGpx,
  resampleTrack,
  smoothElevation,
  solvePaceStrategy,
} from '../src/lib/engine/index.ts';
import type { PlanWaypoint, RawTrackPoint, ResampledPoint } from '../src/lib/types/domain.ts';
import { buildDemoMountain36kGpx } from '../src/lib/demo/demoRoute.ts';

function makeFlatResampledCourse(totalKm: number): ResampledPoint[] {
  const degPerMeter = 1 / 111_194.9266;
  const raw: RawTrackPoint[] = [];
  for (let m = 0; m <= totalKm * 1000; m += 100) {
    raw.push({ lat: -8.0 + m * degPerMeter, lon: 116.5, ele: 1000 });
  }
  return smoothElevation(resampleTrack(raw, 100), 200);
}

describe('Hybrid Minetti/GAP Grade Multiplier (PLAN.md Section 4)', () => {
  it('returns exact 1.0 on flat ground (0% grade)', () => {
    assert.equal(gradeMultiplier(0), 1.0);
  });

  it('matches Minetti (2002) normalized uphill cost curve', () => {
    // At +10% grade: (155.4*0.1^5 - 30.4*0.1^4 - 43.3*0.1^3 + 46.3*0.1^2 + 19.5*0.1 + 3.6) / 3.6
    const expected10 =
      (155.4 * 1e-5 - 30.4 * 1e-4 - 43.3 * 1e-3 + 46.3 * 1e-2 + 19.5 * 0.1 + 3.6) / 3.6;
    assert.ok(Math.abs(gradeMultiplier(0.1) - expected10) < 1e-12);
    assert.ok(gradeMultiplier(0.25) > gradeMultiplier(0.1));
    assert.ok(gradeMultiplier(0.1) > 1.0);
  });

  it('matches empirical downhill trail braking curve with fastest speed at -9%', () => {
    const atMinus9 = gradeMultiplier(-0.09);
    assert.ok(Math.abs(atMinus9 - 0.88) < 1e-12);

    // Faster than flat at -9%, slower than -9% on both gentler (-3%) and steeper (-20%) descents
    assert.ok(gradeMultiplier(-0.09) < gradeMultiplier(-0.03));
    assert.ok(gradeMultiplier(-0.09) < gradeMultiplier(-0.2));

    // Steep quad-braking descent (-25%) is slower than flat (> 1.0)
    const atMinus25 = gradeMultiplier(-0.25);
    assert.ok(Math.abs(atMinus25 - (0.88 + 14.8 * (-0.16) ** 2)) < 1e-12);
    assert.ok(atMinus25 > 1.2);
  });

  it('clamps extreme grades beyond [-0.45, +0.45]', () => {
    assert.equal(gradeMultiplier(0.8), gradeMultiplier(0.45));
    assert.equal(gradeMultiplier(-0.8), gradeMultiplier(-0.45));
  });
});

describe('Fatigue Drift Multiplier', () => {
  it('centers around 1.0 at midpoint and tilts start vs finish according to drift', () => {
    assert.equal(fatigueMultiplier(5000, 10000, 0), 1.0);
    assert.equal(fatigueMultiplier(5000, 10000, 0.2), 1.0);
    assert.ok(Math.abs(fatigueMultiplier(0, 10000, 0.2) - 0.9) < 1e-12);
    assert.ok(Math.abs(fatigueMultiplier(10000, 10000, 0.2) - 1.1) < 1e-12);
    // Negative split: starts slower (>1), finishes faster (<1)
    assert.ok(fatigueMultiplier(0, 10000, -0.1) > fatigueMultiplier(10000, 10000, -0.1));
  });
});

describe('Single-Pass Pace & COT Solver (solvePaceStrategy)', () => {
  it('preserves exact targetTotalSec across positive, even, and negative fatigue drift', () => {
    const course = parseAndPreprocessGpx(buildDemoMountain36kGpx());
    const targetSec = 9 * 3600; // 09:00:00

    const waypoints: PlanWaypoint[] = course.waypoints.map((wp) => ({
      id: wp.id,
      name: wp.name,
      km: wp.km,
      type: wp.type,
      restSec: wp.km >= course.distanceKm - 0.05 ? 0 : wp.defaultRestSec,
      cotMin: wp.cotMin,
    }));

    for (const drift of [-0.1, 0, 0.12, 0.25]) {
      const res = solvePaceStrategy({
        points: course.points,
        targetTotalSec: targetSec,
        fatigueDrift: drift,
        waypoints,
      });

      assert.equal(res.feasible, true);
      assert.ok(res.projectedTotalSec !== null);
      assert.ok(
        Math.abs(res.projectedTotalSec - targetSec) < 1e-4,
        `Expected projectedTotalSec=${res.projectedTotalSec} to match target=${targetSec} for drift=${drift}`,
      );
      assert.ok(res.totalMovingSec !== null);
      assert.ok(Math.abs(res.totalMovingSec + res.totalRestSec - targetSec) < 1e-4);
    }
  });

  it('slows later half relative to first half under positive fatigue drift on a flat course', () => {
    const flatPoints = makeFlatResampledCourse(20);
    const waypoints: PlanWaypoint[] = [
      { id: 'mid', name: 'Halfway', km: 10, type: 'water', restSec: 0, cotMin: null },
    ];

    const res = solvePaceStrategy({
      points: flatPoints,
      targetTotalSec: 7200, // 2h -> 6:00/km average
      fatigueDrift: 0.2,
      waypoints,
    });

    assert.equal(res.feasible, true);
    assert.equal(res.legs.length, 2);
    assert.ok(res.legs[1]!.movingSec > res.legs[0]!.movingSec);
    assert.ok(Math.abs(res.legs[0]!.movingSec + res.legs[1]!.movingSec - 7200) < 1e-4);
  });

  it('evaluates COT margins as cotSec - departureSec (ETA + rest) with safe/tight/missed alerts', () => {
    const flatPoints = makeFlatResampledCourse(30);
    // 3 hours moving + 0 rest -> 60 min per 10 km
    // Add 10 min rest at KM 10 and 10 min rest at KM 20; target = 3h 20m (12,000 s)
    // Leg 1 (0-10km): moving 60m, ETA 60m, rest 10m -> ETD 70m
    // Leg 2 (10-20km): moving 60m, ETA 130m, rest 10m -> ETD 140m
    // Leg 3 (20-30km): moving 60m, ETA 200m, rest 0m -> ETD 200m
    const waypoints: PlanWaypoint[] = [
      { id: 'wp1', name: 'WS 1', km: 10, type: 'water', restSec: 600, cotMin: 100 }, // margin +30m -> safe
      { id: 'wp2', name: 'AS 2', km: 20, type: 'aid', restSec: 600, cotMin: 150 },   // margin +10m -> tight
      { id: 'fin', name: 'Finish', km: 30, type: 'checkpoint', restSec: 0, cotMin: 190 }, // margin -10m -> missed
    ];

    const res = solvePaceStrategy({
      points: flatPoints,
      targetTotalSec: 200 * 60,
      fatigueDrift: 0,
      waypoints,
    });

    assert.equal(res.feasible, true);
    assert.equal(res.waypoints.length, 3);

    assert.ok(Math.abs(res.waypoints[0]!.arrivalSec - 60 * 60) < 1);
    assert.ok(Math.abs(res.waypoints[0]!.departureSec - 70 * 60) < 1);
    assert.ok(Math.abs(res.waypoints[0]!.cotMarginSec! - 30 * 60) < 1);
    assert.equal(res.waypoints[0]!.cotStatus, 'safe');

    assert.ok(Math.abs(res.waypoints[1]!.departureSec - 140 * 60) < 1);
    assert.ok(Math.abs(res.waypoints[1]!.cotMarginSec! - 10 * 60) < 1);
    assert.equal(res.waypoints[1]!.cotStatus, 'tight');

    assert.ok(Math.abs(res.waypoints[2]!.cotMarginSec! - -10 * 60) < 1);
    assert.equal(res.waypoints[2]!.cotStatus, 'missed');
    assert.equal(res.worstCotStatus, 'missed');
  });

  it('applies per-segment terrain multipliers and locked pace overrides while rebalancing unlocked legs', () => {
    const flatPoints = makeFlatResampledCourse(20);
    const waypoints: PlanWaypoint[] = [
      { id: 'mid', name: 'Midpoint', km: 10, type: 'aid', restSec: 0, cotMin: null },
    ];

    // Lock first 10 km at 8:00/km (480s/km -> 4800s total), target total = 7200s
    // Remaining 10 km must rebalance to 2400s (4:00/km = 240s/km)
    const lockedRes = solvePaceStrategy({
      points: flatPoints,
      targetTotalSec: 7200,
      waypoints,
      segmentOverrides: [{ fromKm: 0, toKm: 10, terrainMult: 1.0, lockedPaceSecPerKm: 480 }],
    });

    assert.equal(lockedRes.feasible, true);
    assert.ok(Math.abs(lockedRes.legs[0]!.movingSec - 4800) < 1);
    assert.ok(Math.abs(lockedRes.legs[1]!.movingSec - 2400) < 1);
    assert.equal(lockedRes.legs[0]!.hasLockedOverride, true);
    assert.equal(lockedRes.legs[1]!.hasLockedOverride, false);

    // Terrain multiplier 1.40 on second 10 km slows leg 2 relative to leg 1 while preserving total 7200s
    const terrainRes = solvePaceStrategy({
      points: flatPoints,
      targetTotalSec: 7200,
      waypoints,
      segmentOverrides: [{ fromKm: 10, toKm: 20, terrainMult: 1.4, lockedPaceSecPerKm: null }],
    });
    assert.equal(terrainRes.feasible, true);
    assert.ok(Math.abs(terrainRes.projectedTotalSec! - 7200) < 1e-4);
    assert.ok(Math.abs(terrainRes.legs[1]!.movingSec / terrainRes.legs[0]!.movingSec - 1.4) < 1e-3);
  });

  it('returns feasible=false cleanly (no NaN) when rest + locked times exceed targetTotalSec', () => {
    const flatPoints = makeFlatResampledCourse(10);
    const res = solvePaceStrategy({
      points: flatPoints,
      targetTotalSec: 1800, // 30 min
      waypoints: [{ id: 'wp1', name: 'Long Stop', km: 5, type: 'aid', restSec: 2400, cotMin: null }],
    });

    assert.equal(res.feasible, false);
    assert.ok(res.warnings.length > 0);
    assert.equal(res.baseFlatPaceSecPerKm, null);
    assert.equal(res.projectedTotalSec, null);
  });

  it('solves a 36 km mountain course well under the 5ms reactivity budget', () => {
    const course = parseAndPreprocessGpx(buildDemoMountain36kGpx());
    const waypoints: PlanWaypoint[] = course.waypoints.map((wp) => ({
      id: wp.id,
      name: wp.name,
      km: wp.km,
      type: wp.type,
      restSec: wp.defaultRestSec,
      cotMin: wp.cotMin,
    }));

    // Warm up JIT once
    solvePaceStrategy({ points: course.points, targetTotalSec: 32400, waypoints });

    const iterations = 20;
    const t0 = performance.now();
    for (let i = 0; i < iterations; i++) {
      solvePaceStrategy({
        points: course.points,
        targetTotalSec: 30000 + i * 300,
        fatigueDrift: 0.08,
        waypoints,
      });
    }
    const avgMs = (performance.now() - t0) / iterations;
    assert.ok(avgMs < 5, `Expected average solve time < 5ms, got ${avgMs.toFixed(2)}ms`);
  });

  it('shifts split time onto high-altitude summit legs (>1,500m) under fixed targetTotalSec and reports altitude telemetry', () => {
    const course = parseAndPreprocessGpx(buildDemoMountain36kGpx());
    const waypoints: PlanWaypoint[] = course.waypoints.map((wp) => ({
      id: wp.id,
      name: wp.name,
      km: wp.km,
      type: wp.type,
      restSec: wp.defaultRestSec,
      cotMin: wp.cotMin,
    }));

    const lowland = solvePaceStrategy({
      points: course.points,
      targetTotalSec: 32400,
      fatigueDrift: 0.08,
      altitudeAcclimatization: 'lowland',
      waypoints,
    });
    const acclim = solvePaceStrategy({
      points: course.points,
      targetTotalSec: 32400,
      fatigueDrift: 0.08,
      altitudeAcclimatization: 'acclimatized',
      waypoints,
    });
    const off = solvePaceStrategy({
      points: course.points,
      targetTotalSec: 32400,
      fatigueDrift: 0.08,
      altitudeAcclimatization: 'off',
      waypoints,
    });

    assert.equal(lowland.feasible, true);
    assert.equal(acclim.feasible, true);
    assert.equal(off.feasible, true);

    // Total target finish time stays strictly invariant in Target-Time Normalization Mode
    assert.ok(Math.abs(lowland.projectedTotalSec! - 32400) < 1e-4);
    assert.ok(Math.abs(off.projectedTotalSec! - 32400) < 1e-4);

    // High-altitude telemetry is reported for volcanic course (>1,500m)
    assert.ok(lowland.highAltitudePct > 40, `Expected highAltitudePct > 40, got ${lowland.highAltitudePct}`);
    assert.ok(lowland.altitudePenaltySec > 0);
    assert.ok(lowland.altitudePenaltySec > acclim.altitudePenaltySec);
    assert.equal(off.altitudePenaltySec, 0);
    assert.equal(off.peakAltitudeMultiplier, 1.0);
    assert.ok(lowland.peakAltitudeMultiplier > acclim.peakAltitudeMultiplier);

    // High-altitude summit leg (leg 1 -> Summit Ridge) receives MORE moving time under lowland vs off
    const summitLegLowland = lowland.legs[1]!.movingSec;
    const summitLegOff = off.legs[1]!.movingSec;
    assert.ok(
      summitLegLowland > summitLegOff,
      `Expected summit leg to slow under lowland altitude (${summitLegLowland}s > ${summitLegOff}s)`,
    );
  });
});
