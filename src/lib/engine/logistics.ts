import type {
  FuelingClimatePreset,
  HourlyFuelingSlot,
  NutritionTargets,
  SolvedLeg,
} from '../types/domain.ts';
import { formatClockTime, isFiniteNumber } from './format.ts';
import type { RouteWeatherResult } from './weather.ts';

export interface FuelingClimatePresetSpec {
  id: FuelingClimatePreset;
  label: string;
  tempLabel: string;
  fluidsMlPerHr: number;
  sodiumMgPerHr: number;
  note: string;
}

export const FUELING_CLIMATE_PRESETS: FuelingClimatePresetSpec[] = [
  {
    id: 'cool',
    label: 'COOL',
    tempLabel: '< 16°C',
    fluidsMlPerHr: 450,
    sodiumMgPerHr: 400,
    note: 'High-altitude alpine / night cool conditions',
  },
  {
    id: 'warm',
    label: 'WARM',
    tempLabel: '16–24°C',
    fluidsMlPerHr: 600,
    sodiumMgPerHr: 600,
    note: 'Standard tropical mountain daytime',
  },
  {
    id: 'hot',
    label: 'HOT',
    tempLabel: '> 24°C',
    fluidsMlPerHr: 800,
    sodiumMgPerHr: 800,
    note: 'Humid lowland heat or exposed midday sun',
  },
];

/**
 * Infers a suggested fueling climate preset from fetched Open-Meteo alpine weather slots.
 */
export function suggestClimatePresetFromWeather(
  weather: RouteWeatherResult | null | undefined,
): { preset: FuelingClimatePreset; avgTempC: number; maxTempC: number } | null {
  if (!weather || weather.status !== 'ok' || weather.slots.length === 0) return null;
  const temps = weather.slots
    .map((s) => s.temperatureC)
    .filter((t): t is number => isFiniteNumber(t));
  if (temps.length === 0) return null;

  const avgTempC = Number((temps.reduce((a, b) => a + b, 0) / temps.length).toFixed(1));
  const maxTempC = Number(Math.max(...temps).toFixed(1));
  const preset: FuelingClimatePreset =
    avgTempC >= 24 || maxTempC >= 28 ? 'hot' : avgTempC < 16 ? 'cool' : 'warm';
  return { preset, avgTempC, maxTempC };
}

export interface LegNutritionPlan {
  legIndex: number;
  fromName: string;
  toName: string;
  movingHours: number;
  carbsGrams: number;
  gelCarbsGrams: number;
  solidCarbsGrams: number;
  gelsCount: number;
  solidServings: number;
  fluidsMl: number;
  flasksCount: number;
  sodiumMg: number;
  saltCapsCount: number;
}

export interface FuelingCadenceGuide {
  carbsEveryMin: number | null;
  gelEveryMin: number | null;
  sipMlPer15Min: number;
  saltEveryMin: number | null;
  solidFoodShare: number;
  solidNote: string;
  startWindowNote: string;
}

export interface RaceNutritionSummary {
  totalMovingHours: number;
  totalCarbsGrams: number;
  totalGels: number;
  totalSolidServings: number;
  totalFluidsMl: number;
  totalSodiumMg: number;
  totalSaltCaps: number;
  maxFlasksPerLeg: number;
  cadence: FuelingCadenceGuide;
  legs: LegNutritionPlan[];
}

export const DEFAULT_NUTRITION_TARGETS: NutritionTargets = {
  carbsPerHr: 65,
  fluidsMlPerHr: 550,
  sodiumMgPerHr: 600,
  solidFoodShare: 0,
};

/**
 * Computes per-leg fueling, solid-food substitution, hydration, sodium/SaltStick caps,
 * and dynamic intake cadence leaving each aid station (PLAN.md Module 4).
 */
