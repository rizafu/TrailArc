<script lang="ts">
  import type {
    FuelingClimatePreset,
    NutritionTargets,
    PlanWaypoint,
    SolvedLeg,
  } from '../types/domain.ts';
  import {
    computeHourlyFuelingSchedule,
    computeNutritionPlan,
    formatMetric,
    FUELING_CLIMATE_PRESETS,
    suggestClimatePresetFromWeather,
    type RouteWeatherResult,
  } from '../engine/index.ts';
  import { localeStore } from '../stores/locale.svelte.ts';

  interface Props {
    legs: SolvedLeg[];
    waypoints: PlanWaypoint[];
    nutritionTargets: NutritionTargets;
    startTimeISO?: string | null;
    totalDurationSec?: number | null;
    routeWeather?: RouteWeatherResult | null;
    embedded?: boolean;
    onUpdateTargets: (targets: NutritionTargets) => void;
    onEditWaypoint: (waypointId: string) => void;
  }

  let {
    legs,
    waypoints,
    nutritionTargets,
    startTimeISO = null,
    totalDurationSec = null,
    routeWeather = null,
    embedded = false,
    onUpdateTargets,
    onEditWaypoint,
  }: Props = $props();

  const CARB_MIX_OPTIONS = [
    { value: 0, label: '100% GELS', title: 'All carbohydrate intake via energy gels (~25g/gel)' },
    { value: 0.3, label: '70/30 SOLID', title: '70% gels + 30% real solid food at Aid Stations' },
    { value: 0.5, label: '50/50 SOLID', title: 'Half gels + half real solid food at Aid Stations' },
  ];

  let scheduleView = $state<'legs' | 'hourly'>('legs');

  const currentSodium = $derived(nutritionTargets.sodiumMgPerHr ?? 600);
  const currentSolidShare = $derived(nutritionTargets.solidFoodShare ?? 0);

  const activeClimatePreset = $derived.by<FuelingClimatePreset | null>(() => {
    for (const p of FUELING_CLIMATE_PRESETS) {
      if (
        Math.abs(nutritionTargets.fluidsMlPerHr - p.fluidsMlPerHr) <= 25 &&
        Math.abs(currentSodium - p.sodiumMgPerHr) <= 25
      ) {
        return p.id;
      }
    }
    return null;
  });

  const weatherClimateHint = $derived(suggestClimatePresetFromWeather(routeWeather));

  const summary = $derived(computeNutritionPlan(legs, nutritionTargets));
  const hourlySchedule = $derived.by(() => {
    const durSec =
      totalDurationSec && totalDurationSec > 0
        ? totalDurationSec
        : summary.totalMovingHours * 3600;
    return computeHourlyFuelingSchedule(durSec, nutritionTargets, startTimeISO);
  });

  const gearNotes = $derived(
    waypoints.filter((wp) => Boolean(wp.note && wp.note.trim().length > 0)),
  );

  function applyClimatePreset(presetId: FuelingClimatePreset) {
    const spec = FUELING_CLIMATE_PRESETS.find((p) => p.id === presetId);
    if (!spec) return;
    onUpdateTargets({
      ...nutritionTargets,
      fluidsMlPerHr: spec.fluidsMlPerHr,
      sodiumMgPerHr: spec.sodiumMgPerHr,
    });
  }
</script>

<div
  class="grid grid-cols-1 md:grid-cols-2 {embedded
    ? 'divide-y divide-grid-line md:divide-y-0 md:divide-x'
    : 'lg:gap-4'}"
