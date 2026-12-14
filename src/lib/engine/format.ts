import type { CotStatus } from '../types/domain.ts';

export const MISSING_VALUE = '—';

/** Threshold in seconds separating safe (>= 20m) from tight (0–20m) COT margins. */
export const COT_SAFE_MARGIN_SEC = 20 * 60;

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Classifies a cut-off time margin (cotSec - departureSec) into semantic states
 * per DESIGN.md & PLAN.md:
 * - safe:   >= 20 min (>= 1200s)
 * - tight:  0 <= margin < 20 min
 * - missed: < 0s
 * - none:   null / undefined / NaN
 */
export function classifyCotMargin(marginSec: number | null | undefined): CotStatus {
  if (!isFiniteNumber(marginSec)) return 'none';
  if (marginSec < 0) return 'missed';
  if (marginSec < COT_SAFE_MARGIN_SEC) return 'tight';
  return 'safe';
}

/**
 * Formats a numeric telemetry value safely.
 * Returns '—' for null, undefined, NaN, or Infinity — never 'NaN', 'Infinity', 'N/A', or '#DIV/0!'.
 */
export function formatMetric(
  value: number | null | undefined,
  decimals = 1,
  suffix = '',
): string {
  if (!isFiniteNumber(value)) return MISSING_VALUE;
  const formatted = value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return suffix ? `${formatted}${suffix}` : formatted;
}

/**
 * Formats elevation gain/loss in meters (e.g. "+3,000 m" or "3,000 m").
 */
export function formatElevation(
  meters: number | null | undefined,
  options?: { signed?: boolean; unit?: boolean },
): string {
  if (!isFiniteNumber(meters)) return MISSING_VALUE;
  const rounded = Math.round(meters);
  const absFormatted = Math.abs(rounded).toLocaleString('en-US');
  const sign = options?.signed ? (rounded >= 0 ? '+' : '-') : rounded < 0 ? '-' : '';
  const unit = options?.unit === false ? '' : ' m';
  return `${sign}${absFormatted}${unit}`;
}

/**
 * Formats a duration in seconds as HH:MM:SS (or H:MM if compact).
 */
export function formatDuration(
  totalSec: number | null | undefined,
  options?: { compact?: boolean },
): string {
  if (!isFiniteNumber(totalSec) || totalSec < 0) return MISSING_VALUE;
  const rounded = Math.round(totalSec);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;

  if (options?.compact) {
    if (hours > 0) {
      return `${hours}h ${String(minutes).padStart(2, '0')}m`;
    }
    return `${minutes}m`;
  }

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Formats a pace in seconds per kilometer as "M:SS /km" (or "M:SS" without unit).
 */
export function formatPace(
  secPerKm: number | null | undefined,
  includeUnit = true,
): string {
  if (!isFiniteNumber(secPerKm) || secPerKm <= 0) return MISSING_VALUE;
  const rounded = Math.round(secPerKm);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  const core = `${mins}:${String(secs).padStart(2, '0')}`;
  return includeUnit ? `${core} /km` : core;
}

/**
 * Formats a COT margin in seconds as "+34m", "+0m", "-8m", or "+1h 12m" for >= 60m.
 */
export function formatCotMargin(marginSec: number | null | undefined): string {
  if (!isFiniteNumber(marginSec)) return MISSING_VALUE;
  const roundedMin = Math.trunc(marginSec / 60);
  const sign = marginSec < 0 ? '-' : '+';
  const absMin = Math.abs(roundedMin);
  if (absMin >= 60) {
    const h = Math.floor(absMin / 60);
    const m = absMin % 60;
    return m === 0 ? `${sign}${h}h` : `${sign}${h}h ${m}m`;
  }
  return `${sign}${absMin}m`;
}

/**
 * Formats a wall-clock 24-hour time given an ISO start timestamp and offset in seconds.
 * Parses the local clock offset directly from ISO string if present (e.g. +08:00) so
 * Indonesian / Asian race local times render accurately regardless of viewer timezone.
 */
export function formatClockTime(
  startTimeISO: string | null | undefined,
  offsetSec: number | null | undefined,
): string {
  if (!startTimeISO || !isFiniteNumber(offsetSec)) return MISSING_VALUE;

  // Match YYYY-MM-DDTHH:MM(:SS)? to preserve race-local wall-clock time without browser TZ drift
  const match = startTimeISO.match(/T(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!match) {
    const parsed = new Date(startTimeISO);
    if (Number.isNaN(parsed.getTime())) return MISSING_VALUE;
    const shifted = new Date(parsed.getTime() + offsetSec * 1000);
    return `${String(shifted.getUTCHours()).padStart(2, '0')}:${String(shifted.getUTCMinutes()).padStart(2, '0')}`;
  }

  const startH = Number(match[1]);
  const startM = Number(match[2]);
  const startS = match[3] ? Number(match[3]) : 0;
  const startTotalSec = startH * 3600 + startM * 60 + startS;
  const totalDaySec = Math.round(startTotalSec + offsetSec);
  const dayOverflow = Math.floor(totalDaySec / 86400);
  const wrapped = ((totalDaySec % 86400) + 86400) % 86400;
  const hh = Math.floor(wrapped / 3600);
  const mm = Math.floor((wrapped % 3600) / 60);
  const base = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  return dayOverflow > 0 ? `${base} +${dayOverflow}d` : base;
}

/**
 * Formats signed percentage grade (e.g. "+12.4%", "-8.1%", "0.0%").
 */
export function formatGrade(grade: number | null | undefined, decimals = 1): string {
  if (!isFiniteNumber(grade)) return MISSING_VALUE;
  const pct = grade * 100;
  const sign = pct > 0.05 ? '+' : '';
  return `${sign}${pct.toFixed(decimals)}%`;
}
