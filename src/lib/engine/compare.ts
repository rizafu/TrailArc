import type { PreprocessedCourse, Race, RaceCategory } from '../types/domain.ts';
import { computeTrailMetrics, itraCategoryFromEffortKm, itraPointsFromEffortKm } from './metrics.ts';

export interface CompareGpxProfile {
  samples: number[];
  minM: number;
  maxM: number;
  peakIdx?: number;
}

export interface SimilarCourseMatch {
  race: Race;
  category: RaceCategory;
  similarityPct: number;
  effortKm: number;
  verticalDensity: number | null;
}

export interface RouteCompareItem {
  key: string;
  source: 'catalog' | 'gpx';
  title: string;
  subtitle: string;
  raceId?: string;
  categoryId?: string;
  distanceKm: number | null;
  elevationGainM: number | null;
  elevationLossM: number | null;
  effortKm: number | null;
  verticalDensity: number | null;
  peakElevationM: number | null;
  baseElevationM: number | null;
  overallCotMinutes: number | null;
  effortPerHr: number | null;
  itraPoints: number | null;
  itraCategory: string | null;
  highAltitudePct: number | null;
  /** Uniformly spaced elevation samples (meters) from start to finish */
  elevationSamples: number[];
}

function relDiff(a: number, b: number, floor = 1): number {
  const denom = Math.max(floor, Math.max(Math.abs(a), Math.abs(b)));
  return Math.abs(a - b) / denom;
}

/**
 * Finds the most comparable races/categories from the static catalog matched by
 * Effort-KM, vertical density (m/km), distance, and peak elevation.
 * Returns at most one best-matching category per distinct race.
 */
export function findSimilarRaceCategories(
  targetRace: Race,
  targetCategory: RaceCategory,
  catalog: Race[],
  limit = 4,
): SimilarCourseMatch[] {
  const targetMetrics = computeTrailMetrics(targetCategory);
  if (targetMetrics.effortKm === null || targetMetrics.effortKm <= 0) return [];

  const targetEffort = targetMetrics.effortKm;
  const targetDensity = targetMetrics.verticalDensity;
  const targetDist = targetCategory.distanceKm;
  const targetPeak = targetCategory.summitElevationM ?? null;

  const bestPerRace: SimilarCourseMatch[] = [];

  for (const race of catalog) {
    if (race.id === targetRace.id || race.status === 'canceled') continue;

    let bestMatch: SimilarCourseMatch | null = null;

    for (const cat of race.categories) {
      const m = computeTrailMetrics(cat);
      if (m.effortKm === null || m.effortKm <= 0) continue;

      // Hard pre-filter so ultra races don't match 10K fun runs
      const effortRatio = m.effortKm / targetEffort;
      if (effortRatio < 0.55 || effortRatio > 1.75) continue;

      let weightedError = 0;
      let totalWeight = 0;

      weightedError += 0.45 * relDiff(m.effortKm, targetEffort, 5);
      totalWeight += 0.45;

      if (targetDensity !== null && m.verticalDensity !== null) {
        weightedError += 0.30 * relDiff(m.verticalDensity, targetDensity, 10);
        totalWeight += 0.30;
      }

      if (
        targetDist !== null &&
        targetDist > 0 &&
        cat.distanceKm !== null &&
        cat.distanceKm > 0
      ) {
        weightedError += 0.15 * relDiff(cat.distanceKm, targetDist, 5);
        totalWeight += 0.15;
      }

      if (targetPeak !== null && cat.summitElevationM !== null && cat.summitElevationM !== undefined) {
        weightedError += 0.10 * relDiff(cat.summitElevationM, targetPeak, 300);
        totalWeight += 0.10;
      }

      const normErr = totalWeight > 0 ? weightedError / totalWeight : 1;
      const similarityPct = Math.max(0, Math.min(99, Math.round((1 - normErr) * 100)));

      if (!bestMatch || similarityPct > bestMatch.similarityPct) {
        bestMatch = {
          race,
          category: cat,
          similarityPct,
          effortKm: m.effortKm,
          verticalDensity: m.verticalDensity,
        };
      }
    }

    if (bestMatch && bestMatch.similarityPct >= 55) {
      bestPerRace.push(bestMatch);
    }
  }

  return bestPerRace
    .sort((a, b) => b.similarityPct - a.similarityPct || a.race.name.localeCompare(b.race.name))
    .slice(0, Math.max(1, limit));
}

