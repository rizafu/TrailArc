import LZString from 'lz-string';
import type {
  CotStatus,
  NutritionTargets,
  PacePlan,
  RunnerProfile,
  SeasonRace,
  TrailArcBackup,
} from '../types/domain.ts';

import { normalizeAcclimatization } from './altitude.ts';

export const CREW_HASH_PREFIX = '#crew=';

export interface CrewShareLeg {
  name: string;
  km: number;
  etaSec: number;
  restSec: number;
  etdSec: number;
  cotSec: number | null;
  marginSec: number | null;
  status: CotStatus;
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
  nutritionTargets: NutritionTargets;
  legs: CrewShareLeg[];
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
            typeof p.nutritionTargets?.carbsPerHr === 'number'
              ? p.nutritionTargets.carbsPerHr
              : 65,
          fluidsMlPerHr:
            typeof p.nutritionTargets?.fluidsMlPerHr === 'number'
              ? p.nutritionTargets.fluidsMlPerHr
              : 550,
        },
        waypoints: Array.isArray(p.waypoints) ? p.waypoints : [],
        segmentOverrides: Array.isArray(p.segmentOverrides) ? p.segmentOverrides : [],
      };
    }
  }

  return {
    version: 2,
    runnerProfile,
    activePlan,
    seasonRaces,
  };
}
