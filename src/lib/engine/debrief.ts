import type {
  AltitudeAcclimatization,
  PaceStrategyResult,
  PlanWaypoint,
  PreprocessedCourse,
  RawTrackPoint,
  RecordedActivityStats,
  SavedPacePlan,
  SegmentOverride,
} from '../types/domain.ts';
import { computeRecordedActivityStats } from './activityStats.ts';
import { formatDuration, isFiniteNumber } from './format.ts';
import { gradeMultiplier, solvePaceStrategy } from './paceSolver.ts';
import { clampGrade, haversineMeters } from './trackPreprocessor.ts';

export interface DebriefPlanInput {
  id: string | null;
  planName: string;
  targetTotalSec: number;
  fatigueDrift: number;
  altitudeAcclimatization: AltitudeAcclimatization;
  waypoints: PlanWaypoint[];
  segmentOverrides: SegmentOverride[];
  plannedDistKm: number | null;
}

export interface DebriefLegComparison {
  index: number;
  name: string;
  fromKm: number;
  toKm: number;
  distKm: number;
  plannedArrivalSec: number;
  actualArrivalSec: number | null;
  deltaArrivalSec: number | null;
  plannedRestSec: number;
  actualStoppedSec: number;
  deltaRestSec: number;
  plannedLegMovingSec: number;
  actualLegElapsedSec: number | null;
  deltaLegSec: number | null;
  plannedPaceSecPerKm: number | null;
  actualGapSecPerKm: number | null;
  cotSec: number | null;
  actualCotMarginSec: number | null;
}

export interface DebriefFadeAnalysis {
  firstHalfVamMPerHr: number | null;
  secondHalfVamMPerHr: number | null;
  /** Positive % means 2nd-half climbing VAM slowed down compared to 1st half */
  vamDecayPct: number | null;
  firstHalfGapSecPerKm: number | null;
  secondHalfGapSecPerKm: number | null;
  /** Positive % means 2nd-half GAP slowed down compared to 1st half */
  gapFadePct: number | null;
  /** Suggested fatigueDrift for next Pace Studio plan (clamped to [0.02, 0.22]) */
  recommendedFatigueDrift: number | null;
}

export interface DebriefInsight {
  id: string;
  severity: 'positive' | 'caution' | 'risk';
  titleEn: string;
  titleId: string;
  detailEn: string;
  detailId: string;
}

export interface DebriefResult {
  planName: string;
  plannedTotalSec: number;
  actualElapsedSec: number;
  actualMovingSec: number;
  finishDeltaSec: number;
  plannedTotalRestSec: number;
  actualTotalStoppedSec: number;
  restDeltaSec: number;
  plannedDistKm: number;
  actualDistKm: number;
  distDiffPct: number;
  plannedBasePaceSecPerKm: number | null;
  actualGapSecPerKm: number | null;
  plannedResult: PaceStrategyResult;
  activityStats: RecordedActivityStats;
  legs: DebriefLegComparison[];
  fade: DebriefFadeAnalysis;
  insights: DebriefInsight[];
  /** [km, deltaMinutes] series starting at [0, 0] for ECharts ahead/behind curve */
  deltaSeries: Array<[number, number]>;
}

const PAUSE_GAP_SEC = 120;
const MOVING_SPEED_THRESHOLD_MPS = 0.35;
const MOVING_CLIMB_RATE_MPS = 0.08;
const MAX_SANE_SPEED_MPS = 12;
const CP_ZONE_RADIUS_KM = 0.18;
const VAM_GRADE_THRESHOLD = 0.08;

interface TimedTrackSample {
  km: number;
  elapsedSec: number;
  ele: number | null;
  dtSec: number;
  distM: number;
  dEle: number;
  isPaused: boolean;
  grade: number;
}

