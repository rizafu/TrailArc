#!/usr/bin/env node
/**
 * Precomputes compact real elevation sparkline profiles for all hosted GPX tracks
 * in public/gpx/*.gpx and writes them to public/data/gpx-profiles.json.
 *
 * Output schema keyed by canonical gpxUrl ("./gpx/<filename>.gpx"):
 *   {
 *     samples: number[], // 36 evenly-spaced elevation samples by cumulative distance (m)
 *     minM: number,      // minimum track elevation (m)
 *     maxM: number,      // true summit / peak track elevation (m)
 *     peakIdx: number    // index into samples[] corresponding to peak position
 *   }
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOMParser } from '@xmldom/xmldom';
import { gpx as gpxToGeoJSON } from '@tmcw/togeojson';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const GPX_DIR = path.join(ROOT, 'public', 'gpx');
const OUT_FILE = path.join(ROOT, 'public', 'data', 'gpx-profiles.json');
const SAMPLE_COUNT = 36;

function haversineMeters(lon1, lat1, lon2, lat2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function extractTrackPoints(geojson) {
  const points = [];
  for (const feature of geojson.features ?? []) {
    const geom = feature?.geometry;
    if (!geom) continue;
    const lines =
      geom.type === 'LineString'
        ? [geom.coordinates]
        : geom.type === 'MultiLineString'
          ? geom.coordinates
          : [];
    for (const line of lines) {
      for (const coord of line) {
        if (coord.length >= 3 && Number.isFinite(coord[0]) && Number.isFinite(coord[1]) && Number.isFinite(coord[2])) {
          points.push({ lon: coord[0], lat: coord[1], ele: coord[2] });
        }
      }
    }
  }
  return points;
}

function buildProfileFromPoints(points) {
  if (points.length < 2) return null;

  const cumDist = [0];
  let totalDist = 0;
  let minM = points[0].ele;
  let maxM = points[0].ele;
  let maxDistAtPeak = 0;

  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    totalDist += haversineMeters(prev.lon, prev.lat, curr.lon, curr.lat);
    cumDist.push(totalDist);
    if (curr.ele < minM) minM = curr.ele;
    if (curr.ele > maxM) {
      maxM = curr.ele;
      maxDistAtPeak = totalDist;
    }
  }

  if (totalDist <= 0 || !Number.isFinite(maxM) || !Number.isFinite(minM)) {
    return null;
  }

  // Resample evenly by cumulative distance using bucket-averaged elevation for clean sparkline silhouettes
  const samples = [];
  const halfStep = totalDist / ((SAMPLE_COUNT - 1) * 2);
  let cursor = 0;

  for (let s = 0; s < SAMPLE_COUNT; s++) {
    const targetDist = (s / (SAMPLE_COUNT - 1)) * totalDist;
    const lo = Math.max(0, targetDist - halfStep);
    const hi = Math.min(totalDist, targetDist + halfStep);

    // Advance cursor to the first point near lo
    while (cursor < points.length - 1 && cumDist[cursor] < lo) {
      cursor++;
    }

    let sum = 0;
    let count = 0;
    let j = cursor;
    while (j < points.length && cumDist[j] <= hi) {
      sum += points[j].ele;
      count++;
      j++;
    }

    if (count > 0) {
      samples.push(Math.round(sum / count));
    } else {
      // Fallback: linear interpolation around cursor
      const idx = Math.min(cursor, points.length - 1);
      samples.push(Math.round(points[idx].ele));
    }
  }

  const peakIdx = Math.max(
    0,
    Math.min(SAMPLE_COUNT - 1, Math.round((maxDistAtPeak / totalDist) * (SAMPLE_COUNT - 1))),
  );
  const roundedMin = Math.min(...samples);
  const roundedMax = Math.round(maxM);
  // Ensure the peak sample visually hits the true track summit
  if (samples[peakIdx] < roundedMax) {
    samples[peakIdx] = roundedMax;
  }

  return {
    samples,
    minM: roundedMin,
    maxM: roundedMax,
    peakIdx,
  };
}

function main() {
  const files = fs
    .readdirSync(GPX_DIR)
    .filter((f) => f.toLowerCase().endsWith('.gpx'))
    .sort((a, b) => a.localeCompare(b));

  const parser = new DOMParser();
  const profiles = {};
  let parsed = 0;
  let skipped = 0;

  for (const filename of files) {
    const raw = fs.readFileSync(path.join(GPX_DIR, filename), 'utf8').replace(/^\uFEFF/, '');
    const dom = parser.parseFromString(raw, 'text/xml');
    const geojson = gpxToGeoJSON(dom);
    const points = extractTrackPoints(geojson);
    const profile = buildProfileFromPoints(points);
    const key = `./gpx/${filename}`;
    if (profile) {
      profiles[key] = profile;
      parsed++;
    } else {
      skipped++;
      console.warn(`[build-gpx-profiles] Skipped ${filename} (insufficient elevation points)`);
    }
  }

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(profiles), 'utf8');

  const bytes = fs.statSync(OUT_FILE).size;
  console.log(
    `[build-gpx-profiles] Generated ${parsed} GPX elevation profiles (${skipped} skipped) -> ${path.relative(ROOT, OUT_FILE)} (${(bytes / 1024).toFixed(1)} KB)`,
  );
}

main();
