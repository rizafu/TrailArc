import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deflateRawSync, gzipSync } from 'node:zlib';
import type { RawTrackPoint } from '../types/domain.ts';
import { computeRecordedActivityStats } from './activityStats.ts';
import {
  parseFitBuffer,
  parseTcxXml,
  parseWatchFileBuffer,
  stripWatchFileExtension,
} from './watchFileParser.ts';

function buildSampleTcxXml(): string {
  const points: string[] = [];
  const startMs = Date.parse('2026-06-01T06:00:00Z');
  // 20 points climbing 12% grade at ~2 m/s (100m apart, +12m each, 50s each)
  for (let i = 0; i < 20; i++) {
    const lat = -7.9 + i * 0.0009; // ~100m per step
    const lon = 112.95;
    const ele = 1000 + i * 12;
    const time = new Date(startMs + i * 50_000).toISOString();
    points.push(`
      <Trackpoint>
        <Time>${time}</Time>
        <Position>
          <LatitudeDegrees>${lat.toFixed(6)}</LatitudeDegrees>
          <LongitudeDegrees>${lon.toFixed(6)}</LongitudeDegrees>
        </Position>
        <AltitudeMeters>${ele.toFixed(1)}</AltitudeMeters>
      </Trackpoint>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">
  <Courses>
    <Course>
      <Name>Bromo Climb TCX</Name>
      <Track>${points.join('')}</Track>
      <CoursePoint>
        <Name>WS 1 Savana</Name>
        <PointType>Water</PointType>
        <Position>
          <LatitudeDegrees>${(-7.9 + 10 * 0.0009).toFixed(6)}</LatitudeDegrees>
          <LongitudeDegrees>112.950000</LongitudeDegrees>
        </Position>
      </CoursePoint>
    </Course>
  </Courses>
</TrainingCenterDatabase>`;
}

function buildMinimalFitFile(): Uint8Array {
  // Build a valid FIT file with 1 Definition Message (globalMsg 20 = record: ts, lat, lon, alt)
  // and 15 Data Messages climbing steadily.
  const dataChunks: number[] = [];

  // Definition message: local=0, reserved=0, arch=0 (LE), globalMsg=20 (LE), 4 fields
  dataChunks.push(
    0x40, // record header: definition, local 0
    0x00, // reserved
    0x00, // little-endian
    20,
    0, // global msg 20 (record)
    4, // 4 fields
    253,
    4,
    0x86, // timestamp (uint32)
    0,
    4,
    0x85, // position_lat (sint32)
    1,
    4,
    0x85, // position_long (sint32)
    2,
    2,
    0x84, // altitude (uint16)
  );

  const degToSemi = 2_147_483_648 / 180;
  const baseTs = 1_100_000_000; // FIT seconds since 1989-12-31

  for (let i = 0; i < 15; i++) {
    const rec = new ArrayBuffer(1 + 4 + 4 + 4 + 2);
    const dv = new DataView(rec);
    dv.setUint8(0, 0x00); // data message, local 0
    dv.setUint32(1, baseTs + i * 40, true);
    dv.setInt32(5, Math.round((-8.36 + i * 0.0009) * degToSemi), true);
    dv.setInt32(9, Math.round(116.52 * degToSemi), true);
    // altitude = (val / 5) - 500 -> val = (ele + 500) * 5
    dv.setUint16(13, Math.round((1500 + i * 10 + 500) * 5), true);
    dataChunks.push(...new Uint8Array(rec));
  }

  const dataBytes = new Uint8Array(dataChunks);
  const header = new Uint8Array(14);
  const hView = new DataView(header.buffer);
  hView.setUint8(0, 14); // header size
  hView.setUint8(1, 0x20); // protocol version
  hView.setUint16(2, 2100, true); // profile version
  hView.setUint32(4, dataBytes.length, true);
  header[8] = 0x2e; // .
  header[9] = 0x46; // F
  header[10] = 0x49; // I
  header[11] = 0x54; // T
  hView.setUint16(12, 0, true); // CRC placeholder

  const out = new Uint8Array(header.length + dataBytes.length + 2);
  out.set(header, 0);
  out.set(dataBytes, header.length);
  return out;
}

function buildMinimalZip(entryName: string, content: Uint8Array, deflate = true): Uint8Array {
  const nameBytes = new TextEncoder().encode(entryName);
  const compressed = deflate ? new Uint8Array(deflateRawSync(content)) : content;
  const method = deflate ? 8 : 0;

  // Local file header (30 + nameLen)
  const lh = new Uint8Array(30 + nameBytes.length);
  const lhView = new DataView(lh.buffer);
  lhView.setUint32(0, 0x04034b50, true);
  lhView.setUint16(4, 20, true);
  lhView.setUint16(8, method, true);
  lhView.setUint32(18, compressed.length, true);
  lhView.setUint32(22, content.length, true);
  lhView.setUint16(26, nameBytes.length, true);
  lh.set(nameBytes, 30);

  const cdOffset = lh.length + compressed.length;

  // Central directory header (46 + nameLen)
  const cd = new Uint8Array(46 + nameBytes.length);
  const cdView = new DataView(cd.buffer);
  cdView.setUint32(0, 0x02014b50, true);
  cdView.setUint16(4, 20, true);
  cdView.setUint16(6, 20, true);
  cdView.setUint16(10, method, true);
  cdView.setUint32(20, compressed.length, true);
  cdView.setUint32(24, content.length, true);
  cdView.setUint16(28, nameBytes.length, true);
  cdView.setUint32(42, 0, true); // local header offset
  cd.set(nameBytes, 46);

  // EOCD (22 bytes)
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(8, 1, true);
  eocdView.setUint16(10, 1, true);
  eocdView.setUint32(12, cd.length, true);
  eocdView.setUint32(16, cdOffset, true);

  const zip = new Uint8Array(lh.length + compressed.length + cd.length + eocd.length);
  zip.set(lh, 0);
  zip.set(compressed, lh.length);
  zip.set(cd, cdOffset);
  zip.set(eocd, cdOffset + cd.length);
  return zip;
}

describe('watchFileParser & activityStats', () => {
  it('strips nested watch file extensions cleanly', () => {
    assert.equal(stripWatchFileExtension('rinjani-60k.gpx.gz'), 'rinjani-60k');
    assert.equal(stripWatchFileExtension('garmin_export.fit.zip'), 'garmin_export');
    assert.equal(stripWatchFileExtension('course.TCX'), 'course');
  });

  it('parses TCX XML trackpoints, CoursePoints, and computes recorded activity stats', async () => {
    const tcx = buildSampleTcxXml();
    const parsed = parseTcxXml(tcx);
    assert.equal(parsed.name, 'Bromo Climb TCX');
    assert.equal(parsed.trackPoints.length, 20);
    assert.equal(parsed.waypoints.length, 1);
    assert.equal(parsed.waypoints[0]?.type, 'water');

    const bytes = new TextEncoder().encode(tcx);
    const course = await parseWatchFileBuffer(bytes, 'bromo.tcx');
    assert.equal(course.sourceFormat, 'tcx');
    assert.ok(course.activityStats !== null && course.activityStats !== undefined);
    assert.ok((course.activityStats?.climbingVamMPerHr ?? 0) > 700);
    assert.ok((course.activityStats?.actualGapSecPerKm ?? 0) > 150);
  });

  it('parses binary Garmin/COROS .fit files with timestamps and elevation', async () => {
    const fitBytes = buildMinimalFitFile();
    const parsed = parseFitBuffer(fitBytes, 'Rinjani FIT');
    assert.equal(parsed.trackPoints.length, 15);
    assert.equal(parsed.hasElevation, true);
    assert.ok(parsed.trackPoints[0]?.ele !== null);
    assert.ok(Math.abs((parsed.trackPoints[0]?.ele ?? 0) - 1500) < 1);

    const course = await parseWatchFileBuffer(fitBytes, 'rinjani_activity.fit');
    assert.equal(course.sourceFormat, 'fit');
    assert.ok(course.distanceKm > 1.2);
    assert.ok(course.activityStats !== null && course.activityStats !== undefined);
    assert.ok((course.activityStats?.climbingVamMPerHr ?? 0) > 800);
  });

  it('unwraps .gz and .zip archives transparently', async () => {
    const tcxBytes = new TextEncoder().encode(buildSampleTcxXml());
    const gzBytes = new Uint8Array(gzipSync(tcxBytes));
    const fromGz = await parseWatchFileBuffer(gzBytes, 'activity.tcx.gz');
    assert.equal(fromGz.sourceFormat, 'tcx');
    assert.ok(fromGz.distanceKm > 1.5);

    const fitBytes = buildMinimalFitFile();
    const zipBytes = buildMinimalZip('activity/rinjani.fit', fitBytes, true);
    const fromZip = await parseWatchFileBuffer(zipBytes, 'strava_export.zip');
    assert.equal(fromZip.sourceFormat, 'fit');
    assert.ok(fromZip.distanceKm > 1.2);
  });

  it('detects stopped/aid-station pauses and separates Moving vs Elapsed time', () => {
    const startMs = Date.parse('2026-07-01T05:00:00Z');
    const pts: RawTrackPoint[] = [];
    // 10 min moving climb (12 points, 50s each, ~100m, +10m)
    for (let i = 0; i < 12; i++) {
      pts.push({
        lat: -7.9 + i * 0.0009,
        lon: 112.95,
        ele: 1000 + i * 10,
        time: new Date(startMs + i * 50_000).toISOString(),
      });
    }
    // 5 min stopped pause at aid station (300s gap at same coordinates)
    const afterPauseMs = startMs + 11 * 50_000 + 300_000;
    // 10 min moving descent (12 points, 50s each, ~100m, -10m)
    for (let i = 0; i < 12; i++) {
      pts.push({
        lat: -7.9 + (11 + i) * 0.0009,
        lon: 112.95,
        ele: 1110 - i * 10,
        time: new Date(afterPauseMs + i * 50_000).toISOString(),
      });
    }

    const stats = computeRecordedActivityStats(pts);
    assert.ok(stats !== null);
    assert.ok((stats?.stoppedSec ?? 0) >= 295);
    assert.ok((stats?.elapsedSec ?? 0) > (stats?.movingSec ?? 0) + 290);
    assert.ok((stats?.climbingVamMPerHr ?? 0) > 600);
    assert.ok((stats?.descentMPerHr ?? 0) > 600);
  });

  it('returns null activityStats for planned routes without timestamps', () => {
    const pts: RawTrackPoint[] = Array.from({ length: 20 }, (_, i) => ({
      lat: -7.9 + i * 0.0009,
      lon: 112.95,
      ele: 1000 + i * 10,
    }));
    assert.equal(computeRecordedActivityStats(pts), null);
  });
});
