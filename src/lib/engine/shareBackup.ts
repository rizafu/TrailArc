import LZString from 'lz-string';
import type {
  AltitudeAcclimatization,
  CotStatus,
  NutritionTargets,
  PacePlan,
  PlanWaypoint,
  RacePriority,
  RunnerProfile,
  SeasonRace,
  SegmentOverride,
  TrailArcBackup,
  WaypointType,
} from '../types/domain.ts';

import { normalizeAcclimatization } from './altitude.ts';
import { sanitizeSavedPlans } from './savedPlans.ts';

export const CREW_HASH_PREFIX = '#crew=';
export const PLAN_HASH_PREFIX = '#plan=';
export const SEASON_HASH_PREFIX = '#season=';

export interface SeasonSharePayload {
  v: 1;
  year?: number | null;
  races: SeasonRace[];
}

export interface CrewShareLeg {
  name: string;
  km: number;
  etaSec: number;
  restSec: number;
  etdSec: number;
  cotSec: number | null;
  marginSec: number | null;
  status: CotStatus;
  carry?: string;
  note?: string;
}

export interface CrewSharePayload {
  v: 1;
  planName: string;
  startTimeISO: string;
  distanceKm: number;
  elevationGainM: number;
  targetTotalSec: number;
  totalRestSec: number;
  baseFlatPaceSecPerKm: number | null;
  bibNumber?: string;
  sosContact?: string;
  raceId?: string | null;
  categoryId?: string | null;
  nutritionTargets: NutritionTargets;
  legs: CrewShareLeg[];
}

export interface EditablePlanSharePayload {
  v: 1;
  raceId: string | null;
  categoryId: string | null;
  planName: string;
  raceDateISO: string | null;
  flagOffTime: string;
  targetTotalSec: number;
  fatigueDrift: number;
  altitudeAcclimatization: AltitudeAcclimatization;
  nutritionTargets: NutritionTargets;
  waypoints: PlanWaypoint[];
  segmentOverrides: SegmentOverride[];
}

/**
 * Compresses a CrewSharePayload into a zero-backend URL hash (#crew=...) via lz-string
 * for one-tap WhatsApp / messaging sharing (PLAN.md Module 5).
 */
export function encodeCrewShareHash(payload: CrewSharePayload): string {
  const json = JSON.stringify(payload);
  const compressed = LZString.compressToEncodedURIComponent(json);
  return `${CREW_HASH_PREFIX}${compressed}`;
}

/**
 * Decodes a #crew=... URL hash back into a validated CrewSharePayload (or null if invalid).
 */
export function decodeCrewShareHash(hash: string): CrewSharePayload | null {
  if (!hash || !hash.startsWith(CREW_HASH_PREFIX)) return null;
  const raw = hash.slice(CREW_HASH_PREFIX.length).trim();
  if (!raw) return null;

  try {
    const decompressed = LZString.decompressFromEncodedURIComponent(raw);
    if (!decompressed) return null;
    const parsed = JSON.parse(decompressed) as Partial<CrewSharePayload>;
    if (
      parsed.v !== 1 ||
      typeof parsed.planName !== 'string' ||
      typeof parsed.startTimeISO !== 'string' ||
      !Array.isArray(parsed.legs)
    ) {
      return null;
    }
    return parsed as CrewSharePayload;
  } catch {
    return null;
  }
}

const VALID_WP_TYPES = new Set<WaypointType>(['water', 'aid', 'drop_bag', 'crew', 'checkpoint']);

/**
 * Compresses an editable Pace Studio state snapshot into a zero-backend URL hash (#plan=...)
 * so runners can bookmark or share a link that re-opens directly in Pace Studio with all
 * target, strategy, checkpoint, fueling, and segment override edits intact.
 */
export function encodePlanShareHash(payload: EditablePlanSharePayload): string {
  const json = JSON.stringify(payload);
  const compressed = LZString.compressToEncodedURIComponent(json);
  return `${PLAN_HASH_PREFIX}${compressed}`;
}

/**
 * Decodes a #plan=... URL hash back into a validated EditablePlanSharePayload (or null if invalid).
 */
