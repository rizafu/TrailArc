import type {
  Currency,
  Race,
  RaceCategory,
  RaceRegion,
  RaceStatus,
  ReadinessLevel,
  RunnerProfile,
  TrailDifficultyMetrics,
  UtmbIndexBucket,
} from '../types/domain.ts';
import { isFiniteNumber, MISSING_VALUE } from './format.ts';
import {
  assessReadiness,
  computeTrailMetrics,
  estimateComfortEffortPerHr,
} from './metrics.ts';
import {
  assessRaceReadiness,
  estimateProfileFromItra,
  type RaceReadinessAssessment,
  type RunnerReadinessProfile,
} from './readiness.ts';

export type RelativeTimeFilter = 'all' | 'upcoming' | 'done' | 'next_30d' | 'next_3m';
export type ReadinessFilter = 'all' | 'ready' | 'stretch' | 'ready_or_stretch';

export interface CalendarFilters {
  query: string;
  region: 'all' | RaceRegion;
  province: string; // 'all' or exact province name
  utmbBucket: 'all' | UtmbIndexBucket;
  status: 'all' | RaceStatus;
  minItra: number | null;
  minMtLevel: number | null;
  year: string; // 'all' or 'YYYY'
  relativeTime: RelativeTimeFilter;
  monthKey: string; // 'all' or 'YYYY-MM'
  readiness: ReadinessFilter;
  onlyWithGpx?: boolean;
}

export interface YearBucketSummary {
  year: string;
  raceCount: number;
}

export type AnalyticsSortKey =
  | 'date'
  | 'name'
  | 'distanceKm'
  | 'elevationGainM'
  | 'effortKm'
  | 'effortPerHr'
  | 'cotMinutes'
  | 'verticalDensity'
  | 'itraPoints'
  | 'mtLevel'
  | 'dnfRatePercent'
  | 'fee'
  | 'feePerEffortKm';

export type SortDirection = 'asc' | 'desc';

export interface EnrichedRaceCategoryRow {
  race: Race;
  category: RaceCategory;
  metrics: TrailDifficultyMetrics;
  readiness: ReadinessLevel;
  assessment: RaceReadinessAssessment | null;
  countdownDays: number;
  monthKey: string;
}

export interface MonthBucketSummary {
  monthKey: string; // YYYY-MM
  shortLabel: string; // e.g. "May 27"
  fullLabel: string; // e.g. "May 2027"
  raceCount: number;
}

export interface RacePreloadPayload {
  race: Race;
  category: RaceCategory;
  seededTargetSec: number;
}

export const DEFAULT_CALENDAR_FILTERS: CalendarFilters = {
  query: '',
  region: 'all',
  province: 'all',
  utmbBucket: 'all',
  status: 'all',
  minItra: null,
  minMtLevel: null,
  year: 'all',
  relativeTime: 'upcoming',
  monthKey: 'all',
  readiness: 'all',
  onlyWithGpx: false,
};

const MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];
const MONTH_FULL = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/**
 * Computes integer day difference from referenceDate to YYYY-MM-DD startDate.
 * Positive => days remaining (e.g. 14 => H-14), 0 => TODAY, negative => past.
 */
export function computeCountdownDays(
  startDateISO: string,
  referenceDate: Date = new Date(),
): number {
  const parts = startDateISO.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return 0;
  const raceUtc = Date.UTC(parts[0]!, parts[1]! - 1, parts[2]!);
  const refUtc = Date.UTC(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
  );
  return Math.round((raceUtc - refUtc) / 86_400_000);
}

/**
 * Formats TrailArc canonical countdown pills ("H-14", "H-0", "DONE", etc.).
 */
export function formatCountdown(days: number, status?: RaceStatus): string {
  if (status === 'canceled') return 'CANC';
  if (status === 'done' || days < 0) return 'DONE';
  if (days === 0) return 'H-0';
  return `H-${days}`;
}

export function getMonthKey(startDateISO: string): string {
  return startDateISO.slice(0, 7);
}

export function formatMonthLabel(monthKey: string, style: 'short' | 'full' = 'full'): string {
  const parts = monthKey.split('-').map(Number);
  if (parts.length !== 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) {
    return monthKey;
  }
  const year = parts[0]!;
  const mIdx = Math.max(0, Math.min(11, parts[1]! - 1));
  if (style === 'short') {
    return `${MONTH_SHORT[mIdx]} '${String(year).slice(-2)}`;
  }
  return `${MONTH_FULL[mIdx]} ${year}`;
}

