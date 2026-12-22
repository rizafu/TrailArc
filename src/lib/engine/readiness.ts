import type { AltitudeAcclimatization, RaceCategory } from '../types/domain.ts';
import {
  DEFAULT_ALTITUDE_ACCLIMATIZATION,
  estimateCourseAltitudeMultiplier,
  normalizeAcclimatization,
} from './altitude.ts';
import { isFiniteNumber } from './format.ts';
import { effortKm as computeEffortKm } from './metrics.ts';

export type TrailExperience = 'road-only' | 'occasional-trail' | 'mountain-experienced';

export type ReadinessAssessmentLevel = 'ready' | 'stretch' | 'high-risk' | 'unknown';

export interface RoadPrInput {
  distanceKm: number;
  timeSeconds: number;
  experience: TrailExperience;
}

export interface RunnerReadinessProfile {
  source: 'itra' | 'road-estimate';
  itraIndex: number;
  marathonEquivalentMinutes?: number;
  baseEffortKmPerHr: number;
  altitudeAcclimatization?: AltitudeAcclimatization;
  roadPr?: RoadPrInput;
}

export interface RaceReadinessAssessment {
  level: ReadinessAssessmentLevel;
  effortKm: number | null;
  durationDecayFactor: number;
  altitudeMultiplier: number;
  altitudePenaltyPct: number;
  predictedEffortKmPerHr: number | null;
  predictedFinishSec: number | null;
  requiredEffortKmPerHr: number | null;
  cotBufferMinutes: number | null;
  reasons: string[];
}

export interface AssessReadinessOptions {
  /** Exact GPX-derived course altitude multiplier when a track is loaded in Pace Studio */
  gpxAltitudeMultiplier?: number | null;
  /** Optional override for altitude acclimatization mode */
  altitudeAcclimatization?: AltitudeAcclimatization;
}

export const ROAD_PR_PRESETS = [
  { id: '5k', label: '5K', distanceKm: 5.0 },
  { id: '10k', label: '10K', distanceKm: 10.0 },
  { id: 'hm', label: 'Half Marathon', distanceKm: 21.0975 },
  { id: 'fm', label: 'Marathon', distanceKm: 42.195 },
] as const;

export const TRAIL_EXPERIENCE_MULTIPLIERS: Record<TrailExperience, number> = {
  'road-only': 0.9,
  'occasional-trail': 0.93,
  'mountain-experienced': 0.97,
};

const MARATHON_KM = 42.195;
const RIEGEL_EXPONENT = 1.06;
const ITRA_CALIBRATION_NUMERATOR = 123_000;
const BASELINE_DURATION_FACTOR = 0.78;
const MIN_ITRA_INDEX = 200;
const MAX_ITRA_INDEX = 950;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Returns the ultra duration decay factor fDur relative to the 0.78 baseline
 * calibrated to 45–90 Effort-KM mountain ultras.
 */
export function getDurationDecayFactor(effortKmValue: number): number {
  if (effortKmValue < 45) return 0.85;
  if (effortKmValue <= 90) return 0.78;
  if (effortKmValue <= 150) return 0.7;
  return 0.62;
}

/**
 * Estimates a RunnerReadinessProfile from a road Personal Best (5K, 10K, HM, Marathon)
 * using Riegel's formula to normalize to flat marathon equivalent minutes,
 * scaled by trail technicality multiplier kTrail.
 */
export function estimateProfileFromRoadPr(
  input: RoadPrInput,
  altitudeAcclimatization: AltitudeAcclimatization = DEFAULT_ALTITUDE_ACCLIMATIZATION,
): RunnerReadinessProfile {
  const { distanceKm, timeSeconds, experience } = input;
  if (!isFiniteNumber(distanceKm) || distanceKm <= 0) {
    throw new Error('Road PR distance must be a positive number of kilometers.');
  }
  if (!isFiniteNumber(timeSeconds) || timeSeconds <= 0) {
    throw new Error('Road PR time must be a positive number of seconds.');
  }

  const kTrail =
    TRAIL_EXPERIENCE_MULTIPLIERS[experience] ?? TRAIL_EXPERIENCE_MULTIPLIERS['occasional-trail'];
  const marathonEqMin =
    (timeSeconds / 60) * Math.pow(MARATHON_KM / distanceKm, RIEGEL_EXPONENT);

  const itraIndex = clamp(
    Math.round((ITRA_CALIBRATION_NUMERATOR / marathonEqMin) * kTrail),
    MIN_ITRA_INDEX,
    MAX_ITRA_INDEX,
  );

  const baseEffortKmPerHr = Number(
    ((MARATHON_KM / (marathonEqMin / 60)) * kTrail * BASELINE_DURATION_FACTOR).toFixed(2),
  );

  return {
    source: 'road-estimate',
    itraIndex,
    marathonEquivalentMinutes: Number(marathonEqMin.toFixed(1)),
    baseEffortKmPerHr,
    altitudeAcclimatization: normalizeAcclimatization(altitudeAcclimatization),
    roadPr: {
      distanceKm,
      timeSeconds: Math.round(timeSeconds),
      experience,
    },
  };
}

