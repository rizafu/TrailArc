import type { NutritionTargets, SolvedLeg } from '../types/domain.ts';
import { isFiniteNumber } from './format.ts';

export interface LegNutritionPlan {
  legIndex: number;
  fromName: string;
  toName: string;
  movingHours: number;
  carbsGrams: number;
  gelsCount: number;
  fluidsMl: number;
  flasksCount: number;
}

export interface RaceNutritionSummary {
  totalMovingHours: number;
  totalCarbsGrams: number;
  totalGels: number;
  totalFluidsMl: number;
  maxFlasksPerLeg: number;
  legs: LegNutritionPlan[];
}

export const DEFAULT_NUTRITION_TARGETS: NutritionTargets = {
  carbsPerHr: 65,
  fluidsMlPerHr: 550,
};

/**
 * Computes per-leg fueling & hydration carry quantities leaving each aid station
 * (PLAN.md Module 4: required gels g carbs/hr & soft flasks ml/hr per leg).
 */
export function computeNutritionPlan(
  legs: SolvedLeg[],
  targets: NutritionTargets = DEFAULT_NUTRITION_TARGETS,
  options?: { carbsPerGel?: number; mlPerFlask?: number },
): RaceNutritionSummary {
  const carbsPerHr =
    isFiniteNumber(targets.carbsPerHr) && targets.carbsPerHr >= 0 ? targets.carbsPerHr : 65;
  const fluidsMlPerHr =
    isFiniteNumber(targets.fluidsMlPerHr) && targets.fluidsMlPerHr >= 0
      ? targets.fluidsMlPerHr
      : 550;
  const carbsPerGel = options?.carbsPerGel && options.carbsPerGel > 0 ? options.carbsPerGel : 25;
  const mlPerFlask = options?.mlPerFlask && options.mlPerFlask > 0 ? options.mlPerFlask : 500;

  let totalMovingHours = 0;
  let totalCarbsGrams = 0;
  let totalGels = 0;
  let totalFluidsMl = 0;
  let maxFlasksPerLeg = 0;

  const legPlans: LegNutritionPlan[] = legs.map((leg) => {
    const movingHours = Math.max(0, leg.movingSec) / 3600;
    const carbsGrams = Math.round(movingHours * carbsPerHr);
    const gelsCount = carbsGrams > 0 ? Math.max(1, Math.ceil(carbsGrams / carbsPerGel)) : 0;
    const fluidsMl = Math.round((movingHours * fluidsMlPerHr) / 50) * 50;
    const flasksCount = fluidsMl > 0 ? Math.max(1, Math.ceil(fluidsMl / mlPerFlask)) : 0;

    totalMovingHours += movingHours;
    totalCarbsGrams += carbsGrams;
    totalGels += gelsCount;
    totalFluidsMl += fluidsMl;
    if (flasksCount > maxFlasksPerLeg) maxFlasksPerLeg = flasksCount;

    return {
      legIndex: leg.index,
      fromName: leg.fromName,
      toName: leg.toName,
      movingHours,
      carbsGrams,
      gelsCount,
      fluidsMl,
      flasksCount,
    };
  });

  return {
    totalMovingHours,
    totalCarbsGrams,
    totalGels,
    totalFluidsMl,
    maxFlasksPerLeg,
    legs: legPlans,
  };
}
