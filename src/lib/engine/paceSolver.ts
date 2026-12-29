import type {
  AltitudeAcclimatization,
  CotStatus,
  PaceStrategyInput,
  PaceStrategyResult,
  PersonalGradeCalibration,
  PlanWaypoint,
  ResampledPoint,
  SegmentOverride,
  SolvedInterval,
  SolvedLeg,
  SolvedWaypoint,
} from '../types/domain.ts';
import {
  computeHighAltitudeDistanceShare,
  DEFAULT_ALTITUDE_ACCLIMATIZATION,
  getAltitudeTimeMultiplier,
  getSegmentAltitudeMultiplier,
  normalizeAcclimatization,
  type AltitudeSegmentSample,
} from './altitude.ts';
import { classifyCotMargin, isFiniteNumber } from './format.ts';
import { clampGrade } from './trackPreprocessor.ts';

const MIN_FATIGUE_MULTIPLIER = 0.25;
const BOUNDARY_EPSILON_METERS = 1e-3;

/**
 * Hybrid Grade-Adjusted Pace (GAP) multiplier (PLAN.md Section 4):
 * - Uphill (g >= 0, Minetti 2002 metabolic cost normalized by flat cost 3.6):
 *   M_grade(g) = (155.4*g^5 - 30.4*g^4 - 43.3*g^3 + 46.3*g^2 + 19.5*g + 3.6) / 3.6
 * - Downhill (g < 0, empirical trail quad-braking curve, fastest at -9%):
 *   M_grade(g) = 0.88 + 14.8 * (g + 0.09)^2
 * When an active PersonalGradeCalibration is supplied, scales uphill (g > 0) and downhill (g < 0)
 * costs smoothly while preserving M_grade(0) === 1.0.
 */
export function gradeMultiplier(
  grade: number,
  calibration?: PersonalGradeCalibration | null,
): number {
  const g = clampGrade(grade);
  let base: number;
  if (g >= 0) {
    const g2 = g * g;
    const g3 = g2 * g;
    const g4 = g2 * g2;
    const g5 = g4 * g;
    base = (155.4 * g5 - 30.4 * g4 - 43.3 * g3 + 46.3 * g2 + 19.5 * g + 3.6) / 3.6;
  } else {
    const shifted = g + 0.09;
    base = 0.88 + 14.8 * shifted * shifted;
  }

  if (calibration && calibration.enabled && Math.abs(g) > 0.005) {
    const blend = Math.min(1, Math.abs(g) / 0.05);
    const scale = g > 0 ? calibration.uphillScale : calibration.downhillScale;
    const factor = 1 + (scale - 1) * blend;
    return Math.max(0.55, base * factor);
  }
  return base;
}

/**
 * Fatigue drift multiplier along the course (PLAN.md Section 4):
 * M_fatigue(d_i) = 1 + fatigueDrift * (d_i / D_total - 0.5)
 * Positive drift slows later segments relative to earlier ones while keeping
 * overall target finish time invariant after single-pass renormalization.
 */
export function fatigueMultiplier(
  distMidMeters: number,
  totalDistMeters: number,
  fatigueDrift: number,
): number {
  if (!isFiniteNumber(totalDistMeters) || totalDistMeters <= 0) return 1;
  if (!isFiniteNumber(fatigueDrift) || fatigueDrift === 0) return 1;
  const progress = Math.max(0, Math.min(1, distMidMeters / totalDistMeters));
  const mult = 1 + fatigueDrift * (progress - 0.5);
  return Math.max(MIN_FATIGUE_MULTIPLIER, mult);
}

interface ElementaryInterval {
  fromMeters: number;
  toMeters: number;
  distMeters: number;
  grade: number;
  gainM: number;
  lossM: number;
  gradeMult: number;
  terrainMult: number;
  fatigueMult: number;
  altitudeMult: number;
  isLocked: boolean;
  lockedSec: number;
  effDist: number;
}

function resolveOverrideForMidKm(
  midKm: number,
  overrides: SegmentOverride[],
): { terrainMult: number; lockedPaceSecPerKm: number | null } {
  let terrainMult = 1.0;
  let lockedPaceSecPerKm: number | null = null;

  for (const ov of overrides) {
    if (!isFiniteNumber(ov.fromKm) || !isFiniteNumber(ov.toKm)) continue;
    const lo = Math.min(ov.fromKm, ov.toKm);
    const hi = Math.max(ov.fromKm, ov.toKm);
    if (midKm >= lo && midKm <= hi) {
      if (isFiniteNumber(ov.terrainMult) && ov.terrainMult > 0) {
        terrainMult = ov.terrainMult;
      }
      if (isFiniteNumber(ov.lockedPaceSecPerKm) && ov.lockedPaceSecPerKm > 0) {
        lockedPaceSecPerKm = ov.lockedPaceSecPerKm;
      }
    }
  }

  return { terrainMult, lockedPaceSecPerKm };
}

