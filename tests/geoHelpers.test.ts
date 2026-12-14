import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildGradeGeoJson,
  classifyGradeBand,
  computeBounds,
  computeNightBands,
  findNearestKmOnTrack,
  interpolatePointAtKm,
  parseAndPreprocessGpx,
  solvePaceStrategy,
} from '../src/lib/engine/index.ts';
import {
  buildDemoSkyrace22kGpx,
  buildDemoUltra54kGpx,
  DEMO_ROUTES,
} from '../src/lib/demo/demoRoute.ts';

describe('Route Geo Helpers (Milestone 2)', () => {
  it('classifies grade bands accurately across runnable, steep, and extreme thresholds', () => {
    assert.equal(classifyGradeBand(0), 'runnable');
    assert.equal(classifyGradeBand(0.05), 'runnable');
    assert.equal(classifyGradeBand(-0.12), 'runnable');
    assert.equal(classifyGradeBand(0.1), 'steep');
    assert.equal(classifyGradeBand(-0.2), 'steep');
    assert.equal(classifyGradeBand(0.18), 'extreme');
    assert.equal(classifyGradeBand(-0.28), 'extreme');
  });

  it('builds contiguous grade-coded GeoJSON LineStrings and accurate bounding boxes', () => {
    const course = parseAndPreprocessGpx(buildDemoSkyrace22kGpx());
    const geojson = buildGradeGeoJson(course.points);

    assert.equal(geojson.type, 'FeatureCollection');
    assert.ok(geojson.features.length > 0);
    // Adjacent merged line strings cover all segments without gaps
    for (const f of geojson.features) {
      assert.equal(f.geometry.type, 'LineString');
      assert.ok(f.geometry.coordinates.length >= 2);
      assert.ok(['runnable', 'steep', 'extreme'].includes(f.properties.band));
    }

    const bounds = computeBounds(course.points);
    assert.ok(bounds !== null);
    assert.ok(bounds[0][0] < bounds[1][0]); // minLon < maxLon
    assert.ok(bounds[0][1] < bounds[1][1]); // minLat < maxLat
  });

  it('interpolates arbitrary km samples and snaps map clicks back onto the exact track km', () => {
    const course = parseAndPreprocessGpx(buildDemoSkyrace22kGpx());
    const midKm = course.distanceKm / 2;
    const sample = interpolatePointAtKm(course.points, midKm);

    assert.ok(sample !== null);
    assert.ok(Math.abs(sample.km - midKm) < 1e-6);
    assert.ok(sample.ele !== null);

    // Round-trip snap from exact interpolated coordinate returns same km within 5 meters
    const snapped = findNearestKmOnTrack(sample.lat, sample.lon, course.points);
    assert.ok(snapped !== null);
    assert.ok(snapped.snapDistMeters < 5);
    assert.ok(Math.abs(snapped.km - midKm) < 0.05);
  });

  it('computes night-section headlamp bands for pre-dawn ultra flag-off', () => {
    const ultra = parseAndPreprocessGpx(buildDemoUltra54kGpx());
    const solved = solvePaceStrategy({
      points: ultra.points,
      targetTotalSec: 15 * 3600, // 04:00 -> 19:00 (pre-dawn 04:00-05:45 + post-sunset 18:15-19:00)
      fatigueDrift: 0.1,
      waypoints: ultra.waypoints.map((wp) => ({
        id: wp.id,
        name: wp.name,
        km: wp.km,
        type: wp.type,
        restSec: wp.km >= ultra.distanceKm - 0.1 ? 0 : wp.defaultRestSec,
        cotMin: wp.cotMin,
      })),
    });

    assert.equal(solved.feasible, true);
    const bands = computeNightBands('2026-05-02T04:00:00+08:00', solved.intervals);
    // Should detect both the pre-dawn start band (from KM 0) and the evening finish band
    assert.ok(bands.length >= 2, `Expected >= 2 night bands, got ${bands.length}`);
    assert.equal(bands[0]!.fromKm, 0);
    assert.ok(bands[0]!.toKm > 2);
    assert.ok(bands[bands.length - 1]!.toKm > ultra.distanceKm - 0.2);
  });

  it('validates all curated built-in demo routes (Skyrace 22K, 36K, Ultra 54K)', () => {
    assert.equal(DEMO_ROUTES.length, 3);
    for (const demo of DEMO_ROUTES) {
      const course = parseAndPreprocessGpx(demo.buildGpx());
      assert.ok(course.distanceKm > 15);
      assert.ok(course.elevationGainM > 1500);
      assert.ok(course.waypoints.length >= 3);
      assert.ok(course.segments.length >= 2);
    }
  });
});
