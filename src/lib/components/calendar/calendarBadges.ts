import type { RaceStatus, ReadinessLevel } from '../../types/domain.ts';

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
