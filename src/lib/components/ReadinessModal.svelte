<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { AltitudeAcclimatization, Race } from '../types/domain.ts';
  import {
    assessRaceReadiness,
    computeCountdownDays,
    DEFAULT_ALTITUDE_ACCLIMATIZATION,
    estimateProfileFromItra,
    estimateProfileFromRoadPr,
    estimateTrailBenchmarks,
    fitPersonalGradeCalibration,
    formatDuration,
    formatPace,
    getItraTierLabel,
    normalizeAcclimatization,
    ROAD_PR_PRESETS,
    WATCH_FILE_ACCEPT,
    type CalibrationRecordingInput,
    type RunnerReadinessProfile,
    type TrailExperience,
  } from '../engine/index.ts';
  import { GpxEngineWorkerClient } from '../workers/gpxWorkerClient.ts';
  import { runnerProfileStore } from '../stores/runnerProfile.svelte.ts';
  import { localeStore } from '../stores/locale.svelte.ts';

  interface Props {
    open: boolean;
    initialProfile: RunnerReadinessProfile | null;
    initialTab?: 'itra' | 'road-estimate' | 'calibration';
    onSave: (profile: RunnerReadinessProfile) => void;
    onClear?: () => void;
    onClose: () => void;
  }

  let { open, initialProfile, initialTab, onSave, onClear, onClose }: Props = $props();

  type ModalTab = 'itra' | 'road-estimate' | 'calibration';

  let calibrationWorker: GpxEngineWorkerClient | null = null;
  let calibrationRecordings = $state<CalibrationRecordingInput[]>([]);
  let isCalibrating = $state(false);
  let calibrationError = $state<string | null>(null);

  const savedCalibration = $derived(runnerProfileStore.personalCalibration);

  async function handleCalibrationUpload(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const files = Array.from(input.files ?? []).slice(0, 3);
    input.value = '';
    if (files.length === 0) return;

    calibrationError = null;
    isCalibrating = true;
    try {
      if (!calibrationWorker) {
        calibrationWorker = new GpxEngineWorkerClient();
      }
      const nextRecs: CalibrationRecordingInput[] = [...calibrationRecordings];
      for (const file of files) {
        const buffer = await file.arrayBuffer();
        const bundle = await calibrationWorker.parseWatchFileWithRaw(buffer, file.name);
        if (!bundle.course.activityStats) {
          throw new Error(
            localeStore.t(
              `${file.name} has no recorded timestamps. Upload an actual watch recording (.fit, .tcx, or timestamped .gpx).`,
              `${file.name} tidak memiliki timestamp rekaman. Unggah rekaman jam GPS asli (.fit, .tcx, atau .gpx ber-timestamp).`,
            ),
          );
        }
        nextRecs.push({ fileName: file.name, rawTrackPoints: bundle.rawTrackPoints });
      }
      const trimmed = nextRecs.slice(-3);
      calibrationRecordings = trimmed;
      const fitted = fitPersonalGradeCalibration(trimmed);
      runnerProfileStore.setPersonalCalibration(fitted);
    } catch (err) {
      calibrationError =
        err instanceof Error ? err.message : 'Unable to calibrate from uploaded recording.';
    } finally {
      isCalibrating = false;
    }
  }

  onDestroy(() => {
    calibrationWorker?.terminate();
    calibrationWorker = null;
  });

  const DEFAULT_SECONDS_BY_PRESET: Record<string, number> = {
    '5k': 24 * 60,
    '10k': 50 * 60,
    hm: 1 * 3600 + 52 * 60,
    fm: 4 * 3600,
  };

  const ITRA_QUICK_PRESETS: Array<{ pi: number; label: string }> = [
    { pi: 350, label: 'First Ultra' },
    { pi: 420, label: 'Finisher' },
    { pi: 520, label: 'Mid-Pack' },
    { pi: 650, label: 'Front-Pack' },
  ];

  const EXPERIENCE_CARDS: Array<{
    value: TrailExperience;
    label: string;
    multiplier: string;
    desc: string;
  }> = [
    {
      value: 'road-only',
      label: 'Road-Only',
      multiplier: '×0.90',
      desc: 'Road runner transitioning to trails; conservative climb & technical descent factor.',
    },
    {
      value: 'occasional-trail',
      label: 'Occasional Trail',
      multiplier: '×0.93',
      desc: 'Regular weekend trail sessions and moderate singletrack climbs.',
    },
    {
      value: 'mountain-experienced',
      label: 'Mountain Experienced',
      multiplier: '×0.97',
      desc: 'Comfortable on steep vertical terrain, technical rock/mud descents, and poles.',
    },
  ];

  const ALTITUDE_MODES: Array<{
    value: AltitudeAcclimatization;
    label: string;
    hint: string;
  }> = [
    { value: 'lowland', label: 'LOWLAND', hint: '100% Bassett (1999) >1,500m penalty' },
    { value: 'acclimatized', label: 'ACCLIM', hint: '50% penalty (2+ wks at altitude)' },
    { value: 'off', label: 'OFF', hint: 'Grade-only pacing (no altitude factor)' },
  ];

  let activeTab = $state<ModalTab>('itra');

  // ITRA tab state (empty string when unset so 'e.g. 420' placeholder is unmistakable)
  let itraInput = $state<string>('');

  // Road PR tab state
  let selectedPresetId = $state<string>('10k');
  let roadHours = $state(0);
  let roadMinutes = $state(50);
  let roadSeconds = $state(0);
  let trailExperience = $state<TrailExperience>('occasional-trail');
  let altitudeAcclimatization = $state<AltitudeAcclimatization>(DEFAULT_ALTITUDE_ACCLIMATIZATION);

  function setTimeFieldsFromSeconds(totalSec: number) {
    const safe = Math.max(60, Math.round(totalSec));
    roadHours = Math.floor(safe / 3600);
    roadMinutes = Math.floor((safe % 3600) / 60);
    roadSeconds = safe % 60;
  }

  // Hydrate inputs when opening modal
  $effect(() => {
    if (!open) return;
    altitudeAcclimatization = normalizeAcclimatization(initialProfile?.altitudeAcclimatization);
    if (initialProfile?.source === 'road-estimate' && initialProfile.roadPr) {
      activeTab = initialTab ?? 'road-estimate';
      const rp = initialProfile.roadPr;
      const match =
        ROAD_PR_PRESETS.find((p) => Math.abs(p.distanceKm - rp.distanceKm) < 0.25) ??
        ROAD_PR_PRESETS[1]!;
      selectedPresetId = match.id;
      setTimeFieldsFromSeconds(rp.timeSeconds);
      trailExperience = rp.experience;
      itraInput = String(initialProfile.itraIndex);
    } else if (initialProfile?.source === 'itra') {
      activeTab = initialTab ?? 'itra';
      itraInput = String(initialProfile.itraIndex);
      selectedPresetId = '10k';
      setTimeFieldsFromSeconds(DEFAULT_SECONDS_BY_PRESET['10k']!);
      trailExperience = 'occasional-trail';
    } else {
      activeTab = initialTab ?? 'itra';
      selectedPresetId = '10k';
      setTimeFieldsFromSeconds(DEFAULT_SECONDS_BY_PRESET['10k']!);
      trailExperience = 'occasional-trail';
      itraInput = '';
    }
  });

  // Lock background page scroll while modal is open
  $effect(() => {
    if (typeof document === 'undefined') return;
    if (open) {
      const prev = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = prev;
      };
    }
  });

  function selectPreset(presetId: string) {
    selectedPresetId = presetId;
    const defSec = DEFAULT_SECONDS_BY_PRESET[presetId];
    if (defSec) {
      setTimeFieldsFromSeconds(defSec);
    }
  }

  const selectedPreset = $derived(
    ROAD_PR_PRESETS.find((p) => p.id === selectedPresetId) ?? ROAD_PR_PRESETS[1]!,
  );

  const showHoursField = $derived(selectedPresetId !== '5k');

  const totalRoadSeconds = $derived(
    Math.max(
      0,
      (showHoursField ? Math.max(0, Number(roadHours) || 0) : 0) * 3600 +
        Math.max(0, Number(roadMinutes) || 0) * 60 +
        Math.max(0, Number(roadSeconds) || 0),
    ),
  );

  const roadPaceSecPerKm = $derived(
    totalRoadSeconds >= 600 ? totalRoadSeconds / selectedPreset.distanceKm : null,
  );

  const isBlankItraState = $derived(activeTab === 'itra' && String(itraInput).trim() === '');

  const livePreview = $derived.by<RunnerReadinessProfile | null>(() => {
    try {
      if (activeTab === 'itra') {
        const trimmed = String(itraInput).trim();
        if (!trimmed) return null;
        const val = Number(trimmed);
        if (!Number.isFinite(val) || val < 100) return null;
        return estimateProfileFromItra(val, altitudeAcclimatization);
      }
      if (totalRoadSeconds < 600) return null; // at least 10 min
      return estimateProfileFromRoadPr(
        {
          distanceKm: selectedPreset.distanceKm,
          timeSeconds: totalRoadSeconds,
          experience: trailExperience,
        },
        altitudeAcclimatization,
      );
    } catch {
      return null;
    }
  });

  let catalogRaces = $state<Race[]>([]);
  let catalogFetched = false;

  $effect(() => {
    if (!open || catalogFetched || typeof fetch === 'undefined') return;
    catalogFetched = true;
    fetch('/data/races.json')
      .then((res) => (res.ok ? res.json() : []))
      .then((data: Race[]) => {
        if (Array.isArray(data)) catalogRaces = data;
      })
      .catch(() => {
        catalogFetched = false;
      });
  });

  const liveTierLabel = $derived(livePreview ? getItraTierLabel(livePreview.itraIndex) : null);
  const liveBenchmarks = $derived(livePreview ? estimateTrailBenchmarks(livePreview) : []);

  const calendarReadinessSummary = $derived.by(() => {
    if (!livePreview || catalogRaces.length === 0) return null;
    let ready = 0;
    let stretch = 0;
    let risk = 0;
    for (const race of catalogRaces) {
      if (race.status === 'done' || race.status === 'canceled') continue;
      if (computeCountdownDays(race.startDate) < 0) continue;
      for (const cat of race.categories) {
        const res = assessRaceReadiness(livePreview, cat);
        if (res.level === 'ready') ready++;
        else if (res.level === 'stretch') stretch++;
        else if (res.level === 'high-risk') risk++;
      }
    }
    const scored = ready + stretch + risk;
    return scored > 0 ? { ready, stretch, risk, scored } : null;
  });

  const clampNotice = $derived.by<string | null>(() => {
    if (!livePreview) return null;
    if (activeTab === 'road-estimate') {
      if (livePreview.itraIndex >= 950) {
        return 'Clamped to max ITRA PI (950) — double-check your PR time.';
      }
      if (livePreview.itraIndex <= 200) {
        return 'Clamped to min ITRA PI (200) — check your hours & minutes.';
      }
    } else {
      const raw = Number(String(itraInput).trim());
      if (Number.isFinite(raw) && raw > 950) return 'Clamped to maximum supported ITRA PI (950).';
      if (Number.isFinite(raw) && raw < 200) return 'Clamped to minimum supported ITRA PI (200).';
    }
    return null;
  });

  function handleSave(e: Event) {
    e.preventDefault();
    if (!livePreview) return;
    onSave(livePreview);
  }

  function handleKeydown(e: KeyboardEvent) {
    if (open && e.key === 'Escape') onClose();
  }
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
  <div
    class="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-4"
    role="dialog"
    aria-modal="true"
    aria-labelledby="readiness-modal-title"
  >
    <!-- Clickable Backdrop Overlay -->
    <button
      type="button"
      tabindex="-1"
      aria-label="Close readiness modal overlay"
      onclick={onClose}
      class="fixed inset-0 cursor-default bg-transparent focus:outline-none"
    ></button>

    <div
      class="relative z-10 flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-t-lg border-t border-outline-variant bg-sheet sm:rounded-lg sm:border"
    >
      <!-- Sticky Header -->
      <div class="flex items-start justify-between gap-3 border-b border-grid-line bg-sheet-alt px-4 py-3.5 sm:px-5 sm:py-4">
        <div class="flex items-start gap-2.5">
          <span class="material-symbols-outlined mt-0.5 text-[20px] text-trail-emerald" aria-hidden="true">
            verified_user
          </span>
          <div>
            <h2
              id="readiness-modal-title"
              class="font-display text-xl sm:text-2xl font-extrabold uppercase leading-tight tracking-tight text-ink"
            >
              {localeStore.t('Reality Check · Trail Fitness', 'Cek Kesiapan · Kebugaran Trail')}
            </h2>
            <p class="mt-0.5 font-sans text-xs text-ink-muted">
              {localeStore.t(
                'Score COT risk across the calendar & pre-seed Pace Studio targets',
                'Hitung risiko COT di kalender & atur target awal Pace Studio',
              )}
            </p>
          </div>
        </div>
        <button
          type="button"
          onclick={onClose}
          aria-label={localeStore.t('Close readiness modal', 'Tutup modal kesiapan')}
          class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-outline-variant bg-sheet text-ink-muted hover:border-ink/40 hover:text-ink transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
        </button>
      </div>

      <form onsubmit={handleSave} class="flex min-h-0 flex-1 flex-col">
        <!-- Scrollable Body -->
        <div class="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          <!-- Three-Tab Segmented Switcher -->
          <div
            class="grid grid-cols-3 gap-1 rounded-md border border-outline-variant bg-sheet-alt p-1"
            role="tablist"
            aria-label={localeStore.t('Readiness input method', 'Metode input kesiapan')}
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'itra'}
              onclick={() => (activeTab = 'itra')}
              class="flex items-center justify-center gap-1 rounded py-1.5 font-sans text-xs font-semibold transition-colors duration-100 {activeTab === 'itra'
                ? 'bg-trail-emerald text-white'
                : 'text-ink-muted hover:bg-sheet hover:text-ink'}"
            >
              <span class="material-symbols-outlined text-[15px]" aria-hidden="true">badge</span>
              <span>ITRA PI</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'road-estimate'}
              onclick={() => (activeTab = 'road-estimate')}
              class="flex items-center justify-center gap-1 rounded py-1.5 font-sans text-xs font-semibold transition-colors duration-100 {activeTab === 'road-estimate'
                ? 'bg-trail-emerald text-white'
                : 'text-ink-muted hover:bg-sheet hover:text-ink'}"
            >
              <span class="material-symbols-outlined text-[15px]" aria-hidden="true">directions_run</span>
              <span>Road PR</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'calibration'}
              onclick={() => (activeTab = 'calibration')}
              class="flex items-center justify-center gap-1 rounded py-1.5 font-sans text-xs font-semibold transition-colors duration-100 {activeTab === 'calibration'
                ? 'bg-trail-emerald text-white'
                : 'text-ink-muted hover:bg-sheet hover:text-ink'}"
            >
              <span class="material-symbols-outlined text-[15px]" aria-hidden="true">show_chart</span>
              <span>{localeStore.t('My Curve', 'Kurvaku')}</span>
              {#if savedCalibration?.enabled}
                <span class="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true"></span>
              {/if}
            </button>
          </div>

          {#if activeTab === 'itra'}
            <!-- Tab 1: Direct ITRA PI Input + Quick Presets + Slider (200-950) -->
            <div class="space-y-4">
              <div class="flex items-end justify-between gap-3">
                <div class="min-w-0">
                  <label
                    for="itra-number-input"
                    class="block font-sans text-xs font-semibold uppercase tracking-wider text-ink"
                  >
                    {localeStore.t('Official ITRA Performance Index', 'Indeks Performa ITRA Resmi')}
                  </label>
                  <p class="mt-0.5 font-sans text-xs text-ink-muted">
                    {localeStore.t(
                      'Range 200–950. Enter your index or pick a benchmark tier below.',
                      'Rentang 200–950. Masukkan indeks Anda atau pilih preset di bawah.',
                    )}
                  </p>
                </div>
                <input
                  id="itra-number-input"
                  type="number"
                  inputmode="numeric"
                  min="200"
                  max="950"
                  step="5"
                  placeholder={localeStore.t('e.g. 420', 'mis. 420')}
                  value={itraInput}
                  oninput={(e) => (itraInput = (e.currentTarget as HTMLInputElement).value)}
                  class="w-28 shrink-0 rounded-md border border-outline-variant bg-sheet px-3 py-1.5 text-right font-mono text-lg font-semibold tabular-nums text-ink placeholder:text-sm placeholder:font-normal placeholder:text-ink-muted focus:border-trail-emerald focus:outline-none"
                />
              </div>

              <!-- 1-Tap Quick ITRA Presets -->
              <div class="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {#each ITRA_QUICK_PRESETS as preset (preset.pi)}
                  {@const active = Number(String(itraInput).trim()) === preset.pi}
                  <button
                    type="button"
                    onclick={() => (itraInput = String(preset.pi))}
                    class="rounded-md border px-2.5 py-1.5 text-left transition-colors duration-100 {active
                      ? 'border-trail-emerald/50 bg-status-safe-bg text-trail-emerald'
                      : 'border-outline-variant bg-sheet text-ink hover:border-ink/40 hover:bg-sheet-alt'}"
                  >
                    <div class="font-mono text-xs font-semibold tabular-nums">PI {preset.pi}</div>
                    <div
                      class="font-sans text-[10px] {active
                        ? 'text-trail-emerald/85'
                        : 'text-ink-muted'}"
                    >
                      {preset.pi === 350
                        ? localeStore.t('First Ultra', 'Ultra Pertama')
                        : preset.pi === 420
                          ? localeStore.t('Finisher', 'Finisher')
                          : preset.pi === 520
                            ? localeStore.t('Mid-Pack', 'Tengah')
                            : localeStore.t('Front-Pack', 'Barisan Depan')}
                    </div>
                  </button>
                {/each}
              </div>

              <div>
                <input
                  type="range"
                  min="200"
                  max="950"
                  step="5"
                  value={itraInput !== '' && Number.isFinite(Number(itraInput)) ? Number(itraInput) : 420}
                  oninput={(e) => (itraInput = (e.currentTarget as HTMLInputElement).value)}
                  aria-label="ITRA Performance Index slider"
                  class="ta-slider w-full"
                />
                <div class="mt-1.5 flex justify-between font-mono text-[11px] tabular-nums text-ink-muted">
                  <span>200</span>
                  <span>400</span>
                  <span>600</span>
                  <span>800</span>
                  <span>950</span>
                </div>
              </div>
            </div>
          {:else if activeTab === 'road-estimate'}
            <!-- Tab 2: Estimate from Road PR -->
            <div class="space-y-4">
              <!-- Distance Selector Pills -->
              <div>
                <span class="block font-sans text-xs font-semibold uppercase tracking-wider text-ink">
                  {localeStore.t('Recent Road Distance', 'Jarak Lari Jalan Raya')}
                </span>
                <div class="mt-1.5 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {#each ROAD_PR_PRESETS as preset (preset.id)}
                    <button
                      type="button"
                      onclick={() => selectPreset(preset.id)}
                      class="rounded-md border py-1.5 text-center font-sans text-xs font-semibold transition-colors duration-100 {selectedPresetId === preset.id
                        ? 'border-trail-emerald/50 bg-status-safe-bg text-trail-emerald'
                        : 'border-outline-variant bg-sheet text-ink hover:border-ink/40 hover:bg-sheet-alt'}"
                    >
                      {preset.label}
                    </button>
                  {/each}
                </div>
              </div>

              <!-- Adaptive Time Inputs (MM:SS for 5K, HH:MM:SS for 10K/HM/FM) -->
              <div>
                <div class="flex items-baseline justify-between gap-2">
                  <span class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
                    {localeStore.t('Personal Best', 'Catatan Terbaik')} ({selectedPreset.label})
                  </span>
                  {#if roadPaceSecPerKm}
                    <span class="font-mono text-xs font-medium tabular-nums text-ink-muted">
                      Pace <strong class="text-ink">{formatPace(roadPaceSecPerKm)}</strong>
                    </span>
                  {/if}
                </div>
                <div class="mt-1.5 grid gap-2 {showHoursField ? 'grid-cols-3' : 'grid-cols-2'}">
                  {#if showHoursField}
                    <label class="rounded-md border border-outline-variant bg-sheet-alt p-2">
                      <span class="block font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                        {localeStore.t('Hours (HH)', 'Jam (HH)')}
                      </span>
                      <input
                        type="number"
                        inputmode="numeric"
                        min="0"
                        max="12"
                        bind:value={roadHours}
                        class="mt-1 w-full rounded-md border border-outline-variant bg-sheet px-2.5 py-1.5 text-right font-mono text-base font-semibold tabular-nums text-ink focus:border-trail-emerald focus:outline-none"
                      />
                    </label>
                  {/if}

                  <label class="rounded-md border border-outline-variant bg-sheet-alt p-2">
                    <span class="block font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                      {localeStore.t('Minutes (MM)', 'Menit (MM)')}
                    </span>
                    <input
                      type="number"
                      inputmode="numeric"
                      min="0"
                      max="59"
                      bind:value={roadMinutes}
                      class="mt-1 w-full rounded-md border border-outline-variant bg-sheet px-2.5 py-1.5 text-right font-mono text-base font-semibold tabular-nums text-ink focus:border-trail-emerald focus:outline-none"
                    />
                  </label>

                  <label class="rounded-md border border-outline-variant bg-sheet-alt p-2">
                    <span class="block font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                      {localeStore.t('Seconds (SS)', 'Detik (SS)')}
                    </span>
                    <input
                      type="number"
                      inputmode="numeric"
                      min="0"
                      max="59"
                      bind:value={roadSeconds}
                      class="mt-1 w-full rounded-md border border-outline-variant bg-sheet px-2.5 py-1.5 text-right font-mono text-base font-semibold tabular-nums text-ink focus:border-trail-emerald focus:outline-none"
                    />
                  </label>
                </div>
              </div>

              <!-- Trail Experience Radio Cards -->
              <div>
                <span class="block font-sans text-xs font-semibold uppercase tracking-wider text-ink">
                  {localeStore.t('Trail Technical Experience', 'Pengalaman Medan Trail')}
                </span>
                <div class="mt-1.5 space-y-1.5" role="radiogroup" aria-label={localeStore.t('Trail experience level', 'Tingkat pengalaman trail')}>
                  {#each EXPERIENCE_CARDS as card (card.value)}
                    {@const selected = trailExperience === card.value}
                    <label
                      class="flex cursor-pointer items-start justify-between gap-3 rounded-md border p-2.5 transition-colors duration-100 {selected
                        ? 'border-trail-emerald/50 border-l-[3px] border-l-trail-emerald bg-status-safe-bg/40'
                        : 'border-outline-variant bg-sheet hover:border-ink/40'}"
                    >
                      <div class="flex items-start gap-2.5">
                        <input
                          type="radio"
                          name="trail-experience"
                          value={card.value}
                          checked={selected}
                          onchange={() => (trailExperience = card.value)}
                          class="mt-0.5 h-4 w-4 accent-[#15803D]"
                        />
                        <div>
                          <div class="font-sans text-xs font-semibold text-ink">
                            {card.value === 'road-only'
                              ? localeStore.t('Road-Only', 'Baru dari Road')
                              : card.value === 'occasional-trail'
                                ? localeStore.t('Occasional Trail', 'Trail Sesekali')
                                : localeStore.t('Mountain Experienced', 'Berpengalaman Gunung')}
                          </div>
                          <div class="mt-0.5 font-sans text-[11px] leading-snug text-ink-muted">
                            {card.value === 'road-only'
                              ? localeStore.t(
                                  'Road runner transitioning to trails; conservative climb & technical descent factor.',
                                  'Pelari jalan raya yang baru beralih ke trail; faktor tanjakan & turunan teknis konservatif.',
                                )
                              : card.value === 'occasional-trail'
                                ? localeStore.t(
                                    'Regular weekend trail sessions and moderate singletrack climbs.',
                                    'Rutin latihan trail akhir pekan dan tanjakan singletrack menengah.',
                                  )
                                : localeStore.t(
                                    'Comfortable on steep vertical terrain, technical rock/mud descents, and poles.',
                                    'Terbiasa dengan tanjakan curam, turunan teknis batu/lumpur, dan trekking pole.',
                                  )}
                          </div>
                        </div>
                      </div>
                      <span
                        class="shrink-0 rounded-sm border border-outline-variant bg-sheet px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-ink"
                      >
                        {card.multiplier}
                      </span>
                    </label>
                  {/each}
                </div>
              </div>
            </div>
          {:else}
            <!-- Tab 3: Personal Grade & VAM Curve Calibration (Kurva Kakimu Sendiri) -->
            <div class="space-y-3">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
                    {localeStore.t('Personal Grade & VAM Curve', 'Kalibrasi Kurva Gradien & VAM Personal')}
                  </div>
                  <p class="mt-0.5 font-sans text-xs text-ink-muted">
                    {localeStore.t(
                      'Upload 1–3 past trail recordings (.fit, .tcx, .gpx) so Pace Studio adapts uphill & downhill splits to your actual legs instead of generic Minetti.',
                      'Unggah 1–3 rekaman trail sebelumnya (.fit, .tcx, .gpx) agar Pace Studio menyesuaikan split tanjakan & turunan dengan kaki Anda sendiri, bukan rumus generik.',
                    )}
                  </p>
                </div>
                <label
                  class="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-md bg-trail-emerald px-3 font-sans text-xs font-semibold text-white hover:bg-primary-hover transition-colors duration-100"
                >
                  <span class="material-symbols-outlined text-[15px]" aria-hidden="true">upload_file</span>
                  <span>
                    {isCalibrating
                      ? localeStore.t('Fitting…', 'Menghitung…')
                      : localeStore.t('Add Recording', 'Tambah Rekaman')}
                  </span>
                  <input
                    type="file"
                    multiple
                    accept={WATCH_FILE_ACCEPT}
                    onchange={handleCalibrationUpload}
                    class="hidden"
                  />
                </label>
              </div>

              {#if calibrationError}
                <div class="rounded-md border border-status-danger/40 bg-status-danger-bg px-3 py-2 font-sans text-xs text-status-danger">
                  {calibrationError}
                </div>
              {/if}

              {#if !savedCalibration}
                <!-- Explicit Empty State (never assumes personal curve before real data is uploaded) -->
                <div class="rounded-md border border-dashed border-outline-variant bg-sheet-alt px-4 py-6 text-center">
                  <span class="material-symbols-outlined text-2xl text-ink-muted" aria-hidden="true">
                    show_chart
                  </span>
                  <div class="mt-1.5 font-sans text-xs font-semibold text-ink">
                    {localeStore.t('No personal trail recordings calibrated yet', 'Belum ada rekaman trail yang dikalibrasi')}
                  </div>
                  <p class="mt-0.5 font-sans text-[11px] text-ink-muted">
                    {localeStore.t(
                      'Pace Studio currently uses the generic Minetti (2002) + trail braking curve. Upload 1–3 past trail files to personalize it.',
                      'Pace Studio saat ini memakai kurva generik Minetti (2002) + pengereman trail. Unggah 1–3 file trail sebelumnya untuk personalisasi.',
                    )}
                  </p>
                </div>
              {:else}
                <div class="rounded-md border border-outline-variant bg-sheet-alt p-3.5 space-y-3">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex items-center gap-2">
                      <span class="rounded-sm border border-trail-emerald/40 bg-status-safe-bg px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-trail-emerald">
                        {savedCalibration.sampleCount} {localeStore.t('RUNS', 'REKAMAN')} · {savedCalibration.totalSampleKm} km
                      </span>
                      <span class="font-mono text-[10px] text-ink-muted">
                        {savedCalibration.enabled
                          ? localeStore.t('Active in Pace Studio', 'Aktif di Pace Studio')
                          : localeStore.t('Paused (using generic)', 'Dijeda (pakai generik)')}
                      </span>
                    </div>
                    <div class="flex items-center gap-1.5">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={savedCalibration.enabled}
                        onclick={() => runnerProfileStore.togglePersonalCalibration()}
                        class="rounded border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase {savedCalibration.enabled
                          ? 'border-trail-emerald bg-trail-emerald text-white'
                          : 'border-outline-variant bg-sheet text-ink-muted'}"
                      >
                        {savedCalibration.enabled ? 'ON' : 'OFF'}
                      </button>
                      <button
                        type="button"
                        onclick={() => {
                          calibrationRecordings = [];
                          runnerProfileStore.clearPersonalCalibration();
                        }}
                        class="rounded border border-outline-variant bg-sheet px-2 py-0.5 font-mono text-[10px] font-semibold text-ink-muted hover:text-status-danger"
                      >
                        {localeStore.t('Reset', 'Reset')}
                      </button>
                    </div>
                  </div>

                  <div class="grid grid-cols-2 gap-2 sm:grid-cols-4 font-mono tabular-nums">
                    <div class="rounded border border-grid-line bg-sheet px-2.5 py-1.5">
                      <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-ink-muted">
                        {localeStore.t('Uphill Factor', 'Faktor Tanjak')}
                      </div>
                      <div class="text-sm font-bold text-ink">
                        ×{savedCalibration.uphillScale.toFixed(2)}
                      </div>
                      <div class="text-[10px] text-ink-muted">
                        {savedCalibration.uphillScale < 0.97
                          ? localeStore.t('Strong climber', 'Kuat menanjak')
                          : savedCalibration.uphillScale > 1.03
                            ? localeStore.t('Conservative climb', 'Tanjak konservatif')
                            : localeStore.t('Matches Minetti', 'Sesuai Minetti')}
                      </div>
                    </div>

                    <div class="rounded border border-grid-line bg-sheet px-2.5 py-1.5">
                      <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-ink-muted">
                        {localeStore.t('Downhill Factor', 'Faktor Turun')}
                      </div>
                      <div class="text-sm font-bold text-ink">
                        ×{savedCalibration.downhillScale.toFixed(2)}
                      </div>
                      <div class="text-[10px] text-ink-muted">
                        {savedCalibration.downhillScale < 0.97
                          ? localeStore.t('Fast descender', 'Cepat menurun')
                          : savedCalibration.downhillScale > 1.03
                            ? localeStore.t('Cautious descent', 'Turun hati-hati')
                            : localeStore.t('Matches baseline', 'Sesuai standar')}
                      </div>
                    </div>

                    <div class="rounded border border-grid-line bg-sheet px-2.5 py-1.5">
                      <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-ink-muted">
                        {localeStore.t('Avg Climb VAM', 'Rata VAM')}
                      </div>
                      <div class="text-sm font-bold text-trail-emerald">
                        {savedCalibration.avgClimbingVamMPerHr !== null
                          ? `${savedCalibration.avgClimbingVamMPerHr} m/h`
                          : '—'}
                      </div>
                      <div class="text-[10px] text-ink-muted">≥8% grade</div>
                    </div>

                    <div class="rounded border border-grid-line bg-sheet px-2.5 py-1.5">
                      <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-ink-muted">
                        {localeStore.t('Empirical Drift', 'Drift Empiris')}
                      </div>
                      <div class="text-sm font-bold text-ink">
                        {savedCalibration.suggestedFatigueDrift !== null
                          ? `+${Math.round(savedCalibration.suggestedFatigueDrift * 100)}%`
                          : '—'}
                      </div>
                      <div class="text-[10px] text-ink-muted">
                        {localeStore.t('Ultra fade', 'Fade ultra')}
                      </div>
                    </div>
                  </div>

                  {#if savedCalibration.sourceFileNames.length > 0}
                    <div class="truncate font-mono text-[10px] text-ink-muted">
                      {localeStore.t('Sources:', 'Sumber:')} {savedCalibration.sourceFileNames.join(' · ')}
                    </div>
                  {/if}
                </div>
              {/if}
            </div>
          {/if}

          <!-- Altitude Acclimatization (> 1,500 m, Bassett 1999) -->
          <div class="rounded-md border border-outline-variant bg-sheet-alt p-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="min-w-0">
                <span class="block font-sans text-[11px] font-semibold uppercase tracking-wider text-ink">
                  {localeStore.t('Altitude (>1,500 m)', 'Ketinggian (>1.500 m)')}
                </span>
                <span class="block font-sans text-[11px] text-ink-muted">
                  {localeStore.t(
                    'Bassett (1999) hypoxic slowdown for high-mountain races',
                    'Faktor pelambatan hipoksia Bassett (1999) untuk lomba gunung tinggi',
                  )}
                </span>
              </div>
              <div
                class="inline-grid shrink-0 grid-cols-3 rounded-md border border-outline-variant bg-sheet p-0.5"
                role="radiogroup"
                aria-label={localeStore.t('Altitude acclimatization level', 'Tingkat aklimatisasi ketinggian')}
              >
                {#each ALTITUDE_MODES as mode (mode.value)}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={altitudeAcclimatization === mode.value}
                    title={mode.hint}
                    onclick={() => (altitudeAcclimatization = mode.value)}
                    class="rounded px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider transition-colors duration-100 {altitudeAcclimatization === mode.value
                      ? 'bg-trail-emerald text-white'
                      : 'text-ink-muted hover:text-ink'}"
                  >
                    {mode.value === 'lowland'
                      ? localeStore.t('LOWLAND', 'RENDAH')
                      : mode.value === 'acclimatized'
                        ? localeStore.t('ACCLIM', 'AKLIM')
                        : localeStore.t('OFF', 'MATI')}
                  </button>
                {/each}
              </div>
            </div>
          </div>

          <!-- Live Telemetry Preview Card + Trail Benchmarks -->
          <div class="rounded-md border border-outline-variant bg-sheet-alt p-3.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                {activeTab === 'itra'
                  ? localeStore.t('ACTIVE ITRA PROFILE', 'PROFIL ITRA AKTIF')
                  : localeStore.t('ESTIMATED TRAIL PROFILE · RIEGEL (1.06)', 'ESTIMASI PROFIL TRAIL · RIEGEL (1.06)')}
              </span>
              {#if liveTierLabel}
                <span
                  class="rounded-sm border border-trail-emerald/40 bg-status-safe-bg px-2 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wider text-trail-emerald"
                >
                  {liveTierLabel}
                </span>
              {/if}
            </div>

            {#if livePreview}
              <div class="mt-2.5 grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    {activeTab === 'itra' ? 'ITRA PI' : localeStore.t('Est. ITRA PI', 'Est. ITRA PI')}
                  </div>
                  <div class="mt-0.5 font-mono text-xl font-semibold tabular-nums text-trail-emerald">
                    {livePreview.itraIndex}
                  </div>
                </div>

                <div>
                  <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    {localeStore.t('Marathon Equiv.', 'Setara Maraton')}
                  </div>
                  <div class="mt-0.5 font-mono text-xl font-semibold tabular-nums text-ink">
                    {livePreview.marathonEquivalentMinutes
                      ? formatDuration(livePreview.marathonEquivalentMinutes * 60, { compact: true })
                      : '—'}
                  </div>
                </div>

                <div class="col-span-2 sm:col-span-1">
                  <div class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    {localeStore.t('Base Effort Rate', 'Laju Effort Dasar')}
                  </div>
                  <div class="mt-0.5 font-mono text-xl font-semibold tabular-nums text-ink">
                    {livePreview.baseEffortKmPerHr.toFixed(2)}
                    <span class="text-xs font-normal text-ink-muted">e-km/h</span>
                  </div>
                </div>
              </div>

              <!-- Trail Benchmark Strip (50K +2,500m and 100K +5,000m) -->
              {#if liveBenchmarks.length > 0}
                <div class="mt-3 grid grid-cols-2 gap-2 border-t border-grid-line pt-2.5">
                  {#each liveBenchmarks as bm (bm.id)}
                    <div class="rounded-md border border-outline-variant bg-sheet px-2.5 py-1.5">
                      <div class="flex items-center justify-between gap-1">
                        <span class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                          {bm.label}
                        </span>
                        <span class="font-mono text-xs font-semibold tabular-nums text-ink">
                          {bm.finishSec ? formatDuration(bm.finishSec, { compact: true }) : '—'}
                        </span>
                      </div>
                      <div class="font-mono text-[10px] tabular-nums text-ink-muted">
                        {bm.spec}
                      </div>
                    </div>
                  {/each}
                </div>
              {/if}

              {#if calendarReadinessSummary}
                <div class="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-grid-line pt-2 font-mono text-[11px] tabular-nums">
                  <span class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    {localeStore.t('Upcoming', 'Mendatang')} ({calendarReadinessSummary.scored} {localeStore.t('categories', 'kategori')})
                  </span>
                  <div class="flex items-center gap-2 font-semibold">
                    <span class="text-trail-emerald">{calendarReadinessSummary.ready} {localeStore.t('READY', 'SIAP')}</span>
                    <span class="text-status-caution">{calendarReadinessSummary.stretch} {localeStore.t('STRETCH', 'MENANTANG')}</span>
                    <span class="text-danger-red">{calendarReadinessSummary.risk} {localeStore.t('RISK', 'RISIKO')}</span>
                  </div>
                </div>
              {/if}

              {#if clampNotice}
                <p class="mt-2 font-sans text-[11px] font-medium text-status-caution">
                  {clampNotice}
                </p>
              {/if}
            {:else if isBlankItraState}
              <p class="mt-2 font-sans text-xs text-ink-muted">
                {localeStore.t(
                  'Enter your ITRA Performance Index or pick a preset tier above to preview your projected trail pace and mountain benchmarks.',
                  'Masukkan ITRA Performance Index atau pilih preset di atas untuk melihat proyeksi pace trail dan estimasi waktu lomba gunung.',
                )}
              </p>
            {:else}
              <p class="mt-2 font-sans text-xs font-medium text-status-caution">
                {localeStore.t(
                  'Enter a valid time (at least 10:00) or ITRA PI (100–950) to preview your trail profile.',
                  'Masukkan waktu valid (minimal 10:00) atau ITRA PI (100–950) untuk melihat profil trail Anda.',
                )}
              </p>
            {/if}
          </div>
        </div>

        <!-- Sticky Modal Footer Actions (safe-area-inset-bottom aware on mobile) -->
        <div
          class="flex items-center justify-between gap-2 border-t border-grid-line bg-sheet-alt px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-5 sm:py-3.5"
        >
          {#if initialProfile && onClear}
            <button
              type="button"
              onclick={onClear}
              class="rounded-md border border-danger-red/40 bg-sheet px-3 py-2 font-sans text-xs font-semibold text-danger-red hover:bg-status-danger-bg transition-colors duration-100"
            >
              {localeStore.t('Clear', 'Hapus')}
            </button>
          {:else}
            <span></span>
          {/if}

          <div class="flex items-center gap-2">
            <button
              type="button"
              onclick={onClose}
              class="rounded-md border border-outline-variant bg-sheet px-3.5 py-2 font-sans text-xs font-semibold text-ink hover:border-ink/40 transition-colors duration-100"
            >
              {localeStore.t('Cancel', 'Batal')}
            </button>
            <button
              type="submit"
              disabled={!livePreview}
              class="rounded-md bg-trail-emerald px-4 py-2 font-sans text-xs font-semibold text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-40 transition-colors duration-100"
            >
              {localeStore.t('Apply Profile', 'Simpan Profil')}
            </button>
          </div>
        </div>
      </form>
    </div>
  </div>
{/if}
