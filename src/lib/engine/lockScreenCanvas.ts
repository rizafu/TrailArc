import type { CotStatus, NutritionTargets, PaceStrategyResult } from '../types/domain.ts';
import {
  formatClockTime,
  formatCotMargin,
  formatDuration,
  formatElevation,
  formatMetric,
  formatPace,
} from './format.ts';

export interface LockScreenCardData {
  planName: string;
  subtitle: string;
  startTimeISO: string;
  bibNumber: string;
  result: PaceStrategyResult;
  nutritionTargets: NutritionTargets;
}

function cotColorsDark(status: CotStatus): { fg: string; bg: string } {
  switch (status) {
    case 'safe':
      return { fg: '#79DB8D', bg: '#2E5134' };
    case 'tight':
      return { fg: '#FFB77D', bg: '#6E3900' };
    case 'missed':
      return { fg: '#FFB4AB', bg: '#93000B' };
    default:
      return { fg: '#BECABC', bg: '#222A3D' };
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
 * Renders the 9:19.5 Mobile Lock-Screen Pace Card (1170×2532) strictly following DESIGN.md:
 * Permanently dark Abyssal Midnight Navy (#060E20), top OS-clock safe zone, bold Barlow Condensed
 * telemetry banner, goal/fueling strip, high-contrast checkpoint split table, and trailarc.run footer.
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

  const padX = 68;
  const innerW = W - padX * 2;

  // Top safe margin clearing phone OS lock-screen clock (starts at y = 520)
  let y = 520;

  // Date & Flag-off eyebrow
  ctx.fillStyle = '#79DB8D';
  ctx.font = '600 30px "IBM Plex Sans", sans-serif';
  ctx.textAlign = 'left';
  const bibWidth = data.bibNumber.trim() ? 220 : 0;
  ctx.fillText(truncateTextToWidth(ctx, data.subtitle.toUpperCase(), innerW - bibWidth), padX, y);

  if (data.bibNumber.trim()) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#BECABC';
    ctx.font = '700 36px "Barlow Condensed", sans-serif';
    ctx.fillText(`BIB #${data.bibNumber.trim()}`, W - padX, y);
  }

  y += 72;

  // Hero Race Title (Barlow Condensed ExtraBold)
  ctx.textAlign = 'left';
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '800 68px "Barlow Condensed", sans-serif';
  const titleText = truncateTextToWidth(ctx, data.planName.toUpperCase(), innerW);
  ctx.fillText(titleText, padX, y);

  y += 52;

  // Distance + Elevation + Target strip
  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 28px "IBM Plex Mono", monospace';
  ctx.fillText(
    `${formatMetric(data.result.totalDistKm, 1, ' KM')} · ${formatElevation(data.result.totalGainM, { signed: true })} · FLAG-OFF ${formatClockTime(data.startTimeISO, 0)}`,
    padX,
    y,
  );

  y += 44;

  // Goal Time & Fueling Summary Box (#0F172A with 2px #334155 hairline)
  const summaryH = 172;
  drawRoundedRect(ctx, padX, y, innerW, summaryH, 6);
  ctx.fillStyle = '#0F172A';
  ctx.fill();
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.stroke();

  const cols = [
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
    { label: 'BASE FLAT', val: formatPace(data.result.baseFlatPaceSecPerKm, false), color: '#F8FAFC' },
    {
      label: 'FUEL / FLUID / NA',
      val: `${data.nutritionTargets.carbsPerHr}g · ${data.nutritionTargets.fluidsMlPerHr}ml · ${data.nutritionTargets.sodiumMgPerHr ?? 600}mg`,
      color: '#FB923C',
    },
  ];

  const colW = innerW / cols.length;
  cols.forEach((col, i) => {
    const cx = padX + i * colW + 22;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 21px "IBM Plex Sans", sans-serif';
    ctx.fillText(col.label, cx, y + 52);

    ctx.fillStyle = col.color;
    ctx.font = '600 34px "IBM Plex Mono", monospace';
    ctx.fillText(truncateTextToWidth(ctx, col.val, colW - 32), cx, y + 120);
  });

  y += summaryH + 38;

  // Checkpoint Splits Table Container
  const maxRows = Math.min(data.result.legs.length, 13);
  const headerH = 72;
  const rowH = maxRows > 9 ? 96 : 112;
  const tableH = headerH + maxRows * rowH + 16;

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

  // Balanced column anchors preventing multi-day ETA ("05:33 +1d") from colliding with KM
  const colX = {
    wp: padX + 24,
    wpMaxW: 325,
    km: padX + 462,
    eta: padX + 686,
    rest: padX + 800,
    cot: W - padX - 24,
  };

  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 21px "IBM Plex Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('CHECKPOINT', colX.wp, y + 46);
  ctx.textAlign = 'right';
  ctx.fillText('KM', colX.km, y + 46);
  ctx.fillText('ETA', colX.eta, y + 46);
  ctx.fillText('REST', colX.rest, y + 46);
  ctx.fillText('COT', colX.cot, y + 46);

  const legsToShow = data.result.legs.slice(0, maxRows);
  legsToShow.forEach((leg, idx) => {
    const ry = y + headerH + idx * rowH;

    if (idx > 0) {
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(padX + 20, ry);
      ctx.lineTo(W - padX - 20, ry);
      ctx.stroke();
    }

    const midY = ry + rowH * 0.62;
    const rawName = leg.toName.replace(/\s*\(KM\s*[\d.]+\)/i, '').trim();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '600 28px "IBM Plex Sans", sans-serif';
    ctx.fillText(truncateTextToWidth(ctx, rawName, colX.wpMaxW), colX.wp, midY);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 27px "IBM Plex Mono", monospace';
    ctx.fillText(formatMetric(leg.toKm, 1), colX.km, midY);

    // Split multi-day ETA ("05:33 +1d") so day tag renders compactly without crowding KM
    const etaStr = formatClockTime(data.startTimeISO, leg.arrivalSec);
    const dayMatch = etaStr.match(/^(\d{2}:\d{2})\s*(\+\d+d)$/);
    if (dayMatch) {
      ctx.font = '600 21px "IBM Plex Mono", monospace';
      const dayTag = dayMatch[2]!;
      const dayTagW = ctx.measureText(dayTag).width;
      ctx.fillStyle = '#FB923C';
      ctx.fillText(dayTag, colX.eta, midY);

      ctx.font = '600 28px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#F8FAFC';
      ctx.fillText(dayMatch[1]!, colX.eta - dayTagW - 8, midY);
    } else {
      ctx.font = '600 29px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#F8FAFC';
      ctx.fillText(etaStr, colX.eta, midY);
    }

    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 26px "IBM Plex Mono", monospace';
    ctx.fillText(leg.restSec > 0 ? `${Math.round(leg.restSec / 60)}m` : '—', colX.rest, midY);

    // COT margin badge
    const pillText = formatCotMargin(leg.cotMarginSec);
    const { fg, bg } = cotColorsDark(leg.cotStatus);
    const pillW = 166;
    const pillH = 50;
    const pillX = colX.cot - pillW;
    const pillY = ry + (rowH - pillH) / 2;

    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 4);
    ctx.fillStyle = bg;
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.fillStyle = fg;
    ctx.font = '600 26px "IBM Plex Mono", monospace';
    ctx.fillText(pillText, pillX + pillW / 2, pillY + 34);
  });

  if (data.result.legs.length > maxRows) {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 22px "IBM Plex Mono", monospace';
    ctx.fillText(
      `+${data.result.legs.length - maxRows} additional checkpoints (see A4 PDF roadbook)`,
      W / 2,
      y + tableH + 34,
    );
  }

  // Footer subtle trailarc.run wordmark (clearing bottom swipe bar)
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(148, 163, 184, 0.7)';
  ctx.font = '500 26px "IBM Plex Mono", monospace';
  ctx.fillText('trailarc.run  ·  ULTRAMARATHON PACE TELEMETRY', W / 2, H - 110);
}
