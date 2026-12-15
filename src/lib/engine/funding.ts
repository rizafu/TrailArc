export interface FundingStatus {
  year: number;
  label: string;
  targetIdr: number;
  raisedIdr: number;
  hostingCostIdr: number;
  trakteerUrl: string | null;
  kofiUrl: string | null;
  githubSponsorsUrl: string | null;
  lastUpdated: string;
}

export interface FundingProgress {
  percent: number;
  clampedPercent: number;
  remainingIdr: number;
  isFunded: boolean;
}

export interface SupportTier {
  id: 'gel' | 'drop-bag' | 'race-bib';
  title: string;
  amountIdr: number;
  note: string;
  icon: string;
}

export const FALLBACK_FUNDING_STATUS: FundingStatus = {
  year: 2027,
  label: '2027 trailarc.run Domain Renewal Fund',
  targetIdr: 350000,
  raisedIdr: 0,
  hostingCostIdr: 0,
  trakteerUrl: 'https://trakteer.id/trailarc',
  kofiUrl: 'https://ko-fi.com/trailarc',
  githubSponsorsUrl: null,
  lastUpdated: '2026-12-15',
};

export const SUPPORT_TIERS: SupportTier[] = [
  {
    id: 'gel',
    title: '1 Energy Gel',
    amountIdr: 25000,
    note: 'Thanks for the GPX pace plan!',
    icon: 'bolt',
  },
  {
    id: 'drop-bag',
    title: '1 Aid Station Drop Bag',
    amountIdr: 50000,
    note: 'Covers ~2 months of trailarc.run.',
    icon: 'backpack',
  },
  {
    id: 'race-bib',
    title: '1 Race Bib',
    amountIdr: 100000,
    note: 'Keeps TrailArc 100% free & ad-free for the community.',
    icon: 'confirmation_number',
  },
];

function sanitizeUrl(value: unknown, fallback: string | null): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!/^https?:\/\//i.test(trimmed)) return fallback;
  return trimmed;
}

function sanitizeNonNegativeInt(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return fallback;
  }
  return Math.round(value);
}

/**
 * Safely validates static funding.json payloads with graceful offline/malformed fallback.
 */
export function parseFundingStatus(raw: unknown): FundingStatus {
  if (!raw || typeof raw !== 'object') {
    return { ...FALLBACK_FUNDING_STATUS };
  }
  const obj = raw as Record<string, unknown>;
  const year =
    typeof obj.year === 'number' && Number.isFinite(obj.year) && obj.year >= 2024
      ? Math.round(obj.year)
      : FALLBACK_FUNDING_STATUS.year;

  return {
    year,
    label:
      typeof obj.label === 'string' && obj.label.trim().length > 0
        ? obj.label.trim()
        : FALLBACK_FUNDING_STATUS.label,
    targetIdr: sanitizeNonNegativeInt(obj.targetIdr, FALLBACK_FUNDING_STATUS.targetIdr),
    raisedIdr: sanitizeNonNegativeInt(obj.raisedIdr, FALLBACK_FUNDING_STATUS.raisedIdr),
    hostingCostIdr: sanitizeNonNegativeInt(
      obj.hostingCostIdr,
      FALLBACK_FUNDING_STATUS.hostingCostIdr,
    ),
    trakteerUrl: sanitizeUrl(obj.trakteerUrl, FALLBACK_FUNDING_STATUS.trakteerUrl),
    kofiUrl: sanitizeUrl(obj.kofiUrl, FALLBACK_FUNDING_STATUS.kofiUrl),
    githubSponsorsUrl: sanitizeUrl(
      obj.githubSponsorsUrl,
      FALLBACK_FUNDING_STATUS.githubSponsorsUrl,
    ),
    lastUpdated:
      typeof obj.lastUpdated === 'string' && obj.lastUpdated.trim().length > 0
        ? obj.lastUpdated.trim()
        : FALLBACK_FUNDING_STATUS.lastUpdated,
  };
}

/**
 * Computes transparent annual domain-fund progress without NaN/Infinity edge cases.
 */
export function computeFundingProgress(status: FundingStatus): FundingProgress {
  const target = Number.isFinite(status.targetIdr) && status.targetIdr > 0 ? status.targetIdr : 0;
  const raised = Number.isFinite(status.raisedIdr) && status.raisedIdr > 0 ? status.raisedIdr : 0;

  if (target === 0) {
    return {
      percent: 100,
      clampedPercent: 100,
      remainingIdr: 0,
      isFunded: true,
    };
  }

  const rawPercent = (raised / target) * 100;
  const percent = Math.round(rawPercent);
  const clampedPercent = Math.min(100, Math.max(0, Number(rawPercent.toFixed(1))));
  const remainingIdr = Math.max(0, target - raised);

  return {
    percent,
    clampedPercent,
    remainingIdr,
    isFunded: raised >= target,
  };
}

/**
 * Formats Indonesian Rupiah cleanly (e.g. "Rp 350.000"), returning "—" for invalid values.
 */
export function formatIdr(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return '—';
  }
  const rounded = Math.round(amount);
  const sign = rounded < 0 ? '-' : '';
  const digits = Math.abs(rounded)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}Rp ${digits}`;
}
