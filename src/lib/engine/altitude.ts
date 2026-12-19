/**
 * Hypoxic Altitude Slowdown Model (> 1,500 m) grounded in peer-reviewed
 * endurance physiology:
 *
 * - Bassett DR Jr, Kyle CR, Passfield L, Broker JP, Burke ER (1999).
 *   "Comparing cycling world hour records, 1967–1996: modeling with empirical data."
 *   Medicine & Science in Sports & Exercise, 31(11):1665–1676.
 *   Non-acclimatized aerobic capacity (% of sea-level VO2max) at altitude h (km):
 *     y_non(h) = 0.178 * h^3 - 1.43 * h^2 - 4.07 * h + 100
 *
 * - Normalized above ALTITUDE_THRESHOLD_M (1,500 m) and scaled by:
 *   1. ULTRA_SUBMAXIMAL_FACTOR (0.75): ultramarathons run at ~60–75% VO2max, so
 *      submaximal pace loss is ~75% of the maximal VO2max drop (also closely
 *      consistent with Wehrlin & Hallén 2006, Eur J Appl Physiol, -6.3% VO2max/1000m).
 *   2. Acclimatization scale:
 *      - 'lowland' (acute 1–7d exposure): 1.00
 *      - 'acclimatized' (2+ weeks at altitude): 0.50 (~50% recovery, crossover-free)
 *      - 'off': 0.00 (pure grade-only pacing)
 *   3. Downhill eccentric-braking taper (optional grade argument):
 *      - Climbs & flats (grade >= -0.05): 100% of hypoxic penalty
 *      - Steep technical descents (grade <= -0.15): 50% (quads/footing limit speed)
 */

export type AltitudeAcclimatization = 'lowland' | 'acclimatized' | 'off';

export const ALTITUDE_THRESHOLD_M = 1500;
export const DEFAULT_ALTITUDE_ACCLIMATIZATION: AltitudeAcclimatization = 'lowland';
export const DEFAULT_BASE_ELEVATION_M = 800;
export const MAX_ALTITUDE_PENALTY = 0.45;
export const ULTRA_SUBMAXIMAL_FACTOR = 0.75;

const MAX_MODEL_ALTITUDE_KM = 6.0;

export const ALTITUDE_ACCLIMATIZATION_SCALES: Record<AltitudeAcclimatization, number> = {
  lowland: 1.0,
  acclimatized: 0.5,
  off: 0.0,
};

export interface AltitudeMultiplierOptions {
  acclimatization?: AltitudeAcclimatization;
  /** Optional fractional slope (e.g. +0.12 climb, -0.15 steep descent) for downhill taper */
  grade?: number | null;
}

export interface AltitudeSegmentSample {
  distMeters: number;
  startEleM: number | null;
  endEleM: number | null;
}

