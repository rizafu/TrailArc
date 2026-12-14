import type {
  CourseSegment,
  ExtractedGpxWaypoint,
  ParsedGpx,
  PreprocessedCourse,
  RawTrackPoint,
  ResampledPoint,
  SegmentKind,
} from '../types/domain.ts';
import { isFiniteNumber } from './format.ts';

export const EARTH_RADIUS_METERS = 6_371_000;
export const DEFAULT_RESAMPLE_INTERVAL_METERS = 100;
export const DEFAULT_SMOOTH_WINDOW_METERS = 200;
export const MIN_GRADE = -0.45;
export const MAX_GRADE = 0.45;

const DEG_TO_RAD = Math.PI / 180;

export function clampGrade(grade: number): number {
  if (!Number.isFinite(grade)) return 0;
  return Math.max(MIN_GRADE, Math.min(MAX_GRADE, grade));
}

/**
 * Computes great-circle horizontal distance between two WGS84 points in meters
 * using the Haversine formula.
 */
export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const phi1 = lat1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;

  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const a =
    sinDLat * sinDLat +
    Math.cos(phi1) * Math.cos(phi2) * sinDLon * sinDLon;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_METERS * c;
}

/**
 * Computes cumulative horizontal distances (meters) along raw trackpoints.
 */
export function computeCumulativeDistances(points: RawTrackPoint[]): number[] {
  if (points.length === 0) return [];
  const cum: number[] = new Array(points.length);
  cum[0] = 0;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    cum[i] = cum[i - 1]! + haversineMeters(prev.lat, prev.lon, curr.lat, curr.lon);
  }
  return cum;
}

/**
 * Resamples raw trackpoints into uniform horizontal intervals (default 100 m)
 * using Haversine distances and linear interpolation.
 * Always preserves exact start (0 m) and exact finish (totalDistMeters).
 */
export function resampleTrack(
  rawPoints: RawTrackPoint[],
  intervalMeters = DEFAULT_RESAMPLE_INTERVAL_METERS,
): ResampledPoint[] {
  if (rawPoints.length === 0) return [];
  if (intervalMeters <= 0 || !Number.isFinite(intervalMeters)) {
    throw new Error(`Invalid resample interval: ${intervalMeters}`);
  }

  const first = rawPoints[0]!;
  if (rawPoints.length === 1) {
    return [
      {
        index: 0,
        lat: first.lat,
        lon: first.lon,
        rawEle: first.ele,
        ele: first.ele,
        distMeters: 0,
        cumDistMeters: 0,
        grade: 0,
      },
    ];
  }

  const cumDist = computeCumulativeDistances(rawPoints);
  const totalDist = cumDist[cumDist.length - 1]!;

  if (totalDist <= 1e-6) {
    return [
      {
        index: 0,
        lat: first.lat,
        lon: first.lon,
        rawEle: first.ele,
        ele: first.ele,
        distMeters: 0,
        cumDistMeters: 0,
        grade: 0,
      },
    ];
  }

  const resampled: ResampledPoint[] = [];

  const pushPoint = (
    lat: number,
    lon: number,
    rawEle: number | null,
    cumMeters: number,
  ) => {
    const prev = resampled.length > 0 ? resampled[resampled.length - 1]! : null;
    const distMeters = prev ? cumMeters - prev.cumDistMeters : 0;
    resampled.push({
      index: resampled.length,
      lat,
      lon,
      rawEle,
      ele: rawEle,
      distMeters,
      cumDistMeters: cumMeters,
      grade: 0,
    });
  };

  // Start point at 0 m
  pushPoint(first.lat, first.lon, first.ele, 0);

  let segIdx = 0;
  let targetDist = intervalMeters;

  while (targetDist < totalDist - 1e-6) {
    while (segIdx < rawPoints.length - 2 && cumDist[segIdx + 1]! < targetDist) {
      segIdx++;
    }

    const p0 = rawPoints[segIdx]!;
    const p1 = rawPoints[segIdx + 1]!;
    const d0 = cumDist[segIdx]!;
    const d1 = cumDist[segIdx + 1]!;
    const segLen = d1 - d0;
    const t = segLen > 1e-9 ? Math.max(0, Math.min(1, (targetDist - d0) / segLen)) : 0;

    const lat = p0.lat + (p1.lat - p0.lat) * t;
    const lon = p0.lon + (p1.lon - p0.lon) * t;
    let rawEle: number | null = null;
    if (isFiniteNumber(p0.ele) && isFiniteNumber(p1.ele)) {
      rawEle = p0.ele + (p1.ele - p0.ele) * t;
    } else if (isFiniteNumber(p0.ele)) {
      rawEle = p0.ele;
    } else if (isFiniteNumber(p1.ele)) {
      rawEle = p1.ele;
    }

    pushPoint(lat, lon, rawEle, targetDist);
    targetDist += intervalMeters;
  }

  // Exact finish point
  const last = rawPoints[rawPoints.length - 1]!;
  const prevEnd = resampled[resampled.length - 1]!;
  if (totalDist - prevEnd.cumDistMeters > 1e-6) {
    pushPoint(last.lat, last.lon, last.ele, totalDist);
  } else {
    // Snap final coordinate exactly if targetDist landed directly on totalDist
    prevEnd.lat = last.lat;
    prevEnd.lon = last.lon;
    prevEnd.rawEle = last.ele;
    prevEnd.ele = last.ele;
    prevEnd.cumDistMeters = totalDist;
  }

  return resampled;
}

