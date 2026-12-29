import type {
  AltitudeAcclimatization,
  PersonalGradeCalibration,
  RunnerProfile,
} from '../types/domain.ts';
import {
  DEFAULT_ALTITUDE_ACCLIMATIZATION,
  normalizeAcclimatization,
} from '../engine/altitude.ts';
import { sanitizePersonalCalibration } from '../engine/calibration.ts';
import {
  estimateProfileFromItra,
  estimateProfileFromRoadPr,
  type RoadPrInput,
  type RunnerReadinessProfile,
  type TrailExperience,
} from '../engine/readiness.ts';

export const RUNNER_PROFILE_STORAGE_KEY = 'trailarc.runnerProfile.v1';
export const ALTITUDE_ACCLIM_STORAGE_KEY = 'trailarc.altitudeAcclimatization.v1';
export const PERSONAL_CALIBRATION_STORAGE_KEY = 'trailarc.personalCalibration.v1';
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

function loadInitialAcclimatization(): AltitudeAcclimatization {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return DEFAULT_ALTITUDE_ACCLIMATIZATION;
  }
  try {
    const direct = localStorage.getItem(ALTITUDE_ACCLIM_STORAGE_KEY);
    if (direct) {
      return normalizeAcclimatization(direct);
    }
    const rawProfile = localStorage.getItem(RUNNER_PROFILE_STORAGE_KEY);
    if (rawProfile) {
      const parsed = JSON.parse(rawProfile) as Partial<RunnerReadinessProfile>;
      if (parsed?.altitudeAcclimatization) {
        return normalizeAcclimatization(parsed.altitudeAcclimatization);
      }
    }
  } catch {
    // ignore storage / parse failures
  }
  return DEFAULT_ALTITUDE_ACCLIMATIZATION;
}

function loadInitialProfile(acclim: AltitudeAcclimatization): RunnerReadinessProfile | null {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return null;

  try {
    const raw = localStorage.getItem(RUNNER_PROFILE_STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isValidStoredProfile(parsed)) {
        return {
          ...parsed,
          altitudeAcclimatization: normalizeAcclimatization(
            parsed.altitudeAcclimatization ?? acclim,
          ),
        };
      }
    }

    // Migrate legacy Milestone 3 profile if present
    const legacyRaw = localStorage.getItem(LEGACY_PROFILE_STORAGE_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as Partial<RunnerProfile>;
      if (typeof legacy.itraIndex === 'number' && legacy.itraIndex > 0) {
        const migrated = estimateProfileFromItra(legacy.itraIndex, acclim);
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

function persistAcclimatization(acclim: AltitudeAcclimatization): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(ALTITUDE_ACCLIM_STORAGE_KEY, acclim);
  } catch {
    // ignore quota / storage errors
  }
}

function loadInitialCalibration(): PersonalGradeCalibration | null {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(PERSONAL_CALIBRATION_STORAGE_KEY);
    if (!raw) return null;
    return sanitizePersonalCalibration(JSON.parse(raw));
  } catch {
    return null;
  }
}

function persistCalibration(cal: PersonalGradeCalibration | null): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    if (cal === null) {
      localStorage.removeItem(PERSONAL_CALIBRATION_STORAGE_KEY);
    } else {
      localStorage.setItem(PERSONAL_CALIBRATION_STORAGE_KEY, JSON.stringify(cal));
    }
  } catch {
    // ignore quota / storage errors
  }
}

