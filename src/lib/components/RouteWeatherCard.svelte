<script lang="ts">
  import type { ResampledPoint, SolvedLeg } from '../types/domain.ts';
  import {
    fetchRouteWeather,
    formatElevation,
    formatMetric,
    type RouteWeatherResult,
  } from '../engine/index.ts';

  interface Props {
    points: ResampledPoint[];
    legs: SolvedLeg[];
    startTimeISO: string;
    embedded?: boolean;
    onWeatherChange?: (weather: RouteWeatherResult | null) => void;
  }

  let { points, legs, startTimeISO, embedded = false, onWeatherChange }: Props = $props();

  let loading = $state(false);
  let weather = $state<RouteWeatherResult | null>(null);
  let previewToday = $state(false);

  async function loadWeather(usePreviewToday: boolean) {
    if (points.length < 2) return;
    loading = true;
    previewToday = usePreviewToday;
    const next = await fetchRouteWeather({
      points,
      legs,
      startTimeISO,
      previewToday: usePreviewToday,
    });
    weather = next;
    onWeatherChange?.(next.status === 'ok' ? next : null);
    loading = false;
  }

  // Reset weather summary cleanly when switching tracks
  let lastSig = '';
  $effect(() => {
    const sig =
      points.length > 0
        ? `${points[0]!.lat.toFixed(3)}:${points[0]!.lon.toFixed(3)}:${startTimeISO.slice(0, 10)}`
        : '';
    if (sig !== lastSig) {
      lastSig = sig;
      weather = null;
      previewToday = false;
      onWeatherChange?.(null);
    }
  });
</script>

<section class="bg-sheet p-4 {embedded ? '' : 'border-b border-ink lg:rounded-[2px] lg:border'}">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <div class="flex items-center gap-2">
      <span class="material-symbols-outlined text-[18px] text-trail-emerald" aria-hidden="true">
        partly_cloudy_day
      </span>
      <div>
        <h2 class="font-display text-lg font-bold uppercase tracking-wide text-ink">
          Dynamic Route Weather (Open-Meteo)
        </h2>
        <p class="font-sans text-xs text-ink-muted">
          Hourly alpine temperature (lapse-rate adjusted), rain probability &amp; wind matched to leg ETAs
        </p>
      </div>
    </div>

    <div class="flex items-center gap-2">
      <button
        type="button"
        disabled={loading || points.length < 2}
        onclick={() => loadWeather(false)}
        class="inline-flex items-center gap-1 rounded-[2px] border border-ink bg-sheet px-2.5 py-1.5 font-sans text-xs font-semibold uppercase tracking-wider text-ink hover:bg-ink hover:text-white dark:hover:bg-white dark:hover:text-slate-950 disabled:opacity-50 transition-colors duration-100"
      >
        <span class="material-symbols-outlined text-[15px]" aria-hidden="true">refresh</span>
        <span>{loading ? 'Fetching…' : 'Check Forecast'}</span>
      </button>
    </div>
  </div>

  {#if weather?.status === 'out_of_window'}
    <div
      class="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-[2px] border border-grid-line bg-sheet-alt px-3.5 py-2.5 font-sans text-xs text-ink-muted"
    >
      <span>{weather.message}</span>
      <button
        type="button"
        onclick={() => loadWeather(true)}
        class="rounded-[2px] border border-ink px-2.5 py-1 font-sans text-xs font-semibold uppercase tracking-wider text-ink hover:bg-ink hover:text-white dark:hover:bg-white dark:hover:text-slate-950"
      >
        Preview Today’s Weather
      </button>
    </div>
  {:else if weather?.status === 'error'}
    <div
      class="mt-3 rounded-[2px] border border-status-danger bg-status-danger-bg px-3 py-2 font-sans text-xs text-status-danger"
    >
      {weather.message}
    </div>
  {:else if weather?.status === 'ok' && weather.slots.length > 0}
    {#if weather.isPreviewDate}
      <div class="mt-2.5 font-sans text-xs text-summit-orange">
        Showing today’s live mountain weather ({weather.forecastDate}) at this trailhead as a preview (race date is &gt;7 days away).
      </div>
    {/if}

    <div class="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {#each weather.slots as slot (slot.label + slot.km)}
        <div
          class="rounded-[2px] border border-ink/30 bg-sheet-alt p-3"
        >
          <div class="flex items-center justify-between gap-1">
            <span class="truncate font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">{slot.label}</span>
            <span class="material-symbols-outlined text-[16px] text-trail-emerald" aria-hidden="true">
              {slot.icon}
            </span>
          </div>
          <div class="mt-1 flex items-baseline justify-between">
            <span class="font-mono text-base font-semibold tabular-nums text-ink">
              {formatMetric(slot.temperatureC, 1, '°C')}
            </span>
            <span class="font-mono text-xs tabular-nums text-ink-muted">
              {slot.arrivalClock}
            </span>
          </div>
          <div class="mt-1 font-sans text-xs text-ink-muted">
            {slot.condition} · <span class="font-mono tabular-nums">{formatElevation(slot.elevationM)}</span>
          </div>
          <div class="mt-0.5 font-mono text-[11px] tabular-nums text-ink-muted">
            Rain {formatMetric(slot.precipitationProbPct, 0, '%')} · Wind {formatMetric(slot.windKmh, 0, ' km/h')}
          </div>
        </div>
      {/each}
    </div>
  {:else}
    <div class="mt-3 font-sans text-xs text-ink-muted">
      Click <strong>Check Forecast</strong> to fetch free client-side Open-Meteo weather for this GPX route’s coordinates.
    </div>
  {/if}
</section>
