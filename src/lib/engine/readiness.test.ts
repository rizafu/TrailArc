import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  assessRaceReadiness,
  estimateProfileFromItra,
  estimateProfileFromRoadPr,
  estimateTrailBenchmarks,
  getDurationDecayFactor,
  getItraTierLabel,
  type TrailExperience,
} from './readiness.ts';

describe('Road PR -> Trail Readiness Profile Estimator (readiness.ts)', () => {
  const experiences: TrailExperience[] = [
    'road-only',
    'occasional-trail',
    'mountain-experienced',
  ];

  it('converts 10K PRs (45:00, 50:00, 60:00) across all three trail experience levels monotonically', () => {
    const cases = [
      { label: '10K 45:00', sec: 45 * 60 },
      { label: '10K 50:00', sec: 50 * 60 },
      { label: '10K 60:00', sec: 60 * 60 },
    ];

    const profilesByTime = cases.map(({ sec }) =>
      experiences.map((experience) =>
        estimateProfileFromRoadPr({ distanceKm: 10, timeSeconds: sec, experience }),
      ),
    );

    // Faster 10K always yields higher ITRA PI & baseEffortKmPerHr for the same experience
    for (let expIdx = 0; expIdx < experiences.length; expIdx++) {
      const p45 = profilesByTime[0]![expIdx]!;
      const p50 = profilesByTime[1]![expIdx]!;
      const p60 = profilesByTime[2]![expIdx]!;
      assert.ok(p45.itraIndex > p50.itraIndex);
      assert.ok(p50.itraIndex > p60.itraIndex);
      assert.ok(p45.baseEffortKmPerHr > p50.baseEffortKmPerHr);
      assert.ok(p50.baseEffortKmPerHr > p60.baseEffortKmPerHr);
    }

    // Greater trail experience always yields higher ITRA PI & baseEffortKmPerHr for the same 10K time
    for (const [roadOnly, occasional, mountain] of profilesByTime) {
      assert.equal(roadOnly!.source, 'road-estimate');
      assert.ok(mountain!.itraIndex > occasional!.itraIndex);
      assert.ok(occasional!.itraIndex > roadOnly!.itraIndex);
      assert.ok(mountain!.baseEffortKmPerHr > occasional!.baseEffortKmPerHr);
      assert.ok(occasional!.baseEffortKmPerHr > roadOnly!.baseEffortKmPerHr);
    }

    // Spot-check exact formula calibration on 10K 50:00 (marathonEqMin ≈ 230.0)
    const tenK50Occ = profilesByTime[1]![1]!;
    assert.ok(Math.abs((tenK50Occ.marathonEquivalentMinutes ?? 0) - 230.0) < 0.2);
    assert.equal(tenK50Occ.itraIndex, 497);
    assert.equal(tenK50Occ.baseEffortKmPerHr, 7.98);
  });

  it('converts Marathon PR across all three trail experience levels with exact marathon equivalent', () => {
    // 4:00:00 Marathon (240.0 min)
    const roadOnly = estimateProfileFromRoadPr({
      distanceKm: 42.195,
      timeSeconds: 4 * 3600,
      experience: 'road-only',
    });
    const occasional = estimateProfileFromRoadPr({
      distanceKm: 42.195,
      timeSeconds: 4 * 3600,
      experience: 'occasional-trail',
    });
    const mountain = estimateProfileFromRoadPr({
      distanceKm: 42.195,
      timeSeconds: 4 * 3600,
      experience: 'mountain-experienced',
    });

    assert.equal(roadOnly.marathonEquivalentMinutes, 240);
    assert.equal(roadOnly.itraIndex, 461);
    assert.equal(occasional.itraIndex, 477);
    assert.equal(mountain.itraIndex, 497);

    assert.equal(roadOnly.baseEffortKmPerHr, 7.41);
    assert.equal(occasional.baseEffortKmPerHr, 7.65);
    assert.equal(mountain.baseEffortKmPerHr, 7.98);
  });

  it('derives consistent baseEffortKmPerHr from estimateProfileFromItra and clamps [200, 950]', () => {
    const fromRoad = estimateProfileFromRoadPr({
      distanceKm: 42.195,
      timeSeconds: 4 * 3600,
      experience: 'occasional-trail',
    });
    const fromItra = estimateProfileFromItra(fromRoad.itraIndex);

    assert.equal(fromItra.source, 'itra');
    assert.equal(fromItra.itraIndex, fromRoad.itraIndex);
    assert.ok(Math.abs(fromItra.baseEffortKmPerHr - fromRoad.baseEffortKmPerHr) <= 0.02);
    assert.ok(
      fromItra.marathonEquivalentMinutes !== undefined &&
        Math.abs(fromItra.marathonEquivalentMinutes - (fromRoad.marathonEquivalentMinutes ?? 0)) <= 1.0,
    );

    assert.equal(estimateProfileFromItra(120).itraIndex, 200);
    assert.equal(estimateProfileFromItra(1100).itraIndex, 950);

    assert.equal(getItraTierLabel(320), 'First Ultra');
    assert.equal(getItraTierLabel(420), 'Finisher');
    assert.equal(getItraTierLabel(520), 'Mid-Pack');
    assert.equal(getItraTierLabel(650), 'Front-Pack');
    assert.equal(getItraTierLabel(760), 'Elite');

    const benchmarks = estimateTrailBenchmarks(fromItra);
    assert.equal(benchmarks.length, 2);
    assert.ok(benchmarks[0]!.finishSec !== null && benchmarks[0]!.finishSec > 0);
    assert.ok(benchmarks[1]!.finishSec !== null && benchmarks[1]!.finishSec > benchmarks[0]!.finishSec!);
  });
});