function createRunnerProfileStore() {
  const initialAcclim = loadInitialAcclimatization();
  let altitudeAcclimatization = $state<AltitudeAcclimatization>(initialAcclim);
  let activeProfile = $state<RunnerReadinessProfile | null>(loadInitialProfile(initialAcclim));
  let personalCalibration = $state<PersonalGradeCalibration | null>(loadInitialCalibration());

  const hasProfile = $derived(activeProfile !== null);

  const backupProfile = $derived.by<RunnerProfile>(() => {
    if (!activeProfile) {
      return {
        itraIndex: null,
        comfortEffortPerHr: null,
        altitudeAcclimatization,
        personalCalibration,
      };
    }
    return {
      itraIndex: activeProfile.itraIndex,
      comfortEffortPerHr: activeProfile.baseEffortKmPerHr,
      source: activeProfile.source,
      marathonEquivalentMinutes: activeProfile.marathonEquivalentMinutes,
      altitudeAcclimatization: normalizeAcclimatization(
        activeProfile.altitudeAcclimatization ?? altitudeAcclimatization,
      ),
      personalCalibration,
      roadPr: activeProfile.roadPr ? { ...activeProfile.roadPr } : undefined,
    };
  });

  function setPersonalCalibration(next: PersonalGradeCalibration | null) {
    const clean = next ? sanitizePersonalCalibration(next) : null;
    personalCalibration = clean;
    persistCalibration(clean);
  }

  function togglePersonalCalibration(enabled?: boolean) {
    if (!personalCalibration) return;
    const next: PersonalGradeCalibration = {
      ...personalCalibration,
      enabled: enabled !== undefined ? enabled : !personalCalibration.enabled,
    };
    personalCalibration = next;
    persistCalibration(next);
  }

  function clearPersonalCalibration() {
    setPersonalCalibration(null);
  }

  function setAltitudeAcclimatization(next: AltitudeAcclimatization) {
    const safe = normalizeAcclimatization(next);
    altitudeAcclimatization = safe;
    persistAcclimatization(safe);
    if (activeProfile) {
      activeProfile = { ...activeProfile, altitudeAcclimatization: safe };
      persistProfile(activeProfile);
    }
  }

  function setProfile(next: RunnerReadinessProfile | null) {
    if (next === null) {
      activeProfile = null;
      persistProfile(null);
      return;
    }
    const safeAcclim = normalizeAcclimatization(
      next.altitudeAcclimatization ?? altitudeAcclimatization,
    );
    altitudeAcclimatization = safeAcclim;
    persistAcclimatization(safeAcclim);
    const enriched: RunnerReadinessProfile = {
      ...next,
      altitudeAcclimatization: safeAcclim,
    };
    activeProfile = enriched;
    persistProfile(enriched);
  }

  function setFromItra(
    itraIndex: number,
    acclim: AltitudeAcclimatization = altitudeAcclimatization,
  ): RunnerReadinessProfile {
    const next = estimateProfileFromItra(itraIndex, acclim);
    setProfile(next);
    return next;
  }

  function setFromRoadPr(
    input: RoadPrInput,
    acclim: AltitudeAcclimatization = altitudeAcclimatization,
  ): RunnerReadinessProfile {
    const next = estimateProfileFromRoadPr(input, acclim);
    setProfile(next);
    return next;
  }

  function importFromBackup(backup: RunnerProfile) {
    const importedAcclim = normalizeAcclimatization(backup.altitudeAcclimatization);
    altitudeAcclimatization = importedAcclim;
    persistAcclimatization(importedAcclim);

    if (backup.personalCalibration !== undefined) {
      setPersonalCalibration(backup.personalCalibration);
    }

    if (
      backup.source === 'road-estimate' &&
      backup.roadPr &&
      backup.roadPr.distanceKm > 0 &&
      backup.roadPr.timeSeconds > 0 &&
      VALID_EXPERIENCES.has(backup.roadPr.experience)
    ) {
      setFromRoadPr(backup.roadPr, importedAcclim);
      return;
    }

    if (typeof backup.itraIndex === 'number' && backup.itraIndex > 0) {
      const next = estimateProfileFromItra(backup.itraIndex, importedAcclim);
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
    get altitudeAcclimatization() {
      return altitudeAcclimatization;
    },
    get personalCalibration() {
      return personalCalibration;
    },
    get backupProfile() {
      return backupProfile;
    },
    setAltitudeAcclimatization,
    setPersonalCalibration,
    togglePersonalCalibration,
    clearPersonalCalibration,
    setProfile,
    setFromItra,
    setFromRoadPr,
    importFromBackup,
    clear,
  };
}

export const runnerProfileStore = createRunnerProfileStore();
