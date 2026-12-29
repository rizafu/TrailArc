import type {
  CotStatus,
  ResampledPoint,
  SolvedInterval,
  SolvedLeg,
} from '../types/domain.ts';
import { classifyCotMargin } from './format.ts';
import { findNearestKmOnTrack } from './geoHelpers.ts';

export const RACE_TILE_CACHE_NAME = 'trailarc-race-tiles-v1';
export const OFF_COURSE_THRESHOLD_METERS = 100;

export interface RaceDayCheckIn {
  legIndex: number;
  name: string;
  km: number;
  arrivedElapsedSec: number;
  departedElapsedSec: number | null;
}

export interface RaceDaySession {
  courseKey: string;
  startedAtMs: number | null;
  checkIns: RaceDayCheckIn[];
}

export interface RaceDayGpsFix {
  lat: number;
  lon: number;
  accuracyM: number | null;
  snappedKm: number;
  offCourseMeters: number;
  isOffCourse: boolean;
  updatedAtMs: number;
}

export interface RaceDayLiveStatus {
  elapsedSec: number;
  completedCount: number;
  totalLegs: number;
  isFinished: boolean;
  nextLeg: SolvedLeg | null;
  activeRestCheckIn: RaceDayCheckIn | null;
  activeRestPlannedSec: number;
  activeRestElapsedSec: number;
  activeRestRemainingSec: number;
  /** Positive = behind plan, Negative = ahead of plan */
  aheadBehindSec: number | null;
  aheadBehindSource: 'checkin' | 'gps' | null;
  remainingKmToNext: number | null;
  remainingGainMToNext: number | null;
  liveCotBufferSec: number | null;
  liveCotStatus: CotStatus;
}

/**
 * Converts (lon, lat) to Slippy Map tile coordinates (x, y) at zoom z.
 */
export function lonLatToTileXY(
  lon: number,
  lat: number,
  zoom: number,
): { x: number; y: number } {
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const n = 2 ** zoom;
  const x = Math.floor(((lon + 180) / 360) * n);
  const latRad = (clampedLat * Math.PI) / 180;
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n,
  );
  return {
    x: Math.max(0, Math.min(n - 1, x)),
    y: Math.max(0, Math.min(n - 1, y)),
  };
}

/**
 * Computes deduplicated OpenTopoMap corridor tile URLs (`a.tile.opentopomap.org`)
 * along a GPX route for zoom levels [11, 12, 13, 14], prioritized from lowest zoom
 * upward and bounded safely to `maxTiles` (default 200) to respect public tile servers
 * and browser storage quotas.
 */
export function computeCorridorTileUrls(
  points: ResampledPoint[],
  options?: {
    zooms?: number[];
    maxTiles?: number;
  },
): string[] {
  if (points.length === 0) return [];
  const zooms = options?.zooms ?? [11, 12, 13, 14];
  const maxTiles = options?.maxTiles ?? 200;

  // Sample every ~400m (4 resampled 100m points) + always include last point
  const sampled: ResampledPoint[] = [];
  for (let i = 0; i < points.length; i += 4) {
    const pt = points[i];
    if (pt) sampled.push(pt);
  }
  const last = points[points.length - 1];
  if (last && sampled[sampled.length - 1] !== last) {
    sampled.push(last);
  }

  const urls: string[] = [];
  const seen = new Set<string>();

  for (const z of zooms) {
    const pad = z <= 12 ? 1 : 0;
    const maxCoord = 2 ** z - 1;
    for (const pt of sampled) {
      const center = lonLatToTileXY(pt.lon, pt.lat, z);
      for (let dx = -pad; dx <= pad; dx++) {
        for (let dy = -pad; dy <= pad; dy++) {
          const tx = center.x + dx;
          const ty = center.y + dy;
          if (tx < 0 || tx > maxCoord || ty < 0 || ty > maxCoord) continue;
          const key = `${z}/${tx}/${ty}`;
          if (seen.has(key)) continue;
          seen.add(key);
          urls.push(`https://a.tile.opentopomap.org/${z}/${tx}/${ty}.png`);
          if (urls.length >= maxTiles) return urls;
        }
      }
    }
  }

  return urls;
}

/**
 * Snaps a raw GPS coordinate onto the GPX course and flags off-course drift (> 100 m).
 */
export function evaluateGpsFix(
  lat: number,
  lon: number,
  accuracyM: number | null,
  points: ResampledPoint[],
  nowMs = Date.now(),
): RaceDayGpsFix | null {
  const nearest = findNearestKmOnTrack(lat, lon, points);
  if (!nearest) return null;
  return {
    lat,
    lon,
    accuracyM: accuracyM !== null && Number.isFinite(accuracyM) ? accuracyM : null,
    snappedKm: nearest.km,
    offCourseMeters: nearest.snapDistMeters,
    isOffCourse: nearest.snapDistMeters > OFF_COURSE_THRESHOLD_METERS,
    updatedAtMs: nowMs,
  };
}

