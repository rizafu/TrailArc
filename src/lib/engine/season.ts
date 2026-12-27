import type {
  Currency,
  Race,
  RaceCategory,
  RacePriority,
  SeasonRace,
  TrailDifficultyMetrics,
} from '../types/domain.ts';
import { computeTrailMetrics } from './metrics.ts';
import { isFiniteNumber } from './format.ts';

export type RecoveryStatus = 'ok' | 'tight' | 'overlap' | 'none';

export interface ResolvedSeasonEntry {
  seasonRace: SeasonRace;
  race: Race;
  category: RaceCategory;
  metrics: TrailDifficultyMetrics;
  monthIndex: number; // 0-11
  year: number;
  /** Days since previous bookmarked race in chronological order */
  recoveryDaysFromPrev: number | null;
  recoveryWeeksFromPrev: number | null;
  recommendedMinDays: number | null;
  recoveryStatus: RecoveryStatus;
}

export interface CurrencyBudgetTotal {
  currency: Currency;
  amount: number;
}

export interface SeasonSummary {
  entries: ResolvedSeasonEntry[];
  availableYears: number[];
  raceCount: number;
  priorityCounts: Record<RacePriority, number>;
  totalDistanceKm: number;
  totalElevationGainM: number;
  totalEffortKm: number;
  totalItraPoints: number;
  budgetsByCurrency: CurrencyBudgetTotal[];
  tightRecoveryCount: number;
  overlapCount: number;
}

function parseDateUtcMs(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return 0;
  return Date.UTC(y, m - 1, d);
}

/**
 * Resolves bookmarked SeasonRace entries against the catalog, computes chronological
 * recovery gaps (days/weeks), flags tight ultra recovery turnarounds & date overlaps,
 * and totals yearly Effort-KM, ITRA points & budget.
 */
export function computeSeasonSummary(
  seasonRaces: SeasonRace[],
  catalog: Race[],
  yearFilter: number | 'all' = 'all',
): SeasonSummary {
  const raceMap = new Map<string, Race>();
  for (const r of catalog) raceMap.set(r.id, r);

  const allResolved: Array<{
    seasonRace: SeasonRace;
    race: Race;
    category: RaceCategory;
    metrics: TrailDifficultyMetrics;
    dateMs: number;
    monthIndex: number;
    year: number;
  }> = [];

  const yearSet = new Set<number>();

  for (const sr of seasonRaces) {
    const race = raceMap.get(sr.raceId);
    if (!race) continue;
    const category = race.categories.find((c) => c.id === sr.categoryId);
    if (!category) continue;
    const [y, m] = race.startDate.split('-').map(Number);
    const year = y || 2027;
    yearSet.add(year);
    allResolved.push({
      seasonRace: sr,
      race,
      category,
      metrics: computeTrailMetrics(category),
      dateMs: parseDateUtcMs(race.startDate),
      monthIndex: m ? Math.max(0, Math.min(11, m - 1)) : 0,
      year,
    });
  }

  const availableYears = [...yearSet].sort((a, b) => a - b);

  const rawResolved =
    yearFilter === 'all'
      ? allResolved
      : allResolved.filter((item) => item.year === yearFilter);

  rawResolved.sort((a, b) => a.dateMs - b.dateMs);

  const priorityCounts: Record<RacePriority, number> = { A: 0, B: 0, C: 0 };
  const budgetMap = new Map<Currency, number>();
  let totalDistanceKm = 0;
  let totalElevationGainM = 0;
  let totalEffortKm = 0;
  let totalItraPoints = 0;
  let tightRecoveryCount = 0;
  let overlapCount = 0;

  const entries: ResolvedSeasonEntry[] = rawResolved.map((item, idx) => {
    priorityCounts[item.seasonRace.priority]++;

    if (isFiniteNumber(item.category.distanceKm)) {
      totalDistanceKm += item.category.distanceKm;
    }
    if (isFiniteNumber(item.category.elevationGainM)) {
      totalElevationGainM += item.category.elevationGainM;
    }
    if (isFiniteNumber(item.metrics.effortKm)) {
      totalEffortKm += item.metrics.effortKm;
    }
    if (isFiniteNumber(item.category.itraPoints) && item.category.itraPoints > 0) {
      totalItraPoints += item.category.itraPoints;
    }
    if (isFiniteNumber(item.category.fee) && item.category.fee > 0) {
      budgetMap.set(
        item.race.currency,
        (budgetMap.get(item.race.currency) ?? 0) + item.category.fee,
      );
    }

    let recoveryDaysFromPrev: number | null = null;
    let recoveryWeeksFromPrev: number | null = null;
    let recommendedMinDays: number | null = null;
    let recoveryStatus: RecoveryStatus = 'none';

    if (idx > 0) {
      const prev = rawResolved[idx - 1]!;
      const days = Math.max(0, Math.round((item.dateMs - prev.dateMs) / 86_400_000));
      recoveryDaysFromPrev = days;
      recoveryWeeksFromPrev = Number((days / 7).toFixed(1));

      // Recommended trail recovery threshold:
      // >= 28 days after 100+ Effort-KM ultra, >= 21 days after 50+ Effort-KM, >= 10 days after shorter race
      const prevEffort = prev.metrics.effortKm ?? 30;
      const minDays = prevEffort >= 100 ? 28 : prevEffort >= 50 ? 21 : 10;
      recommendedMinDays = minDays;
      if (days <= 2) {
        recoveryStatus = 'overlap';
        overlapCount++;
        tightRecoveryCount++;
      } else if (days < minDays) {
        recoveryStatus = 'tight';
        tightRecoveryCount++;
      } else {
        recoveryStatus = 'ok';
      }
    }

    return {
      seasonRace: item.seasonRace,
      race: item.race,
      category: item.category,
      metrics: item.metrics,
      monthIndex: item.monthIndex,
      year: item.year,
      recoveryDaysFromPrev,
      recoveryWeeksFromPrev,
      recommendedMinDays,
      recoveryStatus,
    };
  });

  const budgetsByCurrency: CurrencyBudgetTotal[] = [...budgetMap.entries()].map(
    ([currency, amount]) => ({ currency, amount }),
  );

  return {
    entries,
    availableYears,
    raceCount: entries.length,
    priorityCounts,
    totalDistanceKm,
    totalElevationGainM,
    totalEffortKm,
    totalItraPoints,
    budgetsByCurrency,
    tightRecoveryCount,
    overlapCount,
  };
}
