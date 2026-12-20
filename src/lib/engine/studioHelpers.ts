import type { OfficialWaypoint, PlanWaypoint, Race } from '../types/domain.ts';
import { getRaceTimezone } from './calendar.ts';

export interface MergeWaypointsOptions {
  courseDistanceKm: number;
  officialWaypoints?: OfficialWaypoint[];
  overallCotMinutes?: number | null;
}

/**
 * Merges GPX-extracted `<wpt>` checkpoints with optional catalog `officialWaypoints` and
 * `overallCotMinutes` WITHOUT discarding real GPX aid stations.
 *
 * Rules:
 * 1. Keep all valid parsed GPX waypoints (`km > 0.05`).
 * 2. Overlay any catalog `officialWaypoints`:
 *    - If a GPX waypoint exists within ±1.5 km, preserve the GPX station and enrich it with
 *      official COT (if missing) rather than overwriting the GPX track's aid stations.
 *    - Otherwise insert the official checkpoint (e.g., an organizer mid-course COP).
 * 3. Attach `overallCotMinutes` onto the Finish waypoint (or append a Finish checkpoint if absent).
 */
export function mergeCourseWaypoints(
  parsedWaypoints: PlanWaypoint[],
  options: MergeWaypointsOptions,
): PlanWaypoint[] {
  const distKm = Math.max(0.1, options.courseDistanceKm);
  const finishThresholdKm = Math.max(0, distKm - 0.15);

  const merged: PlanWaypoint[] = parsedWaypoints
    .filter((wp) => Number.isFinite(wp.km) && wp.km > 0.05 && wp.km <= distKm + 0.5)
    .map((wp) => {
      const clampedKm = Math.min(distKm, wp.km);
      const isFinish = clampedKm >= finishThresholdKm;
      return {
        ...wp,
        km: Number(clampedKm.toFixed(2)),
        restSec: isFinish ? 0 : Math.max(0, wp.restSec),
      };
    });

  const official = options.officialWaypoints ?? [];
  for (let i = 0; i < official.length; i++) {
    const off = official[i]!;
    if (!Number.isFinite(off.km) || off.km <= 0.05 || off.km > distKm + 1.5) continue;
    const clampedKm = Number(Math.min(distKm, off.km).toFixed(2));
    const isFinish = clampedKm >= finishThresholdKm;

    // Try matching an existing GPX waypoint within ±1.5 km (or Finish within ±0.5 km)
    let bestMatchIdx = -1;
    let bestDelta = Infinity;
    const matchWindowKm = isFinish ? 0.5 : 1.5;

    for (let j = 0; j < merged.length; j++) {
      const candidate = merged[j]!;
      const delta = Math.abs(candidate.km - clampedKm);
      if (delta <= matchWindowKm && delta < bestDelta) {
        bestDelta = delta;
        bestMatchIdx = j;
      }
    }

    if (bestMatchIdx >= 0) {
      const existing = merged[bestMatchIdx]!;
      merged[bestMatchIdx] = {
        ...existing,
        cotMin: existing.cotMin ?? off.cotMin,
        restSec: isFinish ? 0 : existing.restSec,
      };
    } else {
      merged.push({
        id: `official-wp-${i + 1}`,
        name: off.name,
        km: clampedKm,
        type: off.type,
        restSec: isFinish ? 0 : off.defaultRestSec,
        cotMin: off.cotMin,
      });
    }
  }

  // Ensure overallCotMinutes is reflected on the Finish checkpoint
  const overallCot =
    options.overallCotMinutes !== undefined &&
    options.overallCotMinutes !== null &&
    Number.isFinite(options.overallCotMinutes) &&
    options.overallCotMinutes > 0
      ? options.overallCotMinutes
      : null;

  if (overallCot !== null) {
    const finishIdx = merged.findIndex((wp) => wp.km >= finishThresholdKm);
    if (finishIdx >= 0) {
      const fin = merged[finishIdx]!;
      merged[finishIdx] = {
        ...fin,
        restSec: 0,
        cotMin: fin.cotMin ?? overallCot,
      };
    } else {
      merged.push({
        id: 'wp-finish-cot',
        name: 'Finish',
        km: Number(distKm.toFixed(2)),
        type: 'checkpoint',
        restSec: 0,
        cotMin: overallCot,
      });
    }
  }

  return merged.sort((a, b) => a.km - b.km);
}