function buildTimedSamples(rawTrackPoints: RawTrackPoint[]): TimedTrackSample[] {
  const valid: Array<{ lat: number; lon: number; ele: number | null; timeMs: number }> = [];
  for (const pt of rawTrackPoints) {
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
  if (valid.length < 2) return [];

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

  const startMs = valid[0]!.timeMs;
  const out: TimedTrackSample[] = [
    {
      km: 0,
      elapsedSec: 0,
      ele: smoothedEle[0] ?? null,
      dtSec: 0,
      distM: 0,
      dEle: 0,
      isPaused: false,
      grade: 0,
    },
  ];

  let cumDistM = 0;
  for (let i = 1; i < valid.length; i++) {
    const prev = valid[i - 1]!;
    const curr = valid[i]!;
    const dtSec = (curr.timeMs - prev.timeMs) / 1000;
    if (!Number.isFinite(dtSec) || dtSec <= 0) continue;

    const rawDistM = haversineMeters(prev.lat, prev.lon, curr.lat, curr.lon);
    const speedMps = rawDistM / dtSec;
    const distM = speedMps > MAX_SANE_SPEED_MPS ? 0 : rawDistM;
    cumDistM += distM;

    const e0 = smoothedEle[i - 1] ?? null;
    const e1 = smoothedEle[i] ?? null;
    const dEle = e0 !== null && e1 !== null ? e1 - e0 : 0;
    const climbRateMps = Math.abs(dEle) / dtSec;

    const isPaused =
      dtSec > PAUSE_GAP_SEC ||
      (speedMps < MOVING_SPEED_THRESHOLD_MPS && climbRateMps < MOVING_CLIMB_RATE_MPS);
    const grade = distM >= 3 && e0 !== null && e1 !== null ? clampGrade(dEle / distM) : 0;

    out.push({
      km: cumDistM / 1000,
      elapsedSec: (curr.timeMs - startMs) / 1000,
      ele: e1,
      dtSec,
      distM,
      dEle,
      isPaused,
      grade,
    });
  }

  return out;
}

function findElapsedAtKm(samples: TimedTrackSample[], targetKm: number): number | null {
  if (samples.length < 2) return null;
  if (targetKm <= 0) return 0;
  const last = samples[samples.length - 1]!;
  if (targetKm >= last.km) return last.elapsedSec;

  let lo = 0;
  let hi = samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid]!.km <= targetKm) lo = mid;
    else hi = mid;
  }
  const a = samples[lo]!;
  const b = samples[hi]!;
  const span = b.km - a.km;
  const t = span > 1e-6 ? (targetKm - a.km) / span : 0;
  return a.elapsedSec + (b.elapsedSec - a.elapsedSec) * t;
}

function computeHalfMetrics(
  samples: TimedTrackSample[],
  fromKm: number,
  toKm: number,
): { vamMPerHr: number | null; gapSecPerKm: number | null } {
  let movingSec = 0;
  let effDistM = 0;
  let climbGainM = 0;
  let climbSec = 0;

  for (let i = 1; i < samples.length; i++) {
    const s = samples[i]!;
    if (s.km < fromKm || s.km > toKm || s.isPaused) continue;
    movingSec += s.dtSec;
    effDistM += s.distM * gradeMultiplier(s.grade);
    if (s.grade >= VAM_GRADE_THRESHOLD && s.dEle > 0) {
      climbGainM += s.dEle;
      climbSec += s.dtSec;
    }
  }

  const vamMPerHr = climbSec >= 60 && climbGainM > 15 ? (climbGainM / climbSec) * 3600 : null;
  const gapSecPerKm = effDistM > 100 && movingSec >= 30 ? movingSec / (effDistM / 1000) : null;
  return { vamMPerHr, gapSecPerKm };
}

