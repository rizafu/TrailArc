import type {
  NutritionTargets,
  PlanWaypoint,
  SavedPacePlan,
  SegmentOverride,
  WaypointType,
} from '../types/domain.ts';
import { normalizeAcclimatization } from './altitude.ts';
import type { EditablePlanSharePayload } from './shareBackup.ts';

export const MAX_SAVED_PLANS = 50;

const VALID_WP_TYPES = new Set<WaypointType>(['water', 'aid', 'drop_bag', 'crew', 'checkpoint']);

function slugifyPlanKey(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/\.gpx$/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || 'untitled';
}

/**
 * Deterministic ID so edits to the same hosted race category or custom GPX file
 * update the existing saved entry instead of creating duplicates.
 */
export function buildSavedPlanId(params: {
  raceId: string | null;
  categoryId: string | null;
  gpxFileName?: string | null;
  planName: string;
}): string {
  if (params.raceId && params.categoryId) {
    return `${params.raceId}:${params.categoryId}`;
  }
  const basis = params.gpxFileName?.trim() || params.planName.trim() || 'custom-track';
  return `custom:${slugifyPlanKey(basis)}`;
}

export function sanitizeSavedPlan(raw: unknown): SavedPacePlan | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Partial<SavedPacePlan>;
  if (
    typeof p.id !== 'string' ||
    !p.id.trim() ||
    typeof p.planName !== 'string' ||
    !p.planName.trim() ||
    typeof p.targetTotalSec !== 'number' ||
    !Number.isFinite(p.targetTotalSec) ||
    p.targetTotalSec <= 0
  ) {
    return null;
  }

  const raceId = typeof p.raceId === 'string' && p.raceId.trim().length > 0 ? p.raceId.trim() : null;
  const categoryId =
    typeof p.categoryId === 'string' && p.categoryId.trim().length > 0 ? p.categoryId.trim() : null;
  const source: 'hosted' | 'custom' = raceId && categoryId ? 'hosted' : 'custom';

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

  const updatedAt =
    typeof p.updatedAt === 'string' && !Number.isNaN(Date.parse(p.updatedAt))
      ? p.updatedAt
      : new Date().toISOString();

  return {
    id: p.id.trim(),
    source,
    raceId,
    categoryId,
    planName: p.planName.trim(),
    gpxFileName:
      typeof p.gpxFileName === 'string' && p.gpxFileName.trim().length > 0
        ? p.gpxFileName.trim()
        : null,
    distanceKm:
      typeof p.distanceKm === 'number' && Number.isFinite(p.distanceKm) && p.distanceKm > 0
        ? Number(p.distanceKm.toFixed(2))
        : null,
    elevationGainM:
      typeof p.elevationGainM === 'number' && Number.isFinite(p.elevationGainM)
        ? Math.round(p.elevationGainM)
        : null,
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
    updatedAt,
  };
}

export function sanitizeSavedPlans(raw: unknown): SavedPacePlan[] {
  if (!Array.isArray(raw)) return [];
  const byId = new Map<string, SavedPacePlan>();
  for (const item of raw) {
    const clean = sanitizeSavedPlan(item);
    if (!clean) continue;
    const prev = byId.get(clean.id);
    if (!prev || Date.parse(clean.updatedAt) >= Date.parse(prev.updatedAt)) {
      byId.set(clean.id, clean);
    }
  }
  return [...byId.values()]
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, MAX_SAVED_PLANS);
}

export function upsertSavedPlanList(
  list: SavedPacePlan[],
  incoming: SavedPacePlan,
  maxPlans = MAX_SAVED_PLANS,
): SavedPacePlan[] {
  const next = list.filter((p) => p.id !== incoming.id);
  next.unshift(incoming);
  next.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  return next.slice(0, maxPlans);
}

export function mergeSavedPlanLists(
  existing: SavedPacePlan[],
  imported: SavedPacePlan[],
  maxPlans = MAX_SAVED_PLANS,
): SavedPacePlan[] {
  return sanitizeSavedPlans([...existing, ...imported]).slice(0, maxPlans);
}

export function savedPlanToSharePayload(plan: SavedPacePlan): EditablePlanSharePayload {
  return {
    v: 1,
    raceId: plan.raceId,
    categoryId: plan.categoryId,
    planName: plan.planName,
    raceDateISO: plan.raceDateISO,
    flagOffTime: plan.flagOffTime,
    targetTotalSec: plan.targetTotalSec,
    fatigueDrift: plan.fatigueDrift,
    altitudeAcclimatization: plan.altitudeAcclimatization,
    nutritionTargets: plan.nutritionTargets,
    waypoints: plan.waypoints,
    segmentOverrides: plan.segmentOverrides,
  };
}
