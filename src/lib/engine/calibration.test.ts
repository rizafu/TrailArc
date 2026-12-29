import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RawTrackPoint } from '../types/domain.ts';
import { fitPersonalGradeCalibration, sanitizePersonalCalibration } from './calibration.ts';
import { gradeMultiplier } from './paceSolver.ts';

function buildSyntheticTrailRun(options: {
  flatStepSec: number;
  climbStepSec: number;
  descentStepSec: number;
}): RawTrackPoint[] {
  const startMs = Date.parse('2026-08-01T06:00:00Z');
  const pts: RawTrackPoint[] = [];
  let tMs = startMs;
  let ele = 1000;
  // 20 steps flat (2 km), 20 steps +12% climb (2 km), 20 steps -12% descent (2 km)
  for (let i = 0; i <= 60; i++) {
    if (i > 0) {
      if (i <= 20) {
        tMs += options.flatStepSec * 1000;
      } else if (i <= 40) {
        tMs += options.climbStepSec * 1000;
        ele += 12;
      } else {
        tMs += options.descentStepSec * 1000;
        ele -= 12;
      }
    }
    pts.push({
      lat: -7.9 + i * 0.0009, // ~100m north per step
      lon: 112.95,
      ele,
      time: new Date(tMs).toISOString(),
    });
  }
  return pts;
}

describe('Personal Grade & VAM Curve Calibration (calibration.ts)', () => {
  it('fits stronger-climber (< 1.0) vs slower-climber (> 1.0) uphillScale and applies to gradeMultiplier', () => {
    // Generic Minetti at +12% is ~1.84x flat pace.
    // Flat = 36s/100m (6:00/km). Generic +12% = ~66s/100m.
    // Slower climber takes 82s/100m on +12% -> uphillScale > 1.10
    const slowClimbPts = buildSyntheticTrailRun({
      flatStepSec: 36,
      climbStepSec: 82,
      descentStepSec: 34,
    });
    const slowCal = fitPersonalGradeCalibration([
      { fileName: 'slow-climb.fit', rawTrackPoints: slowClimbPts },
    ]);
    assert.equal(slowCal.enabled, true);
    assert.ok(slowCal.uphillScale > 1.1, `Expected uphillScale > 1.1, got ${slowCal.uphillScale}`);
    assert.ok((slowCal.avgClimbingVamMPerHr ?? 0) > 450);

    // Stronger climber takes 54s/100m on +12% -> uphillScale < 0.90
    const strongClimbPts = buildSyntheticTrailRun({
      flatStepSec: 36,
      climbStepSec: 54,
      descentStepSec: 34,
    });
    const strongCal = fitPersonalGradeCalibration([
      { fileName: 'strong-climb.fit', rawTrackPoints: strongClimbPts },
    ]);
    assert.ok(strongCal.uphillScale < 0.9, `Expected uphillScale < 0.9, got ${strongCal.uphillScale}`);

    // Verify gradeMultiplier honors personal calibration while keeping flat (0%) = 1.0
    assert.equal(gradeMultiplier(0, slowCal), 1.0);
    const genericUp = gradeMultiplier(0.15);
    const slowUp = gradeMultiplier(0.15, slowCal);
    const strongUp = gradeMultiplier(0.15, strongCal);
    assert.ok(slowUp > genericUp);
    assert.ok(strongUp < genericUp);

    // Disabled calibration returns exact generic curve
    assert.equal(gradeMultiplier(0.15, { ...slowCal, enabled: false }), genericUp);
  });

  it('sanitizes stored calibration safely and clamps out-of-range values', () => {
    const clean = sanitizePersonalCalibration({
      enabled: true,
      uphillScale: 9.9,
      downhillScale: 0.1,
      sampleCount: 2,
      totalSampleKm: 42.5,
      sourceFileNames: ['a.fit', 'b.gpx'],
    });
    assert.ok(clean !== null);
    assert.equal(clean?.uphillScale, 1.45);
    assert.equal(clean?.downhillScale, 0.72);
    assert.equal(sanitizePersonalCalibration({ invalid: true }), null);
  });
});
