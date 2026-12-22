import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  classifyCourseShape,
  computeFinishTimeRange,
  computeFixedIntervalSplits,
  computeGradeDistribution,
  computeHourlyFuelingSchedule,
  computeLegDaylightTransitions,
  detectTopClimbs,
  estimateEquivalent10kSeconds,
  findPeakPoint,
  itraCategoryFromEffortKm,
  itraPointsFromEffortKm,
  parseAndPreprocessGpx,
  parseGpxXml,
  resampleTrack,
  smoothElevation,
  solvePaceStrategy,
  suggestClimatePresetFromWeather,
} from '../src/lib/engine/index.ts';
import type { RawTrackPoint } from '../src/lib/types/domain.ts';

function makeStraightTrack(
  totalMeters: number,
  stepMeters: number,
  eleFn: (d: number) => number,
): RawTrackPoint[] {
  const degPerMeter = 1 / 111_194.9266;
  const pts: RawTrackPoint[] = [];
  for (let d = 0; d <= totalMeters; d += stepMeters) {
    pts.push({ lat: -8.0 + d * degPerMeter, lon: 112.9, ele: eleFn(d) });
  }
  return pts;
}

describe('v3.1 Terrain & Climb Intelligence', () => {
  it('derives official ITRA categories (XXS..XXL) and endurance points (0..6) from Effort-KM', () => {
    assert.equal(itraCategoryFromEffortKm(18), 'XXS');
    assert.equal(itraPointsFromEffortKm(18), 0);
    assert.equal(itraCategoryFromEffortKm(36), 'XS');
    assert.equal(itraPointsFromEffortKm(36), 1);
    assert.equal(itraCategoryFromEffortKm(66), 'S');
    assert.equal(itraPointsFromEffortKm(66), 2);
    assert.equal(itraCategoryFromEffortKm(95), 'M');
    assert.equal(itraPointsFromEffortKm(95), 3);
    assert.equal(itraCategoryFromEffortKm(151.5), 'L');
    assert.equal(itraPointsFromEffortKm(151.5), 4);
    assert.equal(itraCategoryFromEffortKm(180), 'XL');
    assert.equal(itraPointsFromEffortKm(180), 5);
    assert.equal(itraCategoryFromEffortKm(240), 'XXL');
    assert.equal(itraPointsFromEffortKm(240), 6);
    assert.equal(itraCategoryFromEffortKm(null), null);
    assert.equal(itraPointsFromEffortKm(null), null);
    assert.equal(itraCategoryFromEffortKm(0), null);
    assert.equal(itraPointsFromEffortKm(0), null);
  });

  it('computes 7-bucket grade distribution summing to 100% of track distance', () => {
    // 1km steep climb (+25%), 1km gentle climb (+5%), 1km flat (0%), 1km descent (-12%)
    const raw = makeStraightTrack(4000, 100, (d) => {
      if (d <= 1000) return 1000 + d * 0.25;
      if (d <= 2000) return 1250 + (d - 1000) * 0.05;
      if (d <= 3000) return 1300;
      return 1300 - (d - 3000) * 0.12;
    });
    const smoothed = smoothElevation(resampleTrack(raw, 100), 200);
    const buckets = computeGradeDistribution(smoothed);

    assert.equal(buckets.length, 7);
    const totalPct = buckets.reduce((acc, b) => acc + b.pct, 0);
    const totalKm = buckets.reduce((acc, b) => acc + b.distKm, 0);
    assert.ok(Math.abs(totalPct - 100) < 1.0, `Expected ~100%, got ${totalPct}`);
    assert.ok(Math.abs(totalKm - 4.0) < 0.1, `Expected ~4.0 km, got ${totalKm}`);

    const steepClimb = buckets.find((b) => b.id === 'steep_climb')!;
    const flat = buckets.find((b) => b.id === 'flat')!;
    const descent = buckets.find((b) => b.id === 'descent')!;
    assert.ok(steepClimb.distKm >= 0.7);
    assert.ok(flat.distKm >= 0.7);
    assert.ok(descent.distKm >= 0.7);
  });

  it('detects sustained Top Climbs (>=80m gain, <=30m dip) and orders T1..Tn chronologically', () => {
    // Two major climbs separated by a deep descent
    const raw = makeStraightTrack(8000, 100, (d) => {
      if (d <= 2000) return 1000 + d * 0.15; // +300m
      if (d <= 4000) return 1300 - (d - 2000) * 0.1; // -200m
      if (d <= 6500) return 1100 + (d - 4000) * 0.2; // +500m
      return 1600 - (d - 6500) * 0.12;
    });
    const smoothed = smoothElevation(resampleTrack(raw, 100), 200);
    const climbs = detectTopClimbs(smoothed);

    assert.equal(climbs.length, 2);
    assert.equal(climbs[0]!.tag, 'T1');
    assert.equal(climbs[1]!.tag, 'T2');
    assert.ok(climbs[0]!.fromKm < climbs[1]!.fromKm);
    assert.ok(climbs[0]!.gainM >= 250);
    assert.ok(climbs[1]!.gainM >= 450);

    const peak = findPeakPoint(smoothed);
    assert.ok(peak && peak.ele !== null && peak.ele > 1550);
  });

  it('classifies point-to-point vs out-and-back course geometry accurately', () => {
    const p2p = smoothElevation(resampleTrack(makeStraightTrack(5000, 200, () => 1000), 100), 200);
    assert.equal(classifyCourseShape(p2p), 'point_to_point');

    const degPerMeter = 1 / 111_194.9266;
    const outAndBackRaw: RawTrackPoint[] = [];
    for (let d = 0; d <= 4000; d += 200) {
      outAndBackRaw.push({ lat: -8.0 + d * degPerMeter, lon: 112.9, ele: 1000 + d * 0.05 });
    }
    for (let d = 3800; d >= 0; d -= 200) {
      outAndBackRaw.push({ lat: -8.0 + d * degPerMeter, lon: 112.9, ele: 1000 + d * 0.05 });
    }
    const oab = smoothElevation(resampleTrack(outAndBackRaw, 100), 200);
    assert.equal(classifyCourseShape(oab), 'out_and_back');
  });
});

