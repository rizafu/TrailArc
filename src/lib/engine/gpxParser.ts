import { gpx as gpxToGeoJson } from '@tmcw/togeojson';
import { DOMParser as XmlDomParser } from '@xmldom/xmldom';
import type {
  ExtractedGpxWaypoint,
  ParsedGpx,
  PreprocessedCourse,
  RawTrackPoint,
  WaypointType,
} from '../types/domain.ts';
import { computeRecordedActivityStats } from './activityStats.ts';
import { isFiniteNumber } from './format.ts';
import {
  computeCumulativeDistances,
  haversineMeters,
  preprocessParsedGpx,
} from './trackPreprocessor.ts';

interface GeoJsonFeature {
  type: 'Feature';
  geometry: {
    type: string;
    coordinates: unknown;
  } | null;
  properties?: Record<string, unknown> | null;
}

interface GeoJsonFeatureCollection {
  type: 'FeatureCollection';
  features: GeoJsonFeature[];
}

export class GpxParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GpxParseError';
  }
}

/**
 * Classifies a GPX waypoint into a TrailArc WaypointType using name, symbol, and description cues.
 */
export function classifyWaypointType(
  name: string,
  sym?: string,
  desc?: string,
): WaypointType {
  const combined = `${name} ${sym ?? ''} ${desc ?? ''}`.trim();

  if (/\b(drop[\s_-]?bag|dropbag|db\s*\d*)\b/i.test(combined)) {
    return 'drop_bag';
  }
  if (/\b(crew|pacer|support)\b/i.test(combined)) {
    return 'crew';
  }
  if (/\b(ws\s*\d*|water(\s+station)?|hydration|spring|refill|minum)\b/i.test(combined)) {
    return 'water';
  }
  if (
    /\b(as\s*\d*|aid(\s+station)?|food|refreshment|buffet|pos\s*\d*|medic(al)?|basecamp)\b/i.test(
      combined,
    )
  ) {
    return 'aid';
  }
  if (/\b(cp\s*\d*|check[\s_-]?point|cot|timing)\b/i.test(combined)) {
    return 'checkpoint';
  }
  return 'checkpoint';
}

export function defaultRestSecondsForType(type: WaypointType): number {
  switch (type) {
    case 'water':
      return 180; // 3 min
    case 'aid':
      return 300; // 5 min
    case 'drop_bag':
      return 600; // 10 min
    case 'crew':
      return 300; // 5 min
    case 'checkpoint':
      return 120; // 2 min
  }
}

/**
 * Attempts to extract an optional COT duration in minutes from waypoint description/comment text
 * (e.g. "COT 4:30", "COT 4h30m", "COT 270m", "COT 270 min").
 */
export function extractCotMinutesFromText(text?: string): number | null {
  if (!text) return null;

  // Match "COT 4:30" or "COT 04:30"
  const hhmm = text.match(/\bcot\s*[:=]?\s*(\d{1,2}):(\d{2})\b/i);
  if (hhmm) {
    const hours = Number(hhmm[1]);
    const mins = Number(hhmm[2]);
    if (Number.isFinite(hours) && Number.isFinite(mins)) {
      return hours * 60 + mins;
    }
  }

  // Match "COT 4h 30m" or "COT 4h30m" or "COT 8h"
  const hm = text.match(/\bcot\s*[:=]?\s*(\d{1,2})\s*h(?:rs?|ours?)?\s*(?:(\d{1,2})\s*m)?\b/i);
  if (hm) {
    const hours = Number(hm[1]);
    const mins = hm[2] ? Number(hm[2]) : 0;
    if (Number.isFinite(hours) && Number.isFinite(mins)) {
      return hours * 60 + mins;
    }
  }

  // Match "COT 270m" or "COT 270 min"
  const minsOnly = text.match(/\bcot\s*[:=]?\s*(\d{2,4})\s*(?:m|min|mins|minutes)\b/i);
  if (minsOnly) {
    const mins = Number(minsOnly[1]);
    if (Number.isFinite(mins) && mins > 0) return mins;
  }

  return null;
}

/**
 * Extracts an optional explicit KM hint from a waypoint label (e.g. "AS 2 Pelawangan (KM 18.0)" or "CP3 26.5km").
 * Used to disambiguate out-and-back tracks where two passes share coordinates.
 */
function extractKmHint(text: string): number | null {
  const prefix = text.match(/\bkm\s*[:=]?\s*(\d+(?:\.\d+)?)\b/i);
  if (prefix) return Number(prefix[1]);
  const suffix = text.match(/\b(\d+(?:\.\d+)?)\s*km\b/i);
  if (suffix) return Number(suffix[1]);
  return null;
}

