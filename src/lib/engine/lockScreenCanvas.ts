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

  const padX = 72;
  const innerW = W - padX * 2;

  // Top safe margin clearing phone OS lock-screen clock (starts at y = 520)
  let y = 520;

  // Date & Flag-off eyebrow
  ctx.fillStyle = '#79DB8D';
  ctx.font = '600 32px "IBM Plex Sans", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(data.subtitle.toUpperCase(), padX, y);

  if (data.bibNumber.trim()) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#BECABC';
    ctx.font = '700 36px "Barlow Condensed", sans-serif';
    ctx.fillText(`BIB #${data.bibNumber.trim()}`, W - padX, y);
  }

  y += 72;

  // Hero Race Title (Barlow Condensed Bold)
  ctx.textAlign = 'left';
  ctx.fillStyle = '#DAE2FD';
  ctx.font = '700 72px "Barlow Condensed", sans-serif';
  const titleText = data.planName.toUpperCase().slice(0, 32);
  ctx.fillText(titleText, padX, y);

  y += 54;

  // Distance + Elevation + Target strip
  ctx.fillStyle = '#BECABC';
  ctx.font = '600 36px "Barlow Condensed", sans-serif';
  ctx.fillText(
    `${formatMetric(data.result.totalDistKm, 1, ' KM')}   ·   ${formatElevation(data.result.totalGainM, { signed: true })}   ·   FLAG-OFF ${formatClockTime(data.startTimeISO, 0)}`,
    padX,
    y,
  );

  y += 44;

  // Goal Time & Fueling Summary Box (#131B2E with 1px #3F493F hairline)
  const summaryH = 176;
  drawRoundedRect(ctx, padX, y, innerW, summaryH, 20);
  ctx.fillStyle = '#131B2E';
  ctx.fill();
  ctx.strokeStyle = '#3F493F';
  ctx.lineWidth = 2;
  ctx.stroke();

  const cols = [
    { label: 'GOAL FINISH', val: formatDuration(data.result.projectedTotalSec), color: '#79DB8D' },
    { label: 'FINISH CLOCK', val: formatClockTime(data.startTimeISO, data.result.projectedTotalSec), color: '#DAE2FD' },
    { label: 'BASE FLAT', val: formatPace(data.result.baseFlatPaceSecPerKm, false), color: '#DAE2FD' },
    {
      label: 'FUEL / FLUID',
      val: `${data.nutritionTargets.carbsPerHr}g · ${data.nutritionTargets.fluidsMlPerHr}ml`,
      color: '#FFB77D',
    },
  ];

  const colW = innerW / cols.length;
  cols.forEach((col, i) => {
    const cx = padX + i * colW + 28;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#BECABC';
    ctx.font = '600 22px "IBM Plex Sans", sans-serif';
    ctx.fillText(col.label, cx, y + 54);

    ctx.fillStyle = col.color;
    ctx.font = '700 48px "Barlow Condensed", sans-serif';
    ctx.fillText(col.val, cx, y + 124);
  });

  y += summaryH + 40;

  // Checkpoint Splits Table Container
  const maxRows = Math.min(data.result.legs.length, 13);
  const headerH = 74;
  const rowH = maxRows > 9 ? 96 : 114;
  const tableH = headerH + maxRows * rowH + 16;

  drawRoundedRect(ctx, padX, y, innerW, tableH, 20);
  ctx.fillStyle = '#131B2E';
  ctx.fill();
  ctx.strokeStyle = '#3F493F';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Table header strip
  drawRoundedRect(ctx, padX + 2, y + 2, innerW - 4, headerH, 18);
  ctx.fillStyle = '#171F33';
  ctx.fill();

  const colX = {
    wp: padX + 28,
    km: padX + 490,
    eta: padX + 660,
    rest: padX + 800,
    cot: W - padX - 28,
  };

  ctx.fillStyle = '#BECABC';
  ctx.font = '600 24px "IBM Plex Sans", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('CHECKPOINT', colX.wp, y + 48);
  ctx.textAlign = 'right';
  ctx.fillText('KM', colX.km, y + 48);
  ctx.fillText('ETA', colX.eta, y + 48);
  ctx.fillText('REST', colX.rest, y + 48);
  ctx.fillText('COT MARGIN', colX.cot, y + 48);

  const legsToShow = data.result.legs.slice(0, maxRows);
  legsToShow.forEach((leg, idx) => {
    const ry = y + headerH + idx * rowH;

    if (idx > 0) {
      ctx.strokeStyle = '#222A3D';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(padX + 20, ry);
      ctx.lineTo(W - padX - 20, ry);
      ctx.stroke();
    }

    const midY = ry + rowH * 0.62;
    const cleanName = leg.toName.replace(/\s*\(KM\s*[\d.]+\)/i, '').slice(0, 20);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#DAE2FD';
    ctx.font = '600 32px "IBM Plex Sans", sans-serif';
    ctx.fillText(cleanName, colX.wp, midY);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#BECABC';
    ctx.font = '600 36px "Barlow Condensed", sans-serif';
    ctx.fillText(formatMetric(leg.toKm, 1), colX.km, midY);

    ctx.fillStyle = '#DAE2FD';
    ctx.font = '700 38px "Barlow Condensed", sans-serif';
    ctx.fillText(formatClockTime(data.startTimeISO, leg.arrivalSec), colX.eta, midY);

    ctx.fillStyle = '#BECABC';
    ctx.font = '600 34px "Barlow Condensed", sans-serif';
    ctx.fillText(leg.restSec > 0 ? `${Math.round(leg.restSec / 60)}m` : '—', colX.rest, midY);

    // COT margin pill
    const pillText = formatCotMargin(leg.cotMarginSec);
    const { fg, bg } = cotColorsDark(leg.cotStatus);
    const pillW = 154;
    const pillH = 52;
    const pillX = colX.cot - pillW;
    const pillY = ry + (rowH - pillH) / 2;

    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 26);
    ctx.fillStyle = bg;
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.fillStyle = fg;
    ctx.font = '700 34px "Barlow Condensed", sans-serif';
    ctx.fillText(pillText, pillX + pillW / 2, pillY + 37);
  });

  // Footer subtle trailarc.run wordmark (clearing bottom swipe bar)
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(190, 202, 188, 0.6)';
  ctx.font = '500 28px "IBM Plex Sans", sans-serif';
  ctx.fillText('trailarc.run  ·  ULTRAMARATHON PACE TELEMETRY', W / 2, H - 110);
}
