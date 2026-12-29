import type { RawTrackPoint, RecordedActivityStats } from '../types/domain.ts';
import { isFiniteNumber } from './format.ts';
import { gradeMultiplier } from './paceSolver.ts';
import { clampGrade, haversineMeters } from './trackPreprocessor.ts';

const MIN_TIMESTAMPED_POINTS = 10;
const MIN_ELAPSED_SEC = 60;
const MIN_DISTANCE_METERS = 200;
const PAUSE_GAP_SEC = 120;
const MOVING_SPEED_THRESHOLD_MPS = 0.35; // ~1.26 km/h
const MOVING_CLIMB_RATE_MPS = 0.08; // ~288 m/hr steep hike still counts as moving
const MAX_SANE_SPEED_MPS = 12; // ~43 km/h GPS spike guard
const VAM_GRADE_THRESHOLD = 0.08;
const MIN_VAM_SAMPLE_SEC = 60;

interface TimestampedPoint {
  lat: number;
  lon: number;
  ele: number | null;
  timeMs: number;
  iso: string;
}

/**
 * Computes recorded activity telemetry from raw timestamped GPS trackpoints:
 * Moving vs. Elapsed time, Actual GAP (Minetti/trail curve), Climbing VAM (m/hr on >=8% climbs),
 * and Descent speed (m/hr on <=-8% descents).
 *
 * Returns `null` when the file is a planned route without valid ascending timestamps.
 */
export function computeRecordedActivityStats(
  trackPoints: RawTrackPoint[],
): RecordedActivityStats | null {
  const timed: TimestampedPoint[] = [];
  for (const pt of trackPoints) {
    if (!pt.time) continue;
    const ms = Date.parse(pt.time);
    if (!Number.isFinite(ms)) continue;
    timed.push({
      lat: pt.lat,
      lon: pt.lon,
      ele: isFiniteNumber(pt.ele) ? pt.ele : null,
      timeMs: ms,
      iso: pt.time,
    });
  }

  if (timed.length < MIN_TIMESTAMPED_POINTS) return null;

  const first = timed[0];
  const last = timed[timed.length - 1];
  if (!first || !last) return null;

  const elapsedSec = (last.timeMs - first.timeMs) / 1000;
  if (!Number.isFinite(elapsedSec) || elapsedSec < MIN_ELAPSED_SEC) return null;

  let totalDistM = 0;
  let movingSec = 0;
  let movingDistM = 0;
  let effDistM = 0;

  let climbGainM = 0;
  let climbSec = 0;
  let climbDistM = 0;

  let descentLossM = 0;
  let descentSec = 0;
  let descentDistM = 0;

  // Light 3-point elevation smoothing on raw points to avoid barometric/GPS jitter inflating VAM
  const smoothedEle: Array<number | null> = timed.map((pt, idx) => {
    if (pt.ele === null) return null;
    let sum = pt.ele;
    let count = 1;
    const prev = timed[idx - 1];
    const next = timed[idx + 1];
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

  for (let i = 1; i < timed.length; i++) {
    const prev = timed[i - 1];
    const curr = timed[i];
    if (!prev || !curr) continue;

    const dt = (curr.timeMs - prev.timeMs) / 1000;
    if (!Number.isFinite(dt) || dt <= 0) continue;

    const rawDistM = haversineMeters(prev.lat, prev.lon, curr.lat, curr.lon);
    const speedMps = rawDistM / dt;

    // Ignore absurd GPS teleports
    const distM = speedMps > MAX_SANE_SPEED_MPS ? 0 : rawDistM;
    totalDistM += distM;

    const e0 = smoothedEle[i - 1] ?? null;
    const e1 = smoothedEle[i] ?? null;
    const dEle = e0 !== null && e1 !== null ? e1 - e0 : 0;
    const climbRateMps = Math.abs(dEle) / dt;

    const isPaused =
      dt > PAUSE_GAP_SEC ||
      (speedMps < MOVING_SPEED_THRESHOLD_MPS && climbRateMps < MOVING_CLIMB_RATE_MPS);

    if (isPaused) continue;

    movingSec += dt;
    movingDistM += distM;

    const grade =
      distM >= 3 && e0 !== null && e1 !== null ? clampGrade(dEle / distM) : 0;
    effDistM += distM * gradeMultiplier(grade);

    if (grade >= VAM_GRADE_THRESHOLD && dEle > 0) {
      climbGainM += dEle;
      climbSec += dt;
      climbDistM += distM;
    } else if (grade <= -VAM_GRADE_THRESHOLD && dEle < 0) {
      descentLossM += -dEle;
      descentSec += dt;
      descentDistM += distM;
    }
  }

  if (totalDistM < MIN_DISTANCE_METERS || movingSec < 30) return null;

  const distanceKm = totalDistM / 1000;
  const movingDistKm = movingDistM / 1000;
  const stoppedSec = Math.max(0, elapsedSec - movingSec);

  const avgElapsedPaceSecPerKm = distanceKm > 0 ? elapsedSec / distanceKm : null;
  const avgMovingPaceSecPerKm = movingDistKm > 0 ? movingSec / movingDistKm : null;
  const actualGapSecPerKm = effDistM > 50 ? movingSec / (effDistM / 1000) : null;

  const climbingVamMPerHr =
    climbSec >= MIN_VAM_SAMPLE_SEC && climbGainM > 10
      ? (climbGainM / climbSec) * 3600
      : null;
  const descentMPerHr =
    descentSec >= MIN_VAM_SAMPLE_SEC && descentLossM > 10
      ? (descentLossM / descentSec) * 3600
      : null;

  return {
    elapsedSec,
    movingSec,
    stoppedSec,
    distanceKm,
    avgElapsedPaceSecPerKm,
    avgMovingPaceSecPerKm,
    actualGapSecPerKm,
    climbingVamMPerHr,
    climbingDistKm: climbDistM / 1000,
    descentMPerHr,
    descentDistKm: descentDistM / 1000,
    recordedStartISO: first.iso,
  };
}
