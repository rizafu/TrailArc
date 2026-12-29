<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import * as echarts from 'echarts/core';
  import { LineChart } from 'echarts/charts';
  import {
    AxisPointerComponent,
    GridComponent,
    MarkAreaComponent,
    MarkLineComponent,
    MarkPointComponent,
    TooltipComponent,
    VisualMapPiecewiseComponent,
  } from 'echarts/components';
  import { CanvasRenderer } from 'echarts/renderers';
  import type {
    CotStatus,
    PaceStrategyResult,
    PlanWaypoint,
    ResampledPoint,
    TopClimb,
  } from '../types/domain.ts';
  import {
    computeNightBands,
    formatClockTime,
    formatElevation,
    formatGrade,
    formatPace,
    interpolatePointAtKm,
  } from '../engine/index.ts';
  import { localeStore } from '../stores/locale.svelte.ts';

  echarts.use([
    LineChart,
    GridComponent,
    TooltipComponent,
    MarkLineComponent,
    MarkPointComponent,
    MarkAreaComponent,
    AxisPointerComponent,
    VisualMapPiecewiseComponent,
    CanvasRenderer,
  ]);

  interface Props {
    points: ResampledPoint[];
    waypoints: PlanWaypoint[];
    topClimbs?: TopClimb[];
    paceResult: PaceStrategyResult | null;
    startTimeISO: string | null;
    isDark: boolean;
    hoveredKm: number | null;
    isVisible?: boolean;
    suppressTooltip?: boolean;
    onHoverKm: (km: number | null) => void;
    onAddWaypointAtKm: (km: number) => void;
    onEditWaypoint: (waypointId: string) => void;
  }

  let {
    points,
    waypoints,
    topClimbs = [],
    paceResult,
    startTimeISO,
    isDark,
    hoveredKm,
    isVisible = true,
    suppressTooltip = false,
    onHoverKm,
    onAddWaypointAtKm,
    onEditWaypoint,
  }: Props = $props();

  let sectionEl: HTMLElement | null = null;
  let chartEl: HTMLDivElement | null = null;
  let chart: echarts.ECharts | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let pointerInsideChart = false;
  let markPointClickedAt = 0;
  let isCompact = $state(typeof window !== 'undefined' ? window.innerWidth < 1024 : false);
  let showSlopeColors = $state(false);
  let showTopClimbs = $state(true);
  let focusedLegIndex = $state<number | null>(null);
  let isExpanded = $state(false);
  let enteredNativeFullscreen = false;
  let lastTotalDistKey = 0;

  interface LockableOrientation {
    lock?: (orientation: 'landscape' | 'portrait' | 'any') => Promise<void>;
    unlock?: () => void;
  }

  function unlockOrientationSafe() {
    if (typeof screen === 'undefined') return;
    try {
      const orientation = screen.orientation as unknown as LockableOrientation | undefined;
      orientation?.unlock?.();
    } catch {
      // Orientation unlock unsupported on this platform
    }
  }

  async function enterExpanded() {
    isExpanded = true;
    enteredNativeFullscreen = false;
    if (typeof window === 'undefined') return;
    const isTouchPhone =
      window.innerWidth < 1024 || Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    // On mobile/Android, enter native fullscreen + lock landscape (like COROS native app).
    // On desktop, the fixed full-viewport overlay avoids jarring OS fullscreen transitions.
    if (
      isTouchPhone &&
      sectionEl &&
      typeof sectionEl.requestFullscreen === 'function' &&
      !document.fullscreenElement
    ) {
      try {
        await sectionEl.requestFullscreen();
        if (document.fullscreenElement === sectionEl) {
          enteredNativeFullscreen = true;
        }
        if (typeof screen !== 'undefined') {
          const orientation = screen.orientation as unknown as LockableOrientation | undefined;
          await orientation?.lock?.('landscape');
        }
      } catch {
        // Fallback cleanly to fixed full-viewport overlay (e.g. iOS Safari or denied fullscreen)
        enteredNativeFullscreen = false;
      }
    }
    requestAnimationFrame(() => chart?.resize());
  }

  async function exitExpanded() {
    isExpanded = false;
    enteredNativeFullscreen = false;
    unlockOrientationSafe();
    if (typeof document !== 'undefined') {
      if (document.body.style.overflow === 'hidden') {
        document.body.style.overflow = '';
      }
      if (document.fullscreenElement) {
        try {
          await document.exitFullscreen();
        } catch {
          // Ignore if already exited
        }
      }
    }
    if (typeof window !== 'undefined') {
      requestAnimationFrame(() => chart?.resize());
    }
  }

  function toggleExpanded() {
    if (isExpanded) {
      void exitExpanded();
    } else {
      void enterExpanded();
    }
  }

  $effect(() => {
    if (typeof document === 'undefined' || !isExpanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        void exitExpanded();
      }
    };
    const onFullscreenChange = () => {
      if (document.fullscreenElement === sectionEl) {
        enteredNativeFullscreen = true;
      } else if (enteredNativeFullscreen && !document.fullscreenElement && isExpanded) {
        isExpanded = false;
        enteredNativeFullscreen = false;
        unlockOrientationSafe();
        if (document.body.style.overflow === 'hidden') {
          document.body.style.overflow = '';
        }
      }
      requestAnimationFrame(() => chart?.resize());
    };
    const onOrientationChange = () => {
      requestAnimationFrame(() => chart?.resize());
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('orientationchange', onOrientationChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('orientationchange', onOrientationChange);
      unlockOrientationSafe();
    };
  });

  const SLOPE_LEGEND = [
    { label: '<-12%', color: '#6366F1' },
    { label: '-12..-5%', color: '#0284C7' },
    { label: '±5%', color: '#15803D' },
    { label: '+5..12%', color: '#F97316' },
    { label: '>+12%', color: '#DC2626' },
  ];

  const totalDistKm = $derived(
    points.length > 0 ? points[points.length - 1]!.cumDistMeters / 1000 : 0,
  );

  const legs = $derived(paceResult?.feasible ? paceResult.legs : []);
  const activeLeg = $derived(
    focusedLegIndex !== null && focusedLegIndex >= 0 && focusedLegIndex < legs.length
      ? legs[focusedLegIndex]!
      : null,
  );

  $effect(() => {
    const key = Math.round(totalDistKm * 10);
    if (key !== lastTotalDistKey) {
      lastTotalDistKey = key;
      focusedLegIndex = null;
    } else if (focusedLegIndex !== null && focusedLegIndex >= legs.length) {
      focusedLegIndex = null;
    }
  });

  function stepLeg(delta: -1 | 1) {
    if (legs.length === 0) return;
    let next: number | null;
    if (focusedLegIndex === null) {
      next = delta > 0 ? 0 : legs.length - 1;
    } else {
      const candidate = focusedLegIndex + delta;
      if (candidate < 0 || candidate >= legs.length) {
        next = null;
      } else {
        next = candidate;
      }
    }
    focusedLegIndex = next;
    const targetLeg = next !== null ? legs[next] : null;
    onHoverKm(targetLeg ? targetLeg.toKm : null);
  }

  function resetLegZoom() {
    focusedLegIndex = null;
    onHoverKm(null);
  }

  const nightBands = $derived.by(() => {
    if (!paceResult?.feasible) return [];
    return computeNightBands(startTimeISO, paceResult.intervals);
  });

  const elevationBounds = $derived.by(() => {
    const valid = points
      .map((p) => p.ele)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    if (valid.length === 0) return null;
    return {
      min: Math.round(Math.min(...valid)),
      max: Math.round(Math.max(...valid)),
    };
  });

  const steppedPaceSeries = $derived(buildSteppedPaceData(paceResult));

  const paceBounds = $derived.by(() => {
    const valid = steppedPaceSeries.map((d) => d[1]).filter((v) => Number.isFinite(v) && v > 0);
    if (valid.length === 0) return null;
    const sorted = [...valid].sort((a, b) => a - b);
    return {
      fast: sorted[0]!,
      slow: sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.96))]!,
    };
  });

  function slopeColorForGrade(grade: number, dark: boolean): string {
    if (grade >= 0.12) return '#DC2626';
    if (grade >= 0.05) return '#F97316';
    if (grade > -0.05) return dark ? '#22C55E' : '#15803D';
    if (grade > -0.12) return '#0284C7';
    return '#6366F1';
  }

  function buildSlopeVisualPieces(
    pts: ResampledPoint[],
    dark: boolean,
  ): Array<{ gte: number; lte: number; color: string }> {
    if (pts.length < 2) return [];
    const pieces: Array<{ gte: number; lte: number; color: string }> = [];
    let spanStartKm = 0;
    let currentColor = slopeColorForGrade(pts[0]!.grade, dark);

    for (let i = 1; i < pts.length; i++) {
      const pt = pts[i]!;
      const km = Number((pt.cumDistMeters / 1000).toFixed(3));
      const color = slopeColorForGrade(pt.grade, dark);
      if (color !== currentColor) {
        if (km > spanStartKm) {
          pieces.push({ gte: spanStartKm, lte: km, color: currentColor });
        }
        spanStartKm = km;
        currentColor = color;
      }
    }
    const endKm = Number((pts[pts.length - 1]!.cumDistMeters / 1000).toFixed(3));
    if (endKm >= spanStartKm) {
      pieces.push({ gte: spanStartKm, lte: endKm, color: currentColor });
    }
    return pieces;
  }

  function hideChartTooltip(instance: echarts.ECharts | null) {
    if (!instance) return;
    instance.dispatchAction({ type: 'hideTip' });
    instance.dispatchAction({ type: 'updateAxisPointer', currTrigger: 'leave' });
  }

  function formatShortAlt(meters: number): string {
    if (meters >= 1000) {
      const k = meters / 1000;
      return `${k.toFixed(k % 1 === 0 ? 0 : 1)}k`;
    }
    return `${Math.round(meters)}`;
  }

  function formatShortPace(sec: number): string {
    const mins = Math.round(sec / 60);
    return `${mins}'`;
  }

  function buildSteppedPaceData(result: PaceStrategyResult | null): [number, number][] {
    if (!result?.feasible || result.intervals.length === 0) return [];
    const targetStepMeters = result.totalDistKm > 40 ? 600 : 400;
    const series: [number, number][] = [];

    let accDist = 0;
    let accTime = 0;
    let blockStartKm = result.intervals[0]!.fromMeters / 1000;
    let lastLocked = result.intervals[0]!.isLocked;

    for (let i = 0; i < result.intervals.length; i++) {
      const iv = result.intervals[i]!;
      const lockChanged = iv.isLocked !== lastLocked;
      if (lockChanged && accDist > 0) {
        const paceSec = (accTime / accDist) * 1000;
        series.push([Number(blockStartKm.toFixed(3)), Number(paceSec.toFixed(1))]);
        blockStartKm = iv.fromMeters / 1000;
        accDist = 0;
        accTime = 0;
        lastLocked = iv.isLocked;
      }

      accDist += iv.distMeters;
      accTime += iv.timeSec;

      if (accDist >= targetStepMeters || i === result.intervals.length - 1) {
        const paceSec = (accTime / accDist) * 1000;
        series.push([Number(blockStartKm.toFixed(3)), Number(paceSec.toFixed(1))]);
        if (i === result.intervals.length - 1) {
          series.push([Number((iv.toMeters / 1000).toFixed(3)), Number(paceSec.toFixed(1))]);
        }
        blockStartKm = iv.toMeters / 1000;
        accDist = 0;
        accTime = 0;
      }
    }

    return series;
  }

  function findElapsedAtKm(km: number): number | null {
    if (!paceResult?.feasible || paceResult.intervals.length === 0) return null;
    const targetM = km * 1000;
    const intervals = paceResult.intervals;
    let lo = 0;
    let hi = intervals.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (intervals[mid]!.toMeters < targetM) lo = mid + 1;
      else hi = mid;
    }
    return intervals[lo]?.cumElapsedSec ?? null;
  }

  function findPaceAtKm(km: number): number | null {
    if (!paceResult?.feasible || paceResult.intervals.length === 0) return null;
    const targetM = km * 1000;
    const intervals = paceResult.intervals;
    let lo = 0;
    let hi = intervals.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (intervals[mid]!.toMeters < targetM) lo = mid + 1;
      else hi = mid;
    }
    return intervals[lo]?.paceSecPerKm ?? null;
  }

  function buildOption(): echarts.EChartsCoreOption {
    const dark = isDark;
    const compact = isCompact;
    const slopeOn = showSlopeColors;
    const textMuted = dark ? '#94A3B8' : '#475569';
    const gridLine = dark ? '#263244' : '#E2E8F0';
    const primaryLine = dark ? '#22C55E' : '#15803D';
    const primaryFillTop = dark ? 'rgba(34, 197, 94, 0.22)' : 'rgba(21, 128, 61, 0.14)';
    const primaryFillBottom = dark ? 'rgba(34, 197, 94, 0.01)' : 'rgba(21, 128, 61, 0.01)';
    const paceLineColor = dark ? '#94A3B8' : '#475569';
    const pinColor = '#F97316';
    const tooltipBg = '#0F172A';
    const tooltipText = '#F8FAFC';
    const tooltipBorder = '#334155';

    const eleData: [number, number][] = points.map((pt) => [
      Number((pt.cumDistMeters / 1000).toFixed(3)),
      pt.ele !== null ? Number(pt.ele.toFixed(1)) : 0,
    ]);

    const paceData = steppedPaceSeries;

    const validEles = points
      .map((p) => p.ele)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const minEle = validEles.length > 0 ? Math.floor((Math.min(...validEles) - 60) / 50) * 50 : 0;
    const maxEle = validEles.length > 0 ? Math.ceil((Math.max(...validEles) + 100) / 50) * 50 : 1000;

    const minPace = paceBounds
      ? Math.max(180, Math.floor((paceBounds.fast - 60) / 60) * 60)
      : 240;
    const maxPace = paceBounds
      ? Math.max(minPace + 240, Math.ceil((paceBounds.slow + 90) / 60) * 60)
      : 900;

    const rawMaxEle = validEles.length > 0 ? Math.max(...validEles) : 0;

    const statusById = new Map<string, CotStatus>();
    if (paceResult) {
      for (const wp of paceResult.waypoints) {
        statusById.set(wp.id, wp.cotStatus);
      }
    }

    const markLineData: Record<string, unknown>[] = waypoints.map((wp) => {
      const status = statusById.get(wp.id) ?? 'none';
      const color = status === 'missed' ? '#DC2626' : pinColor;
      return {
        xAxis: Number(wp.km.toFixed(2)),
        name: wp.name,
        lineStyle: {
          color,
          type: 'dashed' as const,
          width: 1,
          opacity: compact ? 0.45 : 0.65,
        },
        label: {
          show: false,
        },
      };
    });

    if (rawMaxEle > 1500) {
      markLineData.push({
        yAxis: 1500,
        name: '1.5k',
        lineStyle: {
          color: '#F97316',
          type: 'dashed' as const,
          width: 1,
          opacity: 0.45,
        },
        label: {
          show: true,
          position: 'insideEndTop' as const,
          formatter: compact ? '1.5k' : '1,500m HYPOXIA',
          fontFamily: '"IBM Plex Mono", monospace',
          fontSize: 9,
          fontWeight: 600,
          color: '#F97316',
          distance: 3,
        },
      });
    }

    const showPinLabels = !compact && waypoints.length <= 10;

    const markPointData = waypoints.map((wp, idx) => {
      const sample = interpolatePointAtKm(points, wp.km);
      const status = statusById.get(wp.id) ?? 'none';
      const color = status === 'missed' ? '#DC2626' : pinColor;
      return {
        name: wp.name,
        waypointId: wp.id,
        coord: [Number(wp.km.toFixed(2)), sample?.ele ?? minEle],
        symbol: 'circle',
        symbolSize: compact ? 6 : 7.5,
        itemStyle: {
          color,
          borderColor: dark ? '#0F172A' : '#FFFFFF',
          borderWidth: 1.5,
        },
        label: showPinLabels
          ? {
              show: true,
              position: 'top' as const,
              distance: 4,
              formatter: `${idx + 1}`,
              fontFamily: '"IBM Plex Mono", monospace',
              fontSize: 9,
              fontWeight: 600,
              color: dark ? '#F8FAFC' : '#0F172A',
              backgroundColor: dark ? 'rgba(15, 23, 42, 0.9)' : 'rgba(255, 255, 255, 0.92)',
              borderColor: color,
              borderWidth: 1,
              borderRadius: 2,
              padding: [1, 3],
            }
          : { show: false },
      };
    });

    const markAreaData: Array<Array<Record<string, unknown>>> = nightBands.map((band) => [
      {
        xAxis: Number(band.fromKm.toFixed(2)),
        name: 'NIGHT',
        itemStyle: {
          color: dark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.06)',
        },
        label: {
          show: !compact,
          position: 'insideTop' as const,
          distance: 4,
          color: textMuted,
          fontFamily: '"IBM Plex Mono", monospace',
          fontSize: 9,
          fontWeight: 600,
        },
      },
      {
        xAxis: Number(band.toKm.toFixed(2)),
      },
    ]);

    if (showTopClimbs && topClimbs.length > 0) {
      for (const climb of topClimbs) {
        markAreaData.push([
          {
            xAxis: Number(climb.fromKm.toFixed(2)),
            name: climb.tag,
            itemStyle: {
              color: dark ? 'rgba(249, 115, 22, 0.13)' : 'rgba(249, 115, 22, 0.10)',
            },
            label: {
              show: true,
              position: 'insideTop' as const,
              distance: compact ? 2 : 4,
              color: '#EA580C',
              fontFamily: '"IBM Plex Mono", monospace',
              fontSize: compact ? 8 : 9,
              fontWeight: 700,
            },
          },
          {
            xAxis: Number(climb.toKm.toFixed(2)),
          },
        ]);
      }
    }

    const slopePieces = slopeOn ? buildSlopeVisualPieces(points, dark) : [];

    const series: Record<string, unknown>[] = [];

    // Colored slope-grade area fill rendered cleanly underneath the green elevation line
    if (slopeOn && slopePieces.length > 0) {
      series.push({
        name: 'Slope Grade',
        type: 'line',
        yAxisIndex: 0,
        showSymbol: false,
        smooth: false,
        silent: true,
        tooltip: { show: false },
        data: eleData,
        lineStyle: {
          width: 0,
          opacity: 0,
        },
        areaStyle: {
          opacity: dark ? 0.36 : 0.32,
        },
      });
    }

    // Crisp green elevation line always rendered on top
    series.push({
      name: 'Elevation',
      type: 'line',
      yAxisIndex: 0,
      showSymbol: false,
      smooth: false,
      sampling: slopeOn ? undefined : 'lttb',
      data: eleData,
      lineStyle: {
        color: primaryLine,
        width: 2,
      },
      areaStyle: slopeOn
        ? undefined
        : {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: primaryFillTop },
              { offset: 1, color: primaryFillBottom },
            ]),
          },
      markLine: {
        silent: true,
        symbol: ['none', 'none'],
        data: markLineData,
      },
      markPoint: {
        data: markPointData,
      },
      markArea: {
        silent: true,
        data: markAreaData,
      },
    });

    series.push({
      name: 'Target Pace',
      type: 'line',
      yAxisIndex: 1,
      step: 'end',
      showSymbol: false,
      data: paceData,
      lineStyle: {
        color: paceLineColor,
        width: 1.25,
        type: 'dashed',
        opacity: 0.78,
      },
    });

    const option: echarts.EChartsCoreOption = {
      animation: false,
      grid: compact
        ? { left: 8, right: 8, top: 10, bottom: 20 }
        : { left: 38, right: 34, top: 18, bottom: 24 },
      tooltip: {
        show: !suppressTooltip,
        trigger: 'axis',
        confine: true,
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        borderWidth: 1,
        textStyle: {
          color: tooltipText,
          fontFamily: '"IBM Plex Sans", sans-serif',
          fontSize: 11,
        },
        axisPointer: {
          type: 'line',
          lineStyle: {
            color: pinColor,
            width: 1.5,
            type: 'solid',
          },
        },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const first = list[0] as { axisValue?: number } | undefined;
          const km = typeof first?.axisValue === 'number' ? first.axisValue : null;
          if (km === null) return '';
          const sample = interpolatePointAtKm(points, km);
          const paceSec = findPaceAtKm(km);
          const elapsedSec = findElapsedAtKm(km);
          const clock = formatClockTime(startTimeISO, elapsedSec);

          return [
            `<div style="font-family:'IBM Plex Mono',monospace;font-variant-numeric:tabular-nums;font-size:12px;font-weight:600;margin-bottom:4px;">${km.toFixed(2)} km · ${clock}</div>`,
            `<div style="display:grid;grid-template-columns:auto auto;gap:2px 12px;font-size:11px;">`,
            `<span style="opacity:0.75;">Altitude</span><span style="font-family:'IBM Plex Mono',monospace;font-variant-numeric:tabular-nums;font-weight:600;text-align:right;">${formatElevation(sample?.ele)}</span>`,
            `<span style="opacity:0.75;">Grade</span><span style="font-family:'IBM Plex Mono',monospace;font-variant-numeric:tabular-nums;font-weight:600;text-align:right;">${formatGrade(sample?.grade)}</span>`,
            `<span style="opacity:0.75;">Pace</span><span style="font-family:'IBM Plex Mono',monospace;font-variant-numeric:tabular-nums;font-weight:600;text-align:right;color:#FB923C;">${formatPace(paceSec)}</span>`,
            `</div>`,
          ].join('');
        },
      },
      xAxis: {
        type: 'value',
        min: activeLeg ? Number(activeLeg.fromKm.toFixed(2)) : 0,
        max: activeLeg ? Number(activeLeg.toKm.toFixed(2)) : Number(totalDistKm.toFixed(2)),
        splitNumber: compact ? 4 : 6,
        axisLine: { lineStyle: { color: gridLine } },
        axisTick: { show: !compact, lineStyle: { color: gridLine } },
        splitLine: { show: false },
        axisLabel: {
          color: textMuted,
          fontFamily: '"IBM Plex Mono", monospace',
          fontSize: compact ? 9 : 10,
          margin: compact ? 5 : 7,
          hideOverlap: true,
          formatter: (val: number) => (activeLeg ? `${val.toFixed(1)}k` : `${Math.round(val)}k`),
        },
      },
      yAxis: [
        {
          type: 'value',
          min: minEle,
          max: maxEle,
          splitNumber: 3,
          axisLine: { show: false },
          axisTick: { show: false },
          splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
          axisLabel: {
            show: !compact,
            color: textMuted,
            fontFamily: '"IBM Plex Mono", monospace',
            fontSize: 9,
            margin: 5,
            hideOverlap: true,
            formatter: (v: number) => formatShortAlt(v),
          },
        },
        {
          type: 'value',
          min: minPace,
          max: maxPace,
          splitNumber: 3,
          inverse: true,
          axisLine: { show: false },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: {
            show: !compact,
            color: textMuted,
            fontFamily: '"IBM Plex Mono", monospace',
            fontSize: 9,
            margin: 5,
            hideOverlap: true,
            formatter: (sec: number) => formatShortPace(sec),
          },
        },
      ],
      series,
    };

    if (slopeOn && slopePieces.length > 0) {
      option.visualMap = {
        type: 'piecewise',
        show: false,
        dimension: 0,
        seriesIndex: 0,
        pieces: slopePieces,
      };
    }

    return option;
  }

  onMount(() => {
    if (!chartEl) return;
    const mq = window.matchMedia('(max-width: 1023px)');
    const syncCompact = () => {
      isCompact = mq.matches;
    };
    syncCompact();
    mq.addEventListener('change', syncCompact);

    const instance = echarts.init(chartEl, undefined, { renderer: 'canvas' });
    chart = instance;

    instance.on('updateAxisPointer', (event: unknown) => {
      if (!pointerInsideChart || suppressTooltip) return;
      const ev = event as { axesInfo?: Array<{ value?: number }> };
      const val = ev.axesInfo?.[0]?.value;
      if (typeof val === 'number' && Number.isFinite(val)) {
        onHoverKm(Math.max(0, Math.min(totalDistKm, val)));
      }
    });

    instance.on('globalout', () => {
      pointerInsideChart = false;
      onHoverKm(null);
    });

    instance.on('click', (params: unknown) => {
      const p = params as { componentType?: string; data?: { waypointId?: string } };
      if (p.componentType === 'markPoint' && typeof p.data?.waypointId === 'string') {
        markPointClickedAt = Date.now();
        pointerInsideChart = false;
        hideChartTooltip(instance);
        onHoverKm(null);
        onEditWaypoint(p.data.waypointId);
      }
    });

    const zr = instance.getZr();
    zr.on('mousemove', () => {
      if (!suppressTooltip) {
        pointerInsideChart = true;
      }
    });
    zr.on('click', (params: { offsetX: number; offsetY: number }) => {
      if (Date.now() - markPointClickedAt < 150) return;
      if (totalDistKm <= 0) return;

      const pointInPixel = [params.offsetX, params.offsetY];
      if (!instance.containPixel('grid', pointInPixel)) return;
      const coord = instance.convertFromPixel({ seriesIndex: showSlopeColors ? 1 : 0 }, pointInPixel);
      if (!Array.isArray(coord)) return;
      const clickedKm = coord[0];
      if (
        typeof clickedKm === 'number' &&
        Number.isFinite(clickedKm) &&
        clickedKm > 0.1 &&
        clickedKm < totalDistKm - 0.1
      ) {
        pointerInsideChart = false;
        hideChartTooltip(instance);
        onHoverKm(null);
        onAddWaypointAtKm(Number(clickedKm.toFixed(2)));
      }
    });

    resizeObserver = new ResizeObserver(() => {
      if (chartEl && chartEl.clientWidth > 0 && chartEl.clientHeight > 0) {
        chart?.resize();
      }
    });
    resizeObserver.observe(chartEl);

    return () => {
      mq.removeEventListener('change', syncCompact);
    };
  });

  onDestroy(() => {
    resizeObserver?.disconnect();
    chart?.dispose();
    chart = null;
  });

  $effect(() => {
    if (!isVisible || !chart) return;
    const instance = chart;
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

  // Immediately close floating tooltip whenever any popup/modal opens
  $effect(() => {
    if (suppressTooltip && chart) {
      pointerInsideChart = false;
      hideChartTooltip(chart);
    }
  });

  $effect(() => {
    void points;
    void waypoints;
    void topClimbs;
    void paceResult;
    void startTimeISO;
    void isDark;
    void isCompact;
    void showSlopeColors;
    void showTopClimbs;
    void activeLeg;
    void suppressTooltip;
    void nightBands;
    if (!chart) return;
    chart.setOption(buildOption(), true);
    if (suppressTooltip) {
      hideChartTooltip(chart);
    }
  });

  // External hover sync (Map -> Chart)
  $effect(() => {
    const km = hoveredKm;
    if (!chart || pointerInsideChart || suppressTooltip) return;
    if (km === null || points.length === 0) {
      hideChartTooltip(chart);
      return;
    }

    const targetM = km * 1000;
    let lo = 0;
    let hi = points.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (points[mid]!.cumDistMeters < targetM) lo = mid + 1;
      else hi = mid;
    }
    chart.dispatchAction({
      type: 'showTip',
      seriesIndex: showSlopeColors ? 1 : 0,
      dataIndex: lo,
    });
  });
</script>

<section
  bind:this={sectionEl}
  class="{isExpanded
    ? 'fixed inset-0 z-50 flex flex-col overscroll-contain bg-sheet pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]'
    : 'w-full overflow-hidden border-b border-outline-variant bg-sheet lg:rounded-lg lg:border'}"