>
  <!-- Per-Leg Nutrition, Solid Substitution, Hydration & Sodium Card -->
  <section class="bg-sheet p-4 {embedded ? '' : 'border-b border-outline-variant lg:rounded-lg lg:border'}">
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-grid-line pb-2.5">
      <div class="flex items-center gap-2">
        <span class="material-symbols-outlined text-[18px] text-trail-emerald" aria-hidden="true">
          water_drop
        </span>
        <h2 class="font-display text-lg font-bold uppercase tracking-wide text-ink">
          {localeStore.t('Fueling, Fluids & Sodium', 'Nutrisi, Cairan & Natrium')}
        </h2>
      </div>
      <span class="font-mono text-[11px] font-semibold tabular-nums text-trail-emerald">
        {summary.totalGels} {localeStore.t('gels', 'gel')}{summary.totalSolidServings > 0
          ? ` + ${summary.totalSolidServings} ${localeStore.t('solid', 'padat')}`
          : ''} · {(summary.totalFluidsMl / 1000).toFixed(1)} L · {summary.totalSaltCaps} {localeStore.t('salt', 'garam')}
      </span>
    </div>

    <!-- Climate Presets (COOL / WARM / HOT) + Open-Meteo Auto-Hint -->
    <div class="mt-3">
      <div class="flex flex-wrap items-center justify-between gap-1.5">
        <span class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          {localeStore.t('Climate Preset (Fluids & Sodium)', 'Preset Iklim (Cairan & Natrium)')}
        </span>
        {#if weatherClimateHint}
          <button
            type="button"
            onclick={() => applyClimatePreset(weatherClimateHint.preset)}
            class="inline-flex items-center gap-1 rounded-sm border border-trail-emerald/40 bg-status-safe-bg px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tabular-nums text-trail-emerald hover:bg-trail-emerald hover:text-white transition-colors duration-100"
            title={localeStore.t(`Based on fetched Open-Meteo alpine forecast (avg ${weatherClimateHint.avgTempC}°C)`, `Berdasarkan prakiraan cuaca Open-Meteo (rata-rata ${weatherClimateHint.avgTempC}°C)`)}
          >
            <span class="material-symbols-outlined text-[11px]" aria-hidden="true">thermostat</span>
            <span>{localeStore.t('Forecast', 'Prakiraan')} {weatherClimateHint.avgTempC}°C → {weatherClimateHint.preset.toUpperCase()}</span>
          </button>
        {/if}
      </div>

      <div
        class="mt-1.5 grid grid-cols-3 gap-1 rounded-md border border-outline-variant bg-sheet-alt p-1"
        role="radiogroup"
        aria-label={localeStore.t('Climate fueling preset', 'Preset nutrisi iklim')}
      >
        {#each FUELING_CLIMATE_PRESETS as preset (preset.id)}
          {@const isSelected = activeClimatePreset === preset.id}
          {@const isSuggested = weatherClimateHint?.preset === preset.id}
          <button
            type="button"
            role="radio"
            aria-checked={isSelected}
            title={`${preset.note} (${preset.fluidsMlPerHr} ml/h · ${preset.sodiumMgPerHr} mg Na/h)`}
            onclick={() => applyClimatePreset(preset.id)}
            class="rounded px-2 py-1 text-center transition-colors duration-100 {isSelected
              ? 'bg-trail-emerald text-white'
              : 'text-ink-muted hover:bg-sheet hover:text-ink'}"
          >
            <div class="font-mono text-[10px] font-semibold uppercase tracking-wider">
              {preset.id === 'cool'
                ? localeStore.t('COOL', 'SEJUK')
                : preset.id === 'warm'
                  ? localeStore.t('WARM', 'HANGAT')
                  : localeStore.t('HOT', 'PANAS')}{isSuggested && !isSelected ? ' ★' : ''}
            </div>
            <div class="font-mono text-[9px] opacity-80">{preset.tempLabel}</div>
          </button>
        {/each}
      </div>
    </div>

    <!-- 3 Target Inputs: Carbs, Fluids, Sodium -->
    <div class="mt-2.5 grid grid-cols-3 gap-2">
      <label class="rounded-md border border-grid-line bg-sheet-alt p-2">
        <span class="block font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          {localeStore.t('Carbs (g/h)', 'Karbo (g/j)')}
        </span>
        <input
          type="number"
          min="0"
          max="140"
          step="5"
          value={nutritionTargets.carbsPerHr}
          oninput={(e) =>
            onUpdateTargets({
              ...nutritionTargets,
              carbsPerHr: Math.max(0, Number((e.currentTarget as HTMLInputElement).value) || 0),
            })}
          class="mt-1 w-full rounded-md border border-outline-variant bg-sheet px-2 py-1 text-right font-mono text-xs font-semibold tabular-nums text-ink focus:border-trail-emerald focus:outline-none"
        />
      </label>

      <label class="rounded-md border border-grid-line bg-sheet-alt p-2">
        <span class="block font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          {localeStore.t('Fluids (ml/h)', 'Cairan (ml/j)')}
        </span>
        <input
          type="number"
          min="0"
          max="1500"
          step="50"
          value={nutritionTargets.fluidsMlPerHr}
          oninput={(e) =>
            onUpdateTargets({
              ...nutritionTargets,
              fluidsMlPerHr: Math.max(0, Number((e.currentTarget as HTMLInputElement).value) || 0),
            })}
          class="mt-1 w-full rounded-md border border-outline-variant bg-sheet px-2 py-1 text-right font-mono text-xs font-semibold tabular-nums text-ink focus:border-trail-emerald focus:outline-none"
        />
      </label>

      <label class="rounded-md border border-grid-line bg-sheet-alt p-2">
        <span class="block font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          {localeStore.t('Sodium (mg/h)', 'Natrium (mg/j)')}
        </span>
        <input
          type="number"
          min="0"
          max="1500"
          step="50"
          value={currentSodium}
          oninput={(e) =>
            onUpdateTargets({
              ...nutritionTargets,
              sodiumMgPerHr: Math.max(0, Number((e.currentTarget as HTMLInputElement).value) || 0),
            })}
          class="mt-1 w-full rounded-md border border-outline-variant bg-sheet px-2 py-1 text-right font-mono text-xs font-semibold tabular-nums text-ink focus:border-trail-emerald focus:outline-none"
        />
      </label>
    </div>

    <!-- Solid Food Substitution -->
    <div class="mt-2.5 space-y-2">
      <div>
        <span class="block font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          {localeStore.t('Carb Mix (Aid-Station Solid Substitution)', 'Kombinasi Karbo (Substitusi Makanan Padat WS)')}
        </span>

        <div
          class="mt-1.5 grid grid-cols-3 gap-1 rounded-md border border-outline-variant bg-sheet-alt p-1"
          role="radiogroup"
          aria-label={localeStore.t('Gel vs solid food substitution mix', 'Kombinasi gel dan makanan padat')}
        >
          {#each CARB_MIX_OPTIONS as opt (opt.value)}
            <button
              type="button"
              role="radio"
              aria-checked={Math.abs(currentSolidShare - opt.value) < 0.05}
              title={opt.title}
              onclick={() => onUpdateTargets({ ...nutritionTargets, solidFoodShare: opt.value })}
              class="rounded px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider transition-colors duration-100 {Math.abs(currentSolidShare - opt.value) < 0.05
                ? 'bg-trail-emerald text-white'
                : 'text-ink-muted hover:bg-sheet hover:text-ink'}"
            >
              {opt.value === 0
                ? localeStore.t('100% GELS', '100% GEL')
                : opt.value === 0.3
                  ? localeStore.t('70/30 SOLID', '70/30 PADAT')
                  : localeStore.t('50/50 SOLID', '50/50 PADAT')}
            </button>
          {/each}
        </div>
      </div>

      <!-- Concise Practical Intake Cadence Guide -->
      <div class="rounded-md border border-outline-variant bg-sheet-alt p-2.5">
        <div class="flex items-center gap-1.5 font-sans text-[10px] font-semibold uppercase tracking-wider text-ink">
          <span class="material-symbols-outlined text-[14px] text-trail-emerald" aria-hidden="true">
            schedule
          </span>
          <span>{localeStore.t('Intake Cadence Guide', 'Panduan Jadwal Asupan')}</span>
        </div>

        <div class="mt-1.5 grid grid-cols-3 gap-1.5 font-mono text-[10px] tabular-nums">
          <div class="rounded-md border border-grid-line bg-sheet px-2 py-1.5">
            <div class="text-[9px] uppercase text-ink-muted">{localeStore.t('Gels / Carbs', 'Gel / Karbo')}</div>
            <div class="mt-0.5 font-semibold text-ink">
              {summary.cadence.carbsEveryMin ? `~25g / ${summary.cadence.carbsEveryMin}m` : '—'}
            </div>
          </div>
          <div class="rounded-md border border-grid-line bg-sheet px-2 py-1.5">
            <div class="text-[9px] uppercase text-ink-muted">{localeStore.t('Water Sip', 'Minum Air')}</div>
            <div class="mt-0.5 font-semibold text-ink">
              {summary.cadence.sipMlPer15Min > 0 ? `${summary.cadence.sipMlPer15Min}ml / 15m` : '—'}
            </div>
          </div>
          <div class="rounded-md border border-grid-line bg-sheet px-2 py-1.5">
            <div class="text-[9px] uppercase text-ink-muted">SaltStick</div>
            <div class="mt-0.5 font-semibold text-ink">
              {summary.cadence.saltEveryMin ? `1 cap / ${summary.cadence.saltEveryMin}m` : '—'}
            </div>
          </div>
        </div>

        <p class="mt-1.5 font-sans text-[11px] leading-snug text-ink-muted">
          {summary.cadence.startWindowNote} {summary.cadence.solidNote}
        </p>
      </div>
    </div>

    <!-- Per-Leg Carry vs. Hour-by-Hour Timeline Switcher -->
    {#if summary.legs.length > 0 || hourlySchedule.length > 0}
      <div class="mt-3 flex items-center justify-between gap-2 border-b border-grid-line pb-2">
        <span class="font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          {scheduleView === 'legs'
            ? localeStore.t('Carry Leaving Each Aid Station', 'Bawaan Keluar Tiap Water Station')
            : `${localeStore.t('Hourly Intake Schedule', 'Jadwal Asupan Per Jam')} (${hourlySchedule.length}${localeStore.t('h', 'j')})`}
        </span>
        <div
          class="inline-flex rounded-md border border-outline-variant bg-sheet-alt p-0.5"
          role="tablist"
          aria-label={localeStore.t('Fueling breakdown view', 'Tampilan rincian nutrisi')}
        >
          <button
            type="button"
            role="tab"
            aria-selected={scheduleView === 'legs'}
            onclick={() => (scheduleView = 'legs')}
            class="rounded px-2 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider transition-colors duration-100 {scheduleView === 'legs'
              ? 'bg-trail-emerald text-white'
              : 'text-ink-muted hover:text-ink'}"
          >
            {localeStore.t('Per Leg', 'Per Etape')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={scheduleView === 'hourly'}
            onclick={() => (scheduleView = 'hourly')}
            class="rounded px-2 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider transition-colors duration-100 {scheduleView === 'hourly'
              ? 'bg-trail-emerald text-white'
              : 'text-ink-muted hover:text-ink'}"
          >
            {localeStore.t('Hourly', 'Per Jam')}
          </button>
        </div>
      </div>

      {#if scheduleView === 'legs'}
        <div class="mt-1.5 max-h-[210px] overflow-y-auto pr-2 divide-y divide-grid-line">
          {#each summary.legs as leg (leg.legIndex)}
            <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 py-1.5 text-xs">
              <span class="truncate font-sans text-ink">
                {localeStore.t('Leg', 'Etape')} {leg.legIndex + 1} → {leg.toName.replace(/\s*\(KM\s*[\d.]+\)/i, '')}
              </span>
              <span class="shrink-0 font-mono text-[11px] tabular-nums text-ink">
                {leg.gelsCount}g{leg.solidServings > 0 ? `+${leg.solidServings}s` : ''} · {leg.flasksCount}×500ml · {leg.saltCapsCount} Na
              </span>
            </div>
          {/each}
        </div>
      {:else}
        <div class="mt-1.5 max-h-[210px] overflow-y-auto pr-2 divide-y divide-grid-line">
          {#each hourlySchedule as slot (slot.hourIndex)}
            <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 py-1.5 text-xs">
              <span class="font-mono text-[11px] tabular-nums text-ink">
                <strong>{localeStore.t('Hr', 'Jam')} {slot.hourIndex}</strong>{#if slot.clockLabel}{' '}<span class="text-ink-muted">({slot.clockLabel})</span>{/if}
              </span>
              <span class="shrink-0 font-mono text-[11px] tabular-nums text-ink">
                {slot.gelsCount}g{slot.solidServings > 0 ? `+${slot.solidServings}s` : ''} ({slot.carbsGrams}g) · {slot.fluidsMl}ml · {slot.saltCapsCount} Na
              </span>
            </div>
          {/each}
        </div>
      {/if}

      <div class="mt-1 font-mono text-[9px] uppercase tracking-wider text-ink-muted">
        {localeStore.t(
          'Legend: g = 25g gel · s = 25g WS solid serving · Na = SaltStick cap (~215mg)',
          'Keterangan: g = 25g gel · s = 25g porsi padat WS · Na = kapsul SaltStick (~215mg)',
        )}
      </div>
    {/if}
  </section>

  <!-- Drop-Bag & Mandatory Gear Notes Card -->
  <section
    class="bg-sheet p-4 {embedded ? '' : 'border-b border-outline-variant md:border-l lg:rounded-lg lg:border'}"
  >
    <div class="flex items-center justify-between gap-2 border-b border-grid-line pb-2.5">
      <div class="flex items-center gap-2">
        <span class="material-symbols-outlined text-[18px] text-summit-orange" aria-hidden="true">
          backpack
        </span>
        <h2 class="font-display text-lg font-bold uppercase tracking-wide text-ink">
          {localeStore.t('Drop-Bag & Gear Checklist', 'Daftar Drop-Bag & Perlengkapan')}
        </h2>
      </div>
      <span class="font-mono text-xs tabular-nums text-ink-muted">
        {gearNotes.length} {localeStore.t('notes', 'catatan')}
      </span>
    </div>

    {#if gearNotes.length > 0}
      <ul class="mt-3 max-h-[320px] space-y-2 overflow-y-auto">
        {#each gearNotes as wp (wp.id)}
          <li
            class="flex items-start justify-between gap-2 rounded-md border border-outline-variant bg-sheet-alt p-2.5"
          >
            <div>
              <div class="flex items-center gap-1.5">
                <span class="rounded-sm border border-outline-variant bg-sheet px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-ink">
                  KM {formatMetric(wp.km, 1)}
                </span>
                <span class="font-sans text-xs font-semibold text-ink">
                  {wp.name.replace(/\s*\(KM\s*[\d.]+\)/i, '')}
                </span>
              </div>
              <p class="mt-1 font-sans text-xs text-ink-muted">{wp.note}</p>
            </div>
            <button
              type="button"
              onclick={() => onEditWaypoint(wp.id)}
              aria-label={`Edit note for ${wp.name}`}
              class="shrink-0 rounded-md p-1 text-ink-muted hover:text-ink"
            >
              <span class="material-symbols-outlined text-[16px]">edit</span>
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <div
        class="mt-3 rounded-md border border-dashed border-outline-variant p-4 font-sans text-xs text-ink-muted"
      >
        {localeStore.t(
          'No drop-bag or gear notes yet. Edit any checkpoint in the roadbook to add reminders (e.g. pick up poles, headlamp & dry socks). They also print on the back of your 2-Sided Race Card.',
          'Belum ada catatan drop-bag atau perlengkapan. Edit checkpoint mana pun di jadwal untuk menambah pengingat (mis. ambil pole, headlamp & kaus kaki kering). Catatan ini juga tercetak di belakang Kartu Saku 2-Sisi.',
        )}
      </div>
    {/if}
  </section>
</div>
