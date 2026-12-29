import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ResampledPoint, SolvedInterval, SolvedLeg } from '../types/domain.ts';
import {
  buildElevationSilhouette,
  computeCorridorTileUrls,
  computeRaceDayStatus,
  evaluateGpsFix,
  lonLatToTileXY,
  OFF_COURSE_THRESHOLD_METERS,
} from './raceDay.ts';

function makeTrack(): ResampledPoint[] {
  // 20 points (~2 km) moving north near Mount Rinjani (-8.3686, 116.5269)
  return Array.from({ length: 21 }, (_, i) => ({
    index: i,
    lat: -8.3686 + i * 0.0009,
    lon: 116.5269,
    rawEle: 1200 + i * 10,
    ele: 1200 + i * 10,
    distMeters: i === 0 ? 0 : 100,
    cumDistMeters: i * 100,
    grade: 0.1,
  }));
}

describe('Race-Day Companion Engine (raceDay.ts)', () => {
  it('computes bounded deduplicated OpenTopoMap corridor tiles along a route', () => {
    const pts = makeTrack();
    const tile = lonLatToTileXY(116.5269, -8.3686, 12);
    assert.ok(tile.x > 0 && tile.y > 0);

    const urls = computeCorridorTileUrls(pts, { zooms: [11, 12, 13], maxTiles: 50 });
    assert.ok(urls.length > 0 && urls.length <= 50);
    assert.equal(new Set(urls).size, urls.length);
    assert.ok(urls[0]?.startsWith('https://a.tile.opentopomap.org/11/'));
  });

  it('snaps live GPS coordinates onto the track and detects off-course drift > 100m', () => {
    const pts = makeTrack();
    // On-course near KM 1.0 (index 10)
    const onCourse = evaluateGpsFix(-8.3686 + 10 * 0.0009, 116.5269, 8, pts, 1000);
    assert.ok(onCourse !== null);
    assert.equal(onCourse?.isOffCourse, false);
    assert.ok(Math.abs((onCourse?.snappedKm ?? 0) - 1.0) < 0.05);

    // Off-course ~220m east (+0.002 deg lon)
    const offCourse = evaluateGpsFix(-8.3686 + 10 * 0.0009, 116.5289, 12, pts, 2000);
    assert.ok(offCourse !== null);
    assert.equal(offCourse?.isOffCourse, true);
    assert.ok((offCourse?.offCourseMeters ?? 0) > OFF_COURSE_THRESHOLD_METERS);
  });

  it('tracks live check-ins, aid-station rest countdown, ahead/behind delta, and COT buffer', () => {
    const legs: SolvedLeg[] = [
      {
        index: 0,
        fromName: 'Start',
        toName: 'WS 1 Pos 2',
        waypointId: 'ws-1',
        waypointType: 'water',
        fromKm: 0,
        toKm: 10,
        distKm: 10,
        gainM: 800,
        lossM: 100,
        avgGrade: 0.07,
        movingSec: 3600,
        restSec: 300,
        avgPaceSecPerKm: 360,
        arrivalSec: 3600,
        departureSec: 3900,
        cotSec: 5400,
        cotMarginSec: 1500,
        cotStatus: 'safe',
        hasLockedOverride: false,
        avgTerrainMult: 1,
      },
      {
        index: 1,
        fromName: 'WS 1 Pos 2',
        toName: 'Finish',
        waypointId: null,
        waypointType: 'finish',
        fromKm: 10,
        toKm: 20,
        distKm: 10,
        gainM: 400,
        lossM: 1100,
        avgGrade: -0.07,
        movingSec: 3600,
        restSec: 0,
        avgPaceSecPerKm: 360,
        arrivalSec: 7500,
        departureSec: 7500,
        cotSec: 9000,
        cotMarginSec: 1500,
        cotStatus: 'safe',
        hasLockedOverride: false,
        avgTerrainMult: 1,
      },
    ];
    const intervals: SolvedInterval[] = [];

    // Runner checked in at WS 1 at 3300s (5 min ahead of 3600s ETA) and clock is now 3420s (2 min into 5 min rest)
    const status = computeRaceDayStatus(
      legs,
      intervals,
      3420,
      [
        {
          legIndex: 0,
          name: 'WS 1 Pos 2',
          km: 10,
          arrivedElapsedSec: 3300,
          departedElapsedSec: null,
        },
      ],
      null,
    );

    assert.equal(status.completedCount, 1);
    assert.equal(status.nextLeg?.toName, 'Finish');
    assert.equal(status.aheadBehindSec, -300); // 5 min ahead
    assert.equal(status.activeRestElapsedSec, 120);
    assert.equal(status.activeRestRemainingSec, 180);
    assert.equal(status.liveCotBufferSec, 9000 - 3420);
    assert.equal(status.liveCotStatus, 'safe');
  });

  it('builds elevation silhouette SVG coordinates with summit peak, CP dots, and runner dot', () => {
    const pts = makeTrack();
    const sil = buildElevationSilhouette(pts, [], [], null, 1.0, 320, 76);
    assert.ok(sil !== null);
    assert.equal(sil?.minEleM, 1200);
    assert.equal(sil?.maxEleM, 1400);
    assert.ok((sil?.linePoints.length ?? 0) > 10);
    assert.ok(sil?.areaPath.startsWith('M '));
    assert.ok(sil?.runnerX !== null && sil?.runnerY !== null);
  });
});