>
  {#if isExpanded}
    <div class="flex items-center justify-between border-b border-outline-variant bg-sheet-alt px-3 py-2">
      <div class="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-ink">
        <span class="material-symbols-outlined text-[15px] text-trail-emerald" aria-hidden="true">show_chart</span>
        <span>{localeStore.t('Elevation & Pace Profile', 'Profil Elevasi & Pace')}</span>
        {#if activeLeg && focusedLegIndex !== null}
          <span class="rounded-[2px] border border-trail-emerald bg-status-safe-bg px-1.5 py-0.5 text-[10px] text-trail-emerald">
            L{focusedLegIndex + 1}/{legs.length} · {activeLeg.fromKm.toFixed(1)}–{activeLeg.toKm.toFixed(1)}k
          </span>
        {/if}
      </div>
      <button
        type="button"
        onclick={toggleExpanded}
        aria-label={localeStore.t('Exit fullscreen chart', 'Keluar dari grafik layar penuh')}
        class="inline-flex h-7 items-center gap-1 rounded-[2px] border border-ink/40 bg-sheet px-2 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink hover:border-ink"
      >
        <span class="material-symbols-outlined text-[14px]" aria-hidden="true">close_fullscreen</span>
        <span>{localeStore.t('Close', 'Tutup')}</span>
      </button>
    </div>
  {/if}

  <div
    bind:this={chartEl}
    class="{isExpanded
      ? 'min-h-0 flex-1 w-full cursor-crosshair'
      : 'h-[196px] w-full cursor-crosshair lg:h-[240px]'}"
    aria-label="Interactive elevation and stepped target pace chart"
  ></div>

  <!-- Elevation & Pace Info Bar Below Graph + Leg Stepper (< / >), Climb Bands, Slope & Fullscreen Toggles -->
  <div
    class="border-t border-grid-line bg-sheet-alt px-3 py-2 lg:px-4"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] tabular-nums text-ink-muted">
        <span class="inline-flex items-center gap-1.5">
          <span class="h-2 w-2 rounded-full bg-trail-emerald"></span>
          {#if elevationBounds}
            <span>{elevationBounds.min.toLocaleString()}–{elevationBounds.max.toLocaleString()}m</span>
          {:else}
            <span>ELEV</span>
          {/if}
        </span>

        <span class="inline-flex items-center gap-1">
          <span class="h-2 w-2 rounded-full bg-summit-orange"></span>
          <span>CP</span>
        </span>

        <span class="inline-flex items-center gap-1.5">
          <span class="h-0.5 w-3 border-t border-dashed border-ink-muted"></span>
          {#if paceBounds}
            <span>{formatPace(paceBounds.fast, false)}–{formatPace(paceBounds.slow, false)}/k</span>
          {:else}
            <span>PACE</span>
          {/if}
        </span>
      </div>

      <div class="flex flex-wrap items-center gap-1.5">
        {#if legs.length > 1}
          <div
            class="inline-flex items-center rounded-[2px] border border-ink/40 bg-sheet font-mono text-[10px] font-semibold tabular-nums"
            role="group"
            aria-label={localeStore.t('Zoom chart by leg', 'Perbesar grafik per segmen')}
          >
            <button
              type="button"
              onclick={() => stepLeg(-1)}
              aria-label={localeStore.t('Previous leg', 'Segmen sebelumnya')}
              title={localeStore.t('Previous leg', 'Segmen sebelumnya')}
              class="inline-flex h-5 w-5 items-center justify-center text-ink-muted hover:bg-sheet-alt hover:text-ink transition-colors duration-100"
            >
              <span class="material-symbols-outlined text-[14px]" aria-hidden="true">chevron_left</span>
            </button>
            <button
              type="button"
              onclick={resetLegZoom}
              disabled={activeLeg === null}
              title={activeLeg
                ? localeStore.t('Click to zoom back to full course', 'Klik untuk kembali ke rute penuh')
                : localeStore.t('Step through individual checkpoint legs', 'Telusuri segmen antar checkpoint')}
              class="max-w-[140px] truncate border-x border-ink/25 px-1.5 py-0.5 uppercase tracking-wider {activeLeg
                ? 'bg-status-safe-bg text-trail-emerald'
                : 'text-ink-muted'}"
            >
              {#if activeLeg && focusedLegIndex !== null}
                L{focusedLegIndex + 1}/{legs.length} · {activeLeg.fromKm.toFixed(0)}–{activeLeg.toKm.toFixed(0)}k
              {:else}
                {localeStore.t('LEG', 'SEGMEN')} 1–{legs.length}
              {/if}
            </button>
            <button
              type="button"
              onclick={() => stepLeg(1)}
              aria-label={localeStore.t('Next leg', 'Segmen berikutnya')}
              title={localeStore.t('Next leg', 'Segmen berikutnya')}
              class="inline-flex h-5 w-5 items-center justify-center text-ink-muted hover:bg-sheet-alt hover:text-ink transition-colors duration-100"
            >
              <span class="material-symbols-outlined text-[14px]" aria-hidden="true">chevron_right</span>
            </button>
          </div>
        {/if}

        {#if topClimbs.length > 0}
          <button
            type="button"
            role="switch"
            aria-checked={showTopClimbs}
            onclick={() => (showTopClimbs = !showTopClimbs)}
            class="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider transition-colors duration-100 {showTopClimbs
              ? 'border-summit-orange/50 bg-status-caution-bg text-summit-orange'
              : 'border-outline-variant bg-sheet text-ink-muted hover:border-ink/40 hover:text-ink'}"
            title={localeStore.t('Toggle T1–T5 hardest climb bands on the elevation chart', 'Tampilkan/sembunyikan zona tanjakan terberat T1–T5 di grafik elevasi')}
          >
            <span class="material-symbols-outlined text-[13px]" aria-hidden="true">landscape</span>
            <span>T1–T{topClimbs.length}</span>
          </button>
        {/if}

        <button
          type="button"
          role="switch"
          aria-checked={showSlopeColors}
          onclick={() => (showSlopeColors = !showSlopeColors)}
          class="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider transition-colors duration-100 {showSlopeColors
            ? 'border-ink bg-ink text-white dark:bg-white dark:text-slate-950'
            : 'border-outline-variant bg-sheet text-ink hover:border-ink/40'}"
          title={localeStore.t('Toggle colored slope grade segments below the elevation line', 'Tampilkan/sembunyikan warna gradien lereng di bawah garis elevasi')}
        >
          <span class="material-symbols-outlined text-[13px]" aria-hidden="true">gradient</span>
          <span>{localeStore.t('SLOPE', 'LERENG')}</span>
        </button>

        <button
          type="button"
          onclick={toggleExpanded}
          aria-label={isExpanded
            ? localeStore.t('Exit fullscreen chart', 'Keluar dari grafik layar penuh')
            : localeStore.t('Expand chart fullscreen', 'Perbesar grafik layar penuh')}
          title={isExpanded
            ? localeStore.t('Exit fullscreen chart (Esc)', 'Keluar dari grafik layar penuh (Esc)')
            : localeStore.t('Expand chart fullscreen / landscape view', 'Perbesar grafik layar penuh / lanskap')}
          class="inline-flex h-[22px] w-[22px] items-center justify-center rounded-[2px] border border-ink/40 bg-sheet text-ink-muted hover:border-ink hover:text-ink transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[13px]" aria-hidden="true">
            {isExpanded ? 'close_fullscreen' : 'open_in_full'}
          </span>
        </button>
      </div>
    </div>

    {#if showSlopeColors}
      <div
        class="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-dashed border-grid-line pt-1.5 font-mono text-[9px] tabular-nums text-ink-muted"
      >
        {#each SLOPE_LEGEND as item (item.label)}
          <span class="inline-flex items-center gap-1">
            <span
              class="inline-block h-2 w-2 rounded-[1px]"
              style={`background-color: ${item.color};`}
            ></span>
            <span>{item.label}</span>
          </span>
        {/each}
      </div>
    {/if}
  </div>
</section>