export interface RaceTimezoneInfo {
  offset: string;
  label: string;
}

/**
 * Resolves the local timezone offset and label for a race based on its region and province/country.
 * Prevents Indonesian WIB (+07:00) or Japan/Korea (+09:00) races from being hardcoded as WITA (+08:00).
 */
export function getRaceTimezone(race: Pick<Race, 'region' | 'province'>): RaceTimezoneInfo {
  const prov = (race.province ?? '').trim().toLowerCase();

  if (prov.includes('japan')) return { offset: '+09:00', label: 'JST' };
  if (prov.includes('south korea') || prov.includes('korea')) return { offset: '+09:00', label: 'KST' };
  if (prov.includes('thailand')) return { offset: '+07:00', label: 'ICT' };
  if (prov.includes('malaysia')) return { offset: '+08:00', label: 'MYT' };
  if (prov.includes('hong kong')) return { offset: '+08:00', label: 'HKT' };
  if (prov.includes('vietnam')) return { offset: '+07:00', label: 'ICT' };
  if (prov.includes('taiwan') || prov.includes('philippines') || prov.includes('china') || prov.includes('singapore')) {
    return { offset: '+08:00', label: 'UTC+8' };
  }

  if (race.region === 'indonesia') {
    if (prov.includes('papua') || prov.includes('maluku')) {
      return { offset: '+09:00', label: 'WIT' };
    }
    if (
      prov.includes('bali') ||
      prov.includes('nusa tenggara') ||
      prov.includes('lombok') ||
      prov.includes('sulawesi') ||
      prov.includes('kalimantan timur') ||
      prov.includes('kalimantan selatan') ||
      prov.includes('kalimantan utara')
    ) {
      return { offset: '+08:00', label: 'WITA' };
    }
    return { offset: '+07:00', label: 'WIB' };
  }

  return { offset: '+08:00', label: 'UTC+8' };
}

/**
 * Formats multi-currency race registration fees cleanly (IDR, THB, MYR, JPY, HKD, USD).
 * Always returns '—' when missing or non-finite.
 */
