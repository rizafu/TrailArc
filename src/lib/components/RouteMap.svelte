<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import * as maplibregl from 'maplibre-gl';
  import 'maplibre-gl/dist/maplibre-gl.css';
  import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
  import type {
    CotStatus,
    PaceStrategyResult,
    PlanWaypoint,
    ResampledPoint,
  } from '../types/domain.ts';
  import {
    buildGradeGeoJson,
    computeBounds,
    findNearestKmOnTrack,
    formatElevation,
    formatGrade,
    formatMetric,
    formatPace,
    interpolatePointAtKm,
  } from '../engine/index.ts';

  if (typeof window !== 'undefined') {
    maplibregl.setWorkerUrl(new URL(maplibreWorkerUrl, window.location.href).href);
  }

  type MapBasemapStyle = 'topo' | 'satellite';

  export interface SelectedMapCheckpoint {
    index: number;
    km: number;
    name: string;
    etaClock: string;
    waypointId: string | null;
    isFinish: boolean;
  }

  interface Props {
    points: ResampledPoint[];
    waypoints: PlanWaypoint[];
    paceResult: PaceStrategyResult | null;
    isDark: boolean;
    hoveredKm: number | null;
    selectedCheckpoint?: SelectedMapCheckpoint | null;
    isVisible?: boolean;
    onHoverKm: (km: number | null) => void;
    onClearSelectedCheckpoint?: () => void;
    onAddWaypointAtKm: (km: number) => void;
    onEditWaypoint: (waypointId: string) => void;
  }

  let {
    points,
    waypoints,
    paceResult,
    isDark,
    hoveredKm,
    selectedCheckpoint = null,
    isVisible = true,
    onHoverKm,
    onClearSelectedCheckpoint,
    onAddWaypointAtKm,
    onEditWaypoint,
  }: Props = $props();

  let containerEl: HTMLDivElement | null = null;
  let map: maplibregl.Map | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let checkpointMarkers: Array<{
    id: string;
    km: number;
    wrapper: HTMLDivElement;
    dot: HTMLButtonElement;
    active: boolean;
    marker: maplibregl.Marker;
  }> = [];
  let mapReady = $state(false);
  let viewMode = $state<'2d' | '3d'>('2d');
  let basemapStyle = $state<MapBasemapStyle>('topo');
  let lastCourseSignature = '';

  const BASEMAP_OPTIONS: Array<{ id: MapBasemapStyle; label: string; title: string }> = [
    { id: 'topo', label: 'TOPO', title: 'OpenTopoMap contours & relief (free, no API key)' },
    { id: 'satellite', label: 'SAT', title: 'Esri World Imagery satellite (free, no API key)' },
  ];

  const activeFocusKm = $derived(hoveredKm ?? selectedCheckpoint?.km ?? null);

  const hoveredSample = $derived.by(() => {
    if (activeFocusKm === null || points.length === 0) return null;
    return interpolatePointAtKm(points, activeFocusKm);
  });

  const hoveredPaceSecPerKm = $derived.by(() => {
    if (activeFocusKm === null || !paceResult?.feasible || paceResult.intervals.length === 0) {
      return null;
    }
    const targetM = activeFocusKm * 1000;
    const intervals = paceResult.intervals;
    let lo = 0;
    let hi = intervals.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (intervals[mid]!.toMeters < targetM) lo = mid + 1;
      else hi = mid;
    }
    return intervals[lo]?.paceSecPerKm ?? null;
  });

  function collapseAttributionBalloon() {
    if (!containerEl) return;
    const attrib = containerEl.querySelector('.maplibregl-ctrl-attrib');
    if (attrib) {
      attrib.classList.remove('maplibregl-compact-show');
      attrib.removeAttribute('open');
    }
  }

  function openAddCheckpointPopup() {
    if (points.length < 2) return;
    const totalKm = points[points.length - 1]!.cumDistMeters / 1000;
    const targetKm =
      activeFocusKm !== null && activeFocusKm > 0.1 && activeFocusKm < totalKm - 0.1
        ? activeFocusKm
        : totalKm / 2;
    onAddWaypointAtKm(Number(targetKm.toFixed(1)));
  }

  function clearCheckpointMarkers() {
    for (const item of checkpointMarkers) {
      item.marker.remove();
    }
    checkpointMarkers = [];
  }

  function applyActiveMarkerHighlight() {
    const selectedId = selectedCheckpoint?.waypointId ?? null;
    const focusKm = activeFocusKm;
    for (const item of checkpointMarkers) {
      const isActive =
        (selectedId !== null && item.id === selectedId) ||
        (focusKm !== null && Math.abs(item.km - focusKm) <= 0.18);
      if (isActive === item.active) continue;
      item.active = isActive;
      if (isActive) {
        item.dot.style.transform = 'scale(1.36)';
        item.dot.style.boxShadow =
          '0 0 0 3px #FFFFFF, 0 0 0 5px #0F172A, 0 0 0 9px rgba(249, 115, 22, 0.35)';
        item.wrapper.style.zIndex = '25';
      } else {
        item.dot.style.transform = 'scale(1)';
        item.dot.style.boxShadow = '0 0 0 1px #0F172A';
        item.wrapper.style.zIndex = '1';
      }
    }
  }

  function syncCheckpointMarkers(instance: maplibregl.Map) {
    clearCheckpointMarkers();
    if (points.length < 2) return;

    const statusById = new Map<string, CotStatus>();
    if (paceResult) {
      for (const wp of paceResult.waypoints) {
        statusById.set(wp.id, wp.cotStatus);
      }
    }

    waypoints.forEach((wp, idx) => {
      const sample = interpolatePointAtKm(points, wp.km);
      if (!sample) return;

      const status = statusById.get(wp.id) ?? 'none';
      const bg = status === 'missed' ? '#DC2626' : '#F97316';

      // Outer wrapper belongs exclusively to MapLibre's translate() positioning transform
      const wrapper = document.createElement('div');
      wrapper.style.zIndex = '1';

      const dot = document.createElement('button');
      dot.type = 'button';
      dot.title = `${idx + 1}. ${wp.name} (${wp.km.toFixed(1)} km)`;
      dot.setAttribute('aria-label', `Edit checkpoint ${idx + 1}: ${wp.name}`);
      dot.className =
        'flex h-5 w-5 items-center justify-center rounded-full border-[1.5px] border-white font-mono text-[10px] font-semibold leading-none text-white cursor-pointer transition-transform duration-150';
      dot.style.backgroundColor = bg;
      dot.style.boxShadow = '0 0 0 1px #0F172A';
      dot.textContent = String(idx + 1);
      dot.addEventListener('click', (ev) => {
        ev.stopPropagation();
        onEditWaypoint(wp.id);
      });

      wrapper.appendChild(dot);

      const marker = new maplibregl.Marker({ element: wrapper, anchor: 'center' })
        .setLngLat([sample.lon, sample.lat])
        .addTo(instance);
      checkpointMarkers.push({ id: wp.id, km: wp.km, wrapper, dot, active: false, marker });
    });

    applyActiveMarkerHighlight();
  }

  function buildEndpointsGeoJson() {
    if (points.length < 2) {
      return { type: 'FeatureCollection' as const, features: [] };
    }
    const start = points[0]!;
    const end = points[points.length - 1]!;
    return {
      type: 'FeatureCollection' as const,
      features: [
        {
          type: 'Feature' as const,
          properties: { label: 'S', kind: 'start' },
          geometry: { type: 'Point' as const, coordinates: [start.lon, start.lat] },
        },
        {
          type: 'Feature' as const,
          properties: { label: 'F', kind: 'finish' },
          geometry: { type: 'Point' as const, coordinates: [end.lon, end.lat] },
        },
      ],
    };
  }

  function buildCursorGeoJson() {
    if (!hoveredSample) {
      return { type: 'FeatureCollection' as const, features: [] };
    }
    return {
      type: 'FeatureCollection' as const,
      features: [
        {
          type: 'Feature' as const,
          properties: {},
          geometry: {
            type: 'Point' as const,
            coordinates: [hoveredSample.lon, hoveredSample.lat],
          },
        },
      ],
    };
  }

  function createStyle(): maplibregl.StyleSpecification {
    return {
      version: 8,
      sources: {
        'basemap-topo': {
          type: 'raster',
          tiles: [
            'https://a.tile.opentopomap.org/{z}/{x}/{y}.png',
            'https://b.tile.opentopomap.org/{z}/{x}/{y}.png',
            'https://c.tile.opentopomap.org/{z}/{x}/{y}.png',
          ],
          tileSize: 256,
          maxzoom: 17,
          attribution: '&copy; OpenStreetMap contributors, &copy; OpenTopoMap (CC-BY-SA)',
        },
        'basemap-satellite': {
          type: 'raster',
          tiles: [
            'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
          ],
          tileSize: 256,
          maxzoom: 18,
          attribution: 'Imagery &copy; Esri — Esri, Maxar, Earthstar Geographics',
        },
        'terrarium-terrain': {
          type: 'raster-dem',
          tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
          encoding: 'terrarium',
          tileSize: 256,
          maxzoom: 15,
        },
        'terrarium-hillshade': {
          type: 'raster-dem',
          tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
          encoding: 'terrarium',
          tileSize: 256,
          maxzoom: 15,
        },
      },
      layers: [
        {
          id: 'basemap-topo-layer',
          type: 'raster',
          source: 'basemap-topo',
          layout: { visibility: 'visible' },
          paint: { 'raster-opacity': 0.96 },
        },
        {
          id: 'basemap-satellite-layer',
          type: 'raster',
          source: 'basemap-satellite',
          layout: { visibility: 'none' },
          paint: { 'raster-opacity': 1 },
        },
        {
          id: 'terrain-hillshade',
          type: 'hillshade',
          source: 'terrarium-hillshade',
          paint: {
            'hillshade-exaggeration': 0.25,
            'hillshade-shadow-color': '#1E293B',
            'hillshade-highlight-color': '#FFFFFF',
          },
        },
      ],
    };
  }

  function applyBasemapStyle(instance: maplibregl.Map, style: MapBasemapStyle) {
    const showTopo = style === 'topo';
    const showSat = style === 'satellite';

    if (instance.getLayer('basemap-topo-layer')) {
      instance.setLayoutProperty('basemap-topo-layer', 'visibility', showTopo ? 'visible' : 'none');
    }
    if (instance.getLayer('basemap-satellite-layer')) {
      instance.setLayoutProperty('basemap-satellite-layer', 'visibility', showSat ? 'visible' : 'none');
    }
    if (instance.getLayer('terrain-hillshade')) {
      instance.setLayoutProperty('terrain-hillshade', 'visibility', showSat ? 'none' : 'visible');
    }
    if (instance.getLayer('route-line')) {
      instance.setPaintProperty('route-line', 'line-color', showSat ? '#22C55E' : '#15803D');
    }
  }

  function ensureRouteLayers(instance: maplibregl.Map) {
    if (!instance.getSource('route-grade')) {
      instance.addSource('route-grade', {
        type: 'geojson',
        data: buildGradeGeoJson(points),
      });
    }
    if (!instance.getSource('route-endpoints')) {
      instance.addSource('route-endpoints', {
        type: 'geojson',
        data: buildEndpointsGeoJson(),
      });
    }
    if (!instance.getSource('hover-cursor')) {
      instance.addSource('hover-cursor', {
        type: 'geojson',
        data: buildCursorGeoJson(),
      });
    }

    if (!instance.getLayer('route-casing')) {
      instance.addLayer({
        id: 'route-casing',
        type: 'line',
        source: 'route-grade',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#FFFFFF',
          'line-width': 6.5,
          'line-opacity': 0.92,
        },
      });
    }

    if (!instance.getLayer('route-line')) {
      instance.addLayer({
        id: 'route-line',
        type: 'line',
        source: 'route-grade',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#15803D',
          'line-width': 3.5,
        },
      });
    }

    if (!instance.getLayer('route-endpoints-circle')) {
      instance.addLayer({
        id: 'route-endpoints-circle',
        type: 'circle',
        source: 'route-endpoints',
        paint: {
          'circle-radius': 7,
          'circle-color': ['match', ['get', 'kind'], 'start', '#15803D', '#0F172A'],
          'circle-stroke-width': 2,
          'circle-stroke-color': '#FFFFFF',
        },
      });
    }

    if (!instance.getLayer('hover-cursor-ring')) {
      instance.addLayer({
        id: 'hover-cursor-ring',
        type: 'circle',
        source: 'hover-cursor',
        paint: {
          'circle-radius': 13,
          'circle-color': 'rgba(249, 115, 22, 0.28)',
          'circle-stroke-width': 2.5,
          'circle-stroke-color': '#F97316',
        },
      });
    }

    if (!instance.getLayer('hover-cursor-dot')) {
      instance.addLayer({
        id: 'hover-cursor-dot',
        type: 'circle',
        source: 'hover-cursor',
        paint: {
          'circle-radius': 5,
          'circle-color': '#0F172A',
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#FFFFFF',
        },
      });
    }
  }

  function applyTerrainMode(mode: '2d' | '3d', animate = true) {
    if (!map || !mapReady) return;
    if (mode === '3d') {
      map.setTerrain({ source: 'terrarium-terrain', exaggeration: 1.35 });
      map.easeTo({ pitch: 60, bearing: -25, duration: animate ? 450 : 0 });
    } else {
      map.setTerrain(null);
      map.easeTo({ pitch: 0, bearing: 0, duration: animate ? 350 : 0 });
    }
  }

  function setMode(mode: '2d' | '3d') {
    viewMode = mode;
    applyTerrainMode(mode, true);
  }

  function setBasemap(style: MapBasemapStyle) {
    basemapStyle = style;
    if (map && mapReady) {
      applyBasemapStyle(map, style);
    }
  }

  function fitRouteBounds(animate = true) {
    if (!map || !mapReady) return;
    const bounds = computeBounds(points);
    if (!bounds) return;
    map.fitBounds(bounds, {
      padding: { top: 48, bottom: 44, left: 36, right: 36 },
      maxZoom: 14,
      pitch: viewMode === '3d' ? 60 : 0,
      bearing: viewMode === '3d' ? -25 : 0,
      duration: animate ? 400 : 0,
    });
  }

  function setupInteractions(instance: maplibregl.Map) {
    instance.on('mousemove', (e) => {
      if (points.length < 2) return;

      const routeFeatures = instance.queryRenderedFeatures(
        [
          [e.point.x - 10, e.point.y - 10],
          [e.point.x + 10, e.point.y + 10],
        ],
        { layers: ['route-line', 'route-casing'] },
      );

      if (routeFeatures.length > 0) {
        instance.getCanvas().style.cursor = 'pointer';
        const nearest = findNearestKmOnTrack(e.lngLat.lat, e.lngLat.lng, points);
        if (nearest) {
          onHoverKm(nearest.km);
        }
      } else {
        instance.getCanvas().style.cursor = '';
      }
    });

    instance.on('mouseout', () => {
      onHoverKm(null);
    });

    instance.on('click', (e) => {
      if (points.length < 2) return;

      const routeFeatures = instance.queryRenderedFeatures(
        [
          [e.point.x - 12, e.point.y - 12],
          [e.point.x + 12, e.point.y + 12],
        ],
        { layers: ['route-line', 'route-casing'] },
      );

      if (routeFeatures.length > 0) {
        const nearest = findNearestKmOnTrack(e.lngLat.lat, e.lngLat.lng, points);
        if (nearest) {
          onAddWaypointAtKm(Number(nearest.km.toFixed(2)));
        }
      }
    });
  }

  onMount(() => {
    if (!containerEl) return;
    const initialBounds = computeBounds(points);
    const center: [number, number] = initialBounds
      ? [
          (initialBounds[0][0] + initialBounds[1][0]) / 2,
          (initialBounds[0][1] + initialBounds[1][1]) / 2,
        ]
      : [116.5269, -8.3686];

    const instance = new maplibregl.Map({
      container: containerEl,
      style: createStyle(),
      center,
      zoom: 11,
      pitch: 0,
      maxPitch: 75,
      // Single-finger vertical page scroll passes through cleanly; 2 fingers pan/zoom the map
      cooperativeGestures: true,
      attributionControl: false,
    });

    instance.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    instance.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'bottom-right');
    collapseAttributionBalloon();

    instance.on('load', () => {
      map = instance;
      mapReady = true;
      ensureRouteLayers(instance);
      applyBasemapStyle(instance, basemapStyle);
      syncCheckpointMarkers(instance);
      setupInteractions(instance);
      applyTerrainMode(viewMode, false);
      fitRouteBounds(false);
      collapseAttributionBalloon();
      requestAnimationFrame(() => collapseAttributionBalloon());
    });

    resizeObserver = new ResizeObserver(() => {
      if (containerEl && containerEl.clientWidth > 0 && containerEl.clientHeight > 0) {
        instance.resize();
      }
    });
    resizeObserver.observe(containerEl);

    map = instance;
  });

  onDestroy(() => {
    resizeObserver?.disconnect();
    clearCheckpointMarkers();
    map?.remove();
    map = null;
    mapReady = false;
  });

  $effect(() => {
    if (!isVisible || !map) return;
    const instance = map;
    const raf = requestAnimationFrame(() => {
      instance.resize();
      collapseAttributionBalloon();
    });
    const timer = setTimeout(() => {
      instance.resize();
      collapseAttributionBalloon();
    }, 80);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  });

  // Update route geometry & fit bounds when a new GPX track loads
  $effect(() => {
    const pts = points;
    if (!map || !mapReady) return;
    const gradeSrc = map.getSource('route-grade') as maplibregl.GeoJSONSource | undefined;
    const endSrc = map.getSource('route-endpoints') as maplibregl.GeoJSONSource | undefined;
    gradeSrc?.setData(buildGradeGeoJson(pts));
    endSrc?.setData(buildEndpointsGeoJson());
    syncCheckpointMarkers(map);

    const sig =
      pts.length > 0
        ? `${pts.length}:${pts[0]!.lat.toFixed(4)}:${pts[pts.length - 1]!.cumDistMeters.toFixed(0)}`
        : '';
    if (sig && sig !== lastCourseSignature) {
      lastCourseSignature = sig;
      fitRouteBounds(true);
    }
  });

  $effect(() => {
    const style = basemapStyle;
    if (!map || !mapReady) return;
    applyBasemapStyle(map, style);
  });

  $effect(() => {
    void waypoints;
    void paceResult;
    void isDark;
    if (!map || !mapReady) return;
    syncCheckpointMarkers(map);
  });

  // Synced hover / selected checkpoint cursor ring + highlighted DOM marker
  $effect(() => {
    void hoveredSample;
    void selectedCheckpoint;
    if (!map || !mapReady) return;
    const cursorSrc = map.getSource('hover-cursor') as maplibregl.GeoJSONSource | undefined;
    cursorSrc?.setData(buildCursorGeoJson());
    applyActiveMarkerHighlight();
  });

  // Smoothly pan map if a user selects a checkpoint outside the current map viewport
  $effect(() => {
    const sel = selectedCheckpoint;
    if (!sel || !map || !mapReady || points.length < 2) return;
    const sample = interpolatePointAtKm(points, sel.km);
    if (!sample) return;
    const bounds = map.getBounds();
    if (!bounds.contains([sample.lon, sample.lat])) {
      map.easeTo({ center: [sample.lon, sample.lat], duration: 350 });
    }
  });
