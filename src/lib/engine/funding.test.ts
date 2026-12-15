import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFundingProgress,
  FALLBACK_FUNDING_STATUS,
  formatIdr,
  parseFundingStatus,
  SUPPORT_TIERS,
} from './funding.ts';

describe('Community Funding Status & IDR Formatter (funding.ts)', () => {
  it('parses valid funding.json payloads and falls back safely on malformed input', () => {
    const parsed = parseFundingStatus({
      year: 2027,
      label: '2027 trailarc.run Domain Renewal Fund',
      targetIdr: 350000,
      raisedIdr: 125000,
      hostingCostIdr: 0,
      trakteerUrl: 'https://trakteer.id/trailarc',
      kofiUrl: 'https://ko-fi.com/trailarc',
      githubSponsorsUrl: null,
      lastUpdated: '2026-12-15',
    });

    assert.equal(parsed.targetIdr, 350000);
    assert.equal(parsed.raisedIdr, 125000);
    assert.equal(parsed.trakteerUrl, 'https://trakteer.id/trailarc');
    assert.equal(parsed.kofiUrl, 'https://ko-fi.com/trailarc');
    assert.equal(parsed.githubSponsorsUrl, null);

    const fallback = parseFundingStatus(null);
    assert.deepEqual(fallback, FALLBACK_FUNDING_STATUS);

    const sanitized = parseFundingStatus({
      targetIdr: -10,
      raisedIdr: Number.NaN,
      trakteerUrl: 'javascript:alert(1)',
    });
    assert.equal(sanitized.targetIdr, FALLBACK_FUNDING_STATUS.targetIdr);
    assert.equal(sanitized.raisedIdr, 0);
    assert.equal(sanitized.trakteerUrl, FALLBACK_FUNDING_STATUS.trakteerUrl);
  });

  it('computes funding progress accurately across 0%, partial, and over-funded states', () => {
    const zero = computeFundingProgress({
      ...FALLBACK_FUNDING_STATUS,
      targetIdr: 350000,
      raisedIdr: 0,
    });
    assert.equal(zero.percent, 0);
    assert.equal(zero.clampedPercent, 0);
    assert.equal(zero.remainingIdr, 350000);
    assert.equal(zero.isFunded, false);

    const partial = computeFundingProgress({
      ...FALLBACK_FUNDING_STATUS,
      targetIdr: 350000,
      raisedIdr: 175000,
    });
    assert.equal(partial.percent, 50);
    assert.equal(partial.clampedPercent, 50);
    assert.equal(partial.remainingIdr, 175000);
    assert.equal(partial.isFunded, false);

    const over = computeFundingProgress({
      ...FALLBACK_FUNDING_STATUS,
      targetIdr: 350000,
      raisedIdr: 420000,
    });
    assert.equal(over.percent, 120);
    assert.equal(over.clampedPercent, 100);
    assert.equal(over.remainingIdr, 0);
    assert.equal(over.isFunded, true);
  });

  it('formats IDR cleanly and returns em-dash for invalid inputs', () => {
    assert.equal(formatIdr(0), 'Rp 0');
    assert.equal(formatIdr(25000), 'Rp 25.000');
    assert.equal(formatIdr(350000), 'Rp 350.000');
    assert.equal(formatIdr(1250000), 'Rp 1.250.000');
    assert.equal(formatIdr(null), '—');
    assert.equal(formatIdr(undefined), '—');
    assert.equal(formatIdr(Number.NaN), '—');
    assert.equal(formatIdr(Number.POSITIVE_INFINITY), '—');
    assert.equal(SUPPORT_TIERS.length, 3);
  });
});
