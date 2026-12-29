<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import * as maplibregl from 'maplibre-gl';
  import 'maplibre-gl/dist/maplibre-gl.css';
  import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
  import type {
    NutritionTargets,
    PaceStrategyResult,
    PlanWaypoint,
    ResampledPoint,
  } from '../types/domain.ts';
  import {
    buildElevationSilhouette,
    clearActiveRaceDaySession,
    computeBounds,
    computeCorridorTileUrls,
    computeRaceDayStatus,
    evaluateGpsFix,
    formatClockTime,
    formatCotMargin,
    formatDuration,
    formatMetric,
    formatPace,
    RACE_TILE_CACHE_NAME,
    readRaceDayEmergencyInfo,
    writeActiveRaceDaySession,
    writeRaceDayEmergencyInfo,
    type RaceDayCheckIn,
    type RaceDayGpsFix,
    type RaceDaySession,
    type RaceNutritionSummary,
  } from '../engine/index.ts';
  import { localeStore } from '../stores/locale.svelte.ts';

  if (typeof window !== 'undefined') {
    maplibregl.setWorkerUrl(new URL(maplibreWorkerUrl, window.location.href).href);
  }

  interface Props {
    courseKey: string;
    courseTitle: string;
    points: ResampledPoint[];
    waypoints: PlanWaypoint[];
    paceResult: PaceStrategyResult;
    nutritionPlan: RaceNutritionSummary | null;
    nutritionTargets?: NutritionTargets | null;
    startTimeISO: string | null;
    planId?: string | null;
    raceId?: string | null;
    categoryId?: string | null;
    onClose: () => void;
  }

  let {
    courseKey,
    courseTitle,
    points,
    waypoints,
    paceResult,
    nutritionPlan,
    nutritionTargets = null,
    startTimeISO,
    planId = null,
    raceId = null,
    categoryId = null,
    onClose,
  }: Props = $props();

  const STORAGE_PREFIX = 'trailarc-raceday-session:';

  let startedAtMs = $state<number | null>(null);
  let checkIns = $state<RaceDayCheckIn[]>([]);
  let nowMs = $state(Date.now());
  let confirmReset = $state(false);
  let exitConfirmOpen = $state(false);

  // Local Bib # & SOS / ICE Contact (Lock-Screen essentials)
  let bibNumber = $state('');
  let sosContact = $state('');
  let editingEmergency = $state(false);

  // Live GPS state
  let gpsEnabled = $state(false);
  let gpsFix = $state<RaceDayGpsFix | null>(null);
  let gpsError = $state<string | null>(null);
  let gpsWatchId: number | null = null;

  // Offline Map Tile Caching state
  let showLiveMap = $state(false);
  let isCachingTiles = $state(false);
  let cacheProgress = $state({ done: 0, total: 0 });
  let cachedTileCount = $state(0);
  let cacheStatusMsg = $state<string | null>(null);
  let isOnline = $state(typeof navigator !== 'undefined' ? navigator.onLine : true);

  // Wake Lock state
  let wakeLockActive = $state(false);
  let wakeLockSentinel: { release: () => Promise<void> } | null = null;

  // Optional MapLibre offline map instance
  let mapContainerEl = $state<HTMLDivElement | null>(null);
  let mapInstance: maplibregl.Map | null = null;
  let gpsMarker: maplibregl.Marker | null = null;

  const storageKey = $derived(`${STORAGE_PREFIX}${courseKey}`);

  const corridorUrls = $derived(computeCorridorTileUrls(points, { maxTiles: 200 }));

  const elapsedSec = $derived(
    startedAtMs !== null ? Math.max(0, Math.floor((nowMs - startedAtMs) / 1000)) : 0,
  );

  const liveStatus = $derived(
    computeRaceDayStatus(
      paceResult.legs,
      paceResult.intervals,
      elapsedSec,
      checkIns,
      gpsFix,
    ),
  );

  const nextLegNutrition = $derived.by(() => {
    const leg = liveStatus.nextLeg;
    if (!leg || !nutritionPlan) return null;
    return nutritionPlan.legs.find((n) => n.legIndex === leg.index) ?? null;
  });

  const nextLegWaypoint = $derived.by(() => {
    const id = liveStatus.nextLeg?.waypointId;
    if (!id) return null;
    return waypoints.find((w) => w.id === id) ?? null;
  });

  const runnerProgressKm = $derived.by(() => {
    if (gpsFix && !gpsFix.isOffCourse) return gpsFix.snappedKm;
    if (checkIns.length > 0) return checkIns[checkIns.length - 1]?.km ?? null;
    return null;
  });

  const elevationSilhouette = $derived(
    buildElevationSilhouette(
      points,
      paceResult.legs,
      checkIns,
      liveStatus.nextLeg?.index ?? null,
      runnerProgressKm,
      320,
      78,
    ),
  );

  // Zero-battery SVG radar projection
  const radarData = $derived.by(() => {
    if (points.length < 2) return null;
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLon = Infinity;
    let maxLon = -Infinity;
    for (const pt of points) {
      if (pt.lat < minLat) minLat = pt.lat;
      if (pt.lat > maxLat) maxLat = pt.lat;
      if (pt.lon < minLon) minLon = pt.lon;
      if (pt.lon > maxLon) maxLon = pt.lon;
    }
    const pad = 16;
    const W = 320;
    const H = 180;
    const spanLon = Math.max(1e-5, maxLon - minLon);
    const spanLat = Math.max(1e-5, maxLat - minLat);
    const scale = Math.min((W - pad * 2) / spanLon, (H - pad * 2) / spanLat);
    const offsetX = (W - spanLon * scale) / 2;
    const offsetY = (H - spanLat * scale) / 2;

    const project = (lat: number, lon: number) => ({
      x: offsetX + (lon - minLon) * scale,
      y: H - (offsetY + (lat - minLat) * scale),
    });

    const step = Math.max(1, Math.floor(points.length / 180));
    const polyPts: string[] = [];
    for (let i = 0; i < points.length; i += step) {
      const p = project(points[i]!.lat, points[i]!.lon);
      polyPts.push(`${p.x.toFixed(1)},${p.y.toFixed(1)}`);
    }
    const last = points[points.length - 1]!;
    const lastProj = project(last.lat, last.lon);
    polyPts.push(`${lastProj.x.toFixed(1)},${lastProj.y.toFixed(1)}`);

    const checkedSet = new Set(checkIns.map((c) => c.legIndex));
    const cpPins = paceResult.legs.map((leg) => {
      const targetM = leg.toKm * 1000;
      let nearest = points[0]!;
      let bestDiff = Infinity;
      for (const pt of points) {
        const d = Math.abs(pt.cumDistMeters - targetM);
        if (d < bestDiff) {
          bestDiff = d;
          nearest = pt;
        }
      }
      const p = project(nearest.lat, nearest.lon);
      const isDone = checkedSet.has(leg.index);
      const isNext = liveStatus.nextLeg?.index === leg.index;
      return { index: leg.index, x: p.x, y: p.y, isDone, isNext, isFinish: leg.waypointType === 'finish' };
    });

    const gpsPoint = gpsFix ? project(gpsFix.lat, gpsFix.lon) : null;

    return {
      W,
      H,
      polyline: polyPts.join(' '),
      cpPins,
      gpsPoint,
    };
  });

  function formatHms(totalSec: number): string {
    const safe = Math.max(0, Math.floor(totalSec));
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    const s = safe % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function formatSignedDelta(sec: number | null): string {
    if (sec === null || !Number.isFinite(sec)) return '—';
    const abs = Math.abs(sec);
    if (abs < 30) return 'ON PLAN';
    return `${sec > 0 ? '+' : '−'}${formatDuration(abs, { compact: true })}`;
  }

  function persistSession() {
    if (typeof localStorage === 'undefined') return;
    try {
      const payload: RaceDaySession = {
        courseKey,
        startedAtMs,
        checkIns,
      };
      localStorage.setItem(storageKey, JSON.stringify(payload));
      if (startedAtMs !== null) {
        writeActiveRaceDaySession({
          courseKey,
          courseTitle,
          planId,
          raceId,
          categoryId,
          startedAtMs,
        });
      } else {
        clearActiveRaceDaySession(courseKey);
      }
    } catch {
      // Ignore storage quota errors
    }
  }

  function loadSession() {
    if (typeof localStorage === 'undefined') return;
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<RaceDaySession>;
      if (typeof parsed.startedAtMs === 'number' && Number.isFinite(parsed.startedAtMs)) {
        startedAtMs = parsed.startedAtMs;
        // Ensure global active session banner stays in sync when resuming
        writeActiveRaceDaySession({
          courseKey,
          courseTitle,
          planId,
          raceId,
          categoryId,
          startedAtMs: parsed.startedAtMs,
        });
      }
      if (Array.isArray(parsed.checkIns)) {
        checkIns = parsed.checkIns;
      }
    } catch {
      // Ignore corrupted local session
    }
  }

  function startRace() {
    startedAtMs = Date.now();
    nowMs = startedAtMs;
    confirmReset = false;
    persistSession();
  }

  function clearSessionStorage() {
    startedAtMs = null;
    checkIns = [];
    confirmReset = false;
    clearActiveRaceDaySession(courseKey);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(storageKey);
      } catch {
        // ignore
      }
    }
  }

  function resetSession() {
    if (!confirmReset) {
      confirmReset = true;
      return;
    }
    clearSessionStorage();
  }

  function handleRequestExit() {
    if (startedAtMs === null) {
      onClose();
      return;
    }
    exitConfirmOpen = true;
  }

  function handleMinimizeKeepRunning() {
    exitConfirmOpen = false;
    persistSession();
    onClose();
  }

  function handleStopAndEndRace() {
    exitConfirmOpen = false;
    gpsEnabled = false;
    stopGpsWatch();
    clearSessionStorage();
    onClose();
  }

  function saveEmergencyInfo() {
    writeRaceDayEmergencyInfo({ bibNumber, sosContact });
    editingEmergency = false;
  }

  function handleCheckInNext() {
    const leg = liveStatus.nextLeg;
    if (!leg) return;
    if (startedAtMs === null) {
      startedAtMs = Date.now();
      nowMs = startedAtMs;
    }
    const currentElapsed = Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000));
    // Auto-close any open rest check-in before logging next arrival
    const updated = checkIns.map((ci) =>
      ci.departedElapsedSec === null ? { ...ci, departedElapsedSec: currentElapsed } : ci,
    );
    updated.push({
      legIndex: leg.index,
      name: leg.toName,
      km: leg.toKm,
      arrivedElapsedSec: currentElapsed,
      departedElapsedSec: leg.waypointType === 'finish' ? currentElapsed : null,
    });
    checkIns = updated;
    persistSession();
  }

  function handleDepartAidStation() {
    if (!liveStatus.activeRestCheckIn || startedAtMs === null) return;
    const currentElapsed = Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000));
    const targetIdx = liveStatus.activeRestCheckIn.legIndex;
    checkIns = checkIns.map((ci) =>
      ci.legIndex === targetIdx ? { ...ci, departedElapsedSec: currentElapsed } : ci,
    );
    persistSession();
  }

  function undoLastCheckIn() {
    if (checkIns.length === 0) return;
    checkIns = checkIns.slice(0, -1);
    persistSession();
  }

  /* ── Live Offline GPS Tracking (Battery-Safe: pauses when backgrounded) ── */

  function stopGpsWatch() {
    if (gpsWatchId !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(gpsWatchId);
      gpsWatchId = null;
    }
  }

  function startGpsWatch() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      gpsError = localeStore.t(
        'Geolocation is not supported on this device.',
        'GPS tidak didukung pada perangkat ini.',
      );
      gpsEnabled = false;
      return;
    }
    stopGpsWatch();
    gpsError = null;
    gpsWatchId = navigator.geolocation.watchPosition(
      (pos) => {
        const fix = evaluateGpsFix(
          pos.coords.latitude,
          pos.coords.longitude,
          pos.coords.accuracy ?? null,
          points,
          pos.timestamp || Date.now(),
        );
        gpsFix = fix;
        gpsError = null;
      },
      (err) => {
        gpsError =
          err.code === 1
            ? localeStore.t('Location permission denied.', 'Izin lokasi ditolak.')
            : localeStore.t('Waiting for GPS satellite signal…', 'Menunggu sinyal satelit GPS…');
      },
      {
        enableHighAccuracy: true,
        maximumAge: 4000,
        timeout: 15_000,
      },
    );
  }

  function toggleGps() {
    if (gpsEnabled) {
      gpsEnabled = false;
      stopGpsWatch();
    } else {
      gpsEnabled = true;
      startGpsWatch();
    }
  }

  /* ── Pre-Race Offline Corridor Tile Caching ────────────────────────────── */

  async function refreshCachedTileCount() {
    if (typeof caches === 'undefined') return;
    try {
      const cache = await caches.open(RACE_TILE_CACHE_NAME);
      const keys = await cache.keys();
      cachedTileCount = keys.length;
    } catch {
      // ignore
    }
  }

  async function downloadCorridorTiles() {
    if (typeof caches === 'undefined') {
      cacheStatusMsg = localeStore.t('Offline Cache Storage unavailable.', 'Cache Storage tidak tersedia.');
      return;
    }
    if (corridorUrls.length === 0 || isCachingTiles) return;
    isCachingTiles = true;
    cacheStatusMsg = null;
    cacheProgress = { done: 0, total: corridorUrls.length };

    try {
      const cache = await caches.open(RACE_TILE_CACHE_NAME);
      const batchSize = 4;
      let succeeded = 0;

      for (let i = 0; i < corridorUrls.length; i += batchSize) {
        const batch = corridorUrls.slice(i, i + batchSize);
        await Promise.all(
          batch.map(async (url) => {
            try {
              const existing = await cache.match(url);
              if (existing) {
                succeeded += 1;
                return;
              }
              const res = await fetch(url, { mode: 'cors' });
              if (res.ok || res.type === 'opaque') {
                await cache.put(url, res.clone());
                succeeded += 1;
              }
            } catch {
              // Skip individual tile errors gracefully
            }
          }),
        );
        cacheProgress = {
          done: Math.min(corridorUrls.length, i + batch.length),
          total: corridorUrls.length,
        };
      }

      await refreshCachedTileCount();
      cacheStatusMsg = localeStore.t(
        `Cached ${succeeded}/${corridorUrls.length} topo tiles for offline race use.`,
        `${succeeded}/${corridorUrls.length} tile peta topo siap dipakai offline.`,
      );
    } finally {
      isCachingTiles = false;
    }
  }

  /* ── Screen Wake Lock API ──────────────────────────────────────────────── */

  async function toggleWakeLock() {
    if (wakeLockActive) {
      wakeLockActive = false;
      try {
        await wakeLockSentinel?.release();
      } catch {
        // ignore
      }
      wakeLockSentinel = null;
      return;
    }
    try {
      const nav = navigator as unknown as {
        wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
      };
      if (nav.wakeLock) {
        wakeLockSentinel = await nav.wakeLock.request('screen');
        wakeLockActive = true;
      }
    } catch {
      wakeLockActive = false;
    }
  }

  /* ── Optional Offline MapLibre Map View ────────────────────────────────── */

  $effect(() => {
    if (!showLiveMap || !mapContainerEl) {
      gpsMarker?.remove();
      gpsMarker = null;
      mapInstance?.remove();
      mapInstance = null;
      return;
    }

    const bounds = computeBounds(points);
    const instance = new maplibregl.Map({
      container: mapContainerEl,
      style: {
        version: 8,
        sources: {
          'offline-topo': {
            type: 'raster',
            tiles: ['https://a.tile.opentopomap.org/{z}/{x}/{y}.png'],
            tileSize: 256,
            maxzoom: 15,
            attribution: '© OpenTopoMap',
          },
        },
        layers: [
          {
            id: 'bg-oled',
            type: 'background',
            paint: { 'background-color': '#060E20' },
          },
          {
            id: 'offline-topo-layer',
            type: 'raster',
            source: 'offline-topo',
            paint: { 'raster-opacity': 0.85 },
          },
        ],
      },
      center: points[0] ? [points[0].lon, points[0].lat] : [116.52, -8.36],
      zoom: 12,
      attributionControl: false,
    });

    instance.on('load', () => {
      instance.addSource('raceday-route', {
        type: 'geojson',
        data: {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: points.map((p) => [p.lon, p.lat]),
          },
        },
      });
      instance.addLayer({
        id: 'raceday-route-casing',
        type: 'line',
        source: 'raceday-route',
        paint: { 'line-color': '#060E20', 'line-width': 6 },
      });
      instance.addLayer({
        id: 'raceday-route-line',
        type: 'line',
        source: 'raceday-route',
        paint: { 'line-color': '#22C55E', 'line-width': 3.5 },
      });
      if (bounds) {
        instance.fitBounds(bounds, { padding: 28, duration: 0, maxZoom: 14 });
      }
    });

    mapInstance = instance;
    return () => {
      gpsMarker?.remove();
      gpsMarker = null;
      instance.remove();
      mapInstance = null;
    };
  });

  // Update live blue GPS dot on MapLibre map when active
  $effect(() => {
    const fix = gpsFix;
    const map = mapInstance;
    if (!map || !fix) return;
    if (!gpsMarker) {
      const dot = document.createElement('div');
      dot.className = 'h-4 w-4 rounded-full border-2 border-white bg-[#38BDF8]';
      gpsMarker = new maplibregl.Marker({ element: dot }).setLngLat([fix.lon, fix.lat]).addTo(map);
    } else {
      gpsMarker.setLngLat([fix.lon, fix.lat]);
    }
  });

  onMount(() => {
    loadSession();
    const info = readRaceDayEmergencyInfo();
    bibNumber = info.bibNumber;
    sosContact = info.sosContact;
    void refreshCachedTileCount();

    const clockInterval = setInterval(() => {
      nowMs = Date.now();
    }, 1000);

    const onOnline = () => (isOnline = true);
    const onOffline = () => (isOnline = false);
    const onVisibility = () => {
      if (document.hidden) {
        stopGpsWatch();
      } else if (gpsEnabled) {
        startGpsWatch();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (exitConfirmOpen) {
          exitConfirmOpen = false;
        } else {
          handleRequestExit();
        }
      }
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      clearInterval(clockInterval);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('keydown', onKeyDown);
    };
  });

  onDestroy(() => {
    stopGpsWatch();
    void wakeLockSentinel?.release().catch(() => undefined);
    gpsMarker?.remove();
    mapInstance?.remove();
  });