</script>

<section
  class="relative overflow-hidden border-b border-ink bg-sheet lg:rounded-[2px] lg:border"
>
  <div
    bind:this={containerEl}
    class="h-[34vh] min-h-[220px] max-h-[320px] w-full lg:h-[380px] lg:max-h-none"
    aria-label="Interactive 2D and 3D GPX topographic map"
  ></div>

  <!-- Top-Left Compact Utility Controls (Add CP Popup + Recenter) -->
  <div class="pointer-events-auto absolute left-2.5 top-2.5 z-10 flex items-center gap-1.5">
    <button
      type="button"
      disabled={points.length < 2}
      onclick={openAddCheckpointPopup}
      class="flex items-center gap-1 rounded-[2px] border border-ink bg-sheet px-2 py-1 font-sans text-[11px] font-semibold uppercase tracking-wider text-ink hover:bg-ink hover:text-white disabled:opacity-45 dark:hover:bg-white dark:hover:text-slate-950 transition-colors duration-100"
      title="Open Add Checkpoint popup (or click directly on the green route line)"
    >
      <span class="material-symbols-outlined text-[14px]" aria-hidden="true">add_location_alt</span>
      <span>Add CP</span>
    </button>

    <button
      type="button"
      onclick={() => fitRouteBounds(true)}
      class="flex h-[26px] w-[26px] items-center justify-center rounded-[2px] border border-ink bg-sheet text-ink hover:bg-sheet-alt transition-colors duration-100"
      aria-label="Recenter map to route"
      title="Recenter route"
    >
      <span class="material-symbols-outlined text-[16px]" aria-hidden="true">my_location</span>
    </button>
  </div>

  <!-- Top-Right Sharp Floating 2D | 3D Switcher -->
  <div
    class="pointer-events-auto absolute right-2.5 top-2.5 z-10 inline-flex items-center divide-x divide-ink rounded-[2px] border border-ink bg-sheet"
    role="group"
    aria-label="Map projection mode"
  >
    <button
      type="button"
      onclick={() => setMode('2d')}
      class="px-2.5 py-1 font-mono text-[11px] font-semibold uppercase transition-colors duration-100 {viewMode === '2d'
        ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
        : 'bg-sheet text-ink hover:bg-sheet-alt'}"
    >
      2D
    </button>
    <button
      type="button"
      onclick={() => setMode('3d')}
      class="px-2.5 py-1 font-mono text-[11px] font-semibold uppercase transition-colors duration-100 {viewMode === '3d'
        ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
        : 'bg-sheet text-ink hover:bg-sheet-alt'}"
    >
      3D
    </button>
  </div>

  <!-- Active Checkpoint Callout Pill (shown when user clicks a checkpoint in Checkpoint Roadbook) -->
  {#if selectedCheckpoint}
    <div
      class="pointer-events-auto absolute left-2.5 right-12 bottom-11 z-20 flex max-w-xs items-center justify-between gap-2 rounded-[2px] border border-ink bg-ink px-2.5 py-1.5 text-white dark:bg-sheet dark:text-ink"
    >
      <div class="flex items-center gap-1.5 min-w-0">
        <span class="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-summit-orange font-mono text-[9px] font-semibold text-white">
          {selectedCheckpoint.isFinish ? 'F' : selectedCheckpoint.index + 1}
        </span>
        <span class="truncate font-sans text-[11px] font-semibold">
          {selectedCheckpoint.name}
        </span>
        <span class="shrink-0 font-mono text-[10px] tabular-nums opacity-85">
          {formatMetric(selectedCheckpoint.km, 1)}k · {selectedCheckpoint.etaClock}
        </span>
      </div>
      {#if onClearSelectedCheckpoint}
        <button
          type="button"
          onclick={onClearSelectedCheckpoint}
          aria-label="Clear checkpoint highlight"
          class="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[2px] opacity-80 hover:opacity-100"
        >
          <span class="material-symbols-outlined text-[14px]" aria-hidden="true">close</span>
        </button>
      {/if}
    </div>
  {/if}

  <!-- Bottom-Left Free Basemap Style Switcher (TOPO | SAT — zero API keys) -->
  <div
    class="pointer-events-auto absolute bottom-2.5 left-2.5 z-10 inline-flex items-center divide-x divide-ink rounded-[2px] border border-ink bg-sheet"
    role="group"
    aria-label="Map basemap style"
  >
    {#each BASEMAP_OPTIONS as opt (opt.id)}
      <button
        type="button"
        title={opt.title}
        onclick={() => setBasemap(opt.id)}
        class="px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider transition-colors duration-100 {basemapStyle === opt.id
          ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
          : 'bg-sheet text-ink hover:bg-sheet-alt'}"
      >
        {opt.label}
      </button>
    {/each}
  </div>

  <!-- Synced Live Hover Telemetry Readout (Desktop, when hovering without selected callout overlap) -->
  {#if hoveredSample && !selectedCheckpoint}
    <div
      class="pointer-events-none hidden lg:flex absolute left-2.5 bottom-11 z-10 items-center gap-3.5 rounded-[2px] border border-ink bg-sheet px-3 py-1.5"
    >
      <div>
        <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-ink-muted">DIST</div>
        <div class="font-mono text-xs font-semibold tabular-nums text-ink">
          {formatMetric(hoveredSample.km, 2, ' km')}
        </div>
      </div>
      <div>
        <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-ink-muted">ALT</div>
        <div class="font-mono text-xs font-semibold tabular-nums text-ink">
          {formatElevation(hoveredSample.ele)}
        </div>
      </div>
      <div>
        <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-ink-muted">GRADE</div>
        <div class="font-mono text-xs font-semibold tabular-nums text-ink">
          {formatGrade(hoveredSample.grade)}
        </div>
      </div>
      <div>
        <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-ink-muted">PACE</div>
        <div class="font-mono text-xs font-semibold tabular-nums text-trail-emerald">
          {formatPace(hoveredPaceSecPerKm)}
        </div>
      </div>
    </div>
  {/if}
</section>
