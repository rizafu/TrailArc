import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  assessReadiness,
  classifyCotMargin,
  computeTrailMetrics,
  computeValueMetrics,
  dnfRatePercent,
  effortKm,
  effortPerHr,
  formatClockTime,
  formatCotMargin,
  formatDuration,
  formatElevation,
  formatGrade,
  formatMetric,
  formatPace,
  MISSING_VALUE,
  verticalDensity,
} from '../src/lib/engine/index.ts';

describe('Derived Trail Metrics (PLAN.md Module 1)', () => {
  it('computes effortKm, effortPerHr, and verticalDensity accurately for Rinjani100 36K', () => {
    // Rinjani100 36K from PLAN.md Section 5: 36.0 km, +3,000 m, 900 min COT (15h)
    const eKm = effortKm(36.0, 3000);
    assert.equal(eKm, 66.0);

    const eHr = effortPerHr(36.0, 3000, 900);
    assert.ok(eHr !== null);
    assert.ok(Math.abs(eHr - 4.4) < 1e-9);

    const vDens = verticalDensity(36.0, 3000);
    assert.ok(vDens !== null);
    assert.ok(Math.abs(vDens - 83.3333333333) < 1e-6);
  });

  it('computes DNF rate and value-for-money metrics accurately', () => {
    const metrics = computeTrailMetrics({
      distanceKm: 36.0,
      elevationGainM: 3000,
      overallCotMinutes: 900,
      fee: 1_200_000,
      prevYearStats: { year: 2025, finishers: 440, dnf: 97 },
    });

    assert.equal(metrics.effortKm, 66.0);
    assert.ok(metrics.dnfRatePercent !== null);
    assert.ok(Math.abs(metrics.dnfRatePercent - (97 / 537) * 100) < 1e-9);
    assert.ok(metrics.feePerEffortKm !== null);
    assert.ok(Math.abs(metrics.feePerEffortKm - 1_200_000 / 66) < 1e-6);
    assert.ok(metrics.feePerCotHr !== null);
    assert.equal(metrics.feePerCotHr, 80_000);
  });

  it('returns null safely instead of NaN, Infinity, or #DIV/0! on zero/missing/negative inputs', () => {
    assert.equal(effortKm(0, 1000), null);
    assert.equal(effortKm(-10, 1000), null);
    assert.equal(effortKm(36, -50), null);
    assert.equal(effortKm(null, 3000), null);
    assert.equal(effortKm(NaN, 3000), null);

    assert.equal(effortPerHr(36, 3000, 0), null);
    assert.equal(effortPerHr(36, 3000, -100), null);
    assert.equal(effortPerHr(36, 3000, null), null);
    assert.equal(effortPerHr(36, 3000, Infinity), null);

    assert.equal(verticalDensity(0, 1000), null);
    assert.equal(verticalDensity(null, 1000), null);

    assert.equal(dnfRatePercent(0, 0), null);
    assert.equal(dnfRatePercent(null, 10), null);
    assert.deepEqual(computeValueMetrics(null, 66, 900), {
      feePerEffortKm: null,
      feePerCotHr: null,
    });
    assert.deepEqual(computeValueMetrics(500_000, null, 0), {
      feePerEffortKm: null,
      feePerCotHr: null,
    });
  });

  it('evaluates personal readiness (ready, stretch, risk, unknown)', () => {
    const category = {
      distanceKm: 36.0,
      elevationGainM: 3000,
      overallCotMinutes: 900, // 4.4 Effort-KM/hr required
      minItraScore: 220,
    };

    // Comfort 5.2 vs 4.4 required (ratio 1.18 >= 1.10) & ITRA 420 >= 220 -> ready
    assert.equal(
      assessReadiness(category, { itraIndex: 420, comfortEffortPerHr: 5.2 }),
      'ready',
    );
    // Comfort 4.3 vs 4.4 required (ratio 0.977 in [0.92, 1.10)) -> stretch
    assert.equal(
      assessReadiness(category, { itraIndex: 350, comfortEffortPerHr: 4.3 }),
      'stretch',
    );
    // Comfort 3.5 vs 4.4 required (ratio 0.795 < 0.92) -> risk
    assert.equal(
      assessReadiness(category, { itraIndex: 300, comfortEffortPerHr: 3.5 }),
      'risk',
    );
    // Missing profile -> unknown
    assert.equal(assessReadiness(category, null), 'unknown');
    assert.equal(
      assessReadiness(category, { itraIndex: null, comfortEffortPerHr: null }),
      'unknown',
    );
  });
});

describe('Safe Telemetry Formatters & COT Classification (DESIGN.md / AGENTS.md)', () => {
  it('always renders em-dash (—) for missing, NaN, or non-finite values', () => {
    assert.equal(formatMetric(null), MISSING_VALUE);
    assert.equal(formatMetric(undefined), MISSING_VALUE);
    assert.equal(formatMetric(Number.NaN), MISSING_VALUE);
    assert.equal(formatMetric(Number.POSITIVE_INFINITY), MISSING_VALUE);
    assert.equal(formatElevation(null), MISSING_VALUE);
    assert.equal(formatDuration(null), MISSING_VALUE);
    assert.equal(formatDuration(-10), MISSING_VALUE);
    assert.equal(formatPace(0), MISSING_VALUE);
    assert.equal(formatPace(null), MISSING_VALUE);
    assert.equal(formatCotMargin(null), MISSING_VALUE);
    assert.equal(formatClockTime(null, 3600), MISSING_VALUE);
    assert.equal(formatGrade(NaN), MISSING_VALUE);
  });

  it('formats durations, paces, clock times, and COT margins accurately', () => {
    assert.equal(formatDuration(31500), '08:45:00');
    assert.equal(formatDuration(5400, { compact: true }), '1h 30m');
    assert.equal(formatPace(402), '6:42 /km');
    assert.equal(formatPace(402, false), '6:42');
    assert.equal(formatElevation(3000, { signed: true }), '+3,000 m');
    assert.equal(formatCotMargin(2040), '+34m');
    assert.equal(formatCotMargin(-480), '-8m');
    assert.equal(formatCotMargin(4320), '+1h 12m');
    assert.equal(formatClockTime('2026-05-02T06:00:00+08:00', 8 * 3600 + 35 * 60), '14:35');
    assert.equal(formatClockTime('2026-05-02T22:00:00+08:00', 5 * 3600), '03:00 +1d');
  });

  it('classifies COT safety thresholds strictly (>=20m safe, 0–20m tight, <0m missed)', () => {
    assert.equal(classifyCotMargin(1200), 'safe');
    assert.equal(classifyCotMargin(2040), 'safe');
    assert.equal(classifyCotMargin(1199), 'tight');
    assert.equal(classifyCotMargin(0), 'tight');
    assert.equal(classifyCotMargin(-1), 'missed');
    assert.equal(classifyCotMargin(-480), 'missed');
    assert.equal(classifyCotMargin(null), 'none');
  });
});