/**
 * Interpolates planned cumulative elapsed seconds at a given distance along the course.
 */
export function plannedElapsedSecAtKm(
  intervals: SolvedInterval[],
  km: number,
): number | null {
  if (intervals.length === 0) return null;
  const targetM = Math.max(0, km * 1000);
  if (targetM <= 0) return 0;

  for (const iv of intervals) {
    if (targetM <= iv.toMeters) {
      const startElapsed = iv.cumElapsedSec - iv.timeSec;
      const span = iv.toMeters - iv.fromMeters;
      const t = span > 1e-6 ? Math.max(0, Math.min(1, (targetM - iv.fromMeters) / span)) : 1;
      return startElapsed + iv.timeSec * t;
    }
  }
  return intervals[intervals.length - 1]?.cumElapsedSec ?? null;
}

/**
 * Computes live Race-Day Companion status from solved legs, elapsed clock,
 * logged CP check-ins, and optional live GPS fix.
 */
export function computeRaceDayStatus(
  legs: SolvedLeg[],
  intervals: SolvedInterval[],
  elapsedSec: number,
  checkIns: RaceDayCheckIn[],
  gpsFix: RaceDayGpsFix | null,
): RaceDayLiveStatus {
  const safeElapsed = Math.max(0, Number.isFinite(elapsedSec) ? elapsedSec : 0);
  const checkInByLeg = new Map<number, RaceDayCheckIn>();
  for (const ci of checkIns) {
    checkInByLeg.set(ci.legIndex, ci);
  }

  // Active aid-station rest check-in (arrived, not yet departed, and not the finish line)
  let activeRestCheckIn: RaceDayCheckIn | null = null;
  let activeRestPlannedSec = 0;
  for (const ci of checkIns) {
    const leg = legs[ci.legIndex];
    if (leg && leg.waypointType !== 'finish' && ci.departedElapsedSec === null) {
      activeRestCheckIn = ci;
      activeRestPlannedSec = leg.restSec;
    }
  }

  const nextLeg = legs.find((l) => !checkInByLeg.has(l.index)) ?? null;
  const completedCount = checkIns.length;
  const isFinished = legs.length > 0 && nextLeg === null;

  const activeRestElapsedSec = activeRestCheckIn
    ? Math.max(0, safeElapsed - activeRestCheckIn.arrivedElapsedSec)
    : 0;
  const activeRestRemainingSec = activeRestCheckIn
    ? activeRestPlannedSec - activeRestElapsedSec
    : 0;

  // Ahead/Behind delta: prefer live GPS if on-course and moving, else latest check-in delta
  let aheadBehindSec: number | null = null;
  let aheadBehindSource: 'checkin' | 'gps' | null = null;

  if (gpsFix && !gpsFix.isOffCourse && safeElapsed > 0) {
    const plannedAtGps = plannedElapsedSecAtKm(intervals, gpsFix.snappedKm);
    if (plannedAtGps !== null) {
      aheadBehindSec = safeElapsed - plannedAtGps;
      aheadBehindSource = 'gps';
    }
  }

  if (aheadBehindSec === null && checkIns.length > 0) {
    const latest = checkIns[checkIns.length - 1];
    const leg = latest ? legs[latest.legIndex] : undefined;
    if (latest && leg) {
      aheadBehindSec = latest.arrivedElapsedSec - leg.arrivalSec;
      aheadBehindSource = 'checkin';
    }
  }

  // Remaining KM & +D to next checkpoint
  let remainingKmToNext: number | null = null;
  let remainingGainMToNext: number | null = null;
  if (nextLeg) {
    const currentKm =
      gpsFix && !gpsFix.isOffCourse
        ? gpsFix.snappedKm
        : nextLeg.fromKm;
    remainingKmToNext = Math.max(0, nextLeg.toKm - currentKm);
    const legFrac =
      nextLeg.distKm > 0.05
        ? Math.max(0, Math.min(1, remainingKmToNext / nextLeg.distKm))
        : 1;
    remainingGainMToNext = Math.round(nextLeg.gainM * legFrac);
  }

  // Live COT buffer relative to current clock
  const liveCotBufferSec =
    nextLeg && nextLeg.cotSec !== null ? nextLeg.cotSec - safeElapsed : null;
  const liveCotStatus: CotStatus =
    liveCotBufferSec !== null ? classifyCotMargin(liveCotBufferSec) : 'none';

  return {
    elapsedSec: safeElapsed,
    completedCount,
    totalLegs: legs.length,
    isFinished,
    nextLeg,
    activeRestCheckIn,
    activeRestPlannedSec,
    activeRestElapsedSec,
    activeRestRemainingSec,
    aheadBehindSec,
    aheadBehindSource,
    remainingKmToNext,
    remainingGainMToNext,
    liveCotBufferSec,
    liveCotStatus,
  };
}
