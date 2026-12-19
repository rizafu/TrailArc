import type { RaceStatus, ReadinessLevel, UtmbIndexBucket } from '../../types/domain.ts';

export function statusPillClasses(status: RaceStatus): string {
  switch (status) {
    case 'open':
      return 'border border-trail-emerald bg-trail-emerald text-white';
    case 'rescheduled':
    case 'unclear':
      return 'border border-summit-orange bg-summit-orange text-white';
    case 'canceled':
      return 'border border-danger-red bg-danger-red text-white';
    case 'closed':
      return 'border border-ink/40 bg-sheet-alt text-ink';
    case 'done':
      return 'border border-ink/25 bg-sheet-alt text-ink-muted';
  }
}

export function statusLabel(status: RaceStatus): string {
  switch (status) {
    case 'open':
      return 'OPEN';
    case 'closed':
      return 'CLOSED';
    case 'done':
      return 'DONE';
    case 'rescheduled':
      return 'RESCHED';
    case 'canceled':
      return 'CANCELED';
    case 'unclear':
      return 'UNCLEAR';
  }
}

export function readinessPillClasses(level: ReadinessLevel): string {
  switch (level) {
    case 'ready':
      return 'border border-trail-emerald bg-status-safe-bg text-trail-emerald';
    case 'stretch':
      return 'border border-summit-orange bg-status-caution-bg text-status-caution';
    case 'risk':
      return 'border border-danger-red bg-status-danger-bg text-danger-red';
    default:
      return 'border border-ink/30 bg-sheet-alt text-ink-muted';
  }
}

export function readinessDotClasses(level: ReadinessLevel): string {
  switch (level) {
    case 'ready':
      return 'bg-trail-emerald';
    case 'stretch':
      return 'bg-summit-orange';
    case 'risk':
      return 'bg-danger-red';
    default:
      return 'bg-ink-muted';
  }
}

export function readinessLabel(level: ReadinessLevel): string {
  switch (level) {
    case 'ready':
      return 'READY';
    case 'stretch':
      return 'STRETCH';
    case 'risk':
      return 'HIGH RISK';
    default:
      return '—';
  }
}

/**
 * Official ITRA race points ring & numeral colors (0–6 scale):
 * 0 = Grey, 1 = Lime, 2 = Yellow, 3 = Sky Cyan, 4 = Magenta/Orchid, 5 = Orange, 6 = Red.
 */
export function itraPointColor(points: number): string {
  switch (Math.round(points)) {
    case 0:
      return '#9CA3AF';
    case 1:
      return '#84CC16';
    case 2:
      return '#FACC15';
    case 3:
      return '#38BDF8';
    case 4:
      return '#C856A8';
    case 5:
      return '#F97316';
    case 6:
      return '#EF4444';
    default:
      return '#9CA3AF';
  }
}

/**
 * Official UTMB Index race category colors:
 * 20K = Yellow, 50K = Orange, 100K = Green, 100M = Red.
 */
export function utmbIndexPillClasses(bucket: UtmbIndexBucket): string {
  switch (bucket) {
    case '20K':
      return 'border border-[#CA8A04]/50 bg-[#FDE047] text-[#0F172A]';
    case '50K':
      return 'border border-[#C2410C]/50 bg-[#FF5500] text-white';
    case '100K':
      return 'border border-[#4D7C0F]/50 bg-[#7CC143] text-[#0F172A]';
    case '100M':
      return 'border border-[#991B1B]/50 bg-[#E11D2E] text-white';
  }
}

export function utmbIndexDotColor(bucket: UtmbIndexBucket): string {
  switch (bucket) {
    case '20K':
      return '#EAB308';
    case '50K':
      return '#FF5500';
    case '100K':
      return '#7CC143';
    case '100M':
      return '#E11D2E';
  }
}
