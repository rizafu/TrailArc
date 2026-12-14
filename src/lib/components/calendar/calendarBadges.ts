import type { RaceStatus, ReadinessLevel } from '../../types/domain.ts';

export function statusPillClasses(status: RaceStatus): string {
  switch (status) {
    case 'open':
      return 'bg-status-safe-bg text-status-safe';
    case 'rescheduled':
    case 'unclear':
      return 'bg-status-caution-bg text-status-caution';
    case 'canceled':
      return 'bg-status-danger-bg text-status-danger';
    case 'closed':
      return 'bg-surface-container-highest text-on-surface';
    case 'done':
      return 'bg-surface-container text-on-surface-variant';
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
      return 'RESCHEDULED';
    case 'canceled':
      return 'CANCELED';
    case 'unclear':
      return 'UNCLEAR';
  }
}

export function readinessPillClasses(level: ReadinessLevel): string {
  switch (level) {
    case 'ready':
      return 'bg-status-safe-bg text-status-safe';
    case 'stretch':
      return 'bg-status-caution-bg text-status-caution';
    case 'risk':
      return 'bg-status-danger-bg text-status-danger';
    default:
      return 'bg-surface-container text-on-surface-variant';
  }
}

export function readinessDotClasses(level: ReadinessLevel): string {
  switch (level) {
    case 'ready':
      return 'bg-status-safe';
    case 'stretch':
      return 'bg-status-caution';
    case 'risk':
      return 'bg-status-danger';
    default:
      return 'bg-outline';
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
