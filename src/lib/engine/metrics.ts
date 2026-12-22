import type {
  ItraCategory,
  RaceCategory,
  ReadinessLevel,
  RunnerProfile,
  TrailDifficultyMetrics,
} from '../types/domain.ts';
import { isFiniteNumber } from './format.ts';

/**
 * Effort-KM = distanceKm + elevationGainM / 100 (PLAN.md Module 1).
 * Returns null if distanceKm <= 0, elevationGainM < 0, or either value is missing/non-finite.
 */
export function effortKm(
  distanceKm: number | null | undefined,
  elevationGainM: number | null | undefined,
): number | null {
  if (!isFiniteNumber(distanceKm) || !isFiniteNumber(elevationGainM)) return null;
  if (distanceKm <= 0 || elevationGainM < 0) return null;
  return distanceKm + elevationGainM / 100;
}

/**
 * Derives the official ITRA distance category letter (XXS..XXL) from Effort-KM.
 * Thresholds: XXS <25, XS 25–44.9, S 45–74.9, M 75–114.9, L 115–154.9, XL 155–209.9, XXL >=210.
 */
export function itraCategoryFromEffortKm(
  effortKmValue: number | null | undefined,
): ItraCategory | null {
  if (!isFiniteNumber(effortKmValue) || effortKmValue <= 0) return null;
  if (effortKmValue < 25) return 'XXS';
  if (effortKmValue < 45) return 'XS';
  if (effortKmValue < 75) return 'S';
  if (effortKmValue < 115) return 'M';
  if (effortKmValue < 155) return 'L';
  if (effortKmValue < 210) return 'XL';
  return 'XXL';
}

/**
 * Estimates ITRA Endurance Points (0–6 scale) from Effort-KM using the official ITRA bands:
 * 0 (<25), 1 (25–44.9), 2 (45–74.9), 3 (75–114.9), 4 (115–154.9), 5 (155–209.9), 6 (>=210).
 */
export function itraPointsFromEffortKm(
  effortKmValue: number | null | undefined,
): number | null {
  if (!isFiniteNumber(effortKmValue) || effortKmValue <= 0) return null;
  if (effortKmValue < 25) return 0;
  if (effortKmValue < 45) return 1;
  if (effortKmValue < 75) return 2;
  if (effortKmValue < 115) return 3;
  if (effortKmValue < 155) return 4;
  if (effortKmValue < 210) return 5;
  return 6;
}

/**
 * Effort per Hour (COT Tightness) = effortKm / (overallCotMinutes / 60).
 * Safely returns null instead of Infinity/NaN when COT is missing or <= 0.
 */
export function effortPerHr(
  distanceKm: number | null | undefined,
  elevationGainM: number | null | undefined,
  overallCotMinutes: number | null | undefined,
): number | null {
  const eKm = effortKm(distanceKm, elevationGainM);
  if (eKm === null) return null;
  if (!isFiniteNumber(overallCotMinutes) || overallCotMinutes <= 0) return null;
  return eKm / (overallCotMinutes / 60);
}

/**
 * Vertical Density (m/km) = elevationGainM / distanceKm.
 * Returns null when distanceKm <= 0 or inputs are missing/non-finite.
 */
export function verticalDensity(
  distanceKm: number | null | undefined,
  elevationGainM: number | null | undefined,
): number | null {
  if (!isFiniteNumber(distanceKm) || !isFiniteNumber(elevationGainM)) return null;
  if (distanceKm <= 0 || elevationGainM < 0) return null;
  return elevationGainM / distanceKm;
}

/**
 * Historical DNF rate percentage = dnf / (finishers + dnf) * 100.
 * Returns null when stats are missing or total starters <= 0.
 */
export function dnfRatePercent(
  finishers: number | null | undefined,
  dnf: number | null | undefined,
): number | null {
  if (!isFiniteNumber(finishers) || !isFiniteNumber(dnf)) return null;
  if (finishers < 0 || dnf < 0) return null;
  const total = finishers + dnf;
  if (total <= 0) return null;
  return (dnf / total) * 100;
}

/**
 * Fee per Effort-KM and Fee per COT Hour (Value-for-Money metrics).
 */
export function computeValueMetrics(
  fee: number | null | undefined,
  effortKmValue: number | null,
  overallCotMinutes: number | null | undefined,
): { feePerEffortKm: number | null; feePerCotHr: number | null } {
  if (!isFiniteNumber(fee) || fee < 0) {
    return { feePerEffortKm: null, feePerCotHr: null };
  }
  const feePerEffortKm =
    effortKmValue !== null && effortKmValue > 0 ? fee / effortKmValue : null;
  const feePerCotHr =
    isFiniteNumber(overallCotMinutes) && overallCotMinutes > 0
      ? fee / (overallCotMinutes / 60)
      : null;
  return { feePerEffortKm, feePerCotHr };
}

