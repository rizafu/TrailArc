import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  classifyWaypointType,
  detectCourseSegments,
  extractCotMinutesFromText,
  GpxParseError,
  haversineMeters,
  parseAndPreprocessGpx,
  parseGpxXml,
  resampleTrack,
  smoothElevation,
} from '../src/lib/engine/index.ts';
import type { RawTrackPoint } from '../src/lib/types/domain.ts';
import { buildDemoMountain36kGpx } from '../src/lib/demo/demoRoute.ts';

/** Helper: builds a straight north-heading synthetic track with known meter distance and elevation fn. */
function makeStraightTrack(
  totalMeters: number,
  rawStepMeters: number,
  eleFn: (distMeters: number) => number | null,
): RawTrackPoint[] {
  const startLat = -8.0;
  const startLon = 116.5;
  const degPerMeter = 1 / 111_194.9266; // matches spherical R = 6,371,000 m
  const pts: RawTrackPoint[] = [];
  for (let d = 0; d <= totalMeters; d += rawStepMeters) {
    pts.push({
      lat: startLat + d * degPerMeter,
      lon: startLon,
      ele: eleFn(d),
    });
  }
  if (pts[pts.length - 1]!.lat !== startLat + totalMeters * degPerMeter) {
    pts.push({
      lat: startLat + totalMeters * degPerMeter,
      lon: startLon,
      ele: eleFn(totalMeters),
    });
  }
  return pts;
}

describe('Haversine & 100m Resampler', () => {
  it('computes accurate great-circle Haversine distance', () => {
    // 1 degree of latitude on a 6,371 km sphere is ~111,194.93 m
    const d = haversineMeters(0, 0, 1, 0);
    assert.ok(Math.abs(d - 111_194.93) < 5);
    assert.equal(haversineMeters(-8.3686, 116.5269, -8.3686, 116.5269), 0);
  });

  it('resamples irregular raw trackpoints into uniform 100m intervals preserving exact endpoints', () => {
    const raw = makeStraightTrack(1050, 350, (d) => 1000 + d * 0.1);
    const resampled = resampleTrack(raw, 100);

    // 0, 100, 200, ..., 1000, 1050 -> 12 points
    assert.equal(resampled.length, 12);
    assert.equal(resampled[0]!.cumDistMeters, 0);
    for (let i = 1; i < resampled.length - 1; i++) {
      assert.ok(Math.abs(resampled[i]!.distMeters - 100) < 1e-6);
      assert.ok(Math.abs(resampled[i]!.cumDistMeters - i * 100) < 1e-6);
    }
    const last = resampled[resampled.length - 1]!;
    assert.ok(Math.abs(last.cumDistMeters - 1050) < 0.5);
    assert.ok(Math.abs(last.distMeters - 50) < 0.5);
    // Interpolated elevation at 500m should be 1050m
    assert.ok(resampled[5]!.rawEle !== null);
    assert.ok(Math.abs(resampled[5]!.rawEle! - 1050) < 0.5);
  });

  it('handles tracks with missing elevation cleanly without NaN', () => {
    const raw = makeStraightTrack(500, 250, () => null);
    const resampled = resampleTrack(raw, 100);
    const smoothed = smoothElevation(resampled, 200);
    assert.equal(smoothed.length, 6);
    for (const pt of smoothed) {
      assert.equal(pt.ele, null);
      assert.equal(pt.grade, 0);
    }
  });
});

describe('200m Elevation Smoother, Grade Clamping & Segment Detection', () => {
  it('applies a 200m centered moving average that reduces single-point elevation spikes', () => {
    // 1000m flat track at 1000m with a +30m GPS altitude spike at 500m
    const raw = makeStraightTrack(1000, 100, (d) => (Math.abs(d - 500) < 1 ? 1030 : 1000));
    const resampled = resampleTrack(raw, 100);
    const smoothed = smoothElevation(resampled, 200);

    // At 500m, window [400m, 500m, 600m] averages (1000 + 1030 + 1000) / 3 = 1010m
    assert.ok(smoothed[5]!.ele !== null);
    assert.ok(Math.abs(smoothed[5]!.ele! - 1010) < 0.5);
    // Away from spike (e.g. 200m), remains 1000m
    assert.ok(Math.abs(smoothed[2]!.ele! - 1000) < 1e-6);
  });

  it('clamps extreme vertical cliff grades to [-0.45, 0.45]', () => {
    // +100% uphill cliff then -100% downhill cliff
    const raw = makeStraightTrack(600, 100, (d) => {
      if (d <= 300) return 1000 + d; // +1.00 grade
      return 1300 - (d - 300); // -1.00 grade
    });
    const resampled = resampleTrack(raw, 100);
    const smoothed = smoothElevation(resampled, 200);

    for (const pt of smoothed) {
      assert.ok(pt.grade <= 0.45 + 1e-9);
      assert.ok(pt.grade >= -0.45 - 1e-9);
    }
    assert.ok(smoothed.some((p) => Math.abs(p.grade - 0.45) < 1e-6));
    assert.ok(smoothed.some((p) => Math.abs(p.grade + 0.45) < 1e-6));
  });

  it('auto-detects climb, flat, and descent segments', () => {
    // 1 km climb (+10%), 1 km flat (0%), 1 km descent (-10%)
    const raw = makeStraightTrack(3000, 100, (d) => {
      if (d <= 1000) return 1000 + d * 0.1;
      if (d <= 2000) return 1100;
      return 1100 - (d - 2000) * 0.1;
    });
    const smoothed = smoothElevation(resampleTrack(raw, 100), 200);
    const segments = detectCourseSegments(smoothed);

    assert.equal(segments.length, 3);
    assert.equal(segments[0]!.kind, 'climb');
    assert.equal(segments[1]!.kind, 'flat');
    assert.equal(segments[2]!.kind, 'descent');
  });
});

