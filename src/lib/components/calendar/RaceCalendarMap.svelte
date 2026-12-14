<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import * as maplibregl from 'maplibre-gl';
  import 'maplibre-gl/dist/maplibre-gl.css';
  import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
  import type { Race, RaceCategory, ReadinessLevel } from '../../types/domain.ts';
  import type { EnrichedRaceCategoryRow } from '../../engine/index.ts';
  import {
    formatCountdown,
    formatCurrency,
    formatElevation,
    formatMetric,
  } from '../../engine/index.ts';
  import {
    readinessDotClasses,
    readinessLabel,
    readinessPillClasses,
    statusLabel,
    statusPillClasses,
  } from './calendarBadges.ts';

  if (typeof window !== 'undefined') {
    maplibregl.setWorkerUrl(new URL(maplibreWorkerUrl, window.location.href).href);
  }

  interface Props {
    rows: EnrichedRaceCategoryRow[];
    onInspectRace: (race: Race, category: RaceCategory) => void;
    onPlanRace: (race: Race, category: RaceCategory) => void;
  }

  let { rows, onInspectRace, onPlanRace }: Props = $props();

  let containerEl: HTMLDivElement | null = null;
  let map: maplibregl.Map | null = null;
  let mapReady = $state(false);
  let selectedRaceId = $state<string | null>(null);
  let activeMarkers: maplibregl.Marker[] = [];

  // Deduplicate rows by race for pins
  const uniqueRaces = $derived.by(() => {
    const byId = new Map<string, { race: Race; rows: EnrichedRaceCategoryRow[] }>();
    for (const row of rows) {
      let entry = byId.get(row.race.id);
      if (!entry) {
        entry = { race: row.race, rows: [] };
        byId.set(row.race.id, entry);
      }
      entry.rows.push(row);
    }
    return [...byId.values()];
  });

  const selectedEntry = $derived.by(() => {
    if (!selectedRaceId) return uniqueRaces[0] ?? null;
    return uniqueRaces.find((e) => e.race.id === selectedRaceId) ?? uniqueRaces[0] ?? null;
  });

  function pinColorForRows(cardRows: EnrichedRaceCategoryRow[]): string {
    const levels: ReadinessLevel[] = cardRows.map((r) => r.readiness);
    if (levels.includes('ready')) return '#15803D';
    if (levels.includes('stretch')) return '#D97706';
    if (levels.includes('risk')) return '#BF0715';
    const status = cardRows[0]?.race.status;
    if (status === 'open') return '#15803D';
    if (status === 'rescheduled' || status === 'unclear') return '#D97706';
    if (status === 'canceled') return '#BF0715';
    return '#131B2E';
  }

  function clearMarkers() {
    for (const marker of activeMarkers) {
      marker.remove();
    }
    activeMarkers = [];
  }

  function renderMarkers() {
    if (!map || !mapReady) return;
    clearMarkers();

    for (const entry of uniqueRaces) {
      const isSelected = selectedEntry?.race.id === entry.race.id;
      const color = pinColorForRows(entry.rows);

      const el = document.createElement('button');
      el.type = 'button';
      el.setAttribute('aria-label', `${entry.race.name} (${entry.race.location})`);
      el.title = `${entry.race.name} · ${entry.race.startDate}`;
      el.style.width = isSelected ? '20px' : '15px';
      el.style.height = isSelected ? '20px' : '15px';
      el.style.borderRadius = '9999px';
      el.style.backgroundColor = color;
      el.style.border = isSelected ? '3px solid #FFFFFF' : '2px solid #FFFFFF';
      el.style.outline = isSelected ? `2px solid ${color}` : '1px solid rgba(15, 23, 42, 0.45)';
      el.style.cursor = 'pointer';
      el.style.padding = '0';

      el.addEventListener('click', (e) => {
        e.stopPropagation();
        selectedRaceId = entry.race.id;
      });

      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([entry.race.coords[1], entry.race.coords[0]])
        .addTo(map);

      activeMarkers.push(marker);
    }
  }

  function zoomToRegion(scope: 'indonesia' | 'asia') {
    if (!map || !mapReady) return;
    if (scope === 'indonesia') {
      map.fitBounds(
        [
          [98.0, -10.5],
          [121.0, 2.5],
        ],
        { padding: 48, duration: 450 },
      );
    } else {
      map.fitBounds(
        [
          [96.0, -10.5],
          [141.0, 37.0],
        ],
        { padding: 48, duration: 450 },
      );
    }
  }

  onMount(() => {
    if (!containerEl) return;
    const instance = new maplibregl.Map({
      container: containerEl,
      style: {
        version: 8,
        sources: {
          basemap: {
            type: 'raster',
            tiles: [
              'https://a.tile.opentopomap.org/{z}/{x}/{y}.png',
              'https://b.tile.opentopomap.org/{z}/{x}/{y}.png',
              'https://c.tile.opentopomap.org/{z}/{x}/{y}.png',
            ],
            tileSize: 256,
            maxzoom: 17,
            attribution:
              '&copy; OpenStreetMap contributors, &copy; OpenTopoMap (CC-BY-SA)',
          },
        },
        layers: [
          {
            id: 'basemap-layer',
            type: 'raster',
            source: 'basemap',
          },
        ],
      },
      center: [112.0, -6.5],
      zoom: 5,
      attributionControl: { compact: true },
    });

    instance.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');

    instance.on('load', () => {
      map = instance;
      mapReady = true;
      renderMarkers();
      zoomToRegion('indonesia');
    });

    map = instance;
  });

  onDestroy(() => {
    clearMarkers();
    map?.remove();
    map = null;
    mapReady = false;
  });

  $effect(() => {
    void uniqueRaces;
    void selectedEntry;
    if (!map || !mapReady) return;
    renderMarkers();
  });