function isFinitePositiveOrZero(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Bassett et al. (1999) non-acclimatized aerobic capacity (% of sea-level VO2max)
 * at altitude h in kilometers. Strictly decreasing across [0, 6.0] km.
 */
export function bassettAerobicCapacityPct(altitudeKm: number): number {
  const h = Math.max(0, Math.min(MAX_MODEL_ALTITUDE_KM, altitudeKm));
  return 0.178 * h * h * h - 1.43 * h * h - 4.07 * h + 100;
}

const BASSETT_AT_THRESHOLD_PCT = bassettAerobicCapacityPct(ALTITUDE_THRESHOLD_M / 1000);

/**
 * Eccentric-braking taper on descents:
 * - grade >= -0.05 (flats & climbs) => 1.0
 * - grade <= -0.15 (steep descents) => 0.5
 * - linear interpolation in between
 */
export function getAltitudeGradeWeight(grade: number | null | undefined): number {
  if (!isFinitePositiveOrZero(grade) || grade >= -0.05) return 1.0;
  if (grade <= -0.15) return 0.5;
  // Map [-0.15, -0.05] -> [0.5, 1.0]
  return 0.5 + ((grade + 0.15) / 0.1) * 0.5;
}

export function normalizeAcclimatization(value: unknown): AltitudeAcclimatization {
  if (value === 'lowland' || value === 'acclimatized' || value === 'off') {
    return value;
  }
  return DEFAULT_ALTITUDE_ACCLIMATIZATION;
}

/**
 * Pointwise hypoxic time multiplier at elevationM (meters).
 * Returns exact 1.0 for elevationM <= 1500, NaN/null, or acclimatization === 'off'.
 * Capped at 1 + MAX_ALTITUDE_PENALTY (1.45) for corrupted/extreme elevation readings.
 */
export function getAltitudeTimeMultiplier(
  elevationM: number | null | undefined,
  options?: AltitudeMultiplierOptions,
): number {
  if (!isFinitePositiveOrZero(elevationM) || elevationM <= ALTITUDE_THRESHOLD_M) {
    return 1.0;
  }

  const acclim = normalizeAcclimatization(options?.acclimatization);
  const scale = ALTITUDE_ACCLIMATIZATION_SCALES[acclim];
  if (scale <= 0) return 1.0;

  const altKm = elevationM / 1000;
  if (altKm >= MAX_MODEL_ALTITUDE_KM) {
    // At extreme/corrupted elevations (e.g. 9999m), cap penalty cleanly at 1.45 (scaled by gradeWeight/scale)
    const gradeWeight = getAltitudeGradeWeight(options?.grade);
    const extremeRatio = BASSETT_AT_THRESHOLD_PCT / bassettAerobicCapacityPct(MAX_MODEL_ALTITUDE_KM);
    const rawPenalty = Math.max(MAX_ALTITUDE_PENALTY, ULTRA_SUBMAXIMAL_FACTOR * (extremeRatio - 1));
    return 1 + Math.min(MAX_ALTITUDE_PENALTY, scale * gradeWeight * rawPenalty);
  }

  const capPct = bassettAerobicCapacityPct(altKm);
  const incrementalTimePenalty = BASSETT_AT_THRESHOLD_PCT / capPct - 1;
  const gradeWeight = getAltitudeGradeWeight(options?.grade);
  const penalty = Math.min(
    MAX_ALTITUDE_PENALTY,
    Math.max(0, scale * gradeWeight * ULTRA_SUBMAXIMAL_FACTOR * incrementalTimePenalty),
  );

  return 1 + penalty;
}

/**
 * Average hypoxic time multiplier across a linear elevation segment [startEleM, endEleM].
 * Uses 3-point Simpson integration across the segment so segments straddling 1,500 m
 * receive exact partial-threshold weighting.
 */
export function getSegmentAltitudeMultiplier(
  startEleM: number | null | undefined,
  endEleM: number | null | undefined,
  options?: AltitudeMultiplierOptions,
): number {
  const hasStart = isFinitePositiveOrZero(startEleM);
  const hasEnd = isFinitePositiveOrZero(endEleM);
  if (!hasStart && !hasEnd) return 1.0;
  if (!hasStart) return getAltitudeTimeMultiplier(endEleM, options);
  if (!hasEnd) return getAltitudeTimeMultiplier(startEleM, options);

  const acclim = normalizeAcclimatization(options?.acclimatization);
  if (acclim === 'off') return 1.0;

  const lo = Math.min(startEleM, endEleM);
  const hi = Math.max(startEleM, endEleM);
  if (hi <= ALTITUDE_THRESHOLD_M) return 1.0;

  // If the entire segment is above threshold, Simpson's 3-point rule is virtually exact
  if (lo >= ALTITUDE_THRESHOLD_M) {
    const mid = (lo + hi) / 2;
    const m0 = getAltitudeTimeMultiplier(lo, options);
    const mMid = getAltitudeTimeMultiplier(mid, options);
    const m1 = getAltitudeTimeMultiplier(hi, options);
    return (m0 + 4 * mMid + m1) / 6;
  }

  // Segment straddles 1,500 m: exact length-weighted blend of below-threshold (1.0) + above-threshold integral
  const totalSpan = hi - lo;
  if (totalSpan <= 1e-6) return getAltitudeTimeMultiplier(hi, options);
  const belowFrac = (ALTITUDE_THRESHOLD_M - lo) / totalSpan;
  const aboveFrac = 1 - belowFrac;
  const aboveMid = (ALTITUDE_THRESHOLD_M + hi) / 2;
  const mStart = 1.0;
  const mMid = getAltitudeTimeMultiplier(aboveMid, options);
  const mEnd = getAltitudeTimeMultiplier(hi, options);
  const aboveAvg = (mStart + 4 * mMid + mEnd) / 6;
  return belowFrac * 1.0 + aboveFrac * aboveAvg;
}

/**
 * Estimates whole-course altitude multiplier from summit & base elevation when full
 * GPX points are not loaded (used on Race Calendar cards & Readiness Drawer fallback).
 * Integrates getAltitudeTimeMultiplier(h) uniformly from baseElevationM to summitElevationM.
 */
export function estimateCourseAltitudeMultiplier(
  summitElevationM: number | null | undefined,
  baseElevationM: number | null | undefined = DEFAULT_BASE_ELEVATION_M,
  options?: Pick<AltitudeMultiplierOptions, 'acclimatization'>,
): number {
  if (!isFinitePositiveOrZero(summitElevationM) || summitElevationM <= ALTITUDE_THRESHOLD_M) {
    return 1.0;
  }

  const acclim = normalizeAcclimatization(options?.acclimatization);
  if (acclim === 'off') return 1.0;

  const safeBase =
    isFinitePositiveOrZero(baseElevationM) && baseElevationM >= 0
      ? baseElevationM
      : DEFAULT_BASE_ELEVATION_M;

  // High-plateau edge case where start/base >= summit
  if (safeBase >= summitElevationM) {
    return getAltitudeTimeMultiplier(summitElevationM, { acclimatization: acclim });
  }

  const span = summitElevationM - safeBase;
  const belowSpan = Math.max(0, Math.min(summitElevationM, ALTITUDE_THRESHOLD_M) - safeBase);
  const aboveLo = Math.max(safeBase, ALTITUDE_THRESHOLD_M);
  const aboveSpan = summitElevationM - aboveLo;
  if (aboveSpan <= 0) return 1.0;

  // Composite Simpson's rule (20 sub-intervals) over [aboveLo, summitElevationM]
  const steps = 20;
  const dh = aboveSpan / steps;
  let sum =
    getAltitudeTimeMultiplier(aboveLo, { acclimatization: acclim }) +
    getAltitudeTimeMultiplier(summitElevationM, { acclimatization: acclim });

  for (let i = 1; i < steps; i++) {
    const h = aboveLo + i * dh;
    const weight = i % 2 === 0 ? 2 : 4;
    sum += weight * getAltitudeTimeMultiplier(h, { acclimatization: acclim });
  }

  const aboveAvg = sum / (3 * steps);
  const weighted = (belowSpan * 1.0 + aboveSpan * aboveAvg) / span;

  // Never exceed the summit point multiplier
  const peakMult = getAltitudeTimeMultiplier(summitElevationM, { acclimatization: acclim });
  return Math.min(peakMult, weighted);
}

/**
 * Computes the fraction (0..1) of total course distance spent above thresholdM (default 1,500 m).
 * Segments crossing the threshold contribute their exact proportional sub-distance above thresholdM.
 */
export function computeHighAltitudeDistanceShare(
  segments: AltitudeSegmentSample[],
  thresholdM = ALTITUDE_THRESHOLD_M,
): number {
  if (!Array.isArray(segments) || segments.length === 0) return 0;

  let totalDist = 0;
  let highDist = 0;

  for (const seg of segments) {
    if (!isFinitePositiveOrZero(seg.distMeters) || seg.distMeters <= 0) continue;
    totalDist += seg.distMeters;

    const e0 = isFinitePositiveOrZero(seg.startEleM)
      ? seg.startEleM
      : isFinitePositiveOrZero(seg.endEleM)
        ? seg.endEleM
        : null;
    const e1 = isFinitePositiveOrZero(seg.endEleM)
      ? seg.endEleM
      : isFinitePositiveOrZero(seg.startEleM)
        ? seg.startEleM
        : null;
    if (e0 === null || e1 === null) continue;

    if (e0 > thresholdM && e1 > thresholdM) {
      highDist += seg.distMeters;
    } else if (e0 > thresholdM || e1 > thresholdM) {
      const lo = Math.min(e0, e1);
      const hi = Math.max(e0, e1);
      const frac = hi > lo ? (hi - thresholdM) / (hi - lo) : 1;
      highDist += seg.distMeters * Math.max(0, Math.min(1, frac));
    }
  }

  if (totalDist <= 0) return 0;
  return Math.max(0, Math.min(1, highDist / totalDist));
}