/**
 * Snaps a coordinate (lat, lon) onto the nearest point along a polyline,
 * returning cumulative distance along the track (km) and perpendicular snap distance (meters).
 */
export function snapWaypointToTrack(
  lat: number,
  lon: number,
  trackPoints: RawTrackPoint[],
  cumDistancesMeters: number[],
  kmHint: number | null = null,
): { km: number; snapDistMeters: number } {
  if (trackPoints.length === 0) {
    return { km: 0, snapDistMeters: 0 };
  }
  if (trackPoints.length === 1) {
    const p = trackPoints[0]!;
    return { km: 0, snapDistMeters: haversineMeters(lat, lon, p.lat, p.lon) };
  }

  const cosLat = Math.cos((lat * Math.PI) / 180);
  const px = lon * cosLat;
  const py = lat;
  const hasHint = kmHint !== null && Number.isFinite(kmHint);

  let bestApproxDistSq = Infinity;
  let bestLat = trackPoints[0]!.lat;
  let bestLon = trackPoints[0]!.lon;
  let bestKm = 0;

  // Fast pass: find closest projected point using squared local-tangent distance (zero trig)
  for (let i = 0; i < trackPoints.length - 1; i++) {
    const a = trackPoints[i]!;
    const b = trackPoints[i + 1]!;
    const ax = a.lon * cosLat;
    const ay = a.lat;
    const bx = b.lon * cosLat;
    const by = b.lat;

    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const t =
      lenSq > 1e-18
        ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq))
        : 0;

    const projX = ax + dx * t;
    const projY = ay + dy * t;
    const distSq = (px - projX) * (px - projX) + (py - projY) * (py - projY);

    if (distSq < bestApproxDistSq) {
      bestApproxDistSq = distSq;
      bestLat = a.lat + (b.lat - a.lat) * t;
      bestLon = a.lon + (b.lon - a.lon) * t;
      bestKm = (cumDistancesMeters[i]! + (cumDistancesMeters[i + 1]! - cumDistancesMeters[i]!) * t) / 1000;
    }
  }

  const minSnapDist = haversineMeters(lat, lon, bestLat, bestLon);

  // If a KM hint is present (out-and-back disambiguation), check only segments near minSnapDist + 50m
  if (hasHint) {
    const toleranceMeters = Math.max(50, minSnapDist + 50);
    const tolDeg = (toleranceMeters + 25) / 111_000;
    const tolDegSq = tolDeg * tolDeg;
    let bestNearKm = bestKm;
    let bestNearSnap = minSnapDist;
    let bestKmDiff = Infinity;

    for (let i = 0; i < trackPoints.length - 1; i++) {
      const a = trackPoints[i]!;
      const b = trackPoints[i + 1]!;
      const ax = a.lon * cosLat;
      const ay = a.lat;
      const bx = b.lon * cosLat;
      const by = b.lat;

      const dx = bx - ax;
      const dy = by - ay;
      const lenSq = dx * dx + dy * dy;
      const t =
        lenSq > 1e-18
          ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq))
          : 0;

      const projX = ax + dx * t;
      const projY = ay + dy * t;
      const distSq = (px - projX) * (px - projX) + (py - projY) * (py - projY);
      if (distSq > tolDegSq) continue;

      const projLat = a.lat + (b.lat - a.lat) * t;
      const projLon = a.lon + (b.lon - a.lon) * t;
      const snapDist = haversineMeters(lat, lon, projLat, projLon);
      if (snapDist <= toleranceMeters) {
        const km =
          (cumDistancesMeters[i]! + (cumDistancesMeters[i + 1]! - cumDistancesMeters[i]!) * t) /
          1000;
        const diff = Math.abs(km - (kmHint as number));
        if (diff < bestKmDiff) {
          bestKmDiff = diff;
          bestNearKm = km;
          bestNearSnap = snapDist;
        }
      }
    }

    if (bestKmDiff < Infinity) {
      return { km: bestNearKm, snapDistMeters: bestNearSnap };
    }
  }

  return { km: bestKm, snapDistMeters: minSnapDist };
}

/**
 * Finds all distinct track passes near a coordinate (lat, lon) separated by at least
 * `minPassSeparationKm` along the route. Used for out-and-back and figure-8 courses
 * (e.g., Rinjani100 36K, BTS100 100K) where runners visit the same aid station multiple times.
 */