export function computeFadeAnalysis(rawTrackPoints: RawTrackPoint[]): DebriefFadeAnalysis {
  const samples = buildTimedSamples(rawTrackPoints);
  if (samples.length < 10) {
    return {
      firstHalfVamMPerHr: null,
      secondHalfVamMPerHr: null,
      vamDecayPct: null,
      firstHalfGapSecPerKm: null,
      secondHalfGapSecPerKm: null,
      gapFadePct: null,
      recommendedFatigueDrift: null,
    };
  }

  const totalKm = samples[samples.length - 1]!.km;
  const midKm = totalKm / 2;
  const first = computeHalfMetrics(samples, 0, midKm);
  const second = computeHalfMetrics(samples, midKm, totalKm);

  const vamDecayPct =
    first.vamMPerHr !== null && second.vamMPerHr !== null && first.vamMPerHr > 0
      ? ((first.vamMPerHr - second.vamMPerHr) / first.vamMPerHr) * 100
      : null;

  const gapFadePct =
    first.gapSecPerKm !== null && second.gapSecPerKm !== null && first.gapSecPerKm > 0
      ? ((second.gapSecPerKm - first.gapSecPerKm) / first.gapSecPerKm) * 100
      : null;

  let recommendedFatigueDrift: number | null = null;
  if (gapFadePct !== null) {
    // Half-to-half fade approximates overall linear fatigueDrift in TrailArc's solver
    const rawDrift = Math.max(0.02, Math.min(0.22, (gapFadePct / 100) * 1.15));
    recommendedFatigueDrift = Math.round(rawDrift * 100) / 100;
  } else if (vamDecayPct !== null) {
    const rawDrift = Math.max(0.02, Math.min(0.22, (vamDecayPct / 100) * 0.65));
    recommendedFatigueDrift = Math.round(rawDrift * 100) / 100;
  }

  return {
    firstHalfVamMPerHr: first.vamMPerHr,
    secondHalfVamMPerHr: second.vamMPerHr,
    vamDecayPct,
    firstHalfGapSecPerKm: first.gapSecPerKm,
    secondHalfGapSecPerKm: second.gapSecPerKm,
    gapFadePct,
    recommendedFatigueDrift,
  };
}

function formatSignedMin(sec: number): string {
  const absMin = Math.round(Math.abs(sec) / 60);
  if (absMin === 0) return '0m';
  return `${sec > 0 ? '+' : '−'}${absMin}m`;
}