/**
 * Computes all derived trail difficulty & value metrics for a race category.
 */
export function computeTrailMetrics(
  category: Pick<
    RaceCategory,
    'distanceKm' | 'elevationGainM' | 'overallCotMinutes' | 'fee' | 'prevYearStats'
  >,
): TrailDifficultyMetrics {
  const eKm = effortKm(category.distanceKm, category.elevationGainM);
  const ePerHr = effortPerHr(
    category.distanceKm,
    category.elevationGainM,
    category.overallCotMinutes,
  );
  const vDensity = verticalDensity(category.distanceKm, category.elevationGainM);
  const dnfPct = dnfRatePercent(
    category.prevYearStats?.finishers,
    category.prevYearStats?.dnf,
  );
  const { feePerEffortKm, feePerCotHr } = computeValueMetrics(
    category.fee,
    eKm,
    category.overallCotMinutes,
  );

  return {
    effortKm: eKm,
    effortPerHr: ePerHr,
    verticalDensity: vDensity,
    dnfRatePercent: dnfPct,
    feePerEffortKm,
    feePerCotHr,
  };
}

/**
 * Estimates a runner's comfortable Effort-KM/hr from their ITRA Performance Index
 * when an explicit comfortEffortPerHr is not set.
 * Calibration anchor: ITRA 400 ≈ 5.0 Effort-KM/hr, ITRA 550 ≈ 6.5 Effort-KM/hr,
 * ITRA 700 ≈ 8.0 Effort-KM/hr (linear empirical trail band).
 */
export function estimateComfortEffortPerHr(itraIndex: number | null | undefined): number | null {
  if (!isFiniteNumber(itraIndex) || itraIndex <= 0) return null;
  return Math.max(2.5, 1.0 + itraIndex / 100);
}

/**
 * "Am I Ready?" Personal Readiness evaluator (PLAN.md Module 1):
 * - ready (Green):   comfortEffortPerHr >= requiredEffortPerHr * 1.10 (and ITRA >= minItraScore if given)
 * - stretch (Yellow): comfortEffortPerHr >= requiredEffortPerHr * 0.92
 * - risk (Red):      below stretch threshold or ITRA far below minItraScore
 * - unknown:         insufficient runner profile or category COT data
 */
export function assessReadiness(
  category: Pick<
    RaceCategory,
    'distanceKm' | 'elevationGainM' | 'overallCotMinutes' | 'minItraScore'
  >,
  profile: RunnerProfile | null | undefined,
): ReadinessLevel {
  if (!profile) return 'unknown';

  const requiredEffortPerHr = effortPerHr(
    category.distanceKm,
    category.elevationGainM,
    category.overallCotMinutes,
  );
  const runnerEffortPerHr = isFiniteNumber(profile.comfortEffortPerHr) && profile.comfortEffortPerHr > 0
    ? profile.comfortEffortPerHr
    : estimateComfortEffortPerHr(profile.itraIndex);

  const hasItraCheck =
    isFiniteNumber(profile.itraIndex) &&
    profile.itraIndex > 0 &&
    isFiniteNumber(category.minItraScore) &&
    category.minItraScore > 0;

  if (requiredEffortPerHr === null && !hasItraCheck) return 'unknown';
  if (runnerEffortPerHr === null && !hasItraCheck) return 'unknown';

  let effortLevel: ReadinessLevel = 'unknown';
  if (requiredEffortPerHr !== null && runnerEffortPerHr !== null) {
    const ratio = runnerEffortPerHr / requiredEffortPerHr;
    if (ratio >= 1.1) effortLevel = 'ready';
    else if (ratio >= 0.92) effortLevel = 'stretch';
    else effortLevel = 'risk';
  }

  let itraLevel: ReadinessLevel = 'unknown';
  if (hasItraCheck) {
    const itraRatio = (profile.itraIndex as number) / (category.minItraScore as number);
    if (itraRatio >= 1.05) itraLevel = 'ready';
    else if (itraRatio >= 0.92) itraLevel = 'stretch';
    else itraLevel = 'risk';
  }

  const levels = [effortLevel, itraLevel].filter((l) => l !== 'unknown');
  if (levels.length === 0) return 'unknown';
  if (levels.includes('risk')) return 'risk';
  if (levels.includes('stretch')) return 'stretch';
  return 'ready';
}