/**
 * Applies a centered moving average to elevation (default 200 m window, i.e. ±100 m)
 * and computes clamped fractional grade g_i = (e_i - e_{i-1}) / distMeters ∈ [-0.45, 0.45].
 */
export function smoothElevation(
  points: ResampledPoint[],
  windowMeters = DEFAULT_SMOOTH_WINDOW_METERS,
): ResampledPoint[] {
  if (points.length === 0) return [];
  const halfWindow = Math.max(0, windowMeters / 2) + 1e-6;

  // Two-pointer sliding window over cumulative distance for O(n) smoothing
  const smoothedEle: Array<number | null> = new Array(points.length);
  let left = 0;
  let right = 0;
  let sum = 0;
  let count = 0;

  for (let i = 0; i < points.length; i++) {
    const centerDist = points[i]!.cumDistMeters;

    while (
      right < points.length &&
      points[right]!.cumDistMeters <= centerDist + halfWindow
    ) {
      const ele = points[right]!.rawEle;
      if (isFiniteNumber(ele)) {
        sum += ele;
        count++;
      }
      right++;
    }

    while (
      left < points.length &&
      points[left]!.cumDistMeters < centerDist - halfWindow
    ) {
      const ele = points[left]!.rawEle;
      if (isFiniteNumber(ele)) {
        sum -= ele;
        count--;
      }
      left++;
    }

    smoothedEle[i] = count > 0 ? sum / count : null;
  }

  return points.map((pt, i) => {
    const ele = smoothedEle[i] ?? null;
    let grade = 0;
    if (i > 0 && pt.distMeters > 1e-6) {
      const prevEle = smoothedEle[i - 1];
      if (isFiniteNumber(ele) && isFiniteNumber(prevEle)) {
        grade = clampGrade((ele - prevEle) / pt.distMeters);
      }
    }
    return {
      ...pt,
      ele,
      grade,
    };
  });
}

/**
 * Auto-detects climb, descent, and flat course segments from preprocessed points.
 * Merges short micro-segments (< minSegmentMeters) into adjacent segments for readability.
 */