describe('GPX Parser & Automatic <wpt> Extraction', () => {
  it('classifies GPX waypoint types and parses embedded COT strings', () => {
    assert.equal(classifyWaypointType('WS 1 Pos 2'), 'water');
    assert.equal(classifyWaypointType('AS 2 Pelawangan', 'Aid Station'), 'aid');
    assert.equal(classifyWaypointType('Camp 3 Drop Bag'), 'drop_bag');
    assert.equal(classifyWaypointType('Village Crew Access'), 'crew');
    assert.equal(classifyWaypointType('CP 4 Ridge'), 'checkpoint');

    assert.equal(extractCotMinutesFromText('Water station. COT 4:30'), 270);
    assert.equal(extractCotMinutesFromText('Cutoff COT 8h 15m'), 495);
    assert.equal(extractCotMinutesFromText('COT 900 min'), 900);
    assert.equal(extractCotMinutesFromText('No cutoff mentioned'), null);
  });

  it('parses the synthetic 36K demo GPX, extracts & snaps all 4 <wpt> tags, and preprocesses cleanly', () => {
    const xml = buildDemoMountain36kGpx();
    const parsed = parseGpxXml(xml);

    assert.equal(parsed.name, 'TrailArc Demo — Volcanic Ridge 36K');
    assert.equal(parsed.hasElevation, true);
    assert.equal(parsed.waypoints.length, 4);
    assert.ok(Math.abs(parsed.rawDistanceKm - 36.0) < 0.8);

    // Waypoints are sorted monotonically by km and snapped closely onto the track
    assert.equal(parsed.waypoints[0]!.type, 'water');
    assert.equal(parsed.waypoints[0]!.cotMin, 270);
    assert.equal(parsed.waypoints[1]!.type, 'drop_bag'); // desc mentions "drop bag access"
    assert.equal(parsed.waypoints[1]!.cotMin, 480);
    assert.equal(parsed.waypoints[2]!.type, 'water');
    assert.equal(parsed.waypoints[2]!.cotMin, 690);
    assert.equal(parsed.waypoints[3]!.cotMin, 900);

    for (let i = 1; i < parsed.waypoints.length; i++) {
      assert.ok(parsed.waypoints[i]!.km >= parsed.waypoints[i - 1]!.km);
      assert.ok(parsed.waypoints[i]!.snapDistMeters < 20);
    }

    const course = parseAndPreprocessGpx(xml);
    assert.ok(course.points.length > 350);
    assert.ok(course.elevationGainM > 1800);
    assert.ok(course.elevationLossM > 1800);
    assert.ok(course.segments.length >= 2);
  });

  it('handles multi-segment <trkseg> GPX tracks and disambiguates out-and-back waypoints via KM hints', () => {
    const multiSegGpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
  <wpt lat="-8.000000" lon="116.500000"><name>AS 1 Outbound (KM 0.5)</name></wpt>
  <wpt lat="-8.004500" lon="116.500000"><name>AS 2 Return (KM 1.5)</name></wpt>
  <trk>
    <name>Multi-Seg Out-and-Back</name>
    <trkseg>
      <trkpt lat="-8.000000" lon="116.500000"><ele>1000</ele></trkpt>
      <trkpt lat="-8.009000" lon="116.500000"><ele>1100</ele></trkpt>
    </trkseg>
    <trkseg>
      <trkpt lat="-8.009000" lon="116.500000"><ele>1100</ele></trkpt>
      <trkpt lat="-8.000000" lon="116.500000"><ele>1000</ele></trkpt>
    </trkseg>
  </trk>
</gpx>`;
    const parsed = parseGpxXml(multiSegGpx);
    assert.equal(parsed.name, 'Multi-Seg Out-and-Back');
    assert.equal(parsed.trackPoints.length, 4);
    assert.ok(Math.abs(parsed.rawDistanceKm - 2.0) < 0.05);
    assert.equal(parsed.waypoints.length, 2);
    // Return waypoint at midpoint lat (-8.0045) with KM 1.5 hint should snap to the return leg (~1.5 km), not 0.5 km
    assert.ok(Math.abs(parsed.waypoints[1]!.km - 1.5) < 0.05);
  });

  it('strips UTF-8 BOM cleanly on Garmin Desktop App GPX exports', () => {
    const bomGpx = `\uFEFF<?xml version="1.0" encoding="utf-8"?><gpx version="1.1" creator="Garmin Desktop App" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>BOM Track</name><trkseg><trkpt lat="-7.94" lon="112.93"><ele>2100</ele></trkpt><trkpt lat="-7.95" lon="112.94"><ele>2250</ele></trkpt></trkseg></trk></gpx>`;
    const parsed = parseGpxXml(bomGpx);
    assert.equal(parsed.name, 'BOM Track');
    assert.equal(parsed.trackPoints.length, 2);
  });

  it('throws GpxParseError on invalid or empty GPX input', () => {
    assert.throws(() => parseGpxXml(''), GpxParseError);
    assert.throws(() => parseGpxXml('<notgpx></notgpx>'), GpxParseError);
    assert.throws(
      () =>
        parseGpxXml(
          '<gpx version="1.1"><trk><trkseg><trkpt lat="0" lon="0"></trkpt></trkseg></trk></gpx>',
        ),
      GpxParseError,
    );
  });
});