describe('Race Readiness Assessment & Edge Cases (assessRaceReadiness)', () => {
  it('applies ultra duration decay across all four Effort-KM bands', () => {
    assert.equal(getDurationDecayFactor(30), 0.85);
    assert.equal(getDurationDecayFactor(65), 0.78);
    assert.equal(getDurationDecayFactor(120), 0.7);
    assert.equal(getDurationDecayFactor(180), 0.62);
  });

  it('returns ready when COT buffer >= 45m, pace >= 1.12x required, and ITRA meets minimum', () => {
    const profile = estimateProfileFromRoadPr({
      distanceKm: 10,
      timeSeconds: 50 * 60,
      experience: 'occasional-trail',
    });
    // Rinjani 36K: 62.5 Effort-KM, 900 min (15h) COT -> required 4.17 e-km/h
    const res = assessRaceReadiness(profile, {
      distanceKm: 36,
      elevationGainM: 2650,
      overallCotMinutes: 900,
      minItraScore: 220,
    });

    assert.equal(res.level, 'ready');
    assert.equal(res.effortKm, 62.5);
    assert.equal(res.durationDecayFactor, 0.78);
    assert.ok(res.predictedFinishSec !== null && res.predictedFinishSec > 0);
    assert.ok(res.cotBufferMinutes !== null && res.cotBufferMinutes > 300);
    assert.ok(res.reasons.length > 0);
  });

  it('returns stretch when COT buffer is tight (< 45m) or pace is within 12% of COT', () => {
    // Base 5.0 e-km/h on a 60 Effort-KM race (fDur = 0.78 -> predicted 5.0 e-km/h -> 12h 00m = 720m)
    // COT = 750 min -> buffer = +30 min (< 45m) => stretch
    const profile = {
      source: 'itra' as const,
      itraIndex: 312,
      baseEffortKmPerHr: 5.0,
    };
    const res = assessRaceReadiness(profile, {
      distanceKm: 40,
      elevationGainM: 2000, // 60 Effort-KM
      overallCotMinutes: 750,
      minItraScore: 280,
    });

    assert.equal(res.level, 'stretch');
    assert.equal(res.cotBufferMinutes, 30);
    assert.ok(res.reasons.some((r) => r.includes('Tight COT buffer')));
  });

  it('returns high-risk when projected finish misses COT (cotBufferMinutes < 0)', () => {
    const profile = estimateProfileFromItra(250); // ~4.01 e-km/h
    // Tough 100K (176 Effort-KM, fDur=0.62 -> predicted ~3.19 e-km/h -> ~55h) with 36h COT (2160m)
    const res = assessRaceReadiness(profile, {
      distanceKm: 100,
      elevationGainM: 7600,
      overallCotMinutes: 2160,
      minItraScore: 380,
    });

    assert.equal(res.level, 'high-risk');
    assert.ok(res.cotBufferMinutes !== null && res.cotBufferMinutes < 0);
    assert.ok(res.reasons.some((r) => r.includes('exceeds overall COT')));
  });

  it('flags minItraScore shortfall (>40 pts -> high-risk, <=40 pts -> stretch)', () => {
    // Generous COT (24h) on a short 45 Effort-KM race so only ITRA triggers
    const profileStretch = estimateProfileFromItra(375); // 25 pts below 400 -> stretch
    const resStretch = assessRaceReadiness(profileStretch, {
      distanceKm: 30,
      elevationGainM: 1500,
      overallCotMinutes: 1440,
      minItraScore: 400,
    });
    assert.equal(resStretch.level, 'stretch');

    const profileRisk = estimateProfileFromItra(340); // 60 pts below 400 (>40) -> high-risk
    const resRisk = assessRaceReadiness(profileRisk, {
      distanceKm: 30,
      elevationGainM: 1500,
      overallCotMinutes: 1440,
      minItraScore: 400,
    });
    assert.equal(resRisk.level, 'high-risk');
  });

  it('handles overallCotMinutes: null cleanly with zero NaN or Infinity', () => {
    const profile = estimateProfileFromRoadPr({
      distanceKm: 10,
      timeSeconds: 50 * 60,
      experience: 'occasional-trail',
    });
    const res = assessRaceReadiness(profile, {
      distanceKm: 50,
      elevationGainM: 3600, // Kerinci 50K: 86 Effort-KM, no published COT
      overallCotMinutes: null,
      minItraScore: null,
    });

    assert.equal(res.level, 'ready');
    assert.equal(res.requiredEffortKmPerHr, null);
    assert.equal(res.cotBufferMinutes, null);
    assert.ok(res.predictedFinishSec !== null && Number.isFinite(res.predictedFinishSec));
    assert.ok(res.predictedEffortKmPerHr !== null && Number.isFinite(res.predictedEffortKmPerHr));
  });

  it('returns unknown (not false stretch) when elevationGainM or distanceKm is missing', () => {
    const profile = estimateProfileFromItra(420);
    const res = assessRaceReadiness(profile, {
      distanceKm: 51,
      elevationGainM: null,
      overallCotMinutes: null,
      minItraScore: null,
    });

    assert.equal(res.level, 'unknown');
    assert.equal(res.effortKm, null);
    assert.equal(res.predictedFinishSec, null);
    assert.ok(res.reasons[0]?.includes('Insufficient'));
  });

  it('applies Bassett (1999) altitude slowdown to predicted finish & COT buffer on high-altitude races', () => {
    const lowlandProfile = estimateProfileFromRoadPr(
      { distanceKm: 10, timeSeconds: 50 * 60, experience: 'occasional-trail' },
      'lowland',
    );
    const acclimProfile = estimateProfileFromRoadPr(
      { distanceKm: 10, timeSeconds: 50 * 60, experience: 'occasional-trail' },
      'acclimatized',
    );
    const offProfile = estimateProfileFromRoadPr(
      { distanceKm: 10, timeSeconds: 50 * 60, experience: 'occasional-trail' },
      'off',
    );

    const rinjani36 = {
      distanceKm: 36,
      elevationGainM: 3300,
      summitElevationM: 3726,
      baseElevationM: 1164,
      overallCotMinutes: 900,
      minItraScore: 300,
    };

    const resLowland = assessRaceReadiness(lowlandProfile, rinjani36);
    const resAcclim = assessRaceReadiness(acclimProfile, rinjani36);
    const resOff = assessRaceReadiness(offProfile, rinjani36);

    assert.ok(resLowland.altitudeMultiplier > resAcclim.altitudeMultiplier);
    assert.ok(resAcclim.altitudeMultiplier > 1.0);
    assert.equal(resOff.altitudeMultiplier, 1.0);
    assert.equal(resOff.altitudePenaltyPct, 0);

    // Higher altitude penalty slows projected finish time and tightens COT buffer
    assert.ok(resLowland.predictedFinishSec! > resAcclim.predictedFinishSec!);
    assert.ok(resAcclim.predictedFinishSec! > resOff.predictedFinishSec!);
    assert.ok(resLowland.cotBufferMinutes! < resOff.cotBufferMinutes!);
    assert.ok(resLowland.reasons.some((r) => r.includes('Altitude >1,500m')));

    // Prefers exact GPX-derived course altitude multiplier when supplied
    const resGpx = assessRaceReadiness(lowlandProfile, rinjani36, { gpxAltitudeMultiplier: 1.11 });
    assert.equal(resGpx.altitudeMultiplier, 1.11);
    assert.equal(resGpx.altitudePenaltyPct, 11);
  });
});
