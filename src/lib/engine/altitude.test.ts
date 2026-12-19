import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALTITUDE_THRESHOLD_M,
  computeHighAltitudeDistanceShare,
  estimateCourseAltitudeMultiplier,
  getAltitudeTimeMultiplier,
  getSegmentAltitudeMultiplier,
} from './altitude.ts';

describe('Bassett (1999) Altitude Slowdown Model (altitude.ts)', () => {
  it('returns exact 1.0 at or below 1,500 m and for NaN/null or off mode', () => {
    assert.equal(ALTITUDE_THRESHOLD_M, 1500);
    assert.equal(getAltitudeTimeMultiplier(0), 1.0);
    assert.equal(getAltitudeTimeMultiplier(1200), 1.0);
    assert.equal(getAltitudeTimeMultiplier(1500), 1.0);
    assert.equal(getAltitudeTimeMultiplier(Number.NaN), 1.0);
    assert.equal(getAltitudeTimeMultiplier(null), 1.0);
    assert.equal(getAltitudeTimeMultiplier(undefined), 1.0);
    assert.equal(getAltitudeTimeMultiplier(3726, { acclimatization: 'off' }), 1.0);
  });

  it('matches Bassett (1999) x 0.75 ultra curve across Indonesian volcanic elevations', () => {
    // 2,000 m (~1.032), 2,500 m (~1.068), 3,000 m (~1.109), 3,726 m Rinjani (~1.172)
    const m2000 = getAltitudeTimeMultiplier(2000, { acclimatization: 'lowland' });
    const m2500 = getAltitudeTimeMultiplier(2500, { acclimatization: 'lowland' });
    const m3000 = getAltitudeTimeMultiplier(3000, { acclimatization: 'lowland' });
    const m3726 = getAltitudeTimeMultiplier(3726, { acclimatization: 'lowland' });

    assert.ok(m2000 > 1.025 && m2000 < 1.038, `Expected ~1.032 at 2000m, got ${m2000}`);
    assert.ok(m2500 > 1.06 && m2500 < 1.075, `Expected ~1.068 at 2500m, got ${m2500}`);
    assert.ok(m3000 > 1.1 && m3000 < 1.12, `Expected ~1.109 at 3000m, got ${m3000}`);
    assert.ok(m3726 > 1.165 && m3726 < 1.182, `Expected ~1.172 at 3726m, got ${m3726}`);

    // Strictly monotonic
    assert.ok(m2000 < m2500 && m2500 < m3000 && m3000 < m3726);

    // Acclimatized halves penalty cleanly without polynomial crossover
    const m3726Acc = getAltitudeTimeMultiplier(3726, { acclimatization: 'acclimatized' });
    assert.ok(
      Math.abs((m3726Acc - 1) - (m3726 - 1) * 0.5) < 1e-6,
      `Expected acclimatized penalty to be 0.5x lowland, got ${m3726Acc}`,
    );

    // Extreme/corrupted elevation caps cleanly at 1.45
    assert.equal(getAltitudeTimeMultiplier(9999, { acclimatization: 'lowland' }), 1.45);
    assert.ok(getAltitudeTimeMultiplier(9999, { acclimatization: 'acclimatized' }) <= 1.45);
  });

  it('tapers hypoxic penalty smoothly to 50% on steep technical descents (<= -15%)', () => {
    const climb = getAltitudeTimeMultiplier(3000, { acclimatization: 'lowland', grade: 0.12 });
    const flat = getAltitudeTimeMultiplier(3000, { acclimatization: 'lowland', grade: 0 });
    const gentleDown = getAltitudeTimeMultiplier(3000, { acclimatization: 'lowland', grade: -0.1 });
    const steepDown = getAltitudeTimeMultiplier(3000, { acclimatization: 'lowland', grade: -0.2 });

    assert.equal(climb, flat);
    assert.ok(gentleDown < flat && gentleDown > steepDown);
    assert.ok(Math.abs((steepDown - 1) - (flat - 1) * 0.5) < 1e-6);
  });

  it('computes straddling segment averages and course integral accurately', () => {
    const straddle = getSegmentAltitudeMultiplier(1000, 2000, { acclimatization: 'lowland' });
    const m2000 = getAltitudeTimeMultiplier(2000, { acclimatization: 'lowland' });
    assert.ok(straddle > 1.0 && straddle < m2000);

    // Lowland course integral is exact 1.0
    assert.equal(estimateCourseAltitudeMultiplier(1450, 400), 1.0);
    assert.equal(estimateCourseAltitudeMultiplier(null, 800), 1.0);

    // Rinjani (800 m -> 3,726 m) realistic whole-course average (~1.055–1.070)
    const rinjaniLowland = estimateCourseAltitudeMultiplier(3726, 800, {
      acclimatization: 'lowland',
    });
    const rinjaniPeak = getAltitudeTimeMultiplier(3726, { acclimatization: 'lowland' });
    assert.ok(
      rinjaniLowland >= 1.055 && rinjaniLowland <= 1.072,
      `Expected Rinjani whole-course multiplier in [1.055, 1.072], got ${rinjaniLowland}`,
    );
    assert.ok(rinjaniLowland < rinjaniPeak);

    // High-plateau edge case where baseElevationM >= summitElevationM does not divide by zero
    const plateau = estimateCourseAltitudeMultiplier(2100, 2100, { acclimatization: 'lowland' });
    assert.equal(plateau, getAltitudeTimeMultiplier(2100, { acclimatization: 'lowland' }));
  });

  it('computes high-altitude distance share accurately including threshold crossings', () => {
    const share = computeHighAltitudeDistanceShare([
      { distMeters: 1000, startEleM: 1000, endEleM: 2000 }, // 50% above 1500m -> 500m
      { distMeters: 1000, startEleM: 2000, endEleM: 2500 }, // 100% above 1500m -> 1000m
      { distMeters: 2000, startEleM: 800, endEleM: 1200 }, // 0% above 1500m -> 0m
    ]);
    assert.ok(Math.abs(share - 1500 / 4000) < 1e-6);

    assert.equal(computeHighAltitudeDistanceShare([]), 0);
  });
});
