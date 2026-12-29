import type {
  PersonalGradeCalibration,
  RawTrackPoint,
} from '../types/domain.ts';
import { computeFadeAnalysis } from './debrief.ts';
import { isFiniteNumber } from './format.ts';
import { gradeMultiplier } from './paceSolver.ts';
import { clampGrade, haversineMeters } from './trackPreprocessor.ts';

export interface CalibrationRecordingInput {
  fileName: string;
  rawTrackPoints: RawTrackPoint[];
}

const PAUSE_GAP_SEC = 120;
const MOVING_SPEED_THRESHOLD_MPS = 0.35;
const MOVING_CLIMB_RATE_MPS = 0.08;
const MAX_SANE_SPEED_MPS = 12;
const VAM_GRADE_THRESHOLD = 0.08;
const MIN_SCALE = 0.72;
const MAX_SCALE = 1.45;
const SHRINKAGE_KM = 1.5; // Blend smoothly toward 1.0 when recorded grade sample is < 1.5 km

/**
 * Fits a runner's empirical uphill & downhill grade-cost multipliers relative to
 * TrailArc's generic Minetti (2002) + trail braking curve from 1–3 past trail recordings.
 */
export function fitPersonalGradeCalibration(
  recordings: CalibrationRecordingInput[],
): PersonalGradeCalibration {
  if (recordings.length === 0) {
    throw new Error('Upload at least one recorded trail activity (.fit, .tcx, or .gpx) to calibrate.');
  }

  let flatMovingSec = 0;
  let flatDistM = 0;
  let totalMovingDistM = 0;

  // Weighted ratio sums against generic gradeMultiplier(g)
  let uphillActualSec = 0;
  let uphillPredictedFlatUnitDistM = 0; // sum(distM * genericM)
  let uphillDistM = 0;

  let downhillActualSec = 0;
  let downhillPredictedFlatUnitDistM = 0;
  let downhillDistM = 0;

  let climbGainM = 0;
  let climbSec = 0;
  let descentLossM = 0;
  let descentSec = 0;

  const driftSamples: number[] = [];
  const fileNames: string[] = [];

  for (const rec of recordings.slice(0, 3)) {
    const valid: Array<{ lat: number; lon: number; ele: number | null; timeMs: number }> = [];
    for (const pt of rec.rawTrackPoints) {
      if (!pt.time) continue;
      const ms = Date.parse(pt.time);
      if (!Number.isFinite(ms)) continue;
      valid.push({
        lat: pt.lat,
        lon: pt.lon,
        ele: isFiniteNumber(pt.ele) ? pt.ele : null,
        timeMs: ms,
      });
    }
    if (valid.length < 15) continue;

    fileNames.push(rec.fileName);

    // Light 3-point elevation smoothing
    const smoothedEle: Array<number | null> = valid.map((pt, idx) => {
      if (pt.ele === null) return null;
      let sum = pt.ele;
      let count = 1;
      const prev = valid[idx - 1];
      const next = valid[idx + 1];
      if (prev && prev.ele !== null) {
        sum += prev.ele;
        count += 1;
      }
      if (next && next.ele !== null) {
        sum += next.ele;
        count += 1;
      }
      return sum / count;
    });

    let recDistM = 0;
    for (let i = 1; i < valid.length; i++) {
      const prev = valid[i - 1]!;
      const curr = valid[i]!;
      const dt = (curr.timeMs - prev.timeMs) / 1000;
      if (!Number.isFinite(dt) || dt <= 0) continue;

      const rawDistM = haversineMeters(prev.lat, prev.lon, curr.lat, curr.lon);
      const speedMps = rawDistM / dt;
      const distM = speedMps > MAX_SANE_SPEED_MPS ? 0 : rawDistM;

      const e0 = smoothedEle[i - 1] ?? null;
      const e1 = smoothedEle[i] ?? null;
      const dEle = e0 !== null && e1 !== null ? e1 - e0 : 0;
      const climbRateMps = Math.abs(dEle) / dt;

      const isPaused =
        dt > PAUSE_GAP_SEC ||
        (speedMps < MOVING_SPEED_THRESHOLD_MPS && climbRateMps < MOVING_CLIMB_RATE_MPS);
      if (isPaused || distM < 2) continue;

      totalMovingDistM += distM;
      recDistM += distM;

      if (e0 === null || e1 === null) continue;
      const grade = clampGrade(dEle / distM);
      const genericM = gradeMultiplier(grade);

      if (Math.abs(grade) <= 0.05) {
        flatMovingSec += dt;
        flatDistM += distM;
      } else if (grade > 0.05) {
        uphillActualSec += dt;
        uphillPredictedFlatUnitDistM += distM * genericM;
        uphillDistM += distM;
        if (grade >= VAM_GRADE_THRESHOLD && dEle > 0) {
          climbGainM += dEle;
          climbSec += dt;
        }
      } else if (grade < -0.05) {
        downhillActualSec += dt;
        downhillPredictedFlatUnitDistM += distM * genericM;
        downhillDistM += distM;
        if (grade <= -VAM_GRADE_THRESHOLD && dEle < 0) {
          descentLossM += -dEle;
          descentSec += dt;
        }
      }
    }

    if (recDistM >= 15_000) {
      const fade = computeFadeAnalysis(rec.rawTrackPoints);
      if (fade.recommendedFatigueDrift !== null) {
        driftSamples.push(fade.recommendedFatigueDrift);
      }
    }
  }

  if (fileNames.length === 0 || totalMovingDistM < 500) {
    throw new Error(
      'Uploaded file(s) lack valid GPS timestamps and elevation data for calibration.',
    );
  }

  // Establish empirical flat pace (sec/meter); if recording was 100% steep, fall back to overall GAP
  const totalEffM =
    flatDistM + uphillPredictedFlatUnitDistM + downhillPredictedFlatUnitDistM;
  const totalMovingSec = flatMovingSec + uphillActualSec + downhillActualSec;
  const flatSecPerM =
    flatDistM >= 400
      ? flatMovingSec / flatDistM
      : totalEffM > 100
        ? totalMovingSec / totalEffM
        : null;

  let uphillScale = 1.0;
  if (flatSecPerM && uphillPredictedFlatUnitDistM > 0 && uphillDistM >= 200) {
    const predictedUphillSec = uphillPredictedFlatUnitDistM * flatSecPerM;
    const rawRatio = uphillActualSec / Math.max(1, predictedUphillSec);
    const weight = Math.min(1, uphillDistM / (SHRINKAGE_KM * 1000));
    const blended = 1 + (rawRatio - 1) * weight;
    uphillScale = Math.round(Math.max(MIN_SCALE, Math.min(MAX_SCALE, blended)) * 100) / 100;
  }

  let downhillScale = 1.0;
  if (flatSecPerM && downhillPredictedFlatUnitDistM > 0 && downhillDistM >= 200) {
    const predictedDownhillSec = downhillPredictedFlatUnitDistM * flatSecPerM;
    const rawRatio = downhillActualSec / Math.max(1, predictedDownhillSec);
    const weight = Math.min(1, downhillDistM / (SHRINKAGE_KM * 1000));
    const blended = 1 + (rawRatio - 1) * weight;
    downhillScale = Math.round(Math.max(MIN_SCALE, Math.min(MAX_SCALE, blended)) * 100) / 100;
  }

  const avgClimbingVamMPerHr =
    climbSec >= 60 && climbGainM > 15 ? Math.round((climbGainM / climbSec) * 3600) : null;
  const avgDescentMPerHr =
    descentSec >= 60 && descentLossM > 15 ? Math.round((descentLossM / descentSec) * 3600) : null;
  const flatPaceSecPerKm = flatSecPerM !== null ? Math.round(flatSecPerM * 1000) : null;
  const suggestedFatigueDrift =
    driftSamples.length > 0
      ? Math.round((driftSamples.reduce((a, b) => a + b, 0) / driftSamples.length) * 100) / 100
      : null;

  return {
    enabled: true,
    uphillScale,
    downhillScale,
    avgClimbingVamMPerHr,
    avgDescentMPerHr,
    flatPaceSecPerKm,
    suggestedFatigueDrift,
    sampleCount: fileNames.length,
    totalSampleKm: Math.round((totalMovingDistM / 1000) * 10) / 10,
    sourceFileNames: fileNames,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Validates and sanitizes a PersonalGradeCalibration loaded from localStorage or .trailarc.json.
 */
export function sanitizePersonalCalibration(
  raw: unknown,
): PersonalGradeCalibration | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<PersonalGradeCalibration>;
  if (
    typeof obj.uphillScale !== 'number' ||
    !Number.isFinite(obj.uphillScale) ||
    typeof obj.downhillScale !== 'number' ||
    !Number.isFinite(obj.downhillScale)
  ) {
    return null;
  }
  return {
    enabled: Boolean(obj.enabled),
    uphillScale: Math.max(MIN_SCALE, Math.min(MAX_SCALE, obj.uphillScale)),
    downhillScale: Math.max(MIN_SCALE, Math.min(MAX_SCALE, obj.downhillScale)),
    avgClimbingVamMPerHr:
      typeof obj.avgClimbingVamMPerHr === 'number' && Number.isFinite(obj.avgClimbingVamMPerHr)
        ? obj.avgClimbingVamMPerHr
        : null,
    avgDescentMPerHr:
      typeof obj.avgDescentMPerHr === 'number' && Number.isFinite(obj.avgDescentMPerHr)
        ? obj.avgDescentMPerHr
        : null,
    flatPaceSecPerKm:
      typeof obj.flatPaceSecPerKm === 'number' && Number.isFinite(obj.flatPaceSecPerKm)
        ? obj.flatPaceSecPerKm
        : null,
    suggestedFatigueDrift:
      typeof obj.suggestedFatigueDrift === 'number' && Number.isFinite(obj.suggestedFatigueDrift)
        ? obj.suggestedFatigueDrift
        : null,
    sampleCount:
      typeof obj.sampleCount === 'number' && obj.sampleCount > 0 ? Math.round(obj.sampleCount) : 1,
    totalSampleKm:
      typeof obj.totalSampleKm === 'number' && Number.isFinite(obj.totalSampleKm)
        ? obj.totalSampleKm
        : 0,
    sourceFileNames: Array.isArray(obj.sourceFileNames)
      ? obj.sourceFileNames.filter((s): s is string => typeof s === 'string')
      : [],
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
  };
}
