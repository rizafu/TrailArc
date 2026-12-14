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

  interface Props {
    points: ResampledPoint[];
    waypoints: PlanWaypoint[];
    paceResult: PaceStrategyResult | null;
    isDark: boolean;
    hoveredKm: number | null;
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
    onHoverKm,
    onAddWaypointAtKm,
    onEditWaypoint,
  }: Props = $props();

  let containerEl: HTMLDivElement | null = null;
  let map: maplibregl.Map | null = null;
  let mapReady = $state(false);
  let viewMode = $state<'2d' | '3d'>('2d');
  let addPinMode = $state(false);
  let lastCourseSignature = '';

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

  function statusColor(status: CotStatus, dark: boolean): string {
    switch (status) {
      case 'safe':
        return dark ? '#79DB8D' : '#15803D';
      case 'tight':
        return dark ? '#FFB77D' : '#D97706';
      case 'missed':
        return dark ? '#FFB4AB' : '#BF0715';
      default:
        return dark ? '#DAE2FD' : '#131B2E';
    }
  }

  function buildWaypointGeoJson() {
    const statusById = new Map<string, CotStatus>();
    if (paceResult) {
      for (const wp of paceResult.waypoints) {
        statusById.set(wp.id, wp.cotStatus);
      }
    }

    const features = waypoints
      .map((wp) => {
        const sample = interpolatePointAtKm(points, wp.km);
        if (!sample) return null;
        const status = statusById.get(wp.id) ?? 'none';
        return {
          type: 'Feature' as const,
          properties: {
            id: wp.id,
            name: wp.name,
            km: wp.km,
            shortLabel: `${wp.km.toFixed(1)}k`,
            color: statusColor(status, isDark),
          },
          geometry: {
            type: 'Point' as const,
            coordinates: [sample.lon, sample.lat],
          },
        };
      })
      .filter((f): f is NonNullable<typeof f> => f !== null);

    return { type: 'FeatureCollection' as const, features };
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

  function createStyle(dark: boolean): maplibregl.StyleSpecification {
    const basemapTiles = dark
      ? [
          'https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
          'https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
          'https://c.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
        ]
      : [
          'https://a.tile.opentopomap.org/{z}/{x}/{y}.png',
          'https://b.tile.opentopomap.org/{z}/{x}/{y}.png',
          'https://c.tile.opentopomap.org/{z}/{x}/{y}.png',
        ];

    return {
      version: 8,
      sources: {
        basemap: {
          type: 'raster',
          tiles: basemapTiles,
          tileSize: 256,
          maxzoom: dark ? 19 : 17,
          attribution: dark
            ? '&copy; OpenStreetMap contributors &copy; CARTO'
            : '&copy; OpenStreetMap contributors, &copy; OpenTopoMap (CC-BY-SA)',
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
          id: 'basemap-layer',
          type: 'raster',
          source: 'basemap',
          paint: {
            'raster-opacity': dark ? 0.92 : 0.95,
          },
        },
        {
          id: 'terrain-hillshade',
          type: 'hillshade',
          source: 'terrarium-hillshade',
          paint: {
            'hillshade-exaggeration': dark ? 0.45 : 0.28,
            'hillshade-shadow-color': dark ? '#020612' : '#1E293B',
            'hillshade-highlight-color': dark ? '#334155' : '#FFFFFF',
          },
        },
      ],
    };
  }

  function ensureRouteLayers(instance: maplibregl.Map, dark: boolean) {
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
    if (!instance.getSource('route-waypoints')) {
      instance.addSource('route-waypoints', {
        type: 'geojson',
        data: buildWaypointGeoJson(),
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
          'line-color': dark ? '#060E20' : '#FFFFFF',
          'line-width': 6.5,
          'line-opacity': 0.9,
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
          'line-color': [
            'match',
            ['get', 'band'],
            'steep',
            '#D97706',
            'extreme',
            dark ? '#FFB4AB' : '#BF0715',
            dark ? '#79DB8D' : '#15803D',
          ],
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
          'circle-radius': 8,
          'circle-color': [
            'match',
            ['get', 'kind'],
            'start',
            dark ? '#79DB8D' : '#15803D',
            '#0F172A',
          ],
          'circle-stroke-width': 2,
          'circle-stroke-color': '#FFFFFF',
        },
      });
    }

    if (!instance.getLayer('route-waypoints-circle')) {
      instance.addLayer({
        id: 'route-waypoints-circle',
        type: 'circle',
        source: 'route-waypoints',
        paint: {
          'circle-radius': 6.5,
          'circle-color': ['get', 'color'],
          'circle-stroke-width': 2,
          'circle-stroke-color': dark ? '#060E20' : '#FFFFFF',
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
          'circle-color': dark ? 'rgba(121, 219, 141, 0.28)' : 'rgba(21, 128, 61, 0.22)',
          'circle-stroke-width': 2,
          'circle-stroke-color': dark ? '#79DB8D' : '#15803D',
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
          'circle-color': dark ? '#FFFFFF' : '#0F172A',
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

  function fitRouteBounds(animate = true) {
    if (!map || !mapReady) return;
    const bounds = computeBounds(points);
    if (!bounds) return;
    map.fitBounds(bounds, {
      padding: { top: 64, bottom: 56, left: 48, right: 48 },
      maxZoom: 14,
      pitch: viewMode === '3d' ? 60 : 0,
      bearing: viewMode === '3d' ? -25 : 0,
      duration: animate ? 450 : 0,
    });
  }

  function setupInteractions(instance: maplibregl.Map) {
    instance.on('mousemove', (e) => {
      if (points.length < 2) return;
      const nearbyWaypoints = instance.queryRenderedFeatures(e.point, {
        layers: ['route-waypoints-circle'],
      });
      if (nearbyWaypoints.length > 0) {
        instance.getCanvas().style.cursor = 'pointer';
        return;
      }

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

      // Priority 1: clicking an existing waypoint opens its editor
      const hitWaypoints = instance.queryRenderedFeatures(
        [
          [e.point.x - 6, e.point.y - 6],
          [e.point.x + 6, e.point.y + 6],
        ],
        { layers: ['route-waypoints-circle'] },
      );
      if (hitWaypoints.length > 0 && !addPinMode) {
        const wpId = hitWaypoints[0]?.properties?.id;
        if (typeof wpId === 'string') {
          onEditWaypoint(wpId);
          return;
        }
      }

      // Priority 2: clicking near the track (or anywhere while addPinMode is active) adds an aid station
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

  let currentStyleDark = false;

  onMount(() => {
    if (!containerEl) return;
    currentStyleDark = isDark;
    const initialBounds = computeBounds(points);
    const center: [number, number] = initialBounds
      ? [
          (initialBounds[0][0] + initialBounds[1][0]) / 2,
          (initialBounds[0][1] + initialBounds[1][1]) / 2,
        ]
      : [116.5269, -8.3686];

    const instance = new maplibregl.Map({
      container: containerEl,
      style: createStyle(isDark),
      center,
      zoom: 11,
      pitch: 0,
      maxPitch: 75,
      attributionControl: { compact: true },
    });

    instance.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'bottom-right');

    instance.on('load', () => {
      map = instance;
      mapReady = true;
      ensureRouteLayers(instance, isDark);
      setupInteractions(instance);
      applyTerrainMode(viewMode, false);
      fitRouteBounds(false);
    });

    map = instance;
  });

  onDestroy(() => {
    map?.remove();
    map = null;
    mapReady = false;
  });

  // React to Light / Dark theme switching
  $effect(() => {
    const dark = isDark;
    if (!map || !mapReady || dark === currentStyleDark) return;
    currentStyleDark = dark;
    map.setStyle(createStyle(dark));
    map.once('style.load', () => {
      if (!map) return;
      ensureRouteLayers(map, dark);
      applyTerrainMode(viewMode, false);
    });
  });

  // Update route geometry & fit bounds when a new GPX track loads
  $effect(() => {
    const pts = points;
    if (!map || !mapReady) return;
    const gradeSrc = map.getSource('route-grade') as maplibregl.GeoJSONSource | undefined;
    const endSrc = map.getSource('route-endpoints') as maplibregl.GeoJSONSource | undefined;
    gradeSrc?.setData(buildGradeGeoJson(pts));
    endSrc?.setData(buildEndpointsGeoJson());

    const sig =
      pts.length > 0
        ? `${pts.length}:${pts[0]!.lat.toFixed(4)}:${pts[pts.length - 1]!.cumDistMeters.toFixed(0)}`
        : '';
    if (sig && sig !== lastCourseSignature) {
      lastCourseSignature = sig;
      fitRouteBounds(true);
    }
  });

  // Update waypoint markers whenever waypoints or COT statuses change
  $effect(() => {
    void waypoints;
    void paceResult;
    void isDark;
    if (!map || !mapReady) return;
    const wpSrc = map.getSource('route-waypoints') as maplibregl.GeoJSONSource | undefined;
    wpSrc?.setData(buildWaypointGeoJson());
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
  class="relative overflow-hidden rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low"
>
  <div
    bind:this={containerEl}
    class="h-[360px] w-full sm:h-[420px] lg:h-[450px]"
    aria-label="Interactive 2D and 3D GPX topographic map"
  ></div>

  <!-- Top-Left Floating Segmented 2D / 3D Switcher (DESIGN.md Section 4: opaque, zero blur) -->
  <div
    class="pointer-events-auto absolute left-3 top-3 z-10 flex items-center gap-1 rounded border border-outline-variant bg-surface-container p-1"
  >
    <button
      type="button"
      onclick={() => setMode('2d')}
      class="flex items-center gap-1 rounded-sm px-2.5 py-1 text-label-md transition-colors duration-state-change {viewMode === '2d'
        ? 'border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high text-primary font-semibold'
        : 'text-on-surface-variant hover:text-on-surface'}"
    >
      <span class="material-symbols-outlined text-[16px]" aria-hidden="true">map</span>
      <span>2D Topo</span>
    </button>
    <button
      type="button"
      onclick={() => setMode('3d')}
      class="flex items-center gap-1 rounded-sm px-2.5 py-1 text-label-md transition-colors duration-state-change {viewMode === '3d'
        ? 'border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high text-primary font-semibold'
        : 'text-on-surface-variant hover:text-on-surface'}"
    >
      <span class="material-symbols-outlined text-[16px]" aria-hidden="true">landscape</span>
      <span>3D Terrain</span>
    </button>
  </div>

  <!-- Top-Right Utility Controls -->
  <div class="pointer-events-auto absolute right-3 top-3 z-10 flex items-center gap-gutter-sm">
    <button
      type="button"
      onclick={() => (addPinMode = !addPinMode)}
      class="flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-label-md transition-colors duration-state-change {addPinMode
        ? 'border-primary bg-primary text-primary-on'
        : 'border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low text-on-surface hover:bg-surface-container-low dark:hover:bg-surface-container'}"
      title="Click anywhere on the map to snap a new aid station onto the route"
    >
      <span class="material-symbols-outlined text-[16px]" aria-hidden="true">add_location_alt</span>
      <span>{addPinMode ? 'Click Track to Place' : 'Add Pin'}</span>
    </button>

    <button
      type="button"
      onclick={() => fitRouteBounds(true)}
      class="flex items-center justify-center rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-1.5 text-on-surface hover:bg-surface-container-low dark:hover:bg-surface-container transition-colors duration-state-change"
      aria-label="Recenter map to route"
      title="Recenter route"
    >
      <span class="material-symbols-outlined text-[18px]" aria-hidden="true">my_location</span>
    </button>
  </div>

  <!-- Bottom-Left Grade Legend & Click Hint -->
  <div
    class="pointer-events-none absolute bottom-3 left-3 z-10 flex max-w-[calc(100%-180px)] flex-wrap items-center gap-3 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low px-3 py-1.5 text-body-sm text-on-surface-variant"
  >
    <span class="inline-flex items-center gap-1.5">
      <span class="h-2 w-4 rounded-sm bg-status-safe"></span>
      <span>Runnable</span>
    </span>
    <span class="inline-flex items-center gap-1.5">
      <span class="h-2 w-4 rounded-sm bg-brand-amber"></span>
      <span>8–15% Climb</span>
    </span>
    <span class="inline-flex items-center gap-1.5">
      <span class="h-2 w-4 rounded-sm bg-status-danger"></span>
      <span>&ge;15% / Steep</span>
    </span>
    <span class="hidden md:inline border-l border-outline-variant pl-3">
      Click route to add aid station
    </span>
  </div>

  <!-- Synced Live Hover Telemetry Readout (DESIGN.md Section 4: opaque high-contrast) -->
  {#if hoveredSample}
    <div
      class="pointer-events-none absolute left-3 top-14 z-10 flex items-center gap-4 rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low px-3 py-2"
    >
      <div>
        <div class="text-label-sm uppercase text-on-surface-variant">Dist</div>
        <div class="telemetry text-metric-sm text-telemetry-ink">
          {formatMetric(hoveredSample.km, 2, ' km')}
        </div>
      </div>
      <div>
        <div class="text-label-sm uppercase text-on-surface-variant">Alt</div>
        <div class="telemetry text-metric-sm text-telemetry-ink">
          {formatElevation(hoveredSample.ele)}
        </div>
      </div>
      <div>
        <div class="text-label-sm uppercase text-on-surface-variant">Grade</div>
        <div class="telemetry text-metric-sm text-telemetry-ink">
          {formatGrade(hoveredSample.grade)}
        </div>
      </div>
      <div>
        <div class="text-label-sm uppercase text-on-surface-variant">Target Pace</div>
        <div class="telemetry text-metric-sm text-primary">
          {formatPace(hoveredPaceSecPerKm)}
        </div>
      </div>
    </div>
  {/if}
</section>
