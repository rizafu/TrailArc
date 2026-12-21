import type { NutritionTargets, SolvedLeg } from '../types/domain.ts';
import { isFiniteNumber } from './format.ts';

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