function estimateHighAltitudePctFromSamples(samples: number[]): number | null {
  if (samples.length === 0) return null;
  let above = 0;
  for (const ele of samples) {
    if (ele > 1500) above++;
  }
  return Math.round((above / samples.length) * 100);
}

/**
 * Builds a normalized RouteCompareItem from a catalog Race + RaceCategory (+ optional precomputed GPX profile).
 */
export function buildCatalogCompareItem(
  race: Race,
  category: RaceCategory,
  gpxProfile?: CompareGpxProfile | null,
): RouteCompareItem {
  const m = computeTrailMetrics(category);
  const samples = gpxProfile?.samples ?? [];
  const peakElevationM =
    category.summitElevationM ?? (gpxProfile ? Math.round(gpxProfile.maxM) : null);
  const baseElevationM =
    category.baseElevationM ?? (gpxProfile ? Math.round(gpxProfile.minM) : null);
  const derivedItra =
    category.itraPoints ??
    (m.effortKm !== null ? itraPointsFromEffortKm(m.effortKm) : null);
  const itraCategory =
    m.effortKm !== null ? itraCategoryFromEffortKm(m.effortKm) : null;

  return {
    key: `${race.id}:${category.id}`,
    source: 'catalog',
    title: `${race.name} — ${category.label}`,
    subtitle: `${race.startDate} · ${race.location}`,
    raceId: race.id,
    categoryId: category.id,
    distanceKm: category.distanceKm,
    elevationGainM: category.elevationGainM,
    elevationLossM: category.elevationGainM, // symmetric estimate for catalog-only categories
    effortKm: m.effortKm,
    verticalDensity: m.verticalDensity,
    peakElevationM,
    baseElevationM,
    overallCotMinutes: category.overallCotMinutes,
    effortPerHr: m.effortPerHr,
    itraPoints: derivedItra,
    itraCategory,
    highAltitudePct: estimateHighAltitudePctFromSamples(samples),
    elevationSamples: samples,
  };
}

/**
 * Builds a normalized RouteCompareItem from a user-uploaded PreprocessedCourse GPX track.
 */
export function buildGpxCompareItem(
  course: PreprocessedCourse,
  fileName: string,
): RouteCompareItem {
  const effortKm = Number((course.distanceKm + course.elevationGainM / 100).toFixed(1));
  const verticalDensity =
    course.distanceKm > 0 ? Math.round(course.elevationGainM / course.distanceKm) : null;

  const validEles = course.points
    .map((p) => p.ele)
    .filter((v): v is number => v !== null && Number.isFinite(v));

  const targetBins = 72;
  const samples: number[] = [];
  if (validEles.length >= 2) {
    const step = (course.points.length - 1) / (targetBins - 1);
    for (let i = 0; i < targetBins; i++) {
      const idx = Math.min(course.points.length - 1, Math.round(i * step));
      const e = course.points[idx]?.ele;
      if (e !== null && e !== undefined && Number.isFinite(e)) {
        samples.push(Math.round(e));
      }
    }
  }

  return {
    key: `gpx:${fileName}`,
    source: 'gpx',
    title: course.name || fileName.replace(/\.gpx$/i, ''),
    subtitle: `Uploaded GPX · ${fileName}`,
    distanceKm: Number(course.distanceKm.toFixed(1)),
    elevationGainM: Math.round(course.elevationGainM),
    elevationLossM: Math.round(course.elevationLossM),
    effortKm,
    verticalDensity,
    peakElevationM: validEles.length > 0 ? Math.round(Math.max(...validEles)) : null,
    baseElevationM: validEles.length > 0 ? Math.round(Math.min(...validEles)) : null,
    overallCotMinutes: null,
    effortPerHr: null,
    itraPoints: itraPointsFromEffortKm(effortKm),
    itraCategory: itraCategoryFromEffortKm(effortKm),
    highAltitudePct: estimateHighAltitudePctFromSamples(samples),
    elevationSamples: samples,
  };
}

/**
 * Converts a RouteCompareItem's elevation samples into [x, elevationM] chart coordinates
 * in either 'km' (absolute distance) or 'pct' (0..100% normalized progress) mode.
 */
export function buildOverlaySeries(
  item: RouteCompareItem | null,
  xMode: 'km' | 'pct',
): Array<[number, number]> {
  if (!item || item.elevationSamples.length < 2) return [];
  const samples = item.elevationSamples;
  const maxX = xMode === 'pct' ? 100 : (item.distanceKm ?? 100);
  return samples.map((ele, idx) => {
    const ratio = idx / (samples.length - 1);
    return [Number((ratio * maxX).toFixed(2)), Math.round(ele)];
  });
}