function emptyInfeasibleResult(
  targetTotalSec: number,
  warning: string,
  totalDistKm = 0,
  totalGainM = 0,
  totalLossM = 0,
  totalRestSec = 0,
  lockedMovingSec = 0,
  altitudeAcclimatization: AltitudeAcclimatization = DEFAULT_ALTITUDE_ACCLIMATIZATION,
): PaceStrategyResult {
  return {
    feasible: false,
    warnings: [warning],
    totalDistKm,
    totalGainM,
    totalLossM,
    targetTotalSec: isFiniteNumber(targetTotalSec) ? targetTotalSec : 0,
    projectedTotalSec: null,
    totalMovingSec: null,
    totalRestSec,
    lockedMovingSec,
    baseFlatPaceSecPerKm: null,
    avgMovingPaceSecPerKm: null,
    avgOverallPaceSecPerKm: null,
    worstCotMarginSec: null,
    worstCotStatus: 'none',
    altitudeAcclimatization,
    altitudePenaltySec: 0,
    highAltitudePct: 0,
    peakAltitudeMultiplier: 1.0,
    courseAltitudeMultiplier: 1.0,
    legs: [],
    waypoints: [],
    intervals: [],
  };
}

/**
 * Single-pass hybrid Minetti/GAP + Bassett (1999) Altitude + Fatigue Drift +
 * Aid-Station Rest + COT Margin solver (PLAN.md Section 4).
 */