function buildInsights(
  finishDeltaSec: number,
  restDeltaSec: number,
  plannedTotalRestSec: number,
  actualTotalStoppedSec: number,
  legs: DebriefLegComparison[],
  fade: DebriefFadeAnalysis,
  distDiffPct: number,
): DebriefInsight[] {
  const insights: DebriefInsight[] = [];

  // 1. Overall finish execution
  const absFinishMin = Math.round(Math.abs(finishDeltaSec) / 60);
  if (finishDeltaSec <= -120) {
    insights.push({
      id: 'finish-ahead',
      severity: 'positive',
      titleEn: `Finished ${absFinishMin} min ahead of plan`,
      titleId: `Finis ${absFinishMin} menit lebih cepat dari rencana`,
      detailEn: `Strong execution across the course. Your actual pace beat your target finish time by ${formatDuration(Math.abs(finishDeltaSec), { compact: true })}.`,
      detailId: `Eksekusi sangat solid. Pace aktual Anda melampaui target finis sebesar ${formatDuration(Math.abs(finishDeltaSec), { compact: true })}.`,
    });
  } else if (finishDeltaSec <= 600) {
    insights.push({
      id: 'finish-ontarget',
      severity: 'positive',
      titleEn: `Right on target (${formatSignedMin(finishDeltaSec)})`,
      titleId: `Tepat sasaran (${formatSignedMin(finishDeltaSec)})`,
      detailEn: 'Actual finish landed within 10 minutes of your planned strategy — very well-calibrated pacing.',
      detailId: 'Waktu finis aktual berada dalam selisih 10 menit dari strategi rencana — kalibrasi pace sangat presisi.',
    });
  } else {
    insights.push({
      id: 'finish-behind',
      severity: finishDeltaSec > 2400 ? 'risk' : 'caution',
      titleEn: `Finished ${absFinishMin} min behind plan`,
      titleId: `Finis ${absFinishMin} menit lebih lambat dari rencana`,
      detailEn: `Total elapsed time ran ${formatDuration(finishDeltaSec, { compact: true })} over target. Review aid-station stops and late-race fade below to tighten next race's plan.`,
      detailId: `Total waktu tempuh melampaui target sebesar ${formatDuration(finishDeltaSec, { compact: true })}. Cek durasi istirahat di WS dan penurunan pace di paruh akhir di bawah.`,
    });
  }

  // 2. Aid-station & stopped time discipline
  const restDeltaMin = Math.round(restDeltaSec / 60);
  if (restDeltaSec >= 240) {
    const worstRestLeg = [...legs]
      .filter((l) => l.deltaRestSec > 60)
      .sort((a, b) => b.deltaRestSec - a.deltaRestSec)[0];
    const cpNoteEn = worstRestLeg
      ? ` Biggest extra stop was around ${worstRestLeg.name} (${formatSignedMin(worstRestLeg.deltaRestSec)}).`
      : '';
    const cpNoteId = worstRestLeg
      ? ` Tambahan berhenti terbesar ada di sekitar ${worstRestLeg.name} (${formatSignedMin(worstRestLeg.deltaRestSec)}).`
      : '';
    insights.push({
      id: 'rest-over',
      severity: restDeltaSec > 900 ? 'risk' : 'caution',
      titleEn: `Spent +${restDeltaMin} min extra stopped vs. rest budget`,
      titleId: `Berhenti +${restDeltaMin} menit lebih lama dari anggaran istirahat`,
      detailEn: `Actual stopped time was ${formatDuration(actualTotalStoppedSec, { compact: true })} vs. ${formatDuration(plannedTotalRestSec, { compact: true })} planned.${cpNoteEn}`,
      detailId: `Total berhenti aktual ${formatDuration(actualTotalStoppedSec, { compact: true })} dibanding rencana ${formatDuration(plannedTotalRestSec, { compact: true })}.${cpNoteId}`,
    });
  } else if (actualTotalStoppedSec <= plannedTotalRestSec + 180) {
    insights.push({
      id: 'rest-disciplined',
      severity: 'positive',
      titleEn: 'Disciplined aid-station transitions',
      titleId: 'Transisi Water Station sangat disiplin',
      detailEn: `Total stopped time (${formatDuration(actualTotalStoppedSec, { compact: true })}) stayed within your ${formatDuration(plannedTotalRestSec, { compact: true })} rest budget.`,
      detailId: `Total waktu berhenti (${formatDuration(actualTotalStoppedSec, { compact: true })}) tetap terjaga dalam anggaran ${formatDuration(plannedTotalRestSec, { compact: true })}.`,
    });
  }

  // 3. Climbing VAM / GAP fade analysis
  if (fade.vamDecayPct !== null) {
    const decay = Math.round(fade.vamDecayPct);
    const driftLabel =
      fade.recommendedFatigueDrift !== null
        ? `+${Math.round(fade.recommendedFatigueDrift * 100)}%`
        : '+10%';
    if (decay >= 15) {
      insights.push({
        id: 'vam-decay',
        severity: decay >= 25 ? 'risk' : 'caution',
        titleEn: `Climbing VAM dropped ${decay}% in the second half`,
        titleId: `VAM tanjakan turun ${decay}% di paruh kedua`,
        detailEn: `Uphill power faded from ${Math.round(fade.firstHalfVamMPerHr ?? 0)} to ${Math.round(fade.secondHalfVamMPerHr ?? 0)} m/hr. Consider setting Fatigue Drift to ${driftLabel} in Pace Studio for similar ultras.`,
        detailId: `Kecepatan menanjak turun dari ${Math.round(fade.firstHalfVamMPerHr ?? 0)} menjadi ${Math.round(fade.secondHalfVamMPerHr ?? 0)} m/jam. Pertimbangkan Fatigue Drift ${driftLabel} di Pace Studio untuk ultra serupa.`,
      });
    } else if (decay <= 8) {
      insights.push({
        id: 'vam-steady',
        severity: 'positive',
        titleEn: `Strong climbing durability (${decay <= 0 ? 'negative split' : `${decay}% VAM drop`})`,
        titleId: `Daya tahan menanjak sangat kuat (${decay <= 0 ? 'negative split' : `turun ${decay}%`})`,
        detailEn: `Sustained ${Math.round(fade.secondHalfVamMPerHr ?? 0)} m/hr on late climbs (vs. ${Math.round(fade.firstHalfVamMPerHr ?? 0)} m/hr early).`,
        detailId: `Mampu menjaga ${Math.round(fade.secondHalfVamMPerHr ?? 0)} m/jam di tanjakan akhir (vs ${Math.round(fade.firstHalfVamMPerHr ?? 0)} m/jam di awal).`,
      });
    }
  } else if (fade.gapFadePct !== null && fade.gapFadePct >= 12) {
    const fadePct = Math.round(fade.gapFadePct);
    insights.push({
      id: 'gap-fade',
      severity: 'caution',
      titleEn: `Effort pace faded ${fadePct}% after halfway`,
      titleId: `Pace usaha (GAP) melambat ${fadePct}% setelah setengah jarak`,
      detailEn: `Consider starting slightly more conservatively in the first third to preserve late-race speed.`,
      detailId: `Pertimbangkan start sedikit lebih konservatif di sepertiga awal agar tenaga di paruh akhir tetap terjaga.`,
    });
  }

  // 4. Slowest vs strongest leg callout
  const validLegDeltas = legs.filter((l) => l.deltaLegSec !== null);
  if (validLegDeltas.length >= 2) {
    const slowest = [...validLegDeltas].sort(
      (a, b) => (b.deltaLegSec ?? 0) - (a.deltaLegSec ?? 0),
    )[0];
    if (slowest && (slowest.deltaLegSec ?? 0) >= 180) {
      insights.push({
        id: 'slowest-leg',
        severity: 'caution',
        titleEn: `Biggest slowdown: Leg ${slowest.index + 1} (${slowest.name})`,
        titleId: `Perlambatan terbesar: Segmen ${slowest.index + 1} (${slowest.name})`,
        detailEn: `Lost ${formatSignedMin(slowest.deltaLegSec ?? 0)} on KM ${slowest.fromKm.toFixed(1)}–${slowest.toKm.toFixed(1)}. If terrain was technical/muddy, add a 1.25–1.35× terrain override next time.`,
        detailId: `Kehilangan ${formatSignedMin(slowest.deltaLegSec ?? 0)} pada KM ${slowest.fromKm.toFixed(1)}–${slowest.toKm.toFixed(1)}. Jika medan teknis/berlumpur, tambahkan override medan 1,25–1,35× di rencana berikutnya.`,
      });
    }
  }

  // 5. Watch GPS distance variance note
  if (Math.abs(distDiffPct) >= 3) {
    insights.push({
      id: 'gps-drift',
      severity: 'caution',
      titleEn: `Watch GPS distance differed by ${distDiffPct > 0 ? '+' : ''}${distDiffPct.toFixed(1)}%`,
      titleId: `Jarak GPS jam berbeda ${distDiffPct > 0 ? '+' : ''}${distDiffPct.toFixed(1)}%`,
      detailEn: 'Checkpoints were proportionally aligned to compensate for watch GPS drift.',
      detailId: 'Checkpoint telah diselaraskan secara proporsional untuk mengompensasi selisih jarak GPS jam.',
    });
  }

  return insights;
}