</script>

<!-- Dedicated Always-Dark OLED (#060E20) Race-Day Companion Layout -->
<div
  role="dialog"
  aria-modal="true"
  aria-label={localeStore.t('Offline Race-Day Companion', 'Mode Hari H Offline')}
  class="fixed inset-0 z-50 flex flex-col overflow-y-auto overscroll-contain bg-[#060E20] text-[#F8FAFC] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
>
  <!-- Top Compact Telemetry Bar -->
  <header class="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-slate-800 bg-[#060E20]/95 px-3.5 py-2.5 backdrop-blur">
    <div class="min-w-0">
      <div class="flex items-center gap-1.5">
        <span
          class="h-2 w-2 rounded-full {isOnline ? 'bg-emerald-400' : 'bg-amber-400'}"
          aria-hidden="true"
        ></span>
        <span class="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          {isOnline
            ? localeStore.t('RACE-DAY MODE · ONLINE', 'MODE HARI H · ONLINE')
            : localeStore.t('RACE-DAY MODE · OFFLINE', 'MODE HARI H · OFFLINE')}
        </span>
      </div>
      <h1 class="truncate font-sans text-sm font-bold text-white">{courseTitle}</h1>
    </div>

    <div class="flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        onclick={toggleGps}
        aria-pressed={gpsEnabled}
        class="inline-flex h-8 items-center gap-1 rounded-md border px-2 font-mono text-[11px] font-semibold transition-colors {gpsEnabled
          ? 'border-sky-400 bg-sky-500/20 text-sky-300'
          : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'}"
      >
        <span class="material-symbols-outlined text-[15px]" aria-hidden="true">my_location</span>
        <span>GPS</span>
      </button>

      <button
        type="button"
        onclick={toggleWakeLock}
        aria-pressed={wakeLockActive}
        title={localeStore.t('Keep screen awake', 'Jaga layar tetap menyala')}
        class="inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors {wakeLockActive
          ? 'border-amber-400 bg-amber-500/20 text-amber-300'
          : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'}"
      >
        <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
          {wakeLockActive ? 'light_mode' : 'bedtime'}
        </span>
      </button>

      <button
        type="button"
        onclick={handleRequestExit}
        aria-label={localeStore.t('Exit Race-Day Mode', 'Keluar Mode Hari H')}
        class="inline-flex h-8 items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 font-mono text-[11px] font-semibold text-slate-200 hover:border-slate-500"
      >
        <span class="material-symbols-outlined text-[15px]" aria-hidden="true">close</span>
        <span>{localeStore.t('Exit', 'Tutup')}</span>
      </button>
    </div>
  </header>

  <div class="mx-auto w-full max-w-xl flex-1 space-y-3.5 px-3.5 py-4">
    <!-- Off-Course Alert Banner (when GPS enabled & > 100m from GPX track) -->
    {#if gpsFix?.isOffCourse}
      <div
        role="alert"
        class="flex items-center justify-between gap-2 rounded-md border border-red-500 bg-red-950/80 px-3.5 py-2.5 text-red-200"
      >
        <div class="flex items-center gap-2">
          <span class="material-symbols-outlined text-[20px] text-red-400" aria-hidden="true">warning</span>
          <div>
            <div class="font-mono text-xs font-bold uppercase tracking-wider text-red-300">
              {localeStore.t('OFF COURSE ALERT', 'PERINGATAN KELUAR JALUR')}
            </div>
            <div class="font-sans text-xs">
              {Math.round(gpsFix.offCourseMeters)}m {localeStore.t('away from GPX route', 'dari jalur GPX')}
            </div>
          </div>
        </div>
      </div>
    {/if}

    <!-- Live Elapsed Clock & Ahead/Behind Delta + Lock-Screen Target Strip -->
    <section class="rounded-lg border border-slate-800 bg-[#0B1528] p-4 space-y-3">
      <div class="flex items-center justify-between gap-2">
        <div>
          <div class="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            {localeStore.t('ELAPSED RACE CLOCK', 'WAKTU LOMBA BERJALAN')}
          </div>
          <div class="mt-0.5 font-display text-5xl font-bold tracking-tight tabular-nums text-white leading-none">
            {formatHms(elapsedSec)}
          </div>
        </div>

        <div class="text-right">
          <div class="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            {localeStore.t('VS PLAN', 'VS RENCANA')}
            {#if liveStatus.aheadBehindSource}
              · {liveStatus.aheadBehindSource.toUpperCase()}
            {/if}
          </div>
          <div
            class="mt-1 inline-block rounded border px-2.5 py-1 font-mono text-sm font-bold tabular-nums {liveStatus.aheadBehindSec === null
              ? 'border-slate-700 bg-slate-900 text-slate-400'
              : liveStatus.aheadBehindSec <= 120
                ? 'border-emerald-500/50 bg-emerald-950/60 text-emerald-300'
                : liveStatus.aheadBehindSec <= 900
                  ? 'border-amber-500/50 bg-amber-950/60 text-amber-300'
                  : 'border-red-500/50 bg-red-950/60 text-red-300'}"
          >
            {formatSignedDelta(liveStatus.aheadBehindSec)}
          </div>
        </div>
      </div>

      <!-- Lock-Screen 3-Col Target Strip: Goal / Finish Clock / Base Pace -->
      <div class="grid grid-cols-3 gap-2 font-mono tabular-nums">
        <div class="rounded border border-slate-800 bg-[#060E20] px-2.5 py-1.5">
          <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-slate-400">
            {localeStore.t('GOAL TIME', 'TARGET WAKTU')}
          </div>
          <div class="mt-0.5 text-sm font-bold text-white">
            {formatDuration(paceResult.targetTotalSec, { compact: true })}
          </div>
        </div>
        <div class="rounded border border-slate-800 bg-[#060E20] px-2.5 py-1.5">
          <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-slate-400">
            {localeStore.t('FINISH CLOCK', 'JAM FINIS')}
          </div>
          <div class="mt-0.5 text-sm font-bold text-emerald-300">
            {startTimeISO ? formatClockTime(startTimeISO, paceResult.targetTotalSec) : '—'}
          </div>
        </div>
        <div class="rounded border border-slate-800 bg-[#060E20] px-2.5 py-1.5">
          <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-slate-400">
            {localeStore.t('BASE PACE', 'PACE DASAR')}
          </div>
          <div class="mt-0.5 text-sm font-bold text-sky-300">
            {formatPace(paceResult.baseFlatPaceSecPerKm)}
          </div>
        </div>
      </div>

      <div class="flex items-center justify-between gap-2 border-t border-slate-800 pt-3">
        {#if startedAtMs === null}
          <button
            type="button"
            onclick={startRace}
            class="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-4 font-sans text-sm font-bold text-white hover:bg-emerald-500 transition-colors"
          >
            <span class="material-symbols-outlined text-[18px]" aria-hidden="true">play_arrow</span>
            <span>{localeStore.t('Start Race Clock', 'Mulai Waktu Lomba')}</span>
          </button>
        {:else}
          <div class="font-mono text-[11px] tabular-nums text-slate-400">
            CP {liveStatus.completedCount}/{liveStatus.totalLegs} · {localeStore.t('Clock running', 'Waktu berjalan')}
          </div>
          <button
            type="button"
            onclick={resetSession}
            class="rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold {confirmReset
              ? 'border-red-500 bg-red-950 text-red-300'
              : 'border-slate-700 bg-slate-900 text-slate-300'}"
          >
            {confirmReset ? localeStore.t('Confirm Reset?', 'Yakin Reset?') : localeStore.t('Reset', 'Reset')}
          </button>
        {/if}
      </div>
    </section>

    <!-- Active Aid-Station Rest Timer (when checked in at a WS and not yet departed) -->
    {#if liveStatus.activeRestCheckIn}
      {@const overtime = liveStatus.activeRestRemainingSec < 0}
      <section
        class="rounded-lg border p-4 {overtime
          ? 'border-amber-500 bg-amber-950/50'
          : 'border-emerald-500/60 bg-emerald-950/40'}"
      >
        <div class="flex items-center justify-between gap-2">
          <div>
            <div class="font-mono text-[10px] font-semibold uppercase tracking-wider {overtime ? 'text-amber-300' : 'text-emerald-300'}">
              {localeStore.t('AID-STATION REST TIMER', 'TIMER ISTIRAHAT WS')} · {liveStatus.activeRestCheckIn.name}
            </div>
            <div class="mt-0.5 font-display text-4xl font-bold tabular-nums text-white leading-none">
              {overtime ? '+' : ''}{formatHms(Math.abs(liveStatus.activeRestRemainingSec))}
              <span class="ml-1 font-mono text-xs font-normal text-slate-300">
                {overtime ? localeStore.t('OVERTIME', 'LEWAT BATAS') : localeStore.t('LEFT', 'TERSISA')}
              </span>
            </div>
          </div>
          <button
            type="button"
            onclick={handleDepartAidStation}
            class="inline-flex h-11 items-center gap-1.5 rounded-md bg-white px-3.5 font-sans text-xs font-bold text-slate-950 hover:bg-slate-200"
          >
            <span class="material-symbols-outlined text-[16px]" aria-hidden="true">directions_run</span>
            <span>{localeStore.t('Depart WS', 'Lanjut Lari')}</span>
          </button>
        </div>
      </section>
    {/if}

    <!-- Next Checkpoint Hero Card (Big-Thumb Check-In) -->
    {#if liveStatus.nextLeg}
      {@const next = liveStatus.nextLeg}
      <section class="rounded-lg border border-slate-800 bg-[#0B1528] p-4 space-y-3">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="font-mono text-[10px] font-semibold uppercase tracking-wider text-orange-400">
              {localeStore.t('NEXT CHECKPOINT', 'CHECKPOINT BERIKUTNYA')} · KM {next.toKm.toFixed(1)}
            </div>
            <h2 class="mt-0.5 truncate font-display text-3xl font-bold uppercase tracking-tight text-white leading-tight">
              {next.toName}
            </h2>
          </div>
          <div class="shrink-0 text-right font-mono tabular-nums">
            <div class="text-lg font-bold text-emerald-400">
              {formatMetric(liveStatus.remainingKmToNext, 1, ' km')}
            </div>
            <div class="text-xs text-slate-400">
              +{liveStatus.remainingGainMToNext ?? Math.round(next.gainM)} m
            </div>
          </div>
        </div>

        <div class="grid grid-cols-3 gap-2 font-mono tabular-nums">
          <div class="rounded border border-slate-800 bg-[#060E20] px-2.5 py-2">
            <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-slate-400">
              {localeStore.t('TARGET ETA', 'TARGET ETA')}
            </div>
            <div class="mt-0.5 text-sm font-bold text-white">
              {startTimeISO ? formatClockTime(startTimeISO, next.arrivalSec) : formatDuration(next.arrivalSec, { compact: true })}
            </div>
          </div>

          <div class="rounded border border-slate-800 bg-[#060E20] px-2.5 py-2">
            <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-slate-400">
              {localeStore.t('COT BUFFER', 'SISA COT')}
            </div>
            <div
              class="mt-0.5 text-sm font-bold {liveStatus.liveCotStatus === 'safe'
                ? 'text-emerald-400'
                : liveStatus.liveCotStatus === 'tight'
                  ? 'text-amber-400'
                  : liveStatus.liveCotStatus === 'missed'
                    ? 'text-red-400'
                    : 'text-slate-400'}"
            >
              {liveStatus.liveCotBufferSec !== null ? formatCotMargin(liveStatus.liveCotBufferSec) : '—'}
            </div>
          </div>

          <div class="rounded border border-slate-800 bg-[#060E20] px-2.5 py-2">
            <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-slate-400">
              {localeStore.t('CARRY', 'BAWAAN')}
            </div>
            <div class="mt-0.5 text-sm font-bold text-sky-300">
              {#if nextLegNutrition}
                {nextLegNutrition.gelsCount}g · {(nextLegNutrition.fluidsMl / 1000).toFixed(1)}L
              {:else}
                —
              {/if}
            </div>
          </div>
        </div>

        {#if nextLegWaypoint?.note}
          <div class="rounded border border-slate-800 bg-[#060E20] px-3 py-2 font-sans text-xs text-amber-200">
            <span class="font-mono text-[10px] font-bold uppercase text-amber-400">NOTE:</span>
            {nextLegWaypoint.note}
          </div>
        {/if}

        <button
          type="button"
          onclick={handleCheckInNext}
          class="inline-flex h-12 w-full items-center justify-center gap-2 rounded-md bg-emerald-600 px-4 font-sans text-sm font-bold text-white hover:bg-emerald-500 active:scale-[0.99] transition-all"
        >
          <span class="material-symbols-outlined text-[20px]" aria-hidden="true">check_circle</span>
          <span>
            {next.waypointType === 'finish'
              ? localeStore.t('Crossed Finish Line', 'Tiba di Garis Finis')
              : `${localeStore.t('Arrived at', 'Tiba di')} ${next.toName}`}
          </span>
        </button>
      </section>
    {:else if liveStatus.isFinished}
      <section class="rounded-lg border border-emerald-500/60 bg-emerald-950/40 p-5 text-center">
        <span class="material-symbols-outlined text-4xl text-emerald-400" aria-hidden="true">emoji_events</span>
        <h2 class="mt-1 font-display text-3xl font-bold uppercase text-white">
          {localeStore.t('RACE COMPLETE', 'LOMBA SELESAI')}
        </h2>
        <p class="mt-1 font-mono text-sm text-emerald-300">
          {formatHms(elapsedSec)} · {formatSignedDelta(liveStatus.aheadBehindSec)}
        </p>
      </section>
    {/if}

    <!-- Offline GPS Radar + Optional Cached Topo Map -->
    <section class="rounded-lg border border-slate-800 bg-[#0B1528] p-3.5 space-y-2.5">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          {showLiveMap
            ? localeStore.t('OFFLINE TOPO MAP', 'PETA TOPO OFFLINE')
            : localeStore.t('BATTERY-SAVER GPS RADAR', 'RADAR GPS HEMAT BATERAI')}
        </div>
        <div class="flex items-center gap-1.5">
          <button
            type="button"
            onclick={() => (showLiveMap = !showLiveMap)}
            class="rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-[10px] font-semibold text-slate-200 hover:border-slate-500"
          >
            {showLiveMap
              ? localeStore.t('Use SVG Radar', 'Pakai Radar SVG')
              : localeStore.t('Open Topo Map', 'Buka Peta Topo')}
          </button>

          <button
            type="button"
            disabled={isCachingTiles || !isOnline}
            onclick={downloadCorridorTiles}
            class="inline-flex items-center gap-1 rounded border border-emerald-500/50 bg-emerald-950/60 px-2 py-1 font-mono text-[10px] font-semibold text-emerald-300 hover:bg-emerald-900/60 disabled:opacity-45"
          >
            <span class="material-symbols-outlined text-[13px]" aria-hidden="true">download</span>
            <span>
              {#if isCachingTiles}
                {cacheProgress.done}/{cacheProgress.total}
              {:else}
                {localeStore.t('Cache Map', 'Simpan Peta')} ({cachedTileCount > 0 ? `${cachedTileCount}` : `${corridorUrls.length}`})
              {/if}
            </span>
          </button>
        </div>
      </div>

      {#if gpsFix}
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-sky-300">
          <span>GPS KM {gpsFix.snappedKm.toFixed(2)}</span>
          <span>· ±{gpsFix.accuracyM !== null ? Math.round(gpsFix.accuracyM) : '—'}m</span>
          <span>· {Math.round(gpsFix.offCourseMeters)}m {localeStore.t('from line', 'dari jalur')}</span>
        </div>
      {:else if gpsError}
        <p class="font-sans text-xs text-amber-300">{gpsError}</p>
      {:else if gpsEnabled}
        <p class="font-mono text-[11px] text-slate-400">
          {localeStore.t('Acquiring GPS satellite fix (works offline)…', 'Mencari sinyal satelit GPS (berfungsi offline)…')}
        </p>
      {/if}

      {#if cacheStatusMsg}
        <p class="font-mono text-[10px] text-emerald-300">{cacheStatusMsg}</p>
      {/if}

      {#if showLiveMap}
        <div
          bind:this={mapContainerEl}
          class="h-[220px] w-full overflow-hidden rounded border border-slate-800 bg-[#060E20]"
        ></div>
      {:else if radarData}
        <svg
          viewBox="0 0 {radarData.W} {radarData.H}"
          class="h-[175px] w-full rounded border border-slate-800 bg-[#060E20]"
          role="img"
          aria-label="Offline course radar"
        >
          <polyline
            points={radarData.polyline}
            fill="none"
            stroke="#22C55E"
            stroke-width="2.5"
            stroke-linejoin="round"
            stroke-linecap="round"
          />
          {#each radarData.cpPins as pin (pin.index)}
            <circle
              cx={pin.x}
              cy={pin.y}
              r={pin.isNext ? 5.5 : 3.5}
              fill={pin.isDone ? '#22C55E' : pin.isNext ? '#F97316' : '#64748B'}
              stroke="#060E20"
              stroke-width="1.5"
            />
          {/each}
          {#if radarData.gpsPoint}
            <circle
              cx={radarData.gpsPoint.x}
              cy={radarData.gpsPoint.y}
              r="9"
              fill="#38BDF8"
              fill-opacity="0.25"
            />
            <circle
              cx={radarData.gpsPoint.x}
              cy={radarData.gpsPoint.y}
              r="4.5"
              fill="#38BDF8"
              stroke="#FFFFFF"
              stroke-width="1.5"
            />
          {/if}
        </svg>
      {/if}
    </section>

    <!-- Mini Course Elevation Silhouette (Lock-Screen Course Profile) -->
    {#if elevationSilhouette}
      <section class="rounded-lg border border-slate-800 bg-[#0B1528] p-3.5 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <span class="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            {localeStore.t('ELEVATION PROFILE', 'PROFIL ELEVASI')}
          </span>
          <span class="font-mono text-[10px] tabular-nums text-amber-300">
            {localeStore.t('Peak', 'Puncak')} {elevationSilhouette.maxEleM}m · {elevationSilhouette.totalKm.toFixed(1)} km
          </span>
        </div>
        <svg
          viewBox="0 0 {elevationSilhouette.width} {elevationSilhouette.height}"
          class="h-[78px] w-full rounded border border-slate-800 bg-[#060E20]"
          role="img"
          aria-label="Course elevation silhouette"
        >
          <path d={elevationSilhouette.areaPath} fill="#22C55E" fill-opacity="0.16" />
          <polyline
            points={elevationSilhouette.linePoints}
            fill="none"
            stroke="#22C55E"
            stroke-width="2"
            stroke-linejoin="round"
          />
          {#each elevationSilhouette.cpDots as dot (dot.legIndex)}
            <circle
              cx={dot.x}
              cy={dot.y}
              r={dot.isNext ? 4 : 2.6}
              fill={dot.isDone ? '#22C55E' : dot.isNext ? '#F97316' : '#64748B'}
              stroke="#060E20"
              stroke-width="1"
            />
          {/each}
          {#if elevationSilhouette.runnerX !== null && elevationSilhouette.runnerY !== null}
            <circle
              cx={elevationSilhouette.runnerX}
              cy={elevationSilhouette.runnerY}
              r="4.5"
              fill="#38BDF8"
              stroke="#FFFFFF"
              stroke-width="1.5"
            />
          {/if}
        </svg>
      </section>
    {/if}

    <!-- Fueling & Intake Cadence Strip (Lock-Screen Fueling Essentials) -->
    {#if nutritionPlan || nutritionTargets}
      <section class="rounded-lg border border-slate-800 bg-[#0B1528] p-3.5 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <span class="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            {localeStore.t('FUELING & INTAKE CADENCE', 'TARGET NUTRISI & JADWAL ASUPAN')}
          </span>
          {#if nutritionPlan}
            <span class="font-mono text-[10px] tabular-nums text-emerald-300">
              {nutritionPlan.totalGels} {localeStore.t('gels', 'gel')} · {nutritionPlan.totalSaltCaps} {localeStore.t('salt', 'garam')}
            </span>
          {/if}
        </div>
        <div class="grid grid-cols-3 gap-2 font-mono tabular-nums">
          <div class="rounded border border-slate-800 bg-[#060E20] px-2.5 py-1.5">
            <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-slate-400">
              {localeStore.t('CARBS', 'KARBO')}
            </div>
            <div class="mt-0.5 text-xs font-bold text-amber-300">
              {nutritionTargets ? `${nutritionTargets.carbsPerHr} g/hr` : '—'}
            </div>
          </div>
          <div class="rounded border border-slate-800 bg-[#060E20] px-2.5 py-1.5">
            <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-slate-400">
              {localeStore.t('FLUIDS', 'CAIRAN')}
            </div>
            <div class="mt-0.5 text-xs font-bold text-sky-300">
              {nutritionTargets ? `${nutritionTargets.fluidsMlPerHr} ml/hr` : '—'}
            </div>
          </div>
          <div class="rounded border border-slate-800 bg-[#060E20] px-2.5 py-1.5">
            <div class="font-sans text-[9px] font-semibold uppercase tracking-wider text-slate-400">
              {localeStore.t('SODIUM', 'NATRIUM')}
            </div>
            <div class="mt-0.5 text-xs font-bold text-emerald-300">
              {nutritionTargets ? `${nutritionTargets.sodiumMgPerHr} mg/hr` : '—'}
            </div>
          </div>
        </div>
        {#if nutritionPlan?.cadence}
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded border border-slate-800/80 bg-[#060E20] px-2.5 py-1.5 font-mono text-[10px] tabular-nums text-slate-300">
            {#if nutritionPlan.cadence.gelEveryMin !== null}
              <span>Gel q{nutritionPlan.cadence.gelEveryMin}m</span>
            {/if}
            <span>· {localeStore.t('Sip', 'Minum')} {nutritionPlan.cadence.sipMlPer15Min}ml/15m</span>
            {#if nutritionPlan.cadence.saltEveryMin !== null}
              <span>· {localeStore.t('Salt', 'Garam')} q{nutritionPlan.cadence.saltEveryMin}m</span>
            {/if}
          </div>
        {/if}
      </section>
    {/if}

    <!-- Enriched Checkpoint Split Table (CP | KM | +D | ETA | COT Buffer) -->
    <section class="rounded-lg border border-slate-800 bg-[#0B1528] p-3.5">
      <div class="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
        <span class="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          {localeStore.t('CHECKPOINT SPLITS & COT', 'SPLIT CHECKPOINT & COT')} ({liveStatus.completedCount}/{liveStatus.totalLegs})
        </span>
        {#if checkIns.length > 0}
          <button
            type="button"
            onclick={undoLastCheckIn}
            class="font-mono text-[10px] font-semibold text-amber-300 hover:underline"
          >
            {localeStore.t('Undo Last', 'Batalkan Terakhir')}
          </button>
        {/if}
      </div>

      <div class="mt-2 grid grid-cols-[minmax(0,1fr)_52px_68px_54px] gap-1.5 pb-1 font-mono text-[9px] font-semibold uppercase tracking-wider text-slate-500">
        <span>CP</span>
        <span class="text-right">KM / +D</span>
        <span class="text-right">{localeStore.t('ETA / ACT', 'ETA / AKT')}</span>
        <span class="text-right">COT</span>
      </div>

      <div class="divide-y divide-slate-800/80 font-mono text-xs tabular-nums">
        {#each paceResult.legs as leg (leg.index)}
          {@const ci = checkIns.find((c) => c.legIndex === leg.index)}
          {@const isNext = liveStatus.nextLeg?.index === leg.index}
          <div class="grid grid-cols-[minmax(0,1fr)_52px_68px_54px] items-center gap-1.5 py-2 {isNext ? 'text-white font-semibold' : ci ? 'text-emerald-300' : 'text-slate-400'}">
            <div class="flex items-center gap-1.5 min-w-0">
              <span class="material-symbols-outlined text-[14px] shrink-0" aria-hidden="true">
                {ci ? 'check_circle' : isNext ? 'arrow_forward' : 'radio_button_unchecked'}
              </span>
              <span class="truncate font-sans text-xs">{leg.toName}</span>
            </div>
            <div class="text-right text-[10px] leading-tight text-slate-400">
              <div>{leg.toKm.toFixed(1)}k</div>
              <div class="text-[9px] text-slate-500">+{Math.round(leg.gainM)}m</div>
            </div>
            <div class="text-right text-[11px] leading-tight">
              {#if ci}
                <div class="text-emerald-300">{formatDuration(ci.arrivedElapsedSec, { compact: true })}</div>
                <div class="text-[9px] {ci.arrivedElapsedSec - leg.arrivalSec <= 120 ? 'text-emerald-400' : 'text-amber-400'}">
                  {formatSignedDelta(ci.arrivedElapsedSec - leg.arrivalSec)}
                </div>
              {:else}
                <div>
                  {startTimeISO ? formatClockTime(startTimeISO, leg.arrivalSec) : formatDuration(leg.arrivalSec, { compact: true })}
                </div>
                <div class="text-[9px] text-slate-500">
                  {formatDuration(leg.arrivalSec, { compact: true })}
                </div>
              {/if}
            </div>
            <div
              class="text-right text-[10px] font-semibold {leg.cotStatus === 'safe'
                ? 'text-emerald-400'
                : leg.cotStatus === 'tight'
                  ? 'text-amber-400'
                  : leg.cotStatus === 'missed'
                    ? 'text-red-400'
                    : 'text-slate-600'}"
            >
              {leg.cotMarginSec !== null ? formatCotMargin(leg.cotMarginSec) : '—'}
            </div>
          </div>
        {/each}
      </div>
    </section>

    <!-- Bib # & SOS / ICE Contact Footer (Lock-Screen Safety Strip) -->
    <section class="rounded-lg border border-slate-800 bg-[#0B1528] p-3.5">
      <div class="flex items-center justify-between gap-2">
        <span class="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          {localeStore.t('BIB # & SOS / ICE CONTACT', 'NOMOR BIB & KONTAK DARURAT (ICE)')}
        </span>
        <button
          type="button"
          onclick={() => (editingEmergency = !editingEmergency)}
          class="font-mono text-[10px] font-semibold text-sky-300 hover:underline"
        >
          {editingEmergency ? localeStore.t('Cancel', 'Batal') : localeStore.t('Edit', 'Ubah')}
        </button>
      </div>

      {#if editingEmergency}
        <div class="mt-2.5 space-y-2">
          <div class="grid grid-cols-[110px_minmax(0,1fr)] gap-2">
            <div>
              <label for="raceday-bib" class="block font-mono text-[9px] uppercase text-slate-400">
                BIB #
              </label>
              <input
                id="raceday-bib"
                type="text"
                bind:value={bibNumber}
                placeholder="1042"
                class="mt-0.5 h-8 w-full rounded border border-slate-700 bg-[#060E20] px-2 font-mono text-xs text-white focus:border-sky-400 focus:outline-none"
              />
            </div>
            <div>
              <label for="raceday-sos" class="block font-mono text-[9px] uppercase text-slate-400">
                SOS / ICE
              </label>
              <input
                id="raceday-sos"
                type="text"
                bind:value={sosContact}
                placeholder="+62 812-xxxx-xxxx (Name)"
                class="mt-0.5 h-8 w-full rounded border border-slate-700 bg-[#060E20] px-2 font-mono text-xs text-white focus:border-sky-400 focus:outline-none"
              />
            </div>
          </div>
          <button
            type="button"
            onclick={saveEmergencyInfo}
            class="inline-flex h-8 items-center rounded bg-emerald-600 px-3 font-mono text-[11px] font-bold text-white hover:bg-emerald-500"
          >
            {localeStore.t('Save Locally', 'Simpan Lokal')}
          </button>
        </div>
      {:else}
        <div class="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-xs tabular-nums">
          <span class="text-slate-300">
            BIB: <strong class="text-white">{bibNumber || '—'}</strong>
          </span>
          <span class="text-slate-300">
            ICE: <strong class="text-amber-300">{sosContact || '—'}</strong>
          </span>
        </div>
      {/if}
    </section>
  </div>

  <!-- Safe Exit Confirmation Modal (when Race Clock is Running) -->
  {#if exitConfirmOpen}
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="raceday-exit-title"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4"
    >
      <div class="w-full max-w-sm rounded-lg border border-slate-700 bg-[#0B1528] p-4 space-y-3.5">
        <div class="flex items-start gap-2.5">
          <span class="material-symbols-outlined text-amber-400 text-[22px] shrink-0" aria-hidden="true">timer</span>
          <div>
            <h2 id="raceday-exit-title" class="font-sans text-sm font-bold text-white">
              {localeStore.t('Race Clock is Running', 'Waktu Lomba Sedang Berjalan')}
            </h2>
            <p class="mt-1 font-sans text-xs text-slate-300">
              {localeStore.t(
                'Keep the clock ticking in the background (you can resume anytime from the banner), or stop and end this race session.',
                'Biarkan waktu tetap berjalan di latar belakang (bisa dilanjutkan kapan saja dari banner), atau hentikan dan akhiri sesi lomba ini.',
              )}
            </p>
          </div>
        </div>

        <div class="space-y-2">
          <button
            type="button"
            onclick={handleMinimizeKeepRunning}
            class="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-3 font-sans text-xs font-bold text-white hover:bg-emerald-500"
          >
            <span class="material-symbols-outlined text-[16px]" aria-hidden="true">minimize</span>
            <span>{localeStore.t('Keep Running (Minimize)', 'Biarkan Berjalan (Minimalkan)')}</span>
          </button>

          <button
            type="button"
            onclick={handleStopAndEndRace}
            class="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-md border border-red-500/70 bg-red-950/70 px-3 font-sans text-xs font-bold text-red-200 hover:bg-red-900/70"
          >
            <span class="material-symbols-outlined text-[16px]" aria-hidden="true">stop_circle</span>
            <span>{localeStore.t('Stop & End Race (Clear Clock)', 'Hentikan & Akhiri Lomba (Reset)')}</span>
          </button>

          <button
            type="button"
            onclick={() => (exitConfirmOpen = false)}
            class="inline-flex h-9 w-full items-center justify-center rounded-md border border-slate-700 bg-slate-900 px-3 font-mono text-[11px] font-semibold text-slate-300 hover:border-slate-500"
          >
            {localeStore.t('Stay in Race-Day Mode', 'Tetap di Mode Hari H')}
          </button>
        </div>
      </div>
    </div>
  {/if}
</div>
