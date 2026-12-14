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
  }

  let { points, legs, startTimeISO }: Props = $props();

  let loading = $state(false);
  let weather = $state<RouteWeatherResult | null>(null);
  let previewToday = $state(false);

  async function loadWeather(usePreviewToday: boolean) {
    if (points.length < 2) return;
    loading = true;
    previewToday = usePreviewToday;
    weather = await fetchRouteWeather({
      points,
      legs,
      startTimeISO,
      previewToday: usePreviewToday,
    });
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
    }
  });
</script>

<section
  class="rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-4"
>
  <div class="flex flex-wrap items-center justify-between gap-2">
    <div class="flex items-center gap-2">
      <span class="material-symbols-outlined text-[20px] text-primary" aria-hidden="true">
        partly_cloudy_day
      </span>
      <div>
        <h2 class="text-title-md text-on-surface">Dynamic Route Weather (Open-Meteo)</h2>
        <p class="text-body-sm text-on-surface-variant">
          Hourly alpine temperature (lapse-rate adjusted), rain probability &amp; wind matched to leg ETAs
        </p>
      </div>
    </div>

    <div class="flex items-center gap-2">
      <button
        type="button"
        disabled={loading || points.length < 2}
        onclick={() => loadWeather(false)}
        class="inline-flex items-center gap-1 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container px-2.5 py-1.5 text-label-md text-on-surface hover:border-primary hover:text-primary disabled:opacity-50 transition-colors duration-state-change"
      >
        <span class="material-symbols-outlined text-[16px]" aria-hidden="true">refresh</span>
        <span>{loading ? 'Fetching…' : 'Check Forecast'}</span>
      </button>
    </div>
  </div>

  {#if weather?.status === 'out_of_window'}
    <div
      class="mt-3 flex flex-wrap items-center justify-between gap-3 rounded border border-outline-variant bg-surface-container-low dark:bg-surface-container px-3.5 py-2.5 text-body-sm text-on-surface-variant"
    >
      <span>{weather.message}</span>
      <button
        type="button"
        onclick={() => loadWeather(true)}
        class="rounded border border-primary px-2.5 py-1 text-label-sm text-primary hover:bg-secondary-container/40"
      >
        Preview Today’s Mountain Weather
      </button>
    </div>
  {:else if weather?.status === 'error'}
    <div
      class="mt-3 rounded border border-status-danger bg-status-danger-bg px-3 py-2 text-body-sm text-status-danger"
    >
      {weather.message}
    </div>
  {:else if weather?.status === 'ok' && weather.slots.length > 0}
    {#if weather.isPreviewDate}
      <div class="mt-2.5 text-body-sm text-status-caution">
        Showing today’s live mountain weather ({weather.forecastDate}) at this trailhead as a preview (race date is >7 days away).
      </div>
    {/if}

    <div class="mt-3 grid grid-cols-2 gap-gutter-sm sm:grid-cols-4">
      {#each weather.slots as slot (slot.label + slot.km)}
        <div
          class="rounded border border-outline-variant bg-surface-container-low/60 dark:bg-surface-container p-3"
        >
          <div class="flex items-center justify-between gap-1">
            <span class="truncate text-label-sm uppercase text-on-surface-variant">{slot.label}</span>
            <span class="material-symbols-outlined text-[18px] text-primary" aria-hidden="true">
              {slot.icon}
            </span>
          </div>
          <div class="mt-1 flex items-baseline justify-between">
            <span class="telemetry text-metric-md text-telemetry-ink">
              {formatMetric(slot.temperatureC, 1, '°C')}
            </span>
            <span class="telemetry text-body-sm text-on-surface-variant">
              {slot.arrivalClock}
            </span>
          </div>
          <div class="mt-1 text-body-sm text-on-surface-variant">
            {slot.condition} · {formatElevation(slot.elevationM)}
          </div>
          <div class="mt-0.5 telemetry text-[11px] text-on-surface-variant">
            Rain {formatMetric(slot.precipitationProbPct, 0, '%')} · Wind {formatMetric(slot.windKmh, 0, ' km/h')}
          </div>
        </div>
      {/each}
    </div>
  {:else}
    <div class="mt-3 text-body-sm text-on-surface-variant">
      Click <strong>Check Forecast</strong> to fetch free client-side Open-Meteo weather for this GPX route’s coordinates.
    </div>
  {/if}
</section>