export function decodePlanShareHash(hash: string): EditablePlanSharePayload | null {
  if (!hash || !hash.startsWith(PLAN_HASH_PREFIX)) return null;
  const raw = hash.slice(PLAN_HASH_PREFIX.length).trim();
  if (!raw) return null;

  try {
    const decompressed = LZString.decompressFromEncodedURIComponent(raw);
    if (!decompressed) return null;
    const p = JSON.parse(decompressed) as Partial<EditablePlanSharePayload>;
    if (
      p.v !== 1 ||
      typeof p.planName !== 'string' ||
      typeof p.targetTotalSec !== 'number' ||
      !Number.isFinite(p.targetTotalSec) ||
      p.targetTotalSec <= 0
    ) {
      return null;
    }

    const flagOffTime =
      typeof p.flagOffTime === 'string' && /^\d{2}:\d{2}$/.test(p.flagOffTime)
        ? p.flagOffTime
        : '00:00';

    const raceDateISO =
      typeof p.raceDateISO === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.raceDateISO)
        ? p.raceDateISO
        : null;

    const rawNu = p.nutritionTargets as Partial<NutritionTargets> | undefined;
    const nutritionTargets: NutritionTargets = {
      carbsPerHr:
        typeof rawNu?.carbsPerHr === 'number' && Number.isFinite(rawNu.carbsPerHr)
          ? rawNu.carbsPerHr
          : 65,
      fluidsMlPerHr:
        typeof rawNu?.fluidsMlPerHr === 'number' && Number.isFinite(rawNu.fluidsMlPerHr)
          ? rawNu.fluidsMlPerHr
          : 550,
      sodiumMgPerHr:
        typeof rawNu?.sodiumMgPerHr === 'number' && Number.isFinite(rawNu.sodiumMgPerHr)
          ? rawNu.sodiumMgPerHr
          : 600,
      solidFoodShare:
        typeof rawNu?.solidFoodShare === 'number' && Number.isFinite(rawNu.solidFoodShare)
          ? Math.min(0.7, Math.max(0, rawNu.solidFoodShare))
          : 0,
    };

    const waypoints: PlanWaypoint[] = Array.isArray(p.waypoints)
      ? p.waypoints
          .filter(
            (w): w is PlanWaypoint =>
              Boolean(w) &&
              typeof w === 'object' &&
              typeof w.id === 'string' &&
              typeof w.name === 'string' &&
              typeof w.km === 'number' &&
              Number.isFinite(w.km),
          )
          .map((w) => ({
            id: w.id,
            name: w.name,
            km: w.km,
            type: VALID_WP_TYPES.has(w.type) ? w.type : 'aid',
            restSec:
              typeof w.restSec === 'number' && Number.isFinite(w.restSec)
                ? Math.max(0, w.restSec)
                : 0,
            cotMin:
              typeof w.cotMin === 'number' && Number.isFinite(w.cotMin) && w.cotMin > 0
                ? w.cotMin
                : null,
            note: typeof w.note === 'string' && w.note.trim().length > 0 ? w.note : undefined,
          }))
      : [];

    const segmentOverrides: SegmentOverride[] = Array.isArray(p.segmentOverrides)
      ? p.segmentOverrides
          .filter(
            (s): s is SegmentOverride =>
              Boolean(s) &&
              typeof s === 'object' &&
              typeof s.fromKm === 'number' &&
              typeof s.toKm === 'number' &&
              Number.isFinite(s.fromKm) &&
              Number.isFinite(s.toKm) &&
              s.toKm > s.fromKm,
          )
          .map((s) => ({
            fromKm: s.fromKm,
            toKm: s.toKm,
            terrainMult:
              typeof s.terrainMult === 'number' && Number.isFinite(s.terrainMult)
                ? s.terrainMult
                : 1,
            lockedPaceSecPerKm:
              typeof s.lockedPaceSecPerKm === 'number' && Number.isFinite(s.lockedPaceSecPerKm)
                ? s.lockedPaceSecPerKm
                : null,
          }))
      : [];

    return {
      v: 1,
      raceId: typeof p.raceId === 'string' && p.raceId.trim().length > 0 ? p.raceId : null,
      categoryId:
        typeof p.categoryId === 'string' && p.categoryId.trim().length > 0 ? p.categoryId : null,
      planName: p.planName,
      raceDateISO,
      flagOffTime,
      targetTotalSec: Math.round(p.targetTotalSec),
      fatigueDrift:
        typeof p.fatigueDrift === 'number' && Number.isFinite(p.fatigueDrift)
          ? p.fatigueDrift
          : 0.08,
      altitudeAcclimatization: normalizeAcclimatization(p.altitudeAcclimatization),
      nutritionTargets,
      waypoints,
      segmentOverrides,
    };
  } catch {
    return null;
  }
}

