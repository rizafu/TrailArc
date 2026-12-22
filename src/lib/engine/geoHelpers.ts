import type {
  FixedIntervalSplit,
  ResampledPoint,
  SolvedInterval,
  SolvedLeg,
} from '../types/domain.ts';
import { isFiniteNumber } from './format.ts';
import { haversineMeters } from './trackPreprocessor.ts';

export type GradeBand = 'runnable' | 'steep' | 'extreme';

export interface GradeGeoJsonFeature {
  type: 'Feature';
  properties: {
    band: GradeBand;
    avgGrade: number;
  };
  geometry: {
    type: 'LineString';
    coordinates: [number, number][];
  };
}

export interface GradeGeoJsonCollection {
  type: 'FeatureCollection';
  features: GradeGeoJsonFeature[];
}

export interface InterpolatedTrackSample {
  km: number;
  lat: number;
  lon: number;
  ele: number | null;
  grade: number;
}

export interface NightBand {
  fromKm: number;
  toKm: number;
}

/**
 * Classifies fractional grade into TrailArc semantic visual bands (DESIGN.md Section 4):
 * - runnable (Forest Emerald / Mint): runnable flat, gentle climb (< 8%), or runnable descent (>= -18%)
 * - steep (Trail Amber #D97706): sustained moderate-steep climbs (8%–15%) or quad-braking descents (-25% to -18%)
 * - extreme (Signal Crimson #BF0715): severe vertical climbs (>= 15%) or technical steep drops (< -25%)
 */
export function classifyGradeBand(grade: number): GradeBand {
  if (!Number.isFinite(grade)) return 'runnable';
  if (grade >= 0.15 || grade <= -0.25) return 'extreme';
  if (grade >= 0.08 || grade <= -0.18) return 'steep';
  return 'runnable';
}

/**
 * Converts resampled trackpoints into a compact GeoJSON FeatureCollection grouped into
 * contiguous grade-coded LineString features for WebGL MapLibre rendering.
 */
export function buildGradeGeoJson(points: ResampledPoint[]): GradeGeoJsonCollection {
  if (points.length < 2) {
    return { type: 'FeatureCollection', features: [] };
  }

  const features: GradeGeoJsonFeature[] = [];
  let currentBand: GradeBand | null = null;
  let currentCoords: [number, number][] = [];
  let gradeSum = 0;
  let gradeCount = 0;

  const flush = () => {
    if (currentBand && currentCoords.length >= 2) {
      features.push({
        type: 'Feature',
        properties: {
          band: currentBand,
          avgGrade: gradeCount > 0 ? gradeSum / gradeCount : 0,
        },
        geometry: {
          type: 'LineString',
          coordinates: currentCoords,
        },
      });
    }
  };

  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const band = classifyGradeBand(curr.grade);

    if (band !== currentBand) {
      flush();
      currentBand = band;
      currentCoords = [
        [prev.lon, prev.lat],
        [curr.lon, curr.lat],
      ];
      gradeSum = curr.grade;
      gradeCount = 1;
    } else {
      currentCoords.push([curr.lon, curr.lat]);
      gradeSum += curr.grade;
      gradeCount++;
    }
  }

  flush();
  return { type: 'FeatureCollection', features };
}

/**
 * Computes [[minLon, minLat], [maxLon, maxLat]] geographic bounding box for MapLibre fitBounds.
 */
export function computeBounds(
  points: ResampledPoint[],
): [[number, number], [number, number]] | null {
  if (points.length === 0) return null;
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;

  for (const pt of points) {
    if (pt.lon < minLon) minLon = pt.lon;
    if (pt.lon > maxLon) maxLon = pt.lon;
    if (pt.lat < minLat) minLat = pt.lat;
    if (pt.lat > maxLat) maxLat = pt.lat;
  }

  if (!Number.isFinite(minLon)) return null;
  return [
    [minLon, minLat],
    [maxLon, maxLat],
  ];
}