/**
 * Derives a consistent RunnerReadinessProfile directly from an official ITRA Performance Index
 * using the exact algebraic equivalent of estimateProfileFromRoadPr so both input modes
 * share identical downstream race readiness & pace prediction behavior.
 */
export function estimateProfileFromItra(
  itraIndex: number,
  altitudeAcclimatization: AltitudeAcclimatization = DEFAULT_ALTITUDE_ACCLIMATIZATION,
): RunnerReadinessProfile {
  if (!isFiniteNumber(itraIndex) || itraIndex <= 0) {
    throw new Error('ITRA Performance Index must be a positive number.');
  }

  const clampedItra = clamp(Math.round(itraIndex), MIN_ITRA_INDEX, MAX_ITRA_INDEX);
  const effortPerItra =
    (MARATHON_KM * 60 * BASELINE_DURATION_FACTOR) / ITRA_CALIBRATION_NUMERATOR;
  const baseEffortKmPerHr = Number((clampedItra * effortPerItra).toFixed(2));
  const marathonEquivalentMinutes = Number(
    ((ITRA_CALIBRATION_NUMERATOR * TRAIL_EXPERIENCE_MULTIPLIERS['occasional-trail']) / clampedItra).toFixed(1),
  );

  return {
    source: 'itra',
    itraIndex: clampedItra,
    marathonEquivalentMinutes,
    baseEffortKmPerHr,
    altitudeAcclimatization: normalizeAcclimatization(altitudeAcclimatization),
  };
}

/**
 * Maps an ITRA Performance Index into a human-readable trail runner tier label.
 */
export function getItraTierLabel(itraIndex: number): string {
  if (!isFiniteNumber(itraIndex)) return '—';
  if (itraIndex >= 680) return 'Elite';
  if (itraIndex >= 560) return 'Front-Pack';
  if (itraIndex >= 450) return 'Mid-Pack';
  if (itraIndex >= 350) return 'Finisher';
  return 'First Ultra';
}

export interface TrailBenchmarkProjection {
  id: '50k' | '100k';
  label: string;
  spec: string;
  effortKm: number;
  finishSec: number | null;
}

/**
 * Projects finish times on two canonical mountain benchmarks (50K +2,500m and 100K +5,000m)
 * using the exact same ultra duration-decay model as Calendar readiness scoring.
 */
export function estimateTrailBenchmarks(
  profile: RunnerReadinessProfile,
): TrailBenchmarkProjection[] {
  const specs: Array<{
    id: '50k' | '100k';
    label: string;
    spec: string;
    distanceKm: number;
    elevationGainM: number;
  }> = [
    { id: '50k', label: '50K Mountain', spec: '50 km · +2,500 m', distanceKm: 50, elevationGainM: 2500 },
    { id: '100k', label: '100K Ultra', spec: '100 km · +5,000 m', distanceKm: 100, elevationGainM: 5000 },
  ];

  return specs.map((b) => {
    const assessment = assessRaceReadiness(profile, {
      distanceKm: b.distanceKm,
      elevationGainM: b.elevationGainM,
      overallCotMinutes: null,
      minItraScore: null,
    });
    return {
      id: b.id,
      label: b.label,
      spec: b.spec,
      effortKm: assessment.effortKm ?? b.distanceKm + b.elevationGainM / 100,
      finishSec: assessment.predictedFinishSec,
    };
  });
}

/**
 * Evaluates a runner's readiness, predicted finish time, altitude slowdown impact,
 * and COT buffer for a race category.
 * Handles missing overallCotMinutes, minItraScore, or summitElevationM safely (never NaN/Infinity).
 */