export function formatCurrency(
  amount: number | null | undefined,
  currency: Currency,
  compact = false,
): string {
  if (!isFiniteNumber(amount) || amount < 0) return MISSING_VALUE;
  if (compact && currency === 'IDR' && amount >= 1_000_000) {
    const millions = amount / 1_000_000;
    return `IDR ${millions.toFixed(millions % 1 === 0 ? 0 : 2)}M`;
  }
  const decimals = currency === 'USD' && amount < 100 && amount % 1 !== 0 ? 2 : 0;
  return `${currency} ${Math.round(amount).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function isReadinessProfile(
  profile: RunnerProfile | RunnerReadinessProfile | null,
): profile is RunnerReadinessProfile {
  return (
    profile !== null &&
    'source' in profile &&
    (profile.source === 'itra' || profile.source === 'road-estimate') &&
    'baseEffortKmPerHr' in profile &&
    isFiniteNumber(profile.baseEffortKmPerHr)
  );
}

function mapAssessmentLevel(level: RaceReadinessAssessment['level']): ReadinessLevel {
  return level === 'high-risk' ? 'risk' : level;
}

/**
 * Flattens all races × categories into enriched rows with computed difficulty/value metrics,
 * readiness level, and optional predicted finish / COT buffer assessment.
 */
export function enrichRaceCategories(
  races: Race[],
  profile: RunnerProfile | RunnerReadinessProfile | null,
  referenceDate: Date = new Date(),
): EnrichedRaceCategoryRow[] {
  const rows: EnrichedRaceCategoryRow[] = [];
  const structuredProfile: RunnerReadinessProfile | null = isReadinessProfile(profile)
    ? profile
    : profile && isFiniteNumber(profile.itraIndex) && profile.itraIndex > 0 && !isFiniteNumber(profile.comfortEffortPerHr)
      ? estimateProfileFromItra(profile.itraIndex)
      : null;

  for (const race of races) {
    const countdownDays = computeCountdownDays(race.startDate, referenceDate);
    const monthKey = getMonthKey(race.startDate);
    for (const category of race.categories) {
      const metrics = computeTrailMetrics(category);
      let assessment: RaceReadinessAssessment | null = null;
      let readiness: ReadinessLevel = 'unknown';

      if (structuredProfile) {
        assessment = assessRaceReadiness(structuredProfile, category);
        readiness = mapAssessmentLevel(assessment.level);
      } else if (profile && !isReadinessProfile(profile)) {
        readiness = assessReadiness(category, profile);
        if (isFiniteNumber(profile.comfortEffortPerHr) && profile.comfortEffortPerHr > 0) {
          assessment = assessRaceReadiness(
            {
              source: profile.source ?? 'itra',
              itraIndex: profile.itraIndex ?? 400,
              baseEffortKmPerHr: profile.comfortEffortPerHr,
            },
            category,
          );
        }
      }

      rows.push({
        race,
        category,
        metrics,
        readiness,
        assessment,
        countdownDays,
        monthKey,
      });
    }
  }
  return rows;
}

/**
 * Applies multi-axis calendar filters (search, region, province, UTMB bucket, status, ITRA, MT level,
 * relative time window, month scrubber, and personal readiness).
 */
export function filterRaceCategories(
  rows: EnrichedRaceCategoryRow[],
  filters: CalendarFilters,
): EnrichedRaceCategoryRow[] {
  const q = filters.query.trim().toLowerCase();

  return rows.filter((row) => {
    const { race, category, countdownDays, monthKey, readiness } = row;

    if (q) {
      const haystack =
        `${race.name} ${race.location} ${race.province} ${category.label} ${category.utmbIndex ?? ''}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    if (filters.region !== 'all' && race.region !== filters.region) return false;
    if (filters.province !== 'all' && race.province !== filters.province) return false;
    if (filters.utmbBucket !== 'all' && category.utmbIndex !== filters.utmbBucket) return false;
    if (filters.status !== 'all' && race.status !== filters.status) return false;

    if (filters.minItra !== null) {
      if (!isFiniteNumber(category.itraPoints) || category.itraPoints < filters.minItra) {
        return false;
      }
    }

    if (filters.minMtLevel !== null) {
      if (!isFiniteNumber(category.mtLevel) || category.mtLevel < filters.minMtLevel) {
        return false;
      }
    }

    if (filters.year !== 'all' && !race.startDate.startsWith(filters.year)) return false;

    if (filters.relativeTime === 'upcoming' && countdownDays < 0) return false;
    if (filters.relativeTime === 'done' && countdownDays >= 0 && race.status !== 'done') {
      return false;
    }
    if (filters.relativeTime === 'next_30d' && (countdownDays < 0 || countdownDays > 30)) {
      return false;
    }
    if (filters.relativeTime === 'next_3m' && (countdownDays < 0 || countdownDays > 92)) {
      return false;
    }

    if (filters.monthKey !== 'all' && monthKey !== filters.monthKey) return false;

    if (filters.readiness === 'ready' && readiness !== 'ready') return false;
    if (filters.readiness === 'stretch' && readiness !== 'stretch') return false;
    if (
      filters.readiness === 'ready_or_stretch' &&
      readiness !== 'ready' &&
      readiness !== 'stretch'
    ) {
      return false;
    }

    if (filters.onlyWithGpx && !category.gpxUrl) {
      return false;
    }

    return true;
  });
}

/**
 * Sorts analytics table rows safely; null/missing numeric values always sort to the bottom.
 */
export function sortRaceRows(
  rows: EnrichedRaceCategoryRow[],
  key: AnalyticsSortKey,
  direction: SortDirection = 'asc',
): EnrichedRaceCategoryRow[] {
  const mul = direction === 'asc' ? 1 : -1;

  const extract = (row: EnrichedRaceCategoryRow): number | string | null => {
    switch (key) {
      case 'date':
        return row.race.startDate;
      case 'name':
        return `${row.race.name} ${row.category.label}`.toLowerCase();
      case 'distanceKm':
        return row.category.distanceKm;
      case 'elevationGainM':
        return row.category.elevationGainM;
      case 'effortKm':
        return row.metrics.effortKm;
      case 'effortPerHr':
        return row.metrics.effortPerHr;
      case 'cotMinutes':
        return row.category.overallCotMinutes ?? null;
      case 'verticalDensity':
        return row.metrics.verticalDensity;
      case 'itraPoints':
        return row.category.itraPoints ?? null;
      case 'mtLevel':
        return row.category.mtLevel ?? null;
      case 'dnfRatePercent':
        return row.metrics.dnfRatePercent;
      case 'fee':
        return row.category.fee ?? null;
      case 'feePerEffortKm':
        return row.metrics.feePerEffortKm;
    }
  };

  return [...rows].sort((a, b) => {
    const va = extract(a);
    const vb = extract(b);
    const aMissing = va === null || va === undefined || (typeof va === 'number' && !Number.isFinite(va));
    const bMissing = vb === null || vb === undefined || (typeof vb === 'number' && !Number.isFinite(vb));
    if (aMissing && bMissing) return 0;
    if (aMissing) return 1; // Always push nulls to bottom
    if (bMissing) return -1;

    if (typeof va === 'string' && typeof vb === 'string') {
      return va.localeCompare(vb) * mul;
    }
    return ((va as number) - (vb as number)) * mul;
  });
}