describe('v3.1 Multi-Pass Out-and-Back Waypoints', () => {
  it('detects return passes on out-and-back GPX aid stations without km hints', () => {
    // 10 km out + 10 km back with a single aid station at 4 km outbound (and 16 km return)
    const degPerMeter = 1 / 111_194.9266;
    const trkpts: string[] = [];
    for (let d = 0; d <= 10_000; d += 500) {
      trkpts.push(`<trkpt lat="${(-8.0 + d * degPerMeter).toFixed(6)}" lon="116.500000"><ele>${1000 + d * 0.08}</ele></trkpt>`);
    }
    for (let d = 9500; d >= 0; d -= 500) {
      trkpts.push(`<trkpt lat="${(-8.0 + d * degPerMeter).toFixed(6)}" lon="116.500000"><ele>${1000 + d * 0.08}</ele></trkpt>`);
    }
    const wsLat = (-8.0 + 4000 * degPerMeter).toFixed(6);
    const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
  <wpt lat="${wsLat}" lon="116.500000"><name>WS 1 Pos 2</name></wpt>
  <trk><name>Out-and-Back 20K</name><trkseg>${trkpts.join('')}</trkseg></trk>
</gpx>`;

    const parsed = parseGpxXml(gpx);
    assert.equal(parsed.waypoints.length, 2);
    assert.ok(Math.abs(parsed.waypoints[0]!.km - 4.0) < 0.2);
    assert.ok(Math.abs(parsed.waypoints[1]!.km - 16.0) < 0.2);
    assert.match(parsed.waypoints[1]!.name, /\(Return\)$/);
  });

  it('preprocesses real BTS100 100K GPX cleanly with grade distribution and top 5 climbs', () => {
    const btsPath = path.resolve(process.cwd(), 'public/gpx/bts100-100k.gpx');
    const xml = fs.readFileSync(btsPath, 'utf8');
    const course = parseAndPreprocessGpx(xml);

    assert.ok(course.distanceKm > 95 && course.distanceKm < 105);
    assert.ok(course.gradeDistribution && course.gradeDistribution.length === 7);
    assert.ok(course.topClimbs && course.topClimbs.length === 5);
    assert.equal(course.courseShape, 'loop');
    assert.equal(itraCategoryFromEffortKm(course.distanceKm + course.elevationGainM / 100), 'L');
  });
});

describe('v3.1 Roadbook, Daylight Transitions, 5 km Splits & Fueling', () => {
  it('flags sunrise and sunset legs accurately across overnight ultras', () => {
    const raw = makeStraightTrack(20_000, 500, (d) => 1000 + Math.sin(d / 3000) * 150);
    const smoothed = smoothElevation(resampleTrack(raw, 100), 200);
    // Start at 22:00 -> 20 hours total -> finishes 18:00 next day, crossing sunrise at 05:45 (~7h45m elapsed)
    const solved = solvePaceStrategy({
      points: smoothed,
      targetTotalSec: 20 * 3600,
      waypoints: [
        { id: 'w1', name: 'WS 1', km: 5, type: 'water', restSec: 0, cotMin: null },
        { id: 'w2', name: 'WS 2', km: 10, type: 'water', restSec: 0, cotMin: null },
        { id: 'w3', name: 'WS 3', km: 15, type: 'water', restSec: 0, cotMin: null },
      ],
    });
    assert.equal(solved.feasible, true);

    const transitions = computeLegDaylightTransitions('2026-11-06T22:00:00+07:00', solved.legs);
    const allKinds = Array.from(transitions.values()).flat();
    assert.ok(allKinds.includes('sunrise'), 'Expected overnight ultra to flag a sunrise leg');

    const splits5k = computeFixedIntervalSplits(solved.intervals, smoothed, 5);
    assert.equal(splits5k.length, 4);
    assert.equal(splits5k[0]!.fromKm, 0);
    assert.equal(splits5k[0]!.toKm, 5);
    assert.equal(splits5k[3]!.toKm, 20);
    const sumSplitSec = splits5k.reduce((acc, s) => acc + s.splitSec, 0);
    assert.ok(Math.abs(sumSplitSec - 20 * 3600) <= 10);
  });

  it('inverts target finish time to realistic 10K road benchmark and asymmetric range', () => {
    const tenK = estimateEquivalent10kSeconds(17 * 3600, 100, 5000);
    assert.ok(tenK !== null && tenK > 2400 && tenK < 4500, `Unexpected 10K eq: ${tenK}s`);

    const range = computeFinishTimeRange(17 * 3600);
    assert.ok(range !== null);
    assert.ok(range.fastSec < 17 * 3600);
    assert.ok(range.slowSec > 17 * 3600);
  });

  it('suggests climate presets from weather and computes prorated hourly fueling timeline', () => {
    const coolHint = suggestClimatePresetFromWeather({
      status: 'ok',
      message: null,
      forecastDate: '2026-12-22',
      isPreviewDate: false,
      slots: [
        {
          label: 'Start',
          km: 0,
          elevationM: 2200,
          arrivalClock: '06:00',
          temperatureC: 11.5,
          precipitationProbPct: 20,
          precipitationMm: 0,
          windKmh: 10,
          weatherCode: 1,
          condition: 'Partly Cloudy',
          icon: 'partly_cloudy_day',
        },
      ],
    });
    assert.equal(coolHint?.preset, 'cool');

    const schedule = computeHourlyFuelingSchedule(
      3.5 * 3600,
      { carbsPerHr: 60, fluidsMlPerHr: 600, sodiumMgPerHr: 600, solidFoodShare: 0.3 },
      '2026-12-22T06:00:00+07:00',
    );
    assert.equal(schedule.length, 4);
    assert.equal(schedule[0]!.carbsGrams, 60);
    assert.equal(schedule[3]!.carbsGrams, 30); // prorated final 30 min
    assert.equal(schedule[0]!.clockLabel, '06:00–07:00');
    assert.equal(schedule[3]!.cumCarbsGrams, 210);
  });
});