export function findWaypointPasses(
  lat: number,
  lon: number,
  trackPoints: RawTrackPoint[],
  cumDistancesMeters: number[],
  options?: { maxSnapMeters?: number; minPassSeparationKm?: number },
): Array<{ km: number; snapDistMeters: number }> {
  if (trackPoints.length < 2) return [];

  const maxSnapMeters = options?.maxSnapMeters ?? 120;
  const minPassSeparationKm = options?.minPassSeparationKm ?? 1.8;

  const cosLat = Math.cos((lat * Math.PI) / 180);
  const px = lon * cosLat;
  const py = lat;
  const approxLimitDeg = (maxSnapMeters + 40) / 111_000;
  const approxLimitSq = approxLimitDeg * approxLimitDeg;

  const hits: Array<{ km: number; snapDistMeters: number }> = [];

  for (let i = 0; i < trackPoints.length - 1; i++) {
    const a = trackPoints[i]!;
    const b = trackPoints[i + 1]!;
    const ax = a.lon * cosLat;
    const ay = a.lat;
    const bx = b.lon * cosLat;
    const by = b.lat;

    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const t =
      lenSq > 1e-18
        ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq))
        : 0;

    const projX = ax + dx * t;
    const projY = ay + dy * t;
    const distSq = (px - projX) * (px - projX) + (py - projY) * (py - projY);
    if (distSq > approxLimitSq) continue;

    const projLat = a.lat + (b.lat - a.lat) * t;
    const projLon = a.lon + (b.lon - a.lon) * t;
    const snapDist = haversineMeters(lat, lon, projLat, projLon);
    if (snapDist <= maxSnapMeters) {
      const km =
        (cumDistancesMeters[i]! + (cumDistancesMeters[i + 1]! - cumDistancesMeters[i]!) * t) /
        1000;
      hits.push({ km, snapDistMeters: snapDist });
    }
  }

  if (hits.length === 0) return [];

  // Cluster consecutive hits separated by < minPassSeparationKm and pick the closest snap in each cluster
  const passes: Array<{ km: number; snapDistMeters: number }> = [];
  let clusterBest = hits[0]!;
  let clusterLastKm = hits[0]!.km;

  for (let i = 1; i < hits.length; i++) {
    const h = hits[i]!;
    if (h.km - clusterLastKm <= minPassSeparationKm) {
      if (h.snapDistMeters < clusterBest.snapDistMeters) {
        clusterBest = h;
      }
      clusterLastKm = h.km;
    } else {
      passes.push(clusterBest);
      clusterBest = h;
      clusterLastKm = h.km;
    }
  }
  passes.push(clusterBest);

  return passes;
}

function extractStationOrderNumber(name: string): number {
  const m = name.match(/\b(?:ws|as|cp|w|pos)\s*(\d+(?:\.\d+)?)/i) ?? name.match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
}

function isSingleVisitOnlyLabel(name: string): boolean {
  return /\b(start|finish|turnaround|summit|peak|puncak|bracelet|gerbang\s+finish)\b/i.test(name);
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0
    ? value.trim()
    : undefined;
}