/**
 * Evaluates a saved race plan against an uploaded recorded watch activity (.fit/.tcx/.gpx)
 * and produces a full Plan vs. Actual debrief report.
 */
export function evaluateRaceDebrief(
  plan: DebriefPlanInput,
  actualCourse: PreprocessedCourse,
  rawTrackPoints: RawTrackPoint[],
): DebriefResult {
  const activityStats =
    actualCourse.activityStats ?? computeRecordedActivityStats(rawTrackPoints);
  if (!activityStats) {
    throw new Error(
      'Uploaded file has no recorded timestamps. Upload an actual race recording (.fit, .tcx, or timestamped .gpx) from your watch or Strava.',
    );
  }

  const samples = buildTimedSamples(rawTrackPoints);
  if (samples.length < 10) {
    throw new Error('Recorded track has too few timestamped points for debrief analysis.');
  }

  // Solve the planned strategy on the actual course's elevation geometry (scaled to plan's waypoints)
  const plannedResult = solvePaceStrategy({
    points: actualCourse.points,
    targetTotalSec: plan.targetTotalSec,
    fatigueDrift: plan.fatigueDrift,
    altitudeAcclimatization: plan.altitudeAcclimatization,
    waypoints: plan.waypoints,
    segmentOverrides: plan.segmentOverrides,
  });

  const actualTotalKm = samples[samples.length - 1]!.km;
  const plannedDistKm =
    plan.plannedDistKm && plan.plannedDistKm > 0
      ? plan.plannedDistKm
      : actualCourse.distanceKm;
  const distScale = plannedResult.totalDistKm > 0 ? actualTotalKm / plannedResult.totalDistKm : 1;
  const distDiffPct =
    plannedDistKm > 0 ? ((actualTotalKm - plannedDistKm) / plannedDistKm) * 100 : 0;

  const legs: DebriefLegComparison[] = [];
  const deltaSeries: Array<[number, number]> = [[0, 0]];
  let prevActualDepartureSec = 0;

  for (const leg of plannedResult.legs) {
    const scaledFromKm = leg.fromKm * distScale;
    const scaledToKm = leg.toKm * distScale;
    const isFinish = leg.waypointType === 'finish';

    const actualArrivalSec = isFinish
      ? activityStats.elapsedSec
      : findElapsedAtKm(samples, scaledToKm);

    // Compute stopped time inside CP zone (±180m) for non-finish checkpoints
    let actualStoppedSec = 0;
    if (!isFinish) {
      const zoneStart = Math.max(0, scaledToKm - CP_ZONE_RADIUS_KM);
      const zoneEnd = Math.min(actualTotalKm, scaledToKm + CP_ZONE_RADIUS_KM);
      for (let i = 1; i < samples.length; i++) {
        const s = samples[i]!;
        if (s.km >= zoneStart && s.km <= zoneEnd && s.isPaused) {
          actualStoppedSec += s.dtSec;
        }
      }
    }

    // Compute actual leg GAP across moving samples in [scaledFromKm, scaledToKm]
    let legMovingSec = 0;
    let legEffDistM = 0;
    for (let i = 1; i < samples.length; i++) {
      const s = samples[i]!;
      if (s.km > scaledFromKm && s.km <= scaledToKm && !s.isPaused) {
        legMovingSec += s.dtSec;
        legEffDistM += s.distM * gradeMultiplier(s.grade);
      }
    }
    const actualGapSecPerKm =
      legEffDistM > 50 && legMovingSec > 10 ? legMovingSec / (legEffDistM / 1000) : null;

    const deltaArrivalSec =
      actualArrivalSec !== null ? actualArrivalSec - leg.arrivalSec : null;
    const actualLegElapsedSec =
      actualArrivalSec !== null ? Math.max(0, actualArrivalSec - prevActualDepartureSec) : null;
    const deltaLegSec =
      actualLegElapsedSec !== null ? actualLegElapsedSec - leg.movingSec : null;
    const actualCotMarginSec =
      leg.cotSec !== null && actualArrivalSec !== null
        ? leg.cotSec - (actualArrivalSec + actualStoppedSec)
        : null;

    legs.push({
      index: leg.index,
      name: leg.toName,
      fromKm: leg.fromKm,
      toKm: leg.toKm,
      distKm: leg.distKm,
      plannedArrivalSec: leg.arrivalSec,
      actualArrivalSec,
      deltaArrivalSec,
      plannedRestSec: leg.restSec,
      actualStoppedSec,
      deltaRestSec: actualStoppedSec - leg.restSec,
      plannedLegMovingSec: leg.movingSec,
      actualLegElapsedSec,
      deltaLegSec,
      plannedPaceSecPerKm: leg.avgPaceSecPerKm,
      actualGapSecPerKm,
      cotSec: leg.cotSec,
      actualCotMarginSec,
    });

    if (deltaArrivalSec !== null) {
      deltaSeries.push([
        Math.round(leg.toKm * 10) / 10,
        Math.round((deltaArrivalSec / 60) * 10) / 10,
      ]);
      prevActualDepartureSec = actualArrivalSec! + actualStoppedSec;
    }
  }

  const finishDeltaSec = activityStats.elapsedSec - plan.targetTotalSec;
  const restDeltaSec = activityStats.stoppedSec - plannedResult.totalRestSec;
  const fade = computeFadeAnalysis(rawTrackPoints);
  const insights = buildInsights(
    finishDeltaSec,
    restDeltaSec,
    plannedResult.totalRestSec,
    activityStats.stoppedSec,
    legs,
    fade,
    distDiffPct,
  );

  return {
    planName: plan.planName,
    plannedTotalSec: plan.targetTotalSec,
    actualElapsedSec: activityStats.elapsedSec,
    actualMovingSec: activityStats.movingSec,
    finishDeltaSec,
    plannedTotalRestSec: plannedResult.totalRestSec,
    actualTotalStoppedSec: activityStats.stoppedSec,
    restDeltaSec,
    plannedDistKm,
    actualDistKm: actualTotalKm,
    distDiffPct,
    plannedBasePaceSecPerKm: plannedResult.baseFlatPaceSecPerKm,
    actualGapSecPerKm: activityStats.actualGapSecPerKm,
    plannedResult,
    activityStats,
    legs,
    fade,
    insights,
    deltaSeries,
  };
}