export function assessRaceReadiness(
  profile: RunnerReadinessProfile,
  category: Pick<
    RaceCategory,
    | 'distanceKm'
    | 'elevationGainM'
    | 'overallCotMinutes'
    | 'minItraScore'
    | 'summitElevationM'
    | 'baseElevationM'
  >,
  options?: AssessReadinessOptions,
): RaceReadinessAssessment {
  const eKm = computeEffortKm(category.distanceKm, category.elevationGainM);
  if (eKm === null || !isFiniteNumber(profile.baseEffortKmPerHr) || profile.baseEffortKmPerHr <= 0) {
    return {
      level: 'unknown',
      effortKm: null,
      durationDecayFactor: BASELINE_DURATION_FACTOR,
      altitudeMultiplier: 1.0,
      altitudePenaltyPct: 0,
      predictedEffortKmPerHr: null,
      predictedFinishSec: null,
      requiredEffortKmPerHr: null,
      cotBufferMinutes: null,
      reasons: ['Insufficient course distance or elevation data to project finish time.'],
    };
  }

  const acclim = normalizeAcclimatization(
    options?.altitudeAcclimatization ?? profile.altitudeAcclimatization,
  );
  const rawAltitudeMult =
    acclim === 'off'
      ? 1.0
      : isFiniteNumber(options?.gpxAltitudeMultiplier) && (options?.gpxAltitudeMultiplier ?? 0) >= 1.0
        ? (options!.gpxAltitudeMultiplier as number)
        : estimateCourseAltitudeMultiplier(category.summitElevationM, category.baseElevationM, {
            acclimatization: acclim,
          });
  const altitudeMultiplier = Number(Math.max(1.0, Math.min(1.45, rawAltitudeMult)).toFixed(4));
  const altitudePenaltyPct = Number(((altitudeMultiplier - 1) * 100).toFixed(1));

  const fDur = getDurationDecayFactor(eKm);
  const seaLevelEffortKmPerHr = profile.baseEffortKmPerHr * (fDur / BASELINE_DURATION_FACTOR);
  const predictedEffortKmPerHr = Number((seaLevelEffortKmPerHr / altitudeMultiplier).toFixed(2));
  const predictedFinishSec = Math.round((eKm / predictedEffortKmPerHr) * 3600);

  const hasCot =
    isFiniteNumber(category.overallCotMinutes) && category.overallCotMinutes > 0;
  const requiredEffortKmPerHr = hasCot
    ? Number((eKm / ((category.overallCotMinutes as number) / 60)).toFixed(2))
    : null;
  const cotBufferMinutes = hasCot
    ? Math.round((category.overallCotMinutes as number) - predictedFinishSec / 60)
    : null;

  const minItra =
    isFiniteNumber(category.minItraScore) && category.minItraScore > 0
      ? category.minItraScore
      : null;

  const altitudeReason =
    altitudePenaltyPct >= 0.5
      ? isFiniteNumber(category.summitElevationM) && category.summitElevationM > 1500
        ? `Altitude >1,500m (${acclim}, summit ${Math.round(category.summitElevationM).toLocaleString('en-US')}m) adds +${altitudePenaltyPct.toFixed(1)}% pace cost.`
        : `Altitude >1,500m (${acclim}) adds +${altitudePenaltyPct.toFixed(1)}% pace cost.`
      : null;

  const highRiskReasons: string[] = [];
  const stretchReasons: string[] = [];

  if (cotBufferMinutes !== null && cotBufferMinutes < 0) {
    highRiskReasons.push(
      `Projected finish exceeds overall COT by ${Math.abs(cotBufferMinutes)} min.`,
    );
  }
  if (minItra !== null && profile.itraIndex < minItra - 40) {
    highRiskReasons.push(
      `ITRA PI (${profile.itraIndex}) is ${minItra - profile.itraIndex} pts below minimum ITRA (${minItra}).`,
    );
  }

  if (highRiskReasons.length > 0) {
    if (altitudeReason) highRiskReasons.push(altitudeReason);
    return {
      level: 'high-risk',
      effortKm: eKm,
      durationDecayFactor: fDur,
      altitudeMultiplier,
      altitudePenaltyPct,
      predictedEffortKmPerHr,
      predictedFinishSec,
      requiredEffortKmPerHr,
      cotBufferMinutes,
      reasons: highRiskReasons,
    };
  }

  if (cotBufferMinutes !== null && cotBufferMinutes < 45) {
    stretchReasons.push(
      `Tight COT buffer (+${cotBufferMinutes} min — below 45 min safety margin).`,
    );
  }
  if (
    requiredEffortKmPerHr !== null &&
    predictedEffortKmPerHr < requiredEffortKmPerHr * 1.12
  ) {
    stretchReasons.push(
      `Projected pace (${predictedEffortKmPerHr.toFixed(2)} e-km/h) is within 12% of COT pace (${requiredEffortKmPerHr.toFixed(2)} e-km/h).`,
    );
  }
  if (minItra !== null && profile.itraIndex < minItra) {
    stretchReasons.push(
      `ITRA PI (${profile.itraIndex}) is slightly below recommended minimum (${minItra}).`,
    );
  }

  if (stretchReasons.length > 0) {
    if (altitudeReason) stretchReasons.push(altitudeReason);
    return {
      level: 'stretch',
      effortKm: eKm,
      durationDecayFactor: fDur,
      altitudeMultiplier,
      altitudePenaltyPct,
      predictedEffortKmPerHr,
      predictedFinishSec,
      requiredEffortKmPerHr,
      cotBufferMinutes,
      reasons: stretchReasons,
    };
  }

  const readyReasons: string[] = [];
  if (cotBufferMinutes !== null) {
    readyReasons.push(
      `Projected +${cotBufferMinutes} min buffer ahead of overall COT at ${predictedEffortKmPerHr.toFixed(2)} e-km/h.`,
    );
  } else {
    readyReasons.push(
      `Projected ${predictedEffortKmPerHr.toFixed(2)} e-km/h pace (no official COT published yet).`,
    );
  }
  if (altitudeReason) {
    readyReasons.push(altitudeReason);
  }
  if (minItra !== null) {
    readyReasons.push(`Meets recommended ITRA PI (${profile.itraIndex} ≥ ${minItra}).`);
  }

  return {
    level: 'ready',
    effortKm: eKm,
    durationDecayFactor: fDur,
    altitudeMultiplier,
    altitudePenaltyPct,
    predictedEffortKmPerHr,
    predictedFinishSec,
    requiredEffortKmPerHr,
    cotBufferMinutes,
    reasons: readyReasons,
  };
}