/**
 * Binary-search interpolation along resampled points at an arbitrary cumulative distance (km).
 * Used for 60fps chart <-> map hover synchronization.
 */
export function interpolatePointAtKm(
  points: ResampledPoint[],
  km: number,
): InterpolatedTrackSample | null {
  if (points.length === 0 || !isFiniteNumber(km)) return null;
  const first = points[0]!;
  const last = points[points.length - 1]!;

  const targetMeters = Math.max(0, Math.min(last.cumDistMeters, km * 1000));
  if (points.length === 1 || targetMeters <= 0) {
    return {
      km: 0,
      lat: first.lat,
      lon: first.lon,
      ele: first.ele,
      grade: points[1]?.grade ?? first.grade,
    };
  }
  if (targetMeters >= last.cumDistMeters) {
    return {
      km: last.cumDistMeters / 1000,
      lat: last.lat,
      lon: last.lon,
      ele: last.ele,
      grade: last.grade,
    };
  }

  // Binary search for largest index lo such that points[lo].cumDistMeters <= targetMeters
  let lo = 0;
  let hi = points.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid]!.cumDistMeters <= targetMeters) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const p0 = points[lo]!;
  const p1 = points[hi]!;
  const segLen = p1.cumDistMeters - p0.cumDistMeters;
  const t = segLen > 1e-6 ? (targetMeters - p0.cumDistMeters) / segLen : 0;

  let ele: number | null = null;
  if (isFiniteNumber(p0.ele) && isFiniteNumber(p1.ele)) {
    ele = p0.ele + (p1.ele - p0.ele) * t;
  } else if (isFiniteNumber(p0.ele)) {
    ele = p0.ele;
  } else if (isFiniteNumber(p1.ele)) {
    ele = p1.ele;
  }

  return {
    km: targetMeters / 1000,
    lat: p0.lat + (p1.lat - p0.lat) * t,
    lon: p0.lon + (p1.lon - p0.lon) * t,
    ele,
    grade: p1.grade,
  };
}

/**
 * Snaps a clicked or hovered map coordinate onto the nearest position along the resampled track.
 */
export function findNearestKmOnTrack(
  lat: number,
  lon: number,
  points: ResampledPoint[],
): (InterpolatedTrackSample & { snapDistMeters: number }) | null {
  if (points.length === 0) return null;
  if (points.length === 1) {
    const p = points[0]!;
    return {
      km: 0,
      lat: p.lat,
      lon: p.lon,
      ele: p.ele,
      grade: p.grade,
      snapDistMeters: haversineMeters(lat, lon, p.lat, p.lon),
    };
  }

  const cosLat = Math.cos((lat * Math.PI) / 180);
  let bestDist = Infinity;
  let bestSample: InterpolatedTrackSample | null = null;

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;

    const ax = a.lon * cosLat;
    const ay = a.lat;
    const bx = b.lon * cosLat;
    const by = b.lat;
    const px = lon * cosLat;
    const py = lat;

    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const t =
      lenSq > 1e-18
        ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq))
        : 0;

    const projLat = a.lat + (b.lat - a.lat) * t;
    const projLon = a.lon + (b.lon - a.lon) * t;
    const snapDist = haversineMeters(lat, lon, projLat, projLon);

    if (snapDist < bestDist) {
      bestDist = snapDist;
      let ele: number | null = null;
      if (isFiniteNumber(a.ele) && isFiniteNumber(b.ele)) {
        ele = a.ele + (b.ele - a.ele) * t;
      } else if (isFiniteNumber(a.ele)) {
        ele = a.ele;
      } else if (isFiniteNumber(b.ele)) {
        ele = b.ele;
      }
      bestSample = {
        km: (a.cumDistMeters + (b.cumDistMeters - a.cumDistMeters) * t) / 1000,
        lat: projLat,
        lon: projLon,
        ele,
        grade: b.grade,
      };
    }
  }

  if (!bestSample) return null;
  return { ...bestSample, snapDistMeters: bestDist };
}