export function computeNutritionPlan(
  legs: SolvedLeg[],
  targets: NutritionTargets = DEFAULT_NUTRITION_TARGETS,
  options?: {
    carbsPerGel?: number;
    carbsPerSolidServing?: number;
    mlPerFlask?: number;
    mgPerSaltCap?: number;
  },
): RaceNutritionSummary {
  const carbsPerHr =
    isFiniteNumber(targets.carbsPerHr) && targets.carbsPerHr >= 0 ? targets.carbsPerHr : 65;
  const fluidsMlPerHr =
    isFiniteNumber(targets.fluidsMlPerHr) && targets.fluidsMlPerHr >= 0
      ? targets.fluidsMlPerHr
      : 550;
  const sodiumMgPerHr =
    isFiniteNumber(targets.sodiumMgPerHr) && targets.sodiumMgPerHr >= 0
      ? targets.sodiumMgPerHr
      : 600;
  const solidFoodShare =
    isFiniteNumber(targets.solidFoodShare) && targets.solidFoodShare >= 0
      ? Math.min(0.7, Math.max(0, targets.solidFoodShare))
      : 0;

  const carbsPerGel = options?.carbsPerGel && options.carbsPerGel > 0 ? options.carbsPerGel : 25;
  const carbsPerSolidServing =
    options?.carbsPerSolidServing && options.carbsPerSolidServing > 0
      ? options.carbsPerSolidServing
      : 25;
  const mlPerFlask = options?.mlPerFlask && options.mlPerFlask > 0 ? options.mlPerFlask : 500;
  const mgPerSaltCap = options?.mgPerSaltCap && options.mgPerSaltCap > 0 ? options.mgPerSaltCap : 215;

  let totalMovingHours = 0;
  let totalCarbsGrams = 0;
  let totalGels = 0;
  let totalSolidServings = 0;
  let totalFluidsMl = 0;
  let totalSodiumMg = 0;
  let totalSaltCaps = 0;
  let maxFlasksPerLeg = 0;

  const legPlans: LegNutritionPlan[] = legs.map((leg) => {
    const movingHours = Math.max(0, leg.movingSec) / 3600;
    const carbsGrams = Math.round(movingHours * carbsPerHr);
    const solidCarbsGrams = Math.round(carbsGrams * solidFoodShare);
    const gelCarbsGrams = Math.max(0, carbsGrams - solidCarbsGrams);

    const gelsCount = gelCarbsGrams > 0 ? Math.max(1, Math.ceil(gelCarbsGrams / carbsPerGel)) : 0;
    const solidServings =
      solidCarbsGrams >= 10 ? Math.max(1, Math.round(solidCarbsGrams / carbsPerSolidServing)) : 0;

    const fluidsMl = Math.round((movingHours * fluidsMlPerHr) / 50) * 50;
    const flasksCount = fluidsMl > 0 ? Math.max(1, Math.ceil(fluidsMl / mlPerFlask)) : 0;

    const sodiumMg = Math.round((movingHours * sodiumMgPerHr) / 25) * 25;
    const saltCapsCount = sodiumMg > 0 ? Math.max(1, Math.round(sodiumMg / mgPerSaltCap)) : 0;

    totalMovingHours += movingHours;
    totalCarbsGrams += carbsGrams;
    totalGels += gelsCount;
    totalSolidServings += solidServings;
    totalFluidsMl += fluidsMl;
    totalSodiumMg += sodiumMg;
    totalSaltCaps += saltCapsCount;
    if (flasksCount > maxFlasksPerLeg) maxFlasksPerLeg = flasksCount;

    return {
      legIndex: leg.index,
      fromName: leg.fromName,
      toName: leg.toName,
      movingHours,
      carbsGrams,
      gelCarbsGrams,
      solidCarbsGrams,
      gelsCount,
      solidServings,
      fluidsMl,
      flasksCount,
      sodiumMg,
      saltCapsCount,
    };
  });

  const gelCarbsPerHr = carbsPerHr * (1 - solidFoodShare);
  const carbsEveryMin = carbsPerHr > 0 ? Math.max(15, Math.round((carbsPerGel / carbsPerHr) * 60)) : null;
  const gelEveryMin =
    gelCarbsPerHr > 0 ? Math.max(15, Math.round((carbsPerGel / gelCarbsPerHr) * 60)) : null;
  const sipMlPer15Min = Math.round(fluidsMlPerHr / 4 / 10) * 10;
  const saltEveryMin =
    sodiumMgPerHr > 0 ? Math.max(15, Math.round((mgPerSaltCap / sodiumMgPerHr) * 60)) : null;

  const solidPct = Math.round(solidFoodShare * 100);
  const solidNote =
    solidPct > 0
      ? `Swap ~${solidPct}% carbs for real WS food (1 serving ≈ 1 onigiri, 1 banana, 3–4 dates, or ½ bar).`
      : 'Pure gel plan — consider real food/broth at Aid Stations on efforts > 4h if palate fatigues.';

  return {
    totalMovingHours,
    totalCarbsGrams,
    totalGels,
    totalSolidServings,
    totalFluidsMl,
    totalSodiumMg,
    totalSaltCaps,
    maxFlasksPerLeg,
    cadence: {
      carbsEveryMin,
      gelEveryMin,
      sipMlPer15Min,
      saltEveryMin,
      solidFoodShare,
      solidNote,
      startWindowNote: 'Start fueling at 30–45 min; sip every 15 min before thirst hits.',
    },
    legs: legPlans,
  };
}