</script>

<div class="grid grid-cols-1 gap-gutter-lg lg:grid-cols-12">
  <section
    class="relative overflow-hidden rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low lg:col-span-8"
  >
    <div
      bind:this={containerEl}
      class="h-[460px] w-full lg:h-[540px]"
      aria-label="Interactive Indonesia and Asia trail race map"
    ></div>

    <!-- Top-Left Region Focus Controls -->
    <div
      class="absolute left-3 top-3 z-10 flex items-center gap-1 rounded border border-outline-variant bg-surface-container p-1"
    >
      <button
        type="button"
        onclick={() => zoomToRegion('indonesia')}
        class="rounded-sm bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1 text-label-md text-on-surface hover:text-primary transition-colors duration-state-change"
      >
        Indonesia
      </button>
      <button
        type="button"
        onclick={() => zoomToRegion('asia')}
        class="rounded-sm bg-surface-container-lowest dark:bg-surface-container-high px-2.5 py-1 text-label-md text-on-surface hover:text-primary transition-colors duration-state-change"
      >
        All Asia
      </button>
    </div>

    <!-- Bottom-Left Pin Count & Legend -->
    <div
      class="pointer-events-none absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-3 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low px-3 py-1.5 text-body-sm text-on-surface-variant"
    >
      <span class="telemetry font-semibold text-on-surface">
        {uniqueRaces.length} races mapped
      </span>
      <span class="inline-flex items-center gap-1">
        <span class="h-2 w-2 rounded-full bg-status-safe"></span>
        Open / Ready
      </span>
      <span class="inline-flex items-center gap-1">
        <span class="h-2 w-2 rounded-full bg-brand-amber"></span>
        Stretch / Resched
      </span>
      <span class="inline-flex items-center gap-1">
        <span class="h-2 w-2 rounded-full bg-status-danger"></span>
        High Risk / Canc
      </span>
    </div>
  </section>

  <!-- Right Selected Race Preview & Quick List -->
  <aside
    class="flex flex-col rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low lg:col-span-4"
  >
    {#if selectedEntry}
      {@const primaryRow = selectedEntry.rows[0]!}
      <div class="border-b border-outline-variant p-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-1.5">
            <span
              class="rounded-sm bg-secondary-container px-2 py-0.5 telemetry text-metric-sm text-secondary-on-container"
            >
              {formatCountdown(primaryRow.countdownDays, selectedEntry.race.status)}
            </span>
            <span
              class="rounded-sm px-2 py-0.5 text-label-sm uppercase {statusPillClasses(selectedEntry.race.status)}"
            >
              {statusLabel(selectedEntry.race.status)}
            </span>
          </div>
          <span class="telemetry text-body-sm text-on-surface-variant">
            {selectedEntry.race.startDate}
          </span>
        </div>

        <h3 class="mt-2 text-headline-md text-on-surface">{selectedEntry.race.name}</h3>
        <p class="text-body-sm text-on-surface-variant">
          {selectedEntry.race.location} · {selectedEntry.race.province}
        </p>

        <div class="mt-3 space-y-2">
          {#each selectedEntry.rows as row (row.category.id)}
            <div
              class="rounded border border-outline-variant bg-surface-container-low/60 dark:bg-surface-container p-2.5"
            >
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-1.5">
                  <span class="telemetry text-metric-sm font-bold text-telemetry-ink">
                    {row.category.label}
                  </span>
                  <span class="telemetry text-body-sm text-on-surface-variant">
                    {formatMetric(row.category.distanceKm, 1, ' km')} · {formatElevation(row.category.elevationGainM, { signed: true })}
                  </span>
                </div>
                {#if row.readiness !== 'unknown'}
                  <span
                    class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-label-sm {readinessPillClasses(row.readiness)}"
                  >
                    <span class="h-1.5 w-1.5 rounded-full {readinessDotClasses(row.readiness)}"></span>
                    {readinessLabel(row.readiness)}
                  </span>
                {/if}
              </div>

              <div class="mt-2 flex items-center justify-between gap-2">
                <span class="telemetry text-body-sm text-on-surface-variant">
                  Eff {formatMetric(row.metrics.effortKm, 1)} · {formatCurrency(row.category.fee, row.race.currency, true)}
                </span>
                <div class="flex items-center gap-1.5">
                  <button
                    type="button"
                    onclick={() => onInspectRace(row.race, row.category)}
                    class="rounded border border-outline-variant px-2 py-1 text-label-sm text-on-surface hover:bg-surface-container"
                  >
                    COT
                  </button>
                  <button
                    type="button"
                    onclick={() => onPlanRace(row.race, row.category)}
                    class="rounded bg-primary px-2.5 py-1 text-label-sm text-primary-on hover:bg-primary-hover"
                  >
                    Plan
                  </button>
                </div>
              </div>
            </div>
          {/each}
        </div>
      </div>

      <!-- Compact Scrollable Race Index -->
      <div class="max-h-[240px] flex-1 overflow-y-auto divide-y divide-outline-variant/60">
        {#each uniqueRaces as item (item.race.id)}
          <button
            type="button"
            onclick={() => {
              selectedRaceId = item.race.id;
              map?.easeTo({
                center: [item.race.coords[1], item.race.coords[0]],
                zoom: Math.max(map.getZoom(), 7),
                duration: 450,
              });
            }}
            class="flex w-full items-center justify-between px-4 py-2.5 text-left transition-colors duration-state-change {selectedEntry.race.id === item.race.id
              ? 'bg-secondary-container/40 text-primary'
              : 'hover:bg-surface-container-low/60 dark:hover:bg-surface-container'}"
          >
            <div class="min-w-0">
              <div class="truncate text-body-md font-medium text-on-surface">{item.race.name}</div>
              <div class="truncate text-body-sm text-on-surface-variant">
                {item.race.province} · {item.race.startDate}
              </div>
            </div>
            <span class="ml-2 shrink-0 telemetry text-metric-sm text-on-surface-variant">
              {item.rows.map((r) => r.category.label).join(' / ')}
            </span>
          </button>
        {/each}
      </div>
    {:else}
      <div class="p-6 text-center text-body-md text-on-surface-variant">
        No races to display on the map with current filters.
      </div>
    {/if}
  </aside>
</div>
