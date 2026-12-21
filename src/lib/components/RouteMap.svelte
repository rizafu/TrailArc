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

  type MapBasemapStyle = 'topo' | 'satellite' | 'clean';

  interface Props {
    points: ResampledPoint[];
    waypoints: PlanWaypoint[];
    paceResult: PaceStrategyResult | null;
    isDark: boolean;
    hoveredKm: number | null;
    isVisible?: boolean;
    onHoverKm: (km: number | null) => void;
    onAddWaypointAtKm: (km: number) => void;
    onEditWaypoint: (waypointId: string) => void;
  }

  let {
    points,
    waypoints,
    paceResult,
    isDark,
    hoveredKm,
    isVisible = true,
    onHoverKm,
    onAddWaypointAtKm,
    onEditWaypoint,
  }: Props = $props();

  let containerEl: HTMLDivElement | null = null;
  let map: maplibregl.Map | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let checkpointMarkers: maplibregl.Marker[] = [];
  let mapReady = $state(false);
  let viewMode = $state<'2d' | '3d'>('2d');
  let basemapStyle = $state<MapBasemapStyle>('topo');
  let addPinMode = $state(false);
  let lastCourseSignature = '';

  const BASEMAP_OPTIONS: Array<{ id: MapBasemapStyle; label: string; title: string }> = [
    { id: 'topo', label: 'TOPO', title: 'OpenTopoMap contours & relief (free, no API key)' },
    { id: 'satellite', label: 'SAT', title: 'Esri World Imagery satellite (free, no API key)' },
    { id: 'clean', label: 'MAP', title: 'CARTO Voyager / Dark Matter clean vector-style tiles (free, no API key)' },
  ];

  const hoveredSample = $derived.by(() => {
    if (hoveredKm === null || points.length === 0) return null;
    return interpolatePointAtKm(points, hoveredKm);
  });

  const hoveredPaceSecPerKm = $derived.by(() => {
    if (hoveredKm === null || !paceResult?.feasible || paceResult.intervals.length === 0) {
      return null;
    }
    const targetM = hoveredKm * 1000;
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

  function clearCheckpointMarkers() {
    for (const marker of checkpointMarkers) {
      marker.remove();
    }
    checkpointMarkers = [];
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

      const el = document.createElement('button');
      el.type = 'button';
      el.title = `${idx + 1}. ${wp.name} (${wp.km.toFixed(1)} km)`;
      el.setAttribute('aria-label', `Edit checkpoint ${idx + 1}: ${wp.name}`);
      el.className =
        'flex h-5 w-5 items-center justify-center rounded-full border-[1.5px] border-white font-mono text-[10px] font-semibold leading-none text-white cursor-pointer';
      el.style.backgroundColor = bg;
      el.style.boxShadow = '0 0 0 1px #0F172A';
      el.textContent = String(idx + 1);
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        onEditWaypoint(wp.id);
      });

      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([sample.lon, sample.lat])
        .addTo(instance);
      checkpointMarkers.push(marker);
    });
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
        'basemap-clean-light': {
          type: 'raster',
          tiles: [
            'https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
            'https://b.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
            'https://c.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
          ],
          tileSize: 256,
          maxzoom: 19,
          attribution: '&copy; OpenStreetMap contributors, &copy; CARTO',
        },
        'basemap-clean-dark': {
          type: 'raster',
          tiles: [
            'https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
            'https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
            'https://c.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
          ],
          tileSize: 256,
          maxzoom: 19,
          attribution: '&copy; OpenStreetMap contributors, &copy; CARTO',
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
          id: 'basemap-clean-light-layer',
          type: 'raster',
          source: 'basemap-clean-light',
          layout: { visibility: 'none' },
          paint: { 'raster-opacity': 1 },
        },
        {
          id: 'basemap-clean-dark-layer',
          type: 'raster',
          source: 'basemap-clean-dark',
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

  function applyBasemapStyle(instance: maplibregl.Map, style: MapBasemapStyle, dark: boolean) {
    const showTopo = style === 'topo';
    const showSat = style === 'satellite';
    const showCleanLight = style === 'clean' && !dark;
    const showCleanDark = style === 'clean' && dark;

    if (instance.getLayer('basemap-topo-layer')) {
      instance.setLayoutProperty('basemap-topo-layer', 'visibility', showTopo ? 'visible' : 'none');
    }
    if (instance.getLayer('basemap-satellite-layer')) {
      instance.setLayoutProperty('basemap-satellite-layer', 'visibility', showSat ? 'visible' : 'none');
    }
    if (instance.getLayer('basemap-clean-light-layer')) {
      instance.setLayoutProperty(
        'basemap-clean-light-layer',
        'visibility',
        showCleanLight ? 'visible' : 'none',
      );
    }
    if (instance.getLayer('basemap-clean-dark-layer')) {
      instance.setLayoutProperty(
        'basemap-clean-dark-layer',
        'visibility',
        showCleanDark ? 'visible' : 'none',
      );
    }
    if (instance.getLayer('terrain-hillshade')) {
      instance.setLayoutProperty(
        'terrain-hillshade',
        'visibility',
        showSat || showCleanDark ? 'none' : 'visible',
      );
    }
    if (instance.getLayer('route-line')) {
      // Bright emerald over dark satellite/dark-map tiles for high visual contrast
      instance.setPaintProperty(
        'route-line',
        'line-color',
        showSat || showCleanDark ? '#22C55E' : '#15803D',
      );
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
          'circle-radius': 10,
          'circle-color': 'rgba(249, 115, 22, 0.24)',
          'circle-stroke-width': 2,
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
          'circle-radius': 4,
          'circle-color': '#0F172A',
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
      applyBasemapStyle(map, style, isDark);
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

      if (routeFeatures.length > 0 || addPinMode) {
        instance.getCanvas().style.cursor = addPinMode ? 'crosshair' : 'pointer';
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

      if (addPinMode || routeFeatures.length > 0) {
        const nearest = findNearestKmOnTrack(e.lngLat.lat, e.lngLat.lng, points);
        if (nearest) {
          addPinMode = false;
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
      attributionControl: { compact: true },
    });

    instance.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'bottom-right');

    instance.on('load', () => {
      map = instance;
      mapReady = true;
      ensureRouteLayers(instance);
      applyBasemapStyle(instance, basemapStyle, isDark);
      syncCheckpointMarkers(instance);
      setupInteractions(instance);
      applyTerrainMode(viewMode, false);
      fitRouteBounds(false);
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

  // Trigger MapLibre resize cleanly whenever visibility changes
  $effect(() => {
    if (!isVisible || !map) return;
    const instance = map;
    const raf = requestAnimationFrame(() => {
      instance.resize();
    });
    const timer = setTimeout(() => {
      instance.resize();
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

  // Sync basemap theme (for clean light/dark CARTO layer) + checkpoint markers
  $effect(() => {
    const style = basemapStyle;
    const dark = isDark;
    if (!map || !mapReady) return;
    applyBasemapStyle(map, style, dark);
  });

  $effect(() => {
    void waypoints;
    void paceResult;
    void isDark;
    if (!map || !mapReady) return;
    syncCheckpointMarkers(map);
  });

  // 60fps synced hover cursor marker update
  $effect(() => {
    void hoveredSample;
    if (!map || !mapReady) return;
    const cursorSrc = map.getSource('hover-cursor') as maplibregl.GeoJSONSource | undefined;
    cursorSrc?.setData(buildCursorGeoJson());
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

  <!-- Top-Left Compact Utility Controls (Add Pin + Recenter) -->
  <div class="pointer-events-auto absolute left-2.5 top-2.5 z-10 flex items-center gap-1.5">
    <button
      type="button"
      onclick={() => (addPinMode = !addPinMode)}
      class="flex items-center gap-1 rounded-[2px] border border-ink px-2 py-1 font-sans text-[11px] font-semibold uppercase tracking-wider transition-colors duration-100 {addPinMode
        ? 'bg-summit-orange text-white border-summit-orange'
        : 'bg-sheet text-ink hover:bg-sheet-alt'}"
      title="Click anywhere on the map to snap a new aid station onto the route"
    >
      <span class="material-symbols-outlined text-[14px]" aria-hidden="true">add_location_alt</span>
      <span class="hidden sm:inline">{addPinMode ? 'Click Track' : 'Add CP'}</span>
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

  <!-- Bottom-Left Free Basemap Style Switcher (TOPO | SAT | MAP — zero API keys) -->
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
        class="px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider transition-colors duration-100 {basemapStyle === opt.id
          ? 'bg-ink text-white dark:bg-white dark:text-slate-950'
          : 'bg-sheet text-ink hover:bg-sheet-alt'}"
      >
        {opt.label}
      </button>
    {/each}
  </div>

  <!-- Synced Live Hover Telemetry Readout (Desktop, clear of bottom-left style bar) -->
  {#if hoveredSample}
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
