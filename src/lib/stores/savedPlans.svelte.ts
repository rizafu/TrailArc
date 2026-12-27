import type { SavedPacePlan } from '../types/domain.ts';
import {
  mergeSavedPlanLists,
  sanitizeSavedPlans,
  upsertSavedPlanList,
} from '../engine/savedPlans.ts';
import { clearCustomGpxCache, deleteCustomGpxFromCache } from './gpxCache.ts';

export const SAVED_PLANS_STORAGE_KEY = 'trailarc-saved-plans';

function readInitialPlans(): SavedPacePlan[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(SAVED_PLANS_STORAGE_KEY);
    if (!raw) return [];
    return sanitizeSavedPlans(JSON.parse(raw));
  } catch {
    return [];
  }
}

function persistPlans(plans: SavedPacePlan[]): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SAVED_PLANS_STORAGE_KEY, JSON.stringify(plans));
  } catch {
    // ignore quota / privacy errors
  }
}

function createSavedPlansStore() {
  let plans = $state<SavedPacePlan[]>(readInitialPlans());

  return {
    get plans(): SavedPacePlan[] {
      return plans;
    },

    findByRaceCategory(raceId: string, categoryId: string): SavedPacePlan | null {
      const id = `${raceId}:${categoryId}`;
      return plans.find((p) => p.id === id) ?? null;
    },

    findById(id: string): SavedPacePlan | null {
      return plans.find((p) => p.id === id) ?? null;
    },

    upsert(plan: SavedPacePlan) {
      plans = upsertSavedPlanList(plans, plan);
      persistPlans(plans);
    },

    remove(id: string) {
      const target = plans.find((p) => p.id === id);
      plans = plans.filter((p) => p.id !== id);
      persistPlans(plans);
      if (target?.source === 'custom') {
        void deleteCustomGpxFromCache(id);
      }
    },

    importMany(incoming: SavedPacePlan[]) {
      if (incoming.length === 0) return;
      plans = mergeSavedPlanLists(plans, incoming);
      persistPlans(plans);
    },

    clearAll() {
      plans = [];
      persistPlans(plans);
      void clearCustomGpxCache();
    },
  };
}

export const savedPlansStore = createSavedPlansStore();