export function solvePaceStrategy(input: PaceStrategyInput): PaceStrategyResult {
  const {
    points,
    targetTotalSec,
    fatigueDrift = 0,
    waypoints = [],
    segmentOverrides = [],
  } = input;
  const altitudeAcclimatization = normalizeAcclimatization(input.altitudeAcclimatization);

  if (!Array.isArray(points) || points.length < 2) {
    return emptyInfeasibleResult(
      targetTotalSec,
      'At least two trackpoints are required to solve pacing.',
      0,
      0,
      0,
      0,
      0,
      altitudeAcclimatization,
    );
  }

  const totalDistMeters = points[points.length - 1]!.cumDistMeters;
  const totalDistKm = totalDistMeters / 1000;
  if (!isFiniteNumber(totalDistMeters) || totalDistMeters <= 0) {
    return emptyInfeasibleResult(
      targetTotalSec,
      'Track has zero horizontal distance.',
    );
  }

  if (!isFiniteNumber(targetTotalSec) || targetTotalSec <= 0) {
    return emptyInfeasibleResult(
      targetTotalSec,
      'Target finish time must be a positive duration.',
      totalDistKm,
    );
  }

  // Normalize & sort waypoints inside [0, totalDistKm]
  const normalizedWaypoints: PlanWaypoint[] = waypoints
    .filter((wp) => isFiniteNumber(wp.km) && wp.km >= -1e-4 && wp.km <= totalDistKm + 0.05)
    .map((wp) => ({
      ...wp,
      km: Math.max(0, Math.min(totalDistKm, wp.km)),
      restSec: isFiniteNumber(wp.restSec) && wp.restSec > 0 ? wp.restSec : 0,
      cotMin: isFiniteNumber(wp.cotMin) && wp.cotMin > 0 ? wp.cotMin : null,
    }))
    .sort((a, b) => a.km - b.km);

  // Separate waypoints at finish vs intermediate course waypoints
  const finishToleranceKm = 1e-4;
  const intermediateWaypoints: PlanWaypoint[] = [];
  let finishWaypoint: PlanWaypoint | null = null;

  for (const wp of normalizedWaypoints) {
    if (wp.km <= finishToleranceKm) {
      // Waypoint placed at Start (km 0) — ignore as leg split
      continue;
    }
    if (wp.km >= totalDistKm - finishToleranceKm) {
      finishWaypoint = wp;
    } else {
      intermediateWaypoints.push(wp);
    }
  }

  // Collect all split boundaries (resampled points + waypoints + override bounds)
  const rawBoundaries: number[] = [0, totalDistMeters];
  for (const pt of points) {
    rawBoundaries.push(Math.max(0, Math.min(totalDistMeters, pt.cumDistMeters)));
  }
  for (const wp of intermediateWaypoints) {
    rawBoundaries.push(wp.km * 1000);
  }
  for (const ov of segmentOverrides) {
    if (isFiniteNumber(ov.fromKm)) {
      rawBoundaries.push(Math.max(0, Math.min(totalDistMeters, ov.fromKm * 1000)));
    }
    if (isFiniteNumber(ov.toKm)) {
      rawBoundaries.push(Math.max(0, Math.min(totalDistMeters, ov.toKm * 1000)));
    }
  }

  rawBoundaries.sort((a, b) => a - b);
  const boundaries: number[] = [];
  for (const b of rawBoundaries) {
    const prev = boundaries[boundaries.length - 1];
    if (prev === undefined || b - prev > BOUNDARY_EPSILON_METERS) {
      boundaries.push(b);
    }
  }
  if (boundaries.length < 2) {
    return emptyInfeasibleResult(targetTotalSec, 'Unable to construct pace intervals.', totalDistKm);
  }
  // Ensure exact finish boundary
  boundaries[boundaries.length - 1] = totalDistMeters;

  // Build elementary intervals aligned with resampled track segments
  const elementary: ElementaryInterval[] = [];
  const altitudeSamples: AltitudeSegmentSample[] = [];
  let ptIdx = 1;
  let totalGainM = 0;
  let totalLossM = 0;
  let totalEffDist = 0;
  let totalEffDistNoAlt = 0;
  let lockedMovingSec = 0;
  let peakElevationM: number | null = null;

  for (let i = 0; i < boundaries.length - 1; i++) {
    const fromMeters = boundaries[i]!;
    const toMeters = boundaries[i + 1]!;
    const distMeters = toMeters - fromMeters;
    if (distMeters <= 1e-6) continue;

    const midMeters = (fromMeters + toMeters) / 2;
    while (
      ptIdx < points.length - 1 &&
      points[ptIdx]!.cumDistMeters < midMeters - 1e-6
    ) {
      ptIdx++;
    }

    const pPrev: ResampledPoint = points[ptIdx - 1]!;
    const pCurr: ResampledPoint = points[ptIdx]!;
    const parentLen = Math.max(1e-6, pCurr.cumDistMeters - pPrev.cumDistMeters);
    const grade = clampGrade(pCurr.grade);

    let gainM = 0;
    let lossM = 0;
    let startEleM: number | null = null;
    let endEleM: number | null = null;
    if (isFiniteNumber(pPrev.ele) && isFiniteNumber(pCurr.ele)) {
      const f0 = Math.max(0, Math.min(1, (fromMeters - pPrev.cumDistMeters) / parentLen));
      const f1 = Math.max(0, Math.min(1, (toMeters - pPrev.cumDistMeters) / parentLen));
      startEleM = pPrev.ele + (pCurr.ele - pPrev.ele) * f0;
      endEleM = pPrev.ele + (pCurr.ele - pPrev.ele) * f1;
      const eleDelta = endEleM - startEleM;
      if (eleDelta > 0) gainM = eleDelta;
      else lossM = -eleDelta;

      const localPeak = Math.max(startEleM, endEleM);
      if (peakElevationM === null || localPeak > peakElevationM) {
        peakElevationM = localPeak;
      }
    }
    totalGainM += gainM;
    totalLossM += lossM;
    altitudeSamples.push({ distMeters, startEleM, endEleM });

    const { terrainMult, lockedPaceSecPerKm } = resolveOverrideForMidKm(
      midMeters / 1000,
      segmentOverrides,
    );
    const mGrade = gradeMultiplier(grade, input.personalCalibration ?? null);
    const mFatigue = fatigueMultiplier(midMeters, totalDistMeters, fatigueDrift);
    const mAltitude = getSegmentAltitudeMultiplier(startEleM, endEleM, {
      acclimatization: altitudeAcclimatization,
      grade,
    });

    if (lockedPaceSecPerKm !== null) {
      const lockedSec = (distMeters / 1000) * lockedPaceSecPerKm;
      lockedMovingSec += lockedSec;
      elementary.push({
        fromMeters,
        toMeters,
        distMeters,
        grade,
        gainM,
        lossM,
        gradeMult: mGrade,
        terrainMult,
        fatigueMult: mFatigue,
        altitudeMult: mAltitude,
        isLocked: true,
        lockedSec,
        effDist: 0,
      });
    } else {
      const effDistNoAlt = distMeters * mGrade * terrainMult * mFatigue;
      const effDist = effDistNoAlt * mAltitude;
      totalEffDistNoAlt += effDistNoAlt;
      totalEffDist += effDist;
      elementary.push({
        fromMeters,
        toMeters,
        distMeters,
        grade,
        gainM,
        lossM,
        gradeMult: mGrade,
        terrainMult,
        fatigueMult: mFatigue,
        altitudeMult: mAltitude,
        isLocked: false,
        lockedSec: 0,
        effDist,
      });
    }
  }

  const totalRestSec =
    intermediateWaypoints.reduce((acc, wp) => acc + wp.restSec, 0) +
    (finishWaypoint ? finishWaypoint.restSec : 0);

  const unlockedMovingSec = targetTotalSec - totalRestSec - lockedMovingSec;
  const warnings: string[] = [];

  if (totalEffDist > 0 && unlockedMovingSec <= 0) {
    return emptyInfeasibleResult(
      targetTotalSec,
      'Target finish time is shorter than total aid-station rest and locked segment times.',
      totalDistKm,
      totalGainM,
      totalLossM,
      totalRestSec,
      lockedMovingSec,
      altitudeAcclimatization,
    );
  }

  const highAltitudeShare = computeHighAltitudeDistanceShare(altitudeSamples);
  const highAltitudePct = Number((highAltitudeShare * 100).toFixed(1));
  const peakAltitudeMultiplier = Number(
    getAltitudeTimeMultiplier(peakElevationM, {
      acclimatization: altitudeAcclimatization,
    }).toFixed(4),
  );
  const courseAltitudeMultiplier = Number(
    (totalEffDistNoAlt > 0 ? totalEffDist / totalEffDistNoAlt : 1.0).toFixed(4),
  );
  const altitudePenaltySec =
    totalEffDist > 0 && totalEffDist > totalEffDistNoAlt
      ? Math.max(0, Math.round(unlockedMovingSec * (1 - totalEffDistNoAlt / totalEffDist)))
      : 0;

  const basePaceSecPerMeter =
    totalEffDist > 0 ? unlockedMovingSec / totalEffDist : null;
  const baseFlatPaceSecPerKm =
    basePaceSecPerMeter !== null ? basePaceSecPerMeter * 1000 : null;

  if (totalEffDist === 0) {
    const fixedTotal = lockedMovingSec + totalRestSec;
    if (Math.abs(fixedTotal - targetTotalSec) > 1) {
      warnings.push(
        'All segments are manually locked; projected finish time reflects locked paces plus rest.',
      );
    }
  }

  // Forward pass: compute interval times, leg splits, waypoint ETAs/ETDs, and COT margins
  const legStops: Array<{
    name: string;
    km: number;
    waypoint: PlanWaypoint | null;
    isFinish: boolean;
  }> = intermediateWaypoints.map((wp) => ({
    name: wp.name,
    km: wp.km,
    waypoint: wp,
    isFinish: false,
  }));
  legStops.push({
    name: finishWaypoint ? finishWaypoint.name : 'Finish',
    km: totalDistKm,
    waypoint: finishWaypoint,
    isFinish: true,
  });

  const solvedIntervals: SolvedInterval[] = [];
  const solvedLegs: SolvedLeg[] = [];
  const solvedWaypoints: SolvedWaypoint[] = [];

  let elapsedSec = 0;
  let totalMovingSec = 0;
  let intervalCursor = 0;
  let prevLegName = 'Start';
  let prevLegKm = 0;

  let worstCotMarginSec: number | null = null;
  let worstCotStatus: CotStatus = 'none';

  for (let legIdx = 0; legIdx < legStops.length; legIdx++) {
    const stop = legStops[legIdx]!;
    const stopMeters = stop.km * 1000;

    let legDistMeters = 0;
    let legGainM = 0;
    let legLossM = 0;
    let legMovingSec = 0;
    let legTerrainWeighted = 0;
    let legHasLocked = false;

    while (intervalCursor < elementary.length) {
      const iv = elementary[intervalCursor]!;
      // Stop when this interval starts at or after the current leg boundary
      if (iv.fromMeters >= stopMeters - BOUNDARY_EPSILON_METERS && !stop.isFinish) {
        break;
      }

      const timeSec = iv.isLocked
        ? iv.lockedSec
        : iv.effDist * (basePaceSecPerMeter ?? 0);
      elapsedSec += timeSec;
      totalMovingSec += timeSec;

      legDistMeters += iv.distMeters;
      legGainM += iv.gainM;
      legLossM += iv.lossM;
      legMovingSec += timeSec;
      legTerrainWeighted += iv.terrainMult * iv.distMeters;
      if (iv.isLocked) legHasLocked = true;

      solvedIntervals.push({
        fromMeters: iv.fromMeters,
        toMeters: iv.toMeters,
        distMeters: iv.distMeters,
        grade: iv.grade,
        gradeMult: iv.gradeMult,
        terrainMult: iv.terrainMult,
        fatigueMult: iv.fatigueMult,
        altitudeMult: iv.altitudeMult,
        isLocked: iv.isLocked,
        timeSec,
        paceSecPerKm: iv.distMeters > 0 ? (timeSec / iv.distMeters) * 1000 : null,
        cumElapsedSec: elapsedSec,
      });

      intervalCursor++;
      if (iv.toMeters >= stopMeters - BOUNDARY_EPSILON_METERS && !stop.isFinish) {
        break;
      }
    }

    const arrivalSec = elapsedSec;
    const restSec = stop.waypoint ? stop.waypoint.restSec : 0;
    const departureSec = arrivalSec + restSec;
    elapsedSec = departureSec;

    const cotSec =
      stop.waypoint && stop.waypoint.cotMin !== null
        ? stop.waypoint.cotMin * 60
        : null;
    const cotMarginSec = cotSec !== null ? cotSec - departureSec : null;
    const cotStatus = classifyCotMargin(cotMarginSec);

    if (cotMarginSec !== null) {
      if (worstCotMarginSec === null || cotMarginSec < worstCotMarginSec) {
        worstCotMarginSec = cotMarginSec;
        worstCotStatus = cotStatus;
      }
    }

    const legDistKm = legDistMeters / 1000;
    const avgGrade =
      legDistMeters > 1e-6 ? clampGrade((legGainM - legLossM) / legDistMeters) : 0;

    solvedLegs.push({
      index: legIdx,
      fromName: prevLegName,
      toName: stop.name,
      waypointId: stop.waypoint ? stop.waypoint.id : null,
      waypointType: stop.waypoint ? stop.waypoint.type : 'finish',
      fromKm: prevLegKm,
      toKm: stop.km,
      distKm: legDistKm,
      gainM: legGainM,
      lossM: legLossM,
      avgGrade,
      movingSec: legMovingSec,
      restSec,
      avgPaceSecPerKm: legDistKm > 1e-6 ? legMovingSec / legDistKm : null,
      arrivalSec,
      departureSec,
      cotSec,
      cotMarginSec,
      cotStatus,
      hasLockedOverride: legHasLocked,
      avgTerrainMult: legDistMeters > 1e-6 ? legTerrainWeighted / legDistMeters : 1.0,
    });

    if (stop.waypoint) {
      solvedWaypoints.push({
        id: stop.waypoint.id,
        name: stop.waypoint.name,
        km: stop.waypoint.km,
        type: stop.waypoint.type,
        restSec,
        arrivalSec,
        departureSec,
        cotSec,
        cotMarginSec,
        cotStatus,
        note: stop.waypoint.note,
      });
    }

    prevLegName = stop.name;
    prevLegKm = stop.km;
  }

  const projectedTotalSec = elapsedSec;
  const avgMovingPaceSecPerKm =
    totalDistKm > 0 ? totalMovingSec / totalDistKm : null;
  const avgOverallPaceSecPerKm =
    totalDistKm > 0 ? projectedTotalSec / totalDistKm : null;

  return {
    feasible: true,
    warnings,
    totalDistKm,
    totalGainM,
    totalLossM,
    targetTotalSec,
    projectedTotalSec,
    totalMovingSec,
    totalRestSec,
    lockedMovingSec,
    baseFlatPaceSecPerKm,
    avgMovingPaceSecPerKm,
    avgOverallPaceSecPerKm,
    worstCotMarginSec,
    worstCotStatus,
    altitudeAcclimatization,
    altitudePenaltySec,
    highAltitudePct,
    peakAltitudeMultiplier,
    courseAltitudeMultiplier,
    legs: solvedLegs,
    waypoints: solvedWaypoints,
    intervals: solvedIntervals,
  };
}