function parseCoordinateTuple(
  coord: unknown,
  time?: string,
): RawTrackPoint | null {
  if (!Array.isArray(coord) || coord.length < 2) return null;
  const lon = Number(coord[0]);
  const lat = Number(coord[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;

  let ele: number | null = null;
  if (coord.length >= 3 && coord[2] !== null && coord[2] !== undefined) {
    const parsedEle = Number(coord[2]);
    if (Number.isFinite(parsedEle)) {
      ele = parsedEle;
    }
  }

  return time ? { lat, lon, ele, time } : { lat, lon, ele };
}

/**
 * Parses a GPX XML string using @tmcw/togeojson + @xmldom/xmldom (works identically
 * in browser main thread, Web Workers, and Node.js unit tests).
 * Automatically extracts trackpoints and embedded <wpt> water/aid stations snapped to course km,
 * including multi-pass out-and-back / figure-8 disambiguation.
 */
export function parseGpxXml(xmlString: string): ParsedGpx {
  const trimmed = xmlString.replace(/^\uFEFF/, '').trim();
  if (!trimmed || !trimmed.includes('<gpx')) {
    throw new GpxParseError('Input is not a valid GPX XML document.');
  }

  let doc: Document;
  try {
    const parser = new XmlDomParser({
      onError: () => {
        // Suppress verbose stdout logging from xmldom; validation happens below.
      },
    });
    doc = parser.parseFromString(trimmed, 'text/xml') as unknown as Document;
  } catch (err) {
    throw new GpxParseError(
      `Failed to parse GPX XML: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const geojson = gpxToGeoJson(doc) as unknown as GeoJsonFeatureCollection;
  if (!geojson || !Array.isArray(geojson.features)) {
    throw new GpxParseError('GPX conversion produced no GeoJSON features.');
  }

  let trackName = 'Untitled Route';
  let trackDescription: string | null = null;
  const trackPoints: RawTrackPoint[] = [];
  const rawWaypoints: Array<{
    name: string;
    desc?: string;
    sym?: string;
    lat: number;
    lon: number;
    ele: number | null;
  }> = [];

  for (const feature of geojson.features) {
    if (!feature.geometry) continue;
    const props = feature.properties ?? {};
    const geomType = feature.geometry.type;

    if (geomType === 'LineString') {
      const name = asString(props.name);
      if (name && trackName === 'Untitled Route') trackName = name;
      const desc = asString(props.desc);
      if (desc && !trackDescription) trackDescription = desc;

      const coords = feature.geometry.coordinates as unknown[];
      const coordTimes = Array.isArray(
        (props.coordinateProperties as Record<string, unknown> | undefined)?.times,
      )
        ? ((props.coordinateProperties as Record<string, unknown>).times as unknown[])
        : undefined;

      for (let i = 0; i < coords.length; i++) {
        const time = typeof coordTimes?.[i] === 'string' ? (coordTimes[i] as string) : undefined;
        const pt = parseCoordinateTuple(coords[i], time);
        if (pt) trackPoints.push(pt);
      }
    } else if (geomType === 'MultiLineString') {
      const name = asString(props.name);
      if (name && trackName === 'Untitled Route') trackName = name;
      const desc = asString(props.desc);
      if (desc && !trackDescription) trackDescription = desc;

      const lines = feature.geometry.coordinates as unknown[][];
      const coordTimes = Array.isArray(
        (props.coordinateProperties as Record<string, unknown> | undefined)?.times,
      )
        ? ((props.coordinateProperties as Record<string, unknown>).times as unknown[][])
        : undefined;

      for (let s = 0; s < lines.length; s++) {
        const line = lines[s]!;
        const segTimes = Array.isArray(coordTimes?.[s]) ? coordTimes[s] : undefined;
        for (let i = 0; i < line.length; i++) {
          const time = typeof segTimes?.[i] === 'string' ? (segTimes[i] as string) : undefined;
          const pt = parseCoordinateTuple(line[i], time);
          if (pt) trackPoints.push(pt);
        }
      }
    } else if (geomType === 'Point') {
      const pt = parseCoordinateTuple(feature.geometry.coordinates);
      if (!pt) continue;
      const name =
        asString(props.name) ??
        asString(props.cmt) ??
        `Waypoint ${rawWaypoints.length + 1}`;
      const desc = asString(props.desc) ?? asString(props.cmt);
      const sym = asString(props.sym) ?? asString(props.type);
      rawWaypoints.push({
        name,
        desc,
        sym,
        lat: pt.lat,
        lon: pt.lon,
        ele: pt.ele,
      });
    }
  }

  if (trackPoints.length < 2) {
    throw new GpxParseError(
      'GPX file must contain a track or route with at least 2 valid coordinates.',
    );
  }

  const cumDist = computeCumulativeDistances(trackPoints);
  const rawDistanceKm = cumDist[cumDist.length - 1]! / 1000;
  const hasElevation = trackPoints.some((p) => isFiniteNumber(p.ele));

  // Precompute passes & group co-located raw waypoints (e.g., "WS2 Ranupane 1" and "WS4 Ranupane 2")
  const analyzed = rawWaypoints.map((wp, idx) => {
    const kmHint = extractKmHint(`${wp.name} ${wp.desc ?? ''}`);
    const singleSnap = snapWaypointToTrack(wp.lat, wp.lon, trackPoints, cumDist, kmHint);
    const passes =
      kmHint === null && rawDistanceKm >= 5
        ? findWaypointPasses(wp.lat, wp.lon, trackPoints, cumDist, {
            maxSnapMeters: Math.max(85, Math.min(160, singleSnap.snapDistMeters + 45)),
            minPassSeparationKm: Math.max(1.5, Math.min(2.5, rawDistanceKm * 0.04)),
          })
        : [singleSnap];

    return { wp, idx, kmHint, singleSnap, passes };
  });

  // Group co-located waypoints without KM hints so separate pass labels get distinct pass KMs
  const assignedPassByIdx = new Map<number, { km: number; snapDistMeters: number }>();
  const handledCoLocated = new Set<number>();

  for (let i = 0; i < analyzed.length; i++) {
    const a = analyzed[i]!;
    if (handledCoLocated.has(a.idx) || a.kmHint !== null) continue;

    const cluster = [a];
    for (let j = i + 1; j < analyzed.length; j++) {
      const b = analyzed[j]!;
      if (handledCoLocated.has(b.idx) || b.kmHint !== null) continue;
      if (haversineMeters(a.wp.lat, a.wp.lon, b.wp.lat, b.wp.lon) <= 180) {
        cluster.push(b);
      }
    }

    if (cluster.length >= 2) {
      for (const item of cluster) handledCoLocated.add(item.idx);
      const passes = cluster[0]!.passes;
      if (passes.length >= cluster.length) {
        const sortedCluster = [...cluster].sort((x, y) => {
          const ox = extractStationOrderNumber(x.wp.name);
          const oy = extractStationOrderNumber(y.wp.name);
          return ox !== oy ? ox - oy : x.idx - y.idx;
        });
        sortedCluster.forEach((item, k) => {
          assignedPassByIdx.set(item.idx, passes[k]!);
        });
      }
    }
  }

  // First pass: resolve primary snapped position for every raw waypoint
  const primaryWaypoints: ExtractedGpxWaypoint[] = analyzed.map((item) => {
    const snapped = assignedPassByIdx.get(item.idx) ?? item.singleSnap;
    const type = classifyWaypointType(item.wp.name, item.wp.sym, item.wp.desc);
    const defaultRestSec = defaultRestSecondsForType(type);
    const cotMin = extractCotMinutesFromText(`${item.wp.name} ${item.wp.desc ?? ''}`);

    return {
      id: `gpx-wpt-${item.idx + 1}`,
      name: item.wp.name,
      desc: item.wp.desc,
      sym: item.wp.sym,
      lat: item.wp.lat,
      lon: item.wp.lon,
      ele: item.wp.ele,
      km: snapped.km,
      snapDistMeters: snapped.snapDistMeters,
      type,
      defaultRestSec,
      cotMin,
    };
  });

  // Second pass: for single-entry aid stations on out-and-back/figure-8 tracks passed multiple times
  // closely (<= 75m), emit return passes unless another waypoint already sits near that pass KM.
  const allWaypoints: ExtractedGpxWaypoint[] = [...primaryWaypoints];
  const minEdgeKm = Math.min(0.6, rawDistanceKm * 0.03);

  for (const item of analyzed) {
    if (item.kmHint !== null || handledCoLocated.has(item.idx)) continue;
    if (isSingleVisitOnlyLabel(item.wp.name)) continue;
    if (item.passes.length < 2) continue;

    const primaryKm = (assignedPassByIdx.get(item.idx) ?? item.singleSnap).km;
    const type = classifyWaypointType(item.wp.name, item.wp.sym, item.wp.desc);
    const defaultRestSec = defaultRestSecondsForType(type);

    let extraPassNum = 2;
    for (const pass of item.passes) {
      if (Math.abs(pass.km - primaryKm) < 1.2) continue;
      if (pass.snapDistMeters > 75) continue;
      if (pass.km <= minEdgeKm || pass.km >= rawDistanceKm - minEdgeKm) continue;

      const collidesExisting = allWaypoints.some((existing) => Math.abs(existing.km - pass.km) < 0.6);
      if (collidesExisting) continue;

      const suffix = extraPassNum === 2 ? ' (Return)' : ` (Pass ${extraPassNum})`;
      allWaypoints.push({
        id: `gpx-wpt-${item.idx + 1}-p${extraPassNum}`,
        name: `${item.wp.name}${suffix}`,
        desc: item.wp.desc,
        sym: item.wp.sym,
        lat: item.wp.lat,
        lon: item.wp.lon,
        ele: item.wp.ele,
        km: pass.km,
        snapDistMeters: pass.snapDistMeters,
        type,
        defaultRestSec,
        cotMin: null,
      });
      extraPassNum++;
    }
  }

  const waypoints = allWaypoints.sort((a, b) => a.km - b.km);

  return {
    name: trackName,
    description: trackDescription,
    trackPoints,
    waypoints,
    rawDistanceKm,
    hasElevation,
  };
}

/**
 * Convenience pipeline: parses GPX XML and runs 100m resampling, 200m elevation smoothing,
 * and auto-segment detection in one call.
 */
export function parseAndPreprocessGpx(
  xmlString: string,
  options?: {
    resampleIntervalMeters?: number;
    smoothWindowMeters?: number;
  },
): PreprocessedCourse {
  const parsed = parseGpxXml(xmlString);
  const course = preprocessParsedGpx(parsed, options);
  return {
    ...course,
    sourceFormat: 'gpx',
    activityStats: computeRecordedActivityStats(parsed.trackPoints),
  };
}