export interface EffortSliderBoundsInput {
  distanceKm: number;
  elevationGainM: number;
  overallCotMinutes?: number | null;
  targetTotalSec?: number | null;
}

/**
 * Computes sensible 5-minute-stepped slider min/max bounds scaled to Effort-KM
 * (distanceKm + elevationGainM / 100) rather than raw horizontal distance, so steep
 * mountain ultras and fast road-ish trails both keep the thumb comfortably centered.
 */
export function computeEffortSliderBounds(
  input: EffortSliderBoundsInput,
): { minSec: number; maxSec: number } {
  const dist = Math.max(1, Number.isFinite(input.distanceKm) ? input.distanceKm : 10);
  const gain = Math.max(0, Number.isFinite(input.elevationGainM) ? input.elevationGainM : 0);
  const effortKm = Math.max(dist, dist + gain / 100);

  // Elite mountain speed floor ~3:20/e-km (200s/e-km), min 30 min
  let minSec = Math.max(1800, Math.floor((effortKm * 200) / 300) * 300);

  // Back-of-pack ceiling: max of 15:00/e-km, 20:00/km, or 115% of overall COT
  const cotCeiling =
    input.overallCotMinutes && Number.isFinite(input.overallCotMinutes) && input.overallCotMinutes > 0
      ? input.overallCotMinutes * 60 * 1.15
      : 0;
  let maxSec = Math.max(
    minSec + 3600,
    Math.ceil(Math.max(effortKm * 900, dist * 1200, cotCeiling) / 300) * 300,
  );

  // Never clip an already-seeded target outside slider bounds
  if (input.targetTotalSec && Number.isFinite(input.targetTotalSec) && input.targetTotalSec > 0) {
    if (input.targetTotalSec < minSec) {
      minSec = Math.max(600, Math.floor((input.targetTotalSec * 0.85) / 300) * 300);
    }
    if (input.targetTotalSec > maxSec) {
      maxSec = Math.ceil((input.targetTotalSec * 1.1) / 300) * 300;
    }
  }

  return { minSec, maxSec };
}

/**
 * Formats a Date in local calendar YYYY-MM-DD (avoiding UTC midnight date drift).
 */
export function getLocalTodayISO(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface StudioStartTimeResult {
  iso: string;
  dateISO: string;
  tzOffset: string;
  tzLabel: string;
}

/**
 * Resolves the Pace Studio start timestamp using the race's true regional timezone
 * (WIB +07:00, WITA +08:00, WIT +09:00, JST/KST +09:00, ICT +07:00, etc.) instead of
 * hardcoding +08:00 or a stale fallback date.
 */
export function resolveStudioStartTimeISO(params: {
  race?: Pick<Race, 'startDate' | 'region' | 'province'> | null;
  customDateISO?: string | null;
  flagOffTime: string;
  now?: Date;
}): StudioStartTimeResult {
  const safeTime = /^\d{2}:\d{2}$/.test(params.flagOffTime) ? params.flagOffTime : '06:00';
  const fallbackDate = getLocalTodayISO(params.now);
  const customDate =
    params.customDateISO && /^\d{4}-\d{2}-\d{2}$/.test(params.customDateISO)
      ? params.customDateISO
      : null;

  if (params.race) {
    const tz = getRaceTimezone(params.race);
    const dateISO = customDate ?? params.race.startDate ?? fallbackDate;
    return {
      iso: `${dateISO}T${safeTime}:00${tz.offset}`,
      dateISO,
      tzOffset: tz.offset,
      tzLabel: tz.label,
    };
  }

  const dateISO = customDate ?? fallbackDate;
  return {
    iso: `${dateISO}T${safeTime}:00+07:00`,
    dateISO,
    tzOffset: '+07:00',
    tzLabel: 'WIB',
  };
}