export function detectCourseSegments(
  points: ResampledPoint[],
  options?: { gradeThreshold?: number; minSegmentMeters?: number },
): CourseSegment[] {
  if (points.length < 2) return [];
  const gradeThreshold = options?.gradeThreshold ?? 0.025; // ±2.5%
  const minSegmentMeters = options?.minSegmentMeters ?? 300;

  const classify = (grade: number): SegmentKind => {
    if (grade >= gradeThreshold) return 'climb';
    if (grade <= -gradeThreshold) return 'descent';
    return 'flat';
  };

  interface RawRun {
    kind: SegmentKind;
    startIdx: number;
    endIdx: number;
    distMeters: number;
  }

  const runs: RawRun[] = [];
  for (let i = 1; i < points.length; i++) {
    const pt = points[i]!;
    const kind = classify(pt.grade);
    const last = runs[runs.length - 1];
    if (last && last.kind === kind) {
      last.endIdx = i;
      last.distMeters += pt.distMeters;
    } else {
      runs.push({
        kind,
        startIdx: i - 1,
        endIdx: i,
        distMeters: pt.distMeters,
      });
    }
  }

  // Merge tiny jitter runs into neighbors while keeping overall structure intact
  let merged = runs;
  let changed = true;
  while (changed && merged.length > 1) {
    changed = false;
    const next: RawRun[] = [];
    for (let i = 0; i < merged.length; i++) {
      const run = merged[i]!;
      if (run.distMeters < minSegmentMeters && merged.length > 1) {
        const prev = next[next.length - 1];
        const upcoming = merged[i + 1];
        if (prev && (!upcoming || prev.distMeters >= upcoming.distMeters)) {
          prev.endIdx = run.endIdx;
          prev.distMeters += run.distMeters;
          changed = true;
          continue;
        } else if (upcoming) {
          upcoming.startIdx = run.startIdx;
          upcoming.distMeters += run.distMeters;
          changed = true;
          continue;
        }
      }

      const prev = next[next.length - 1];
      if (prev && prev.kind === run.kind) {
        prev.endIdx = run.endIdx;
        prev.distMeters += run.distMeters;
        changed = true;
      } else {
        next.push({ ...run });
      }
    }
    merged = next;
  }

  return merged.map((run, index) => {
    let gainM = 0;
    let lossM = 0;
    for (let i = run.startIdx + 1; i <= run.endIdx; i++) {
      const e0 = points[i - 1]!.ele;
      const e1 = points[i]!.ele;
      if (isFiniteNumber(e0) && isFiniteNumber(e1)) {
        const delta = e1 - e0;
        if (delta > 0) gainM += delta;
        else lossM += -delta;
      }
    }

    const startPt = points[run.startIdx]!;
    const endPt = points[run.endIdx]!;
    const netEle =
      isFiniteNumber(startPt.ele) && isFiniteNumber(endPt.ele)
        ? endPt.ele - startPt.ele
        : 0;
    const avgGrade =
      run.distMeters > 1e-6 ? clampGrade(netEle / run.distMeters) : 0;

    return {
      index,
      kind: run.kind,
      fromKm: startPt.cumDistMeters / 1000,
      toKm: endPt.cumDistMeters / 1000,
      distMeters: run.distMeters,
      gainM,
      lossM,
      avgGrade,
    };
  });
}

/**
 * Runs the full preprocessing pipeline on a ParsedGpx object:
 * 100m resampling -> 200m elevation smoothing -> summary stats -> segment detection.
 */
export function preprocessParsedGpx(
  parsed: ParsedGpx,
  options?: {
    resampleIntervalMeters?: number;
    smoothWindowMeters?: number;
  },
): PreprocessedCourse {
  const resampled = resampleTrack(
    parsed.trackPoints,
    options?.resampleIntervalMeters ?? DEFAULT_RESAMPLE_INTERVAL_METERS,
  );
  const smoothed = smoothElevation(
    resampled,
    options?.smoothWindowMeters ?? DEFAULT_SMOOTH_WINDOW_METERS,
  );

  let elevationGainM = 0;
  let elevationLossM = 0;
  let minElevationM: number | null = null;
  let maxElevationM: number | null = null;

  for (let i = 0; i < smoothed.length; i++) {
    const ele = smoothed[i]!.ele;
    if (isFiniteNumber(ele)) {
      if (minElevationM === null || ele < minElevationM) minElevationM = ele;
      if (maxElevationM === null || ele > maxElevationM) maxElevationM = ele;
      if (i > 0) {
        const prevEle = smoothed[i - 1]!.ele;
        if (isFiniteNumber(prevEle)) {
          const delta = ele - prevEle;
          if (delta > 0) elevationGainM += delta;
          else elevationLossM += -delta;
        }
      }
    }
  }

  const distanceKm =
    smoothed.length > 0
      ? smoothed[smoothed.length - 1]!.cumDistMeters / 1000
      : 0;

  const segments = detectCourseSegments(smoothed);

  const waypoints: ExtractedGpxWaypoint[] = parsed.waypoints.map((wp) => ({
    ...wp,
    km: Math.max(0, Math.min(distanceKm, wp.km)),
  }));

  return {
    name: parsed.name,
    description: parsed.description,
    points: smoothed,
    waypoints,
    segments,
    distanceKm,
    elevationGainM,
    elevationLossM,
    minElevationM,
    maxElevationM,
    hasElevation: minElevationM !== null,
  };
}
