import type {
  CotStatus,
  NutritionTargets,
  PaceStrategyResult,
  ResampledPoint,
} from '../types/domain.ts';
import {
  formatClockTime,
  formatCotMargin,
  formatDuration,
  formatElevation,
  formatMetric,
  formatPace,
} from './format.ts';
import { computeNightBands, interpolatePointAtKm } from './geoHelpers.ts';
import { computeNutritionPlan } from './logistics.ts';

export interface LockScreenCardData {
  planName: string;
  subtitle: string;
  startTimeISO: string;
  flagOffUnset?: boolean;
  bibNumber: string;
  sosContact?: string;
  points?: ResampledPoint[];
  result: PaceStrategyResult;
  nutritionTargets: NutritionTargets;
}

function cotColorsDark(status: CotStatus): { fg: string; bg: string } {
  switch (status) {
    case 'safe':
      return { fg: '#79DB8D', bg: '#204529' };
    case 'tight':
      return { fg: '#FFB77D', bg: '#6E3900' };
    case 'missed':
      return { fg: '#FFB4AB', bg: '#8C1018' };
    default:
      return { fg: '#94A3B8', bg: '#1E293B' };
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function truncateTextToWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = '…';
  let trimmed = text.trim();
  while (trimmed.length > 1 && ctx.measureText(trimmed + ellipsis).width > maxWidth) {
    trimmed = trimmed.slice(0, -1).trimEnd();
  }
  return `${trimmed}${ellipsis}`;
}

/**
 * Renders the Race-Day 9:19.5 Mobile Lock-Screen Pace Card (1170×2532):
 * - Permanently dark Abyssal Midnight Navy (#060E20) OLED palette + top OS-clock safe zone
 * - 3-col Goal/Clock/Base + unclipped Fueling & Intake Cadence bar
 * - Mini course elevation silhouette with checkpoint dots & summit peak callout
 * - Dynamic density splits table fitting up to 18 checkpoints through Finish (CP | KM | +D | ETA | COT)
 * - Emergency SOS / ICE safety footer clearing bottom swipe bar
 */
export function renderLockScreenCanvas(
  canvas: HTMLCanvasElement,
  data: LockScreenCardData,
): void {
  const W = 1170;
  const H = 2532;
  canvas.width = W;
  canvas.height = H;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Background — Abyssal Midnight Navy (#060E20)
  ctx.fillStyle = '#060E20';
  ctx.fillRect(0, 0, W, H);

  const padX = 60;
  const innerW = W - padX * 2;
  const points = data.points ?? [];
  const validEles = points
    .map((p) => p.ele)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const minEle = validEles.length > 0 ? Math.min(...validEles) : null;
  const maxEle = validEles.length > 0 ? Math.max(...validEles) : null;
  const nutrition = computeNutritionPlan(data.result.legs, data.nutritionTargets);

  // Identify highest-elevation checkpoint leg for Peak beacon
  let summitLegIdx: number | null = null;
  if (points.length >= 2) {
    let bestEle = -Infinity;
    for (const leg of data.result.legs) {
      const s = interpolatePointAtKm(points, leg.toKm);
      if (s?.ele !== null && s?.ele !== undefined && s.ele > bestEle) {
        bestEle = s.ele;
        summitLegIdx = leg.index;
      }
    }
  }

  // Top safe margin clearing iOS/Android lock-screen clock
  let y = 472;

  // Eyebrow: Date/Location + BIB #
  ctx.fillStyle = '#79DB8D';
  ctx.font = '600 28px "IBM Plex Sans", sans-serif';
  ctx.textAlign = 'left';
  const bibClean = data.bibNumber.trim();
  const bibReserve = bibClean ? 220 : 0;
  ctx.fillText(truncateTextToWidth(ctx, data.subtitle.toUpperCase(), innerW - bibReserve), padX, y);

  if (bibClean) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#E2E8F0';
    ctx.font = '700 34px "Barlow Condensed", sans-serif';
    ctx.fillText(`BIB #${bibClean}`, W - padX, y);
  }

  y += 66;

  // Hero Race Title (Barlow Condensed ExtraBold)
  ctx.textAlign = 'left';
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '800 62px "Barlow Condensed", sans-serif';
  ctx.fillText(truncateTextToWidth(ctx, data.planName.toUpperCase(), innerW), padX, y);

  y += 44;

  // Distance + Gain + Peak + Flag-Off strip
  ctx.fillStyle = data.flagOffUnset ? '#FDBA74' : '#94A3B8';
  ctx.font = '500 25px "IBM Plex Mono", monospace';
  const peakPart = maxEle !== null ? ` · PEAK ${Math.round(maxEle).toLocaleString('en-US')}M` : '';
  const startLabel = data.flagOffUnset
    ? `START ${formatClockTime(data.startTimeISO, 0)} (UNSET)`
    : `START ${formatClockTime(data.startTimeISO, 0)}`;
  ctx.fillText(
    truncateTextToWidth(
      ctx,
      `${formatMetric(data.result.totalDistKm, 1, ' KM')} · ${formatElevation(data.result.totalGainM, { signed: true })}${peakPart} · ${startLabel}`,
      innerW,
    ),
    padX,
    y,
  );

  y += 28;

  // 2-Row Summary & Fueling Cadence Box (#0F172A with 2px #334155 hairline)
  const summaryH = 166;
  drawRoundedRect(ctx, padX, y, innerW, summaryH, 6);
  ctx.fillStyle = '#0F172A';
  ctx.fill();
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.stroke();

  const topCols = [
    {
      label: 'GOAL FINISH',
      val: formatDuration(data.result.projectedTotalSec, { compact: true }),
      color: '#4ADE80',
    },
    {
      label: 'FINISH CLOCK',
      val: formatClockTime(data.startTimeISO, data.result.projectedTotalSec),
      color: '#F8FAFC',
    },
    {
      label: 'BASE / AVG PACE',
      val: `${formatPace(data.result.baseFlatPaceSecPerKm, false)} / ${formatPace(data.result.avgOverallPaceSecPerKm, false)}`,
      color: '#F8FAFC',
    },
  ];

  const colW = innerW / topCols.length;
  topCols.forEach((col, i) => {
    const cx = padX + i * colW + 24;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 20px "IBM Plex Sans", sans-serif';
    ctx.fillText(col.label, cx, y + 38);

    ctx.fillStyle = col.color;
    ctx.font = '600 34px "IBM Plex Mono", monospace';
    ctx.fillText(truncateTextToWidth(ctx, col.val, colW - 36), cx, y + 86);
  });

  // Inner divider + unclipped Fueling & Cadence bar
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX + 18, y + 108);
  ctx.lineTo(W - padX - 18, y + 108);
  ctx.stroke();

  const sodiumHr = data.nutritionTargets.sodiumMgPerHr ?? 600;
  const fuelSummary = `FUEL ${data.nutritionTargets.carbsPerHr}g/h · ${data.nutritionTargets.fluidsMlPerHr}ml/h · ${sodiumHr}mg Na`;
  const cadenceParts: string[] = [];
  if (nutrition.cadence.carbsEveryMin) cadenceParts.push(`25g/${nutrition.cadence.carbsEveryMin}m`);
  if (nutrition.cadence.sipMlPer15Min > 0) cadenceParts.push(`${nutrition.cadence.sipMlPer15Min}ml/15m`);
  if (nutrition.cadence.saltEveryMin) cadenceParts.push(`1Na/${nutrition.cadence.saltEveryMin}m`);
  const cadenceLine = cadenceParts.join(' · ');

  ctx.textAlign = 'left';
  ctx.fillStyle = '#FB923C';
  ctx.font = '600 22px "IBM Plex Mono", monospace';
  ctx.fillText(fuelSummary, padX + 24, y + 146);

  if (cadenceLine) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '500 22px "IBM Plex Mono", monospace';
    ctx.fillText(cadenceLine, W - padX - 24, y + 146);
  }

  y += summaryH + 22;

  // Mini Course Elevation Silhouette Box (when track points exist)
  if (points.length >= 2 && minEle !== null && maxEle !== null) {
    const profileH = 122;
    drawRoundedRect(ctx, padX, y, innerW, profileH, 6);
    ctx.fillStyle = '#0F172A';
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.stroke();

    const pLeft = padX + 22;
    const pRight = W - padX - 22;
    const pTop = y + 26;
    const pBottom = y + profileH - 16;
    const pW = pRight - pLeft;
    const pH = pBottom - pTop;
    const totalM = Math.max(1, points[points.length - 1]!.cumDistMeters);
    const totalKm = totalM / 1000;
    const spanEle = Math.max(50, maxEle - minEle);

    // Subtle dusk/night headlamp bands along the silhouette
    const nightBands = computeNightBands(data.startTimeISO, data.result.intervals);
    if (nightBands.length > 0) {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.14)';
      for (const band of nightBands) {
        const bx1 = pLeft + Math.max(0, Math.min(1, band.fromKm / totalKm)) * pW;
        const bx2 = pLeft + Math.max(0, Math.min(1, band.toKm / totalKm)) * pW;
        ctx.fillRect(bx1, pTop, Math.max(3, bx2 - bx1), pH);
      }
    }

    // Optional 1,500m hypoxia reference line
    if (maxEle > 1500 && minEle < 1500) {
      const y1500 = pBottom - ((1500 - minEle) / spanEle) * pH;
      ctx.save();
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = 'rgba(249, 115, 22, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(pLeft, y1500);
      ctx.lineTo(pRight, y1500);
      ctx.stroke();
      ctx.restore();
    }

    const step = Math.max(1, Math.floor(points.length / 160));
    const coords: Array<[number, number]> = [];
    for (let i = 0; i < points.length; i += step) {
      const pt = points[i]!;
      const x = pLeft + (pt.cumDistMeters / totalM) * pW;
      const e = pt.ele ?? minEle;
      const py = pBottom - ((e - minEle) / spanEle) * pH;
      coords.push([x, py]);
    }
    const lastPt = points[points.length - 1]!;
    coords.push([pRight, pBottom - (((lastPt.ele ?? minEle) - minEle) / spanEle) * pH]);

    // Area fill
    const grad = ctx.createLinearGradient(0, pTop, 0, pBottom);
    grad.addColorStop(0, 'rgba(34, 197, 94, 0.34)');
    grad.addColorStop(1, 'rgba(34, 197, 94, 0.02)');
    ctx.beginPath();
    coords.forEach(([cx, cy], idx) => {
      if (idx === 0) ctx.moveTo(cx, cy);
      else ctx.lineTo(cx, cy);
    });
    ctx.lineTo(pRight, pBottom);
    ctx.lineTo(pLeft, pBottom);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Ridge stroke
    ctx.beginPath();
    coords.forEach(([cx, cy], idx) => {
      if (idx === 0) ctx.moveTo(cx, cy);
      else ctx.lineTo(cx, cy);
    });
    ctx.strokeStyle = '#22C55E';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // Checkpoint dots along silhouette
    for (const leg of data.result.legs) {
      const s = interpolatePointAtKm(points, leg.toKm);
      const ratio = Math.max(0, Math.min(1, (leg.toKm * 1000) / totalM));
      const dx = pLeft + ratio * pW;
      const dy = pBottom - (((s?.ele ?? minEle) - minEle) / spanEle) * pH;
      const isPeak = leg.index === summitLegIdx;
      ctx.beginPath();
      ctx.arc(dx, dy, isPeak ? 7 : 5, 0, Math.PI * 2);
      ctx.fillStyle = leg.cotStatus === 'missed' ? '#EF4444' : '#F97316';
      ctx.fill();
      ctx.strokeStyle = '#060E20';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Min, Night & Peak elevation micro captions
    ctx.textAlign = 'left';
    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 19px "IBM Plex Mono", monospace';
    const lowCaption = nightBands.length > 0
      ? `LOW ${Math.round(minEle).toLocaleString('en-US')}m · ■ NIGHT`
      : `LOW ${Math.round(minEle).toLocaleString('en-US')}m`;
    ctx.fillText(lowCaption, pLeft, y + 22);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#FB923C';
    ctx.fillText(`▲ PEAK ${Math.round(maxEle).toLocaleString('en-US')}m`, pRight, y + 22);

    y += profileH + 22;
  }

  // Dynamic Checkpoint Splits Table — fits up to 18 checkpoints including Finish cleanly!
  const allLegs = data.result.legs;
  const maxRows = 18;
  let legsToShow = allLegs;
  let omittedCount = 0;
  if (allLegs.length > maxRows) {
    // Always preserve Finish as the last visible row
    legsToShow = [...allLegs.slice(0, maxRows - 1), allLegs[allLegs.length - 1]!];
    omittedCount = allLegs.length - maxRows;
  }

  const sosClean = (data.sosContact ?? '').trim();
  const bottomReserve = sosClean ? 210 : 145;
  const availableTableH = Math.max(420, H - bottomReserve - y);
  const headerH = 62;
  const count = Math.max(1, legsToShow.length);
  const rawRowH = Math.floor((availableTableH - headerH - 14) / count);
  const rowH = Math.max(66, Math.min(104, rawRowH));
  const tableH = headerH + count * rowH + 12;

  drawRoundedRect(ctx, padX, y, innerW, tableH, 6);
  ctx.fillStyle = '#0F172A';
  ctx.fill();
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Table header strip
  drawRoundedRect(ctx, padX + 2, y + 2, innerW - 4, headerH, 4);
  ctx.fillStyle = '#1E293B';
  ctx.fill();

  // Race-essential 5 columns: CHECKPOINT | KM | +D | ETA | COT
  const colX = {
    wp: padX + 22,
    wpMaxW: 320,
    km: padX + 448,
    gain: padX + 572,
    eta: padX + 786,
    cot: W - padX - 22,
  };

  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 20px "IBM Plex Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('CHECKPOINT', colX.wp, y + 40);
  ctx.textAlign = 'right';
  ctx.fillText('KM', colX.km, y + 40);
  ctx.fillText('+D', colX.gain, y + 40);
  ctx.fillText('ETA', colX.eta, y + 40);
  ctx.fillText('COT', colX.cot, y + 40);

  const dense = rowH < 78;
  const nameFont = dense ? '600 24px "IBM Plex Sans", sans-serif' : '600 27px "IBM Plex Sans", sans-serif';
  const numFont = dense ? '500 23px "IBM Plex Mono", monospace' : '500 26px "IBM Plex Mono", monospace';
  const etaFont = dense ? '600 25px "IBM Plex Mono", monospace' : '600 28px "IBM Plex Mono", monospace';

  legsToShow.forEach((leg, idx) => {
    const ry = y + headerH + idx * rowH;

    if (idx > 0) {
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(padX + 18, ry);
      ctx.lineTo(W - padX - 18, ry);
      ctx.stroke();
    }

    const isPeak = leg.index === summitLegIdx;
    if (isPeak) {
      ctx.fillStyle = 'rgba(249, 115, 22, 0.08)';
      ctx.fillRect(padX + 2, ry + 1, innerW - 4, rowH - 2);
      ctx.fillStyle = '#F97316';
      ctx.fillRect(padX + 2, ry + 1, 6, rowH - 2);
    }

    const midY = ry + rowH * 0.62;
    const rawName = leg.toName.replace(/\s*\(KM\s*[\d.]+\)/i, '').trim();
    const displayName = isPeak ? `▲ ${rawName}` : rawName;

    ctx.textAlign = 'left';
    ctx.fillStyle = isPeak ? '#FDBA74' : '#F8FAFC';
    ctx.font = nameFont;
    ctx.fillText(truncateTextToWidth(ctx, displayName, colX.wpMaxW), colX.wp, midY);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#94A3B8';
    ctx.font = numFont;
    ctx.fillText(formatMetric(leg.toKm, 1), colX.km, midY);

    // +D elevation climb ahead (highlight big climbs >= +500m in soft amber)
    const gainRounded = Math.round(leg.gainM);
    ctx.fillStyle = gainRounded >= 500 ? '#FDBA74' : '#94A3B8';
    ctx.font = numFont;
    ctx.fillText(`+${gainRounded}`, colX.gain, midY);

    // Split multi-day ETA ("05:33 +1d") cleanly
    const etaStr = formatClockTime(data.startTimeISO, leg.arrivalSec);
    const dayMatch = etaStr.match(/^(\d{2}:\d{2})\s*(\+\d+d)$/);
    if (dayMatch) {
      ctx.font = '600 19px "IBM Plex Mono", monospace';
      const dayTag = dayMatch[2]!;
      const dayTagW = ctx.measureText(dayTag).width;
      ctx.fillStyle = '#FB923C';
      ctx.fillText(dayTag, colX.eta, midY);

      ctx.font = etaFont;
      ctx.fillStyle = '#F8FAFC';
      ctx.fillText(dayMatch[1]!, colX.eta - dayTagW - 6, midY);
    } else {
      ctx.font = etaFont;
      ctx.fillStyle = '#F8FAFC';
      ctx.fillText(etaStr, colX.eta, midY);
    }

    // COT badge showing margin (+ exact COT clock above when cut-off exists!)
    const pillW = 202;
    const pillH = dense ? 48 : 54;
    const pillX = colX.cot - pillW;
    const pillY = ry + (rowH - pillH) / 2;
    const { fg, bg } = cotColorsDark(leg.cotStatus);

    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 4);
    ctx.fillStyle = bg;
    ctx.fill();

    ctx.textAlign = 'center';
    if (leg.cotSec !== null) {
      const cotClock = formatClockTime(data.startTimeISO, leg.cotSec).replace(/\s*\+\d+d$/, '');
      const marginTxt = formatCotMargin(leg.cotMarginSec);
      ctx.fillStyle = 'rgba(248, 250, 252, 0.72)';
      ctx.font = '500 16px "IBM Plex Mono", monospace';
      ctx.fillText(`COT ${cotClock}`, pillX + pillW / 2, pillY + 18);

      ctx.fillStyle = fg;
      ctx.font = '700 22px "IBM Plex Mono", monospace';
      ctx.fillText(marginTxt, pillX + pillW / 2, pillY + (dense ? 41 : 45));
    } else {
      ctx.fillStyle = fg;
      ctx.font = '600 24px "IBM Plex Mono", monospace';
      ctx.fillText('—', pillX + pillW / 2, pillY + pillH * 0.66);
    }
  });

  if (omittedCount > 0) {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 20px "IBM Plex Mono", monospace';
    ctx.fillText(
      `+${omittedCount} intermediate checkpoints (see A6 Vest Card / A4 PDF)`,
      W / 2,
      y + tableH + 28,
    );
  }

  // Emergency SOS / ICE Safety Pill above bottom swipe bar
  if (sosClean) {
    const sosY = H - 190;
    const sosH = 54;
    drawRoundedRect(ctx, padX, sosY, innerW, sosH, 4);
    ctx.fillStyle = '#3B0A0D';
    ctx.fill();
    ctx.strokeStyle = '#991B1B';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#FCA5A5';
    ctx.font = '600 24px "IBM Plex Mono", monospace';
    ctx.fillText(
      truncateTextToWidth(ctx, `SOS / ICE: ${sosClean}`, innerW - 36),
      W / 2,
      sosY + 36,
    );
  }

  // Footer wordmark clearing bottom OS swipe bar
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
  ctx.font = '500 24px "IBM Plex Mono", monospace';
  ctx.fillText('trailarc.run  ·  ULTRAMARATHON PACE TELEMETRY', W / 2, H - 96);
}
