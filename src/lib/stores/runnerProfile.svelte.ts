import type { RunnerProfile } from '../types/domain.ts';
import {
  estimateProfileFromItra,
  estimateProfileFromRoadPr,
  type RoadPrInput,
  type RunnerReadinessProfile,
  type TrailExperience,
} from '../engine/readiness.ts';

export const RUNNER_PROFILE_STORAGE_KEY = 'trailarc.runnerProfile.v1';
const LEGACY_PROFILE_STORAGE_KEY = 'trailarc-runner-profile';

const VALID_EXPERIENCES = new Set<TrailExperience>([
  'road-only',
  'occasional-trail',
  'mountain-experienced',
]);

function isValidStoredProfile(raw: unknown): raw is RunnerReadinessProfile {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Partial<RunnerReadinessProfile>;
  return (
    (obj.source === 'itra' || obj.source === 'road-estimate') &&
    typeof obj.itraIndex === 'number' &&
    Number.isFinite(obj.itraIndex) &&
    obj.itraIndex > 0 &&
    typeof obj.baseEffortKmPerHr === 'number' &&
    Number.isFinite(obj.baseEffortKmPerHr) &&
    obj.baseEffortKmPerHr > 0
  );
}

function loadInitialProfile(): RunnerReadinessProfile | null {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return null;

  try {
    const raw = localStorage.getItem(RUNNER_PROFILE_STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isValidStoredProfile(parsed)) {
        return parsed;
      }
    }

    // Migrate legacy Milestone 3 profile if present
    const legacyRaw = localStorage.getItem(LEGACY_PROFILE_STORAGE_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as Partial<RunnerProfile>;
      if (typeof legacy.itraIndex === 'number' && legacy.itraIndex > 0) {
        const migrated = estimateProfileFromItra(legacy.itraIndex);
        localStorage.setItem(RUNNER_PROFILE_STORAGE_KEY, JSON.stringify(migrated));
        return migrated;
      }
    }
  } catch {
    // ignore storage / parse failures
  }
  return null;
}

function persistProfile(profile: RunnerReadinessProfile | null): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    if (profile === null) {
      localStorage.removeItem(RUNNER_PROFILE_STORAGE_KEY);
    } else {
      localStorage.setItem(RUNNER_PROFILE_STORAGE_KEY, JSON.stringify(profile));
    }
  } catch {
    // ignore quota / storage errors
  }
}

function createRunnerProfileStore() {
  let activeProfile = $state<RunnerReadinessProfile | null>(loadInitialProfile());

  const hasProfile = $derived(activeProfile !== null);

  const backupProfile = $derived.by<RunnerProfile>(() => {
    if (!activeProfile) {
      return { itraIndex: null, comfortEffortPerHr: null };
    }
    return {
      itraIndex: activeProfile.itraIndex,
      comfortEffortPerHr: activeProfile.baseEffortKmPerHr,
      source: activeProfile.source,
      marathonEquivalentMinutes: activeProfile.marathonEquivalentMinutes,
      roadPr: activeProfile.roadPr ? { ...activeProfile.roadPr } : undefined,
    };
  });

  function setProfile(next: RunnerReadinessProfile | null) {
    activeProfile = next;
    persistProfile(next);
  }

  function setFromItra(itraIndex: number): RunnerReadinessProfile {
    const next = estimateProfileFromItra(itraIndex);
    setProfile(next);
    return next;
  }

  function setFromRoadPr(input: RoadPrInput): RunnerReadinessProfile {
    const next = estimateProfileFromRoadPr(input);
    setProfile(next);
    return next;
  }

  function importFromBackup(backup: RunnerProfile) {
    if (
      backup.source === 'road-estimate' &&
      backup.roadPr &&
      backup.roadPr.distanceKm > 0 &&
      backup.roadPr.timeSeconds > 0 &&
      VALID_EXPERIENCES.has(backup.roadPr.experience)
    ) {
      setFromRoadPr(backup.roadPr);
      return;
    }

    if (typeof backup.itraIndex === 'number' && backup.itraIndex > 0) {
      const next = estimateProfileFromItra(backup.itraIndex);
      if (typeof backup.comfortEffortPerHr === 'number' && backup.comfortEffortPerHr > 0) {
        next.baseEffortKmPerHr = Number(backup.comfortEffortPerHr.toFixed(2));
      }
      setProfile(next);
      return;
    }

    setProfile(null);
  }

  function clear() {
    setProfile(null);
  }

  return {
    get profile() {
      return activeProfile;
    },
    get hasProfile() {
      return hasProfile;
    },
    get backupProfile() {
      return backupProfile;
    },
    setProfile,
    setFromItra,
    setFromRoadPr,
    importFromBackup,
    clear,
  };
}

export const runnerProfileStore = createRunnerProfileStore();
