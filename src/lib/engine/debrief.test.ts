import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RawTrackPoint } from '../types/domain.ts';
import {
  computeFadeAnalysis,
  evaluateRaceDebrief,
  extractDebriefPlanFromJson,
  type DebriefPlanInput,
} from './debrief.ts';
import { preprocessParsedGpx } from './trackPreprocessor.ts';

function buildSimulatedRacePoints(options: {
  firstHalfStepSec: number;
  secondHalfStepSec: number;
  aidStopSec?: number;
}): RawTrackPoint[] {
  const startMs = Date.parse('2026-06-01T05:00:00Z');
  const pts: RawTrackPoint[] = [];
  let tMs = startMs;
  // 40 steps of ~100m each = ~4.0 km course: 0-2km climb (+10%), 2-4km climb (+10%)
  for (let i = 0; i <= 40; i++) {
    if (i > 0) {
      const stepSec = i <= 20 ? options.firstHalfStepSec : options.secondHalfStepSec;
      tMs += stepSec * 1000;
      if (i === 20 && options.aidStopSec && options.aidStopSec > 0) {
        // Insert an aid station pause at ~2.0 km
        pts.push({
          lat: -7.9 + i * 0.0009,
          lon: 112.95,
          ele: 1000 + i * 10,
          time: new Date(tMs).toISOString(),
        });
        tMs += options.aidStopSec * 1000;
      }
    }
    pts.push({
      lat: -7.9 + i * 0.0009,
      lon: 112.95,
      ele: 1000 + i * 10,
      time: new Date(tMs).toISOString(),
    });
  }
  return pts;
}

describe('Post-Race Debrief Engine (debrief.ts)', () => {
  it('computes Plan vs. Actual deltas, aid-station overage, VAM fade, and deterministic insights', () => {
    // 1st half fast (40s/100m -> 900 m/hr VAM), 2nd half faded (60s/100m -> 600 m/hr VAM = 33% drop),
    // plus a 480s (8 min) stop at WS 1 where only 180s (3 min) was planned.
    const rawPts = buildSimulatedRacePoints({
      firstHalfStepSec: 40,
      secondHalfStepSec: 60,
      aidStopSec: 480,
    });

    const course = preprocessParsedGpx({
      name: 'Simulated Mountain 4K',
      description: null,
      trackPoints: rawPts,
      waypoints: [],
      rawDistanceKm: 4.0,
      hasElevation: true,
    });

    const plan: DebriefPlanInput = {
      id: 'sim-4k',
      planName: 'Mountain 4K Sub-35m',
      targetTotalSec: 1800, // 30 min planned
      fatigueDrift: 0.05,
      altitudeAcclimatization: 'lowland',
      waypoints: [
        {
          id: 'ws-1',
          name: 'WS 1 Ridge',
          km: 2.0,
          type: 'water',
          restSec: 180,
          cotMin: 30,
        },
      ],
      segmentOverrides: [],
      plannedDistKm: 4.0,
    };

    const debrief = evaluateRaceDebrief(plan, course, rawPts);
    assert.equal(debrief.legs.length, 2);
    assert.ok(debrief.finishDeltaSec > 600, 'Expected actual finish to be slower than 30m plan');
    assert.ok(debrief.legs[0]!.actualStoppedSec >= 470, 'Expected WS 1 pause to be detected');
    assert.ok(debrief.restDeltaSec >= 290, 'Expected excess rest time over 3m budget');
    assert.ok((debrief.fade.vamDecayPct ?? 0) > 25, 'Expected >25% VAM decay in second half');
    assert.ok(
      debrief.insights.some((ins) => ins.id === 'vam-decay'),
      'Expected deterministic VAM decay insight',
    );
    assert.ok(
      debrief.insights.some((ins) => ins.id === 'rest-over'),
      'Expected deterministic aid-station rest overage insight',
    );
    assert.equal(debrief.deltaSeries.length, 3); // [0,0], WS 1, Finish
  });

  it('rejects planned routes without timestamps cleanly', () => {
    const noTimePts: RawTrackPoint[] = Array.from({ length: 20 }, (_, i) => ({
      lat: -7.9 + i * 0.0009,
      lon: 112.95,
      ele: 1000 + i * 10,
    }));
    const course = preprocessParsedGpx({
      name: 'Planned Only',
      description: null,
      trackPoints: noTimePts,
      waypoints: [],
      rawDistanceKm: 2.0,
      hasElevation: true,
    });
    const plan: DebriefPlanInput = {
      id: null,
      planName: 'Test Plan',
      targetTotalSec: 1800,
      fatigueDrift: 0.08,
      altitudeAcclimatization: 'lowland',
      waypoints: [],
      segmentOverrides: [],
      plannedDistKm: 2.0,
    };

    assert.throws(
      () => evaluateRaceDebrief(plan, course, noTimePts),
      /no recorded timestamps/i,
    );
  });

  it('extracts DebriefPlanInput from .trailarc.json backup or raw PacePlan JSON', () => {
    const backup = {
      version: 2,
      activePlan: {
        planName: 'Rinjani 60K Sub-14h',
        targetTotalSec: 50400,
        fatigueDrift: 0.1,
        altitudeAcclimatization: 'lowland',
        waypoints: [],
        segmentOverrides: [],
      },
    };
    const extracted = extractDebriefPlanFromJson(backup);
    assert.equal(extracted.planName, 'Rinjani 60K Sub-14h');
    assert.equal(extracted.targetTotalSec, 50400);
    assert.equal(extracted.fatigueDrift, 0.1);

    const fadeEmpty = computeFadeAnalysis([]);
    assert.equal(fadeEmpty.vamDecayPct, null);
  });
});