/**
 * Computes chronological year buckets with unique race counts.
 */
export function computeYearBuckets(races: Race[]): YearBucketSummary[] {
  const counts = new Map<string, number>();
  for (const race of races) {
    const y = race.startDate.slice(0, 4);
    if (/^\d{4}$/.test(y)) {
      counts.set(y, (counts.get(y) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([year, raceCount]) => ({ year, raceCount }));
}

/**
 * Computes chronological month scrubber buckets with unique race counts.
 */
export function computeMonthBuckets(races: Race[]): MonthBucketSummary[] {
  const counts = new Map<string, number>();
  for (const race of races) {
    const mk = getMonthKey(race.startDate);
    counts.set(mk, (counts.get(mk) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([monthKey, raceCount]) => ({
      monthKey,
      shortLabel: formatMonthLabel(monthKey, 'short'),
      fullLabel: formatMonthLabel(monthKey, 'full'),
      raceCount,
    }));
}

/**
 * Groups filtered enriched rows back into chronological month -> unique races with matching categories.
 */
export function groupRowsByMonthAndRace(rows: EnrichedRaceCategoryRow[]): Array<{
  monthKey: string;
  monthLabel: string;
  races: Array<{ race: Race; rows: EnrichedRaceCategoryRow[] }>;
}> {
  const monthMap = new Map<string, Map<string, { race: Race; rows: EnrichedRaceCategoryRow[] }>>();

  const sorted = [...rows].sort((a, b) => a.race.startDate.localeCompare(b.race.startDate));
  for (const row of sorted) {
    let raceMap = monthMap.get(row.monthKey);
    if (!raceMap) {
      raceMap = new Map();
      monthMap.set(row.monthKey, raceMap);
    }
    let entry = raceMap.get(row.race.id);
    if (!entry) {
      entry = { race: row.race, rows: [] };
      raceMap.set(row.race.id, entry);
    }
    entry.rows.push(row);
  }

  return [...monthMap.entries()].map(([monthKey, raceMap]) => ({
    monthKey,
    monthLabel: formatMonthLabel(monthKey, 'full'),
    races: [...raceMap.values()],
  }));
}

/**
 * Seeds a realistic initial Target Finish Time (seconds) when clicking "Plan This Race".
 * When a RunnerReadinessProfile is active, initializes directly from assessment.predictedFinishSec
 * so aid-station ETAs and COT margins immediately reflect the runner's fitness.
 */
export function seedTargetSecondsForCategory(
  category: RaceCategory,
  profile: RunnerProfile | RunnerReadinessProfile | null,
): number {
  if (isReadinessProfile(profile)) {
    const assessment = assessRaceReadiness(profile, category);
    if (assessment.predictedFinishSec !== null && isFiniteNumber(assessment.predictedFinishSec)) {
      const rounded = Math.round(assessment.predictedFinishSec / 60) * 60;
      return Math.max(1800, Math.min(72 * 3600, rounded));
    }
  }

  const metrics = computeTrailMetrics(category);
  const eKm = metrics.effortKm ?? 40;

  const legacyProfile = profile && !isReadinessProfile(profile) ? profile : null;
  const runnerEffortPerHr =
    legacyProfile && isFiniteNumber(legacyProfile.comfortEffortPerHr) && legacyProfile.comfortEffortPerHr > 0
      ? legacyProfile.comfortEffortPerHr
      : estimateComfortEffortPerHr(legacyProfile?.itraIndex);

  const chosenEffortPerHr = runnerEffortPerHr ?? 5.4;
  let targetSec = Math.round(((eKm / chosenEffortPerHr) * 3600) / 300) * 300;

  // Keep fallback seeded goal safely below overall COT when no readiness profile is active
  if (isFiniteNumber(category.overallCotMinutes) && category.overallCotMinutes > 0) {
    const cotSec = category.overallCotMinutes * 60;
    if (targetSec >= cotSec * 0.95) {
      targetSec = Math.round((cotSec * 0.88) / 300) * 300;
    }
  }

  return Math.max(1800, Math.min(72 * 3600, targetSec));
}
