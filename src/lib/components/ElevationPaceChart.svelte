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
  } from 'echarts/components';
  import { CanvasRenderer } from 'echarts/renderers';
  import type {
    CotStatus,
    PaceStrategyResult,
    PlanWaypoint,
    ResampledPoint,
  } from '../types/domain.ts';
  import {
    computeNightBands,
    formatClockTime,
    formatElevation,
    formatGrade,
    formatPace,
    interpolatePointAtKm,
  } from '../engine/index.ts';

  echarts.use([
    LineChart,
    GridComponent,
    TooltipComponent,
    MarkLineComponent,
    MarkPointComponent,
    MarkAreaComponent,
    AxisPointerComponent,
    CanvasRenderer,
  ]);

  interface Props {
    points: ResampledPoint[];
    waypoints: PlanWaypoint[];
    paceResult: PaceStrategyResult | null;
    startTimeISO: string | null;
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
    startTimeISO,
    isDark,
    hoveredKm,
    isVisible = true,
    onHoverKm,
    onAddWaypointAtKm,
    onEditWaypoint,
  }: Props = $props();

  let chartEl: HTMLDivElement | null = null;
  let chart: echarts.ECharts | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let pointerInsideChart = false;
  let markPointClickedAt = 0;

  const totalDistKm = $derived(
    points.length > 0 ? points[points.length - 1]!.cumDistMeters / 1000 : 0,
  );

  const nightBands = $derived.by(() => {
    if (!paceResult?.feasible) return [];
    return computeNightBands(startTimeISO, paceResult.intervals);
  });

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

    const paceData = buildSteppedPaceData(paceResult);

    const validEles = points
      .map((p) => p.ele)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const minEle = validEles.length > 0 ? Math.floor((Math.min(...validEles) - 80) / 50) * 50 : 0;
    const maxEle = validEles.length > 0 ? Math.ceil((Math.max(...validEles) + 120) / 50) * 50 : 1000;

    const validPaces = paceData.map((d) => d[1]).filter((v) => Number.isFinite(v) && v > 0);
    const sortedPaces = [...validPaces].sort((a, b) => a - b);
    const p95Pace =
      sortedPaces.length > 0
        ? sortedPaces[Math.min(sortedPaces.length - 1, Math.floor(sortedPaces.length * 0.96))]!
        : 900;
    const minPace =
      sortedPaces.length > 0 ? Math.max(180, Math.floor((sortedPaces[0]! - 60) / 60) * 60) : 240;
    const maxPace = Math.max(minPace + 240, Math.ceil((p95Pace + 90) / 60) * 60);

    const rawMaxEle = validEles.length > 0 ? Math.max(...validEles) : 0;

    // Waypoint status lookup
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
          opacity: 0.7,
        },
        label: {
          show: false,
        },
      };
    });

    if (rawMaxEle > 1500) {
      markLineData.push({
        yAxis: 1500,
        name: '1,500m HYPOXIA',
        lineStyle: {
          color: '#F97316',
          type: 'dashed' as const,
          width: 1,
          opacity: 0.45,
        },
        label: {
          show: true,
          position: 'insideEndTop' as const,
          formatter: '1,500m HYPOXIA',
          fontFamily: '"IBM Plex Mono", monospace',
          fontSize: 9,
          fontWeight: 600,
          color: '#F97316',
          distance: 4,
        },
      });
    }

    const markPointData = waypoints.map((wp, idx) => {
      const sample = interpolatePointAtKm(points, wp.km);
      const status = statusById.get(wp.id) ?? 'none';
      const color = status === 'missed' ? '#DC2626' : pinColor;
      return {
        name: wp.name,
        waypointId: wp.id,
        coord: [Number(wp.km.toFixed(2)), sample?.ele ?? minEle],
        symbol: 'circle',
        symbolSize: 8,
        itemStyle: {
          color,
          borderColor: dark ? '#0F172A' : '#FFFFFF',
          borderWidth: 1.75,
        },
        label: {
          show: true,
          position: 'top' as const,
          distance: 5,
          formatter: `${idx + 1}`,
          fontFamily: '"IBM Plex Mono", monospace',
          fontSize: 10,
          fontWeight: 600,
          color: dark ? '#F8FAFC' : '#0F172A',
          backgroundColor: dark ? 'rgba(15, 23, 42, 0.9)' : 'rgba(255, 255, 255, 0.92)',
          borderColor: color,
          borderWidth: 1,
          borderRadius: 2,
          padding: [1, 4],
        },
      };
    });

    const markAreaData = nightBands.map((band) => [
      {
        xAxis: Number(band.fromKm.toFixed(2)),
        name: 'NIGHT',
        itemStyle: {
          color: dark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.06)',
        },
        label: {
          show: true,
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

    return {
      animation: false,
      grid: {
        left: 52,
        right: 48,
        top: 28,
        bottom: 32,
      },
      tooltip: {
        trigger: 'axis',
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
        min: 0,
        max: Number(totalDistKm.toFixed(2)),
        axisLine: { lineStyle: { color: gridLine } },
        axisTick: { lineStyle: { color: gridLine } },
        splitLine: { show: false },
        axisLabel: {
          color: textMuted,
          fontFamily: '"IBM Plex Mono", monospace',
          fontSize: 10,
          margin: 8,
          hideOverlap: true,
          formatter: (val: number) => `${val}k`,
        },
      },
      yAxis: [
        {
          type: 'value',
          name: 'ALT (m)',
          nameGap: 10,
          nameTextStyle: {
            color: textMuted,
            fontFamily: '"IBM Plex Mono", monospace',
            fontSize: 9,
            fontWeight: 600,
            padding: [0, 0, 0, -6],
          },
          min: minEle,
          max: maxEle,
          splitNumber: 4,
          axisLine: { show: false },
          axisTick: { show: false },
          splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
          axisLabel: {
            color: textMuted,
            fontFamily: '"IBM Plex Mono", monospace',
            fontSize: 10,
            hideOverlap: true,
            formatter: (v: number) => `${Math.round(v)}`,
          },
        },
        {
          type: 'value',
          name: 'PACE',
          nameGap: 10,
          nameTextStyle: {
            color: textMuted,
            fontFamily: '"IBM Plex Mono", monospace',
            fontSize: 9,
            fontWeight: 600,
            padding: [0, -6, 0, 0],
          },
          min: minPace,
          max: maxPace,
          splitNumber: 4,
          inverse: true,
          axisLine: { show: false },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: {
            color: textMuted,
            fontFamily: '"IBM Plex Mono", monospace',
            fontSize: 10,
            hideOverlap: true,
            formatter: (sec: number) => {
              const m = Math.floor(sec / 60);
              const s = Math.round(sec % 60);
              return `${m}:${String(s).padStart(2, '0')}`;
            },
          },
        },
      ],
      series: [
        {
          name: 'Elevation',
          type: 'line',
          yAxisIndex: 0,
          showSymbol: false,
          smooth: false,
          sampling: 'lttb',
          data: eleData,
          lineStyle: {
            color: primaryLine,
            width: 2,
          },
          areaStyle: {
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
        },
        {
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
            opacity: 0.75,
          },
        },
      ],
    };
  }

  onMount(() => {
    if (!chartEl) return;
    const instance = echarts.init(chartEl, undefined, { renderer: 'canvas' });
    chart = instance;

    instance.on('updateAxisPointer', (event: unknown) => {
      if (!pointerInsideChart) return;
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
        onEditWaypoint(p.data.waypointId);
      }
    });

    const zr = instance.getZr();
    zr.on('mousemove', () => {
      pointerInsideChart = true;
    });
    zr.on('click', (params: { offsetX: number; offsetY: number }) => {
      if (Date.now() - markPointClickedAt < 150) return;
      if (totalDistKm <= 0) return;

      const pointInPixel = [params.offsetX, params.offsetY];
      if (!instance.containPixel('grid', pointInPixel)) return;
      const coord = instance.convertFromPixel({ seriesIndex: 0 }, pointInPixel);
      if (!Array.isArray(coord)) return;
      const clickedKm = coord[0];
      if (
        typeof clickedKm === 'number' &&
        Number.isFinite(clickedKm) &&
        clickedKm > 0.1 &&
        clickedKm < totalDistKm - 0.1
      ) {
        onAddWaypointAtKm(Number(clickedKm.toFixed(2)));
      }
    });

    resizeObserver = new ResizeObserver(() => {
      if (chartEl && chartEl.clientWidth > 0 && chartEl.clientHeight > 0) {
        chart?.resize();
      }
    });
    resizeObserver.observe(chartEl);
  });

  onDestroy(() => {
    resizeObserver?.disconnect();
    chart?.dispose();
    chart = null;
  });

  // Trigger ECharts resize cleanly whenever mobile tab becomes visible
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

  // Re-render ECharts option reactively when course, pace result, waypoints, or theme changes
  $effect(() => {
    void points;
    void waypoints;
    void paceResult;
    void startTimeISO;
    void isDark;
    void nightBands;
    if (!chart) return;
    chart.setOption(buildOption(), true);
  });

  // External hover sync (Map -> Chart)
  $effect(() => {
    const km = hoveredKm;
    if (!chart || pointerInsideChart) return;
    if (km === null || points.length === 0) {
      chart.dispatchAction({ type: 'hideTip' });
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
      seriesIndex: 0,
      dataIndex: lo,
    });
  });