export function savedPlanToDebriefInput(plan: SavedPacePlan): DebriefPlanInput {
  return {
    id: plan.id,
    planName: plan.planName,
    targetTotalSec: plan.targetTotalSec,
    fatigueDrift: plan.fatigueDrift,
    altitudeAcclimatization: plan.altitudeAcclimatization ?? 'lowland',
    waypoints: plan.waypoints,
    segmentOverrides: plan.segmentOverrides,
    plannedDistKm: plan.distanceKm,
  };
}

/**
 * Extracts a DebriefPlanInput from an imported `.trailarc.json` backup or single PacePlan JSON.
 */
export function extractDebriefPlanFromJson(raw: unknown): DebriefPlanInput {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid JSON file: expected a .trailarc.json plan object.');
  }
  const obj = raw as Record<string, unknown>;

  // Case 1: Full TrailArcBackup (.trailarc.json)
  const candidate =
    (obj.activePlan && typeof obj.activePlan === 'object'
      ? (obj.activePlan as Record<string, unknown>)
      : null) ??
    (Array.isArray(obj.savedPlans) && obj.savedPlans.length > 0 && typeof obj.savedPlans[0] === 'object'
      ? (obj.savedPlans[0] as Record<string, unknown>)
      : null) ??
    obj;

  const targetTotalSec = Number(candidate.targetTotalSec);
  if (!Number.isFinite(targetTotalSec) || targetTotalSec <= 0) {
    throw new Error('No valid pace plan (targetTotalSec) found in this JSON file.');
  }

  const planName =
    typeof candidate.planName === 'string' && candidate.planName.trim().length > 0
      ? candidate.planName.trim()
      : 'Imported TrailArc Plan';
  const fatigueDrift =
    typeof candidate.fatigueDrift === 'number' && Number.isFinite(candidate.fatigueDrift)
      ? candidate.fatigueDrift
      : 0.08;
  const alt = candidate.altitudeAcclimatization;
  const altitudeAcclimatization: AltitudeAcclimatization =
    alt === 'lowland' || alt === 'acclimatized' || alt === 'off' ? alt : 'lowland';

  const waypoints = Array.isArray(candidate.waypoints)
    ? (candidate.waypoints as PlanWaypoint[])
    : [];
  const segmentOverrides = Array.isArray(candidate.segmentOverrides)
    ? (candidate.segmentOverrides as SegmentOverride[])
    : [];
  const plannedDistKm =
    typeof candidate.distanceKm === 'number' && Number.isFinite(candidate.distanceKm)
      ? candidate.distanceKm
      : null;

  return {
    id: typeof candidate.id === 'string' ? candidate.id : null,
    planName,
    targetTotalSec,
    fatigueDrift,
    altitudeAcclimatization,
    waypoints,
    segmentOverrides,
    plannedDistKm,
  };
}