/**
 * Algebraic inverse of assessRaceReadiness + estimateProfileFromRoadPr:
 * estimates the equivalent flat 10K road fitness time (seconds) needed to hit `targetFinishSec`
 * on a course with given distance, elevation gain, and optional altitude multiplier.
 * Returns null if inputs are missing or outside realistic human bounds (25:00–1:45:00 10K).
 */
export function estimateEquivalent10kSeconds(
  targetFinishSec: number | null | undefined,
  distanceKm: number | null | undefined,
  elevationGainM: number | null | undefined,
  options?: {
    altitudeMultiplier?: number | null;
    experience?: TrailExperience;
  },
): number | null {
  const eKm = computeEffortKm(distanceKm, elevationGainM);
  if (eKm === null || !isFiniteNumber(targetFinishSec) || targetFinishSec <= 0) {
    return null;
  }

  const fDur = getDurationDecayFactor(eKm);
  const altMult =
    isFiniteNumber(options?.altitudeMultiplier) && (options?.altitudeMultiplier ?? 0) >= 1.0
      ? (options!.altitudeMultiplier as number)
      : 1.0;
  const kTrail =
    TRAIL_EXPERIENCE_MULTIPLIERS[options?.experience ?? 'occasional-trail'] ??
    TRAIL_EXPERIENCE_MULTIPLIERS['occasional-trail'];

  const reqEffortPerHr = eKm / (targetFinishSec / 3600);
  const seaLevelEffortPerHr = reqEffortPerHr * altMult;
  const baseEffortPerHr = seaLevelEffortPerHr * (BASELINE_DURATION_FACTOR / fDur);
  if (!Number.isFinite(baseEffortPerHr) || baseEffortPerHr <= 0) return null;

  const marathonEqMin =
    (MARATHON_KM * kTrail * BASELINE_DURATION_FACTOR * 60) / baseEffortPerHr;
  const tenKMin = marathonEqMin / Math.pow(MARATHON_KM / 10, RIEGEL_EXPONENT);
  const tenKSec = Math.round(tenKMin * 60);

  if (!Number.isFinite(tenKSec) || tenKSec < 1500 || tenKSec > 7200) {
    return null;
  }
  return tenKSec;
}

/**
 * Computes an asymmetric realistic trail finish-time range around a center target
 * (-8% fast/A-day execution to +14% conservative/ultra-fatigue margin), rounded to whole minutes.
 */
export function computeFinishTimeRange(
  centerSec: number | null | undefined,
): { fastSec: number; slowSec: number } | null {
  if (!isFiniteNumber(centerSec) || centerSec <= 0) return null;
  const fastSec = Math.max(600, Math.round((centerSec * 0.92) / 60) * 60);
  const slowSec = Math.max(fastSec + 60, Math.round((centerSec * 1.14) / 60) * 60);
  return { fastSec, slowSec };
}