/**
 * Extracts local wall-clock seconds since midnight from an ISO timestamp string.
 */
function parseLocalStartSec(startTimeISO: string | null | undefined): number | null {
  if (!startTimeISO) return null;
  const match = startTimeISO.match(/T(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!match) return null;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + (match[3] ? Number(match[3]) : 0);
}

/**
 * Computes distance spans [fromKm, toKm] along the solved pace profile where
 * projected local clock time falls during night hours (headlamp legs).
 * Defaults to tropical equatorial Indonesia/SE Asia civil twilight window (18:15–05:45).
 */
export function computeNightBands(
  startTimeISO: string | null | undefined,
  intervals: SolvedInterval[],
  options?: { sunsetHour?: number; sunriseHour?: number },
): NightBand[] {
  const startSec = parseLocalStartSec(startTimeISO);
  if (startSec === null || intervals.length === 0) return [];

  const sunsetSec = (options?.sunsetHour ?? 18.25) * 3600; // 18:15
  const sunriseSec = (options?.sunriseHour ?? 5.75) * 3600; // 05:45

  const isNight = (clockSec: number): boolean => {
    const wrapped = ((clockSec % 86400) + 86400) % 86400;
    return wrapped >= sunsetSec || wrapped < sunriseSec;
  };

  const bands: NightBand[] = [];
  let activeStartKm: number | null = null;
  let activeEndKm = 0;

  for (const iv of intervals) {
    const midElapsedSec = iv.cumElapsedSec - iv.timeSec / 2;
    const clockSec = startSec + midElapsedSec;
    const fromKm = iv.fromMeters / 1000;
    const toKm = iv.toMeters / 1000;

    if (isNight(clockSec)) {
      if (activeStartKm === null) {
        activeStartKm = fromKm;
      }
      activeEndKm = toKm;
    } else if (activeStartKm !== null) {
      bands.push({ fromKm: activeStartKm, toKm: activeEndKm });
      activeStartKm = null;
    }
  }

  if (activeStartKm !== null) {
    bands.push({ fromKm: activeStartKm, toKm: activeEndKm });
  }

  return bands;
}

export type DaylightTransition = 'sunrise' | 'sunset';

/**
 * Detects which solved legs cross sunrise (~05:45) or sunset (~18:15) in local race time,
 * supporting multi-day ultras cleanly so the roadbook can flag headlamp on/off legs.
 */
export function computeLegDaylightTransitions(
  startTimeISO: string | null | undefined,
  legs: SolvedLeg[],
  options?: { sunsetHour?: number; sunriseHour?: number },
): Map<number, DaylightTransition[]> {
  const result = new Map<number, DaylightTransition[]>();
  const startSec = parseLocalStartSec(startTimeISO);
  if (startSec === null || legs.length === 0) return result;

  const sunsetSec = (options?.sunsetHour ?? 18.25) * 3600;
  const sunriseSec = (options?.sunriseHour ?? 5.75) * 3600;
  const DAY = 86_400;

  let prevDepartSec = 0;
  for (const leg of legs) {
    const legStartAbs = startSec + prevDepartSec;
    const legEndAbs = startSec + leg.arrivalSec;
    prevDepartSec = leg.departureSec;

    if (!Number.isFinite(legEndAbs) || legEndAbs <= legStartAbs) continue;

    const events: Array<{ at: number; kind: DaylightTransition }> = [];
    const startDay = Math.floor(legStartAbs / DAY);
    const endDay = Math.floor(legEndAbs / DAY);

    for (let day = startDay; day <= endDay; day++) {
      const sr = day * DAY + sunriseSec;
      const ss = day * DAY + sunsetSec;
      if (sr > legStartAbs && sr <= legEndAbs) {
        events.push({ at: sr, kind: 'sunrise' });
      }
      if (ss > legStartAbs && ss <= legEndAbs) {
        events.push({ at: ss, kind: 'sunset' });
      }
    }

    if (events.length > 0) {
      events.sort((a, b) => a.at - b.at);
      result.set(
        leg.index,
        events.map((e) => e.kind),
      );
    }
  }

  return result;
}

/**
 * Aggregates solved pace intervals into fixed horizontal splits (default 5 km)
 * with exact elevation gain/loss, average grade, split duration, cumulative elapsed time, and pace.
 */
export function computeFixedIntervalSplits(
  intervals: SolvedInterval[],
  points: ResampledPoint[],
  intervalKm = 5,
): FixedIntervalSplit[] {
  if (intervals.length === 0 || !Number.isFinite(intervalKm) || intervalKm <= 0) {
    return [];
  }

  const bucketMeters = intervalKm * 1000;
  const totalMeters = intervals[intervals.length - 1]!.toMeters;
  if (totalMeters <= 1e-6) return [];

  const splits: FixedIntervalSplit[] = [];
  let bucketIdx = 0;
  let bucketStartM = 0;
  let bucketEndM = Math.min(totalMeters, bucketMeters);

  let accDistM = 0;
  let accTimeSec = 0;
  let accGainM = 0;
  let accLossM = 0;
  let lastCumElapsed = 0;

  const flushBucket = (actualEndM: number) => {
    if (accDistM <= 1e-3) return;
    const distKm = accDistM / 1000;
    const avgGrade = Math.max(-0.45, Math.min(0.45, (accGainM - accLossM) / accDistM));
    splits.push({
      index: splits.length,
      fromKm: Number((bucketStartM / 1000).toFixed(2)),
      toKm: Number((actualEndM / 1000).toFixed(2)),
      distKm: Number(distKm.toFixed(2)),
      gainM: Math.round(accGainM),
      lossM: Math.round(accLossM),
      avgGrade,
      splitSec: Math.round(accTimeSec),
      cumElapsedSec: Math.round(lastCumElapsed),
      avgPaceSecPerKm: distKm > 1e-4 ? accTimeSec / distKm : null,
    });
  };

  for (let i = 0; i < intervals.length; i++) {
    const iv = intervals[i]!;
    if (iv.distMeters <= 0) continue;

    // Elevation delta across this interval from points[i] -> points[i + 1]
    const p0 = points[i];
    const p1 = points[i + 1];
    let ivGain = 0;
    let ivLoss = 0;
    if (p0 && p1 && isFiniteNumber(p0.ele) && isFiniteNumber(p1.ele)) {
      const delta = p1.ele - p0.ele;
      if (delta > 0) ivGain = delta;
      else ivLoss = -delta;
    }

    let segStart = iv.fromMeters;
    const segEnd = iv.toMeters;
    const ivStartElapsed = iv.cumElapsedSec - iv.timeSec;

    while (segStart < segEnd - 1e-6) {
      const chunkEnd = Math.min(segEnd, bucketEndM);
      const chunkLen = chunkEnd - segStart;
      const frac = chunkLen / iv.distMeters;
      const chunkTime = iv.timeSec * frac;

      accDistM += chunkLen;
      accTimeSec += chunkTime;
      accGainM += ivGain * frac;
      accLossM += ivLoss * frac;

      const endFracFromIvStart = (chunkEnd - iv.fromMeters) / iv.distMeters;
      lastCumElapsed = ivStartElapsed + iv.timeSec * endFracFromIvStart;

      segStart = chunkEnd;

      if (bucketEndM - segStart <= 1e-3) {
        flushBucket(bucketEndM);
        bucketIdx++;
        bucketStartM = bucketEndM;
        bucketEndM = Math.min(totalMeters, (bucketIdx + 1) * bucketMeters);
        accDistM = 0;
        accTimeSec = 0;
        accGainM = 0;
        accLossM = 0;
      }
    }
  }

  if (accDistM > 1) {
    flushBucket(totalMeters);
  }

  return splits;
}