const VALID_PRIORITIES = new Set<RacePriority>(['A', 'B', 'C']);

/**
 * Compresses a Season Arc race list into a compact zero-backend URL hash (#season=...)
 * for sharing or bookmarking a yearly trail season.
 */
export function encodeSeasonShareHash(payload: SeasonSharePayload): string {
  const compact = {
    v: 1,
    ...(typeof payload.year === 'number' && Number.isFinite(payload.year)
      ? { y: Math.round(payload.year) }
      : {}),
    r: payload.races.map((sr) => [sr.raceId, sr.categoryId, sr.priority]),
  };
  const compressed = LZString.compressToEncodedURIComponent(JSON.stringify(compact));
  return `${SEASON_HASH_PREFIX}${compressed}`;
}

/**
 * Decodes a #season=... URL hash back into a validated, deduplicated SeasonSharePayload.
 */
export function decodeSeasonShareHash(hash: string): SeasonSharePayload | null {
  if (!hash || !hash.startsWith(SEASON_HASH_PREFIX)) return null;
  const raw = hash.slice(SEASON_HASH_PREFIX.length).trim();
  if (!raw) return null;

  try {
    const decompressed = LZString.decompressFromEncodedURIComponent(raw);
    if (!decompressed) return null;
    const parsed = JSON.parse(decompressed) as {
      v?: unknown;
      y?: unknown;
      r?: unknown;
    };
    if (parsed.v !== 1 || !Array.isArray(parsed.r)) return null;

    const seen = new Set<string>();
    const races: SeasonRace[] = [];
    for (const tuple of parsed.r) {
      if (!Array.isArray(tuple) || tuple.length < 3) continue;
      const [raceId, categoryId, priority] = tuple;
      if (
        typeof raceId !== 'string' ||
        !raceId.trim() ||
        typeof categoryId !== 'string' ||
        !categoryId.trim() ||
        typeof priority !== 'string' ||
        !VALID_PRIORITIES.has(priority as RacePriority)
      ) {
        continue;
      }
      const key = `${raceId}:${categoryId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      races.push({
        raceId: raceId.trim(),
        categoryId: categoryId.trim(),
        priority: priority as RacePriority,
      });
    }

    const year =
      typeof parsed.y === 'number' && Number.isFinite(parsed.y) && parsed.y >= 2020 && parsed.y <= 2100
        ? Math.round(parsed.y)
        : null;

    return { v: 1, year, races };
  } catch {
    return null;
  }
}

/**
 * Serializes a portable TrailArc v2 backup file (*.trailarc.json — PLAN.md Section 5B).
 */
export function serializeTrailArcBackup(backup: TrailArcBackup): string {
  return JSON.stringify(backup, null, 2) + '\n';
}

/**
 * Parses and validates an imported *.trailarc.json backup string.
 */
export function parseTrailArcBackup(jsonString: string): TrailArcBackup {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonString);
  } catch {
    throw new Error('Invalid JSON file. Please select a valid .trailarc.json backup.');
  }

  if (!raw || typeof raw !== 'object') {
    throw new Error('Backup file must be a JSON object.');
  }

  const obj = raw as Record<string, unknown>;
  if (obj.version !== 2) {
    throw new Error(`Unsupported TrailArc backup version: ${String(obj.version ?? 'missing')}. Expected version 2.`);
  }

  const rawProfile = (obj.runnerProfile ?? {}) as Record<string, unknown>;
  const runnerProfile: RunnerProfile = {
    itraIndex:
      typeof rawProfile.itraIndex === 'number' && Number.isFinite(rawProfile.itraIndex)
        ? rawProfile.itraIndex
        : null,
    comfortEffortPerHr:
      typeof rawProfile.comfortEffortPerHr === 'number' &&
      Number.isFinite(rawProfile.comfortEffortPerHr)
        ? rawProfile.comfortEffortPerHr
        : typeof rawProfile.baseEffortKmPerHr === 'number' &&
            Number.isFinite(rawProfile.baseEffortKmPerHr)
          ? rawProfile.baseEffortKmPerHr
          : null,
    altitudeAcclimatization: normalizeAcclimatization(rawProfile.altitudeAcclimatization),
  };
  if (rawProfile.source === 'itra' || rawProfile.source === 'road-estimate') {
    runnerProfile.source = rawProfile.source;
  }
  if (
    typeof rawProfile.marathonEquivalentMinutes === 'number' &&
    Number.isFinite(rawProfile.marathonEquivalentMinutes)
  ) {
    runnerProfile.marathonEquivalentMinutes = rawProfile.marathonEquivalentMinutes;
  }
  if (rawProfile.roadPr && typeof rawProfile.roadPr === 'object') {
    const rp = rawProfile.roadPr as Record<string, unknown>;
    const validExp = new Set(['road-only', 'occasional-trail', 'mountain-experienced']);
    if (
      typeof rp.distanceKm === 'number' &&
      Number.isFinite(rp.distanceKm) &&
      typeof rp.timeSeconds === 'number' &&
      Number.isFinite(rp.timeSeconds) &&
      typeof rp.experience === 'string' &&
      validExp.has(rp.experience)
    ) {
      runnerProfile.roadPr = {
        distanceKm: rp.distanceKm,
        timeSeconds: rp.timeSeconds,
        experience: rp.experience as 'road-only' | 'occasional-trail' | 'mountain-experienced',
      };
    }
  }

  const validPriorities = new Set(['A', 'B', 'C']);
  const seasonRaces: SeasonRace[] = Array.isArray(obj.seasonRaces)
    ? obj.seasonRaces
        .filter(
          (item): item is SeasonRace =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof (item as SeasonRace).raceId === 'string' &&
            typeof (item as SeasonRace).categoryId === 'string' &&
            validPriorities.has((item as SeasonRace).priority),
        )
        .map((item) => ({
          raceId: item.raceId,
          categoryId: item.categoryId,
          priority: item.priority,
        }))
    : [];

  let activePlan: PacePlan | null = null;
  if (obj.activePlan && typeof obj.activePlan === 'object') {
    const p = obj.activePlan as Partial<PacePlan>;
    if (typeof p.planName === 'string' && typeof p.targetTotalSec === 'number') {
      activePlan = {
        raceId: typeof p.raceId === 'string' ? p.raceId : null,
        categoryId: typeof p.categoryId === 'string' ? p.categoryId : null,
        planName: p.planName,
        startTimeISO: typeof p.startTimeISO === 'string' ? p.startTimeISO : null,
        targetTotalSec: p.targetTotalSec,
        fatigueDrift:
          typeof p.fatigueDrift === 'number' && Number.isFinite(p.fatigueDrift)
            ? p.fatigueDrift
            : 0.08,
        altitudeAcclimatization: normalizeAcclimatization(
          p.altitudeAcclimatization ?? runnerProfile.altitudeAcclimatization,
        ),
        nutritionTargets: {
          carbsPerHr:
            typeof p.nutritionTargets?.carbsPerHr === 'number' &&
            Number.isFinite(p.nutritionTargets.carbsPerHr)
              ? p.nutritionTargets.carbsPerHr
              : 65,
          fluidsMlPerHr:
            typeof p.nutritionTargets?.fluidsMlPerHr === 'number' &&
            Number.isFinite(p.nutritionTargets.fluidsMlPerHr)
              ? p.nutritionTargets.fluidsMlPerHr
              : 550,
          sodiumMgPerHr:
            typeof p.nutritionTargets?.sodiumMgPerHr === 'number' &&
            Number.isFinite(p.nutritionTargets.sodiumMgPerHr)
              ? p.nutritionTargets.sodiumMgPerHr
              : 600,
          solidFoodShare:
            typeof p.nutritionTargets?.solidFoodShare === 'number' &&
            Number.isFinite(p.nutritionTargets.solidFoodShare)
              ? Math.min(0.7, Math.max(0, p.nutritionTargets.solidFoodShare))
              : 0,
        },
        waypoints: Array.isArray(p.waypoints) ? p.waypoints : [],
        segmentOverrides: Array.isArray(p.segmentOverrides) ? p.segmentOverrides : [],
      };
    }
  }

  const savedPlans = Array.isArray(obj.savedPlans) ? sanitizeSavedPlans(obj.savedPlans) : [];

  return {
    version: 2,
    runnerProfile,
    activePlan,
    seasonRaces,
    ...(savedPlans.length > 0 ? { savedPlans } : {}),
  };
}