</script>

<section
  class="w-full overflow-hidden border-b border-ink bg-sheet px-1 lg:rounded-[2px] lg:border lg:px-0"
>
  <div
    class="hidden lg:flex flex-wrap items-center justify-between gap-2 border-b border-ink bg-sheet-alt px-4 py-2.5"
  >
    <div class="flex items-baseline gap-2.5">
      <h2 class="font-display text-lg font-bold uppercase tracking-wide text-ink">
        Elevation Profile &amp; Stepped Pace
      </h2>
      <span class="font-sans text-xs text-ink-muted">
        Click profile to add CP · Click pin to edit
      </span>
    </div>

    <div class="flex flex-wrap items-center gap-3 font-mono text-[11px] text-ink-muted">
      <span class="inline-flex items-center gap-1.5">
        <span class="h-2 w-2 rounded-full bg-trail-emerald"></span>
        <span>ELEV (m)</span>
      </span>
      <span class="inline-flex items-center gap-1.5">
        <span class="h-2 w-2 rounded-full bg-summit-orange"></span>
        <span>CHECKPOINT</span>
      </span>
      <span class="inline-flex items-center gap-1.5">
        <span class="h-0.5 w-3.5 border-t border-dashed border-ink-muted"></span>
        <span>PACE</span>
      </span>
    </div>
  </div>

  <div
    bind:this={chartEl}
    class="h-[180px] w-full cursor-crosshair lg:h-[250px]"
    aria-label="Interactive elevation and stepped target pace chart"
  ></div>
</section>