/**
 * Generates an hour-by-hour race fueling timeline (Hour 1, Hour 2, ... up to 72h cap)
 * with clock time window, prorated final partial hour, and cumulative totals.
 */
export function computeHourlyFuelingSchedule(
  totalDurationSec: number | null | undefined,
  targets: NutritionTargets = DEFAULT_NUTRITION_TARGETS,
  startTimeISO?: string | null,
  options?: {
    carbsPerGel?: number;
    carbsPerSolidServing?: number;
    mgPerSaltCap?: number;
  },
): HourlyFuelingSlot[] {
  if (!isFiniteNumber(totalDurationSec) || totalDurationSec <= 60) return [];

  const carbsPerHr =
    isFiniteNumber(targets.carbsPerHr) && targets.carbsPerHr >= 0 ? targets.carbsPerHr : 65;
  const fluidsMlPerHr =
    isFiniteNumber(targets.fluidsMlPerHr) && targets.fluidsMlPerHr >= 0
      ? targets.fluidsMlPerHr
      : 550;
  const sodiumMgPerHr =
    isFiniteNumber(targets.sodiumMgPerHr) && targets.sodiumMgPerHr >= 0
      ? targets.sodiumMgPerHr
      : 600;
  const solidFoodShare =
    isFiniteNumber(targets.solidFoodShare) && targets.solidFoodShare >= 0
      ? Math.min(0.7, Math.max(0, targets.solidFoodShare))
      : 0;

  const carbsPerGel = options?.carbsPerGel && options.carbsPerGel > 0 ? options.carbsPerGel : 25;
  const carbsPerSolidServing =
    options?.carbsPerSolidServing && options.carbsPerSolidServing > 0
      ? options.carbsPerSolidServing
      : 25;
  const mgPerSaltCap = options?.mgPerSaltCap && options.mgPerSaltCap > 0 ? options.mgPerSaltCap : 215;

  const totalMin = Math.round(totalDurationSec / 60);
  const maxHours = Math.min(72, Math.ceil(totalMin / 60));

  const slots: HourlyFuelingSlot[] = [];
  let cumCarbs = 0;
  let cumFluids = 0;
  let cumSodium = 0;

  for (let h = 0; h < maxHours; h++) {
    const fromMin = h * 60;
    const toMin = Math.min(totalMin, (h + 1) * 60);
    const durHours = (toMin - fromMin) / 60;
    if (durHours <= 0) break;

    const carbsGrams = Math.round(durHours * carbsPerHr);
    const solidCarbs = Math.round(carbsGrams * solidFoodShare);
    const gelCarbs = Math.max(0, carbsGrams - solidCarbs);

    const gelsCount = gelCarbs > 0 ? Math.max(1, Math.round(gelCarbs / carbsPerGel)) : 0;
    const solidServings =
      solidCarbs >= 10 ? Math.max(1, Math.round(solidCarbs / carbsPerSolidServing)) : 0;
    const fluidsMl = Math.round((durHours * fluidsMlPerHr) / 50) * 50;
    const sodiumMg = Math.round((durHours * sodiumMgPerHr) / 25) * 25;
    const saltCapsCount = sodiumMg > 0 ? Math.max(1, Math.round(sodiumMg / mgPerSaltCap)) : 0;

    cumCarbs += carbsGrams;
    cumFluids += fluidsMl;
    cumSodium += sodiumMg;

    const clockLabel = startTimeISO
      ? `${formatClockTime(startTimeISO, fromMin * 60)}–${formatClockTime(startTimeISO, toMin * 60)}`
      : null;

    slots.push({
      hourIndex: h + 1,
      fromMin,
      toMin,
      clockLabel,
      carbsGrams,
      gelsCount,
      solidServings,
      fluidsMl,
      sodiumMg,
      saltCapsCount,
      cumCarbsGrams: cumCarbs,
      cumFluidsMl: cumFluids,
      cumSodiumMg: cumSodium,
    });
  }

  return slots;
}
