import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import type { Race } from '../src/lib/types/domain.ts';
import {
  computeCountdownDays,
  computeMonthBuckets,
  computeYearBuckets,
  DEFAULT_CALENDAR_FILTERS,
  enrichRaceCategories,
  filterRaceCategories,
  formatCountdown,
  formatCurrency,
  getRaceTimezone,
  groupRowsByMonthAndRace,
  MISSING_VALUE,
  seedTargetSecondsForCategory,
  sortRaceRows,
} from '../src/lib/engine/index.ts';

const racesJsonPath = resolve(process.cwd(), 'public/data/races.json');
const catalog = JSON.parse(readFileSync(racesJsonPath, 'utf8')) as Race[];

describe('Static Trail Catalog Validation (public/data/races.json)', () => {
  it('has valid schema, unique IDs, valid coordinates, and satisfies GPX hygiene rules', () => {
    assert.ok(Array.isArray(catalog) && catalog.length >= 12);

    const raceIds = new Set<string>();
    const categoryIds = new Set<string>();
    const validStatuses = new Set(['open', 'closed', 'done', 'rescheduled', 'canceled', 'unclear']);
    const validRegions = new Set(['indonesia', 'asia_utmb', 'asia_regional']);
    const validCurrencies = new Set([
      'IDR', 'THB', 'MYR', 'JPY', 'HKD', 'USD', 'KRW', 'CNY', 'VND', 'SGD', 'PHP', 'TWD',
    ]);
    const validVerifications = new Set(['verified', 'partial', 'unverified']);

    for (const race of catalog) {
      assert.ok(race.id && !raceIds.has(race.id), `Duplicate or empty race id: ${race.id}`);
      raceIds.add(race.id);
      assert.ok(validRegions.has(race.region), `Invalid region: ${race.region}`);
      assert.ok(validStatuses.has(race.status), `Invalid status: ${race.status}`);
      assert.ok(validCurrencies.has(race.currency), `Invalid currency: ${race.currency}`);
      assert.match(race.startDate, /^\d{4}-\d{2}-\d{2}$/);
      assert.match(race.endDate, /^\d{4}-\d{2}-\d{2}$/);
      assert.equal(race.coords.length, 2);
      assert.ok(race.coords[0] >= -90 && race.coords[0] <= 90);
      assert.ok(race.coords[1] >= -180 && race.coords[1] <= 180);
      if (race.verificationStatus) {
        assert.ok(validVerifications.has(race.verificationStatus), `Invalid verificationStatus: ${race.verificationStatus}`);
      }
      if (race.lastVerifiedAt) {
        assert.match(race.lastVerifiedAt, /^\d{4}-\d{2}-\d{2}$/);
      }
      assert.ok(race.categories.length > 0);

      for (const cat of race.categories) {
        assert.ok(cat.id && !categoryIds.has(cat.id), `Duplicate category id: ${cat.id}`);
        categoryIds.add(cat.id);

        if (cat.gpxUrl) {
          // Any hosted GPX file referenced in races.json must actually exist in public/gpx/
          const localPath = resolve(process.cwd(), 'public', cat.gpxUrl.replace(/^\.?\//, ''));
          assert.ok(
            existsSync(localPath),
            `Referenced gpxUrl ${cat.gpxUrl} does not exist at ${localPath}`,
          );
          assert.ok(cat.gpxSourceUrl, `Hosted gpxUrl ${cat.gpxUrl} must include gpxSourceUrl attribution`);
        }
      }
    }
  });
});

describe('Calendar Filtering, Sorting, Countdowns & Currency (Milestone 3)', () => {
  const refDate = new Date(Date.UTC(2026, 11, 14)); // 2026-12-14

  it('computes accurate H-X countdowns and status overrides', () => {
    assert.equal(computeCountdownDays('2026-12-27', refDate), 13);
    assert.equal(formatCountdown(13, 'open'), 'H-13');
    assert.equal(formatCountdown(0, 'open'), 'H-0');
    assert.equal(formatCountdown(-5, 'done'), 'DONE');
    assert.equal(formatCountdown(50, 'canceled'), 'CANC');
  });

  it('formats multi-currency fees safely and renders em-dash on null', () => {
    assert.equal(formatCurrency(1_250_000, 'IDR', true), 'IDR 1.25M');
    assert.equal(formatCurrency(48_000, 'JPY'), 'JPY 48,000');
    assert.equal(formatCurrency(220, 'USD'), 'USD 220');
    assert.equal(formatCurrency(null, 'IDR'), MISSING_VALUE);
    assert.equal(formatCurrency(Number.NaN, 'THB'), MISSING_VALUE);
  });

  it('defaults to upcoming and filters multi-axis criteria including year, region, UTMB bucket, readiness, and month scrubber', () => {
    assert.equal(DEFAULT_CALENDAR_FILTERS.relativeTime, 'upcoming');
    assert.equal(DEFAULT_CALENDAR_FILTERS.year, 'all');

    const profile = { itraIndex: 420, comfortEffortPerHr: 5.2 };
    const rows = enrichRaceCategories(catalog, profile, refDate);

    // Default upcoming filter excludes past races
    const upcomingDefault = filterRaceCategories(rows, DEFAULT_CALENDAR_FILTERS);
    assert.ok(upcomingDefault.length > 0);
    assert.ok(upcomingDefault.every((r) => r.countdownDays >= 0));

    // Year filter + All dates
    const yearBuckets = computeYearBuckets(catalog);
    assert.ok(yearBuckets.some((b) => b.year === '2026'));
    assert.ok(yearBuckets.some((b) => b.year === '2027'));

    const only2026 = filterRaceCategories(rows, {
      ...DEFAULT_CALENDAR_FILTERS,
      relativeTime: 'all',
      year: '2026',
    });
    assert.ok(only2026.length > 0);
    assert.ok(only2026.every((r) => r.race.startDate.startsWith('2026')));

    // Region filter: Asia UTMB
    const asia = filterRaceCategories(rows, {
      ...DEFAULT_CALENDAR_FILTERS,
      relativeTime: 'all',
      region: 'asia_utmb',
    });
    assert.ok(asia.length > 0);
    assert.ok(asia.every((r) => r.race.region === 'asia_utmb'));

    // Region filter: Asia Trail (Non-UTMB Regional)
    const asiaRegional = filterRaceCategories(rows, {
      ...DEFAULT_CALENDAR_FILTERS,
      relativeTime: 'all',
      region: 'asia_regional',
    });
    assert.ok(asiaRegional.length > 0);
    assert.ok(asiaRegional.every((r) => r.race.region === 'asia_regional'));

    // Search + UTMB bucket filter across all dates (matches both 2026 & 2027 Rinjani 36K editions)
    const rinjani50 = filterRaceCategories(rows, {
      ...DEFAULT_CALENDAR_FILTERS,
      relativeTime: 'all',
      query: 'rinjani',
      utmbBucket: '50K',
    });
    assert.equal(rinjani50.length, 2);
    assert.ok(rinjani50.every((r) => r.category.label === '36K'));

    // Readiness filter
    const readyOnly = filterRaceCategories(rows, {
      ...DEFAULT_CALENDAR_FILTERS,
      relativeTime: 'all',
      readiness: 'ready',
    });
    assert.ok(readyOnly.length > 0);
    assert.ok(readyOnly.every((r) => r.readiness === 'ready'));

    const stretchOnly = filterRaceCategories(rows, {
      ...DEFAULT_CALENDAR_FILTERS,
      relativeTime: 'all',
      readiness: 'stretch',
    });
    assert.ok(stretchOnly.every((r) => r.readiness === 'stretch'));

    // Done filter returns past / completed races
    const doneOnly = filterRaceCategories(rows, {
      ...DEFAULT_CALENDAR_FILTERS,
      relativeTime: 'done',
    });
    assert.ok(doneOnly.length > 0);
    assert.ok(doneOnly.every((r) => r.countdownDays < 0 || r.race.status === 'done'));

    // Relative time filter: next 30 days from 2026-12-14 -> includes GP100 (Dec 25) & Syalana (Jan 10)
    const next30 = filterRaceCategories(rows, {
      ...DEFAULT_CALENDAR_FILTERS,
      relativeTime: 'next_30d',
    });
    assert.ok(next30.some((r) => r.race.id === 'gp100-2026'));
    assert.ok(next30.every((r) => r.countdownDays >= 0 && r.countdownDays <= 30));
  });

  it('sorts analytics rows cleanly with missing/null metrics always pinned to bottom', () => {
    const rows = enrichRaceCategories(catalog, null, refDate);
    const byEffortPerHrDesc = sortRaceRows(rows, 'effortPerHr', 'desc');
    const lastRow = byEffortPerHrDesc[byEffortPerHrDesc.length - 1]!;
    // Categories with pending/null COT must have effortPerHr: null and sort last
    assert.equal(lastRow.metrics.effortPerHr, null);

    const byEffortPerHrAsc = sortRaceRows(rows, 'effortPerHr', 'asc');
    assert.equal(byEffortPerHrAsc[byEffortPerHrAsc.length - 1]!.metrics.effortPerHr, null);
    assert.ok(byEffortPerHrAsc[0]!.metrics.effortPerHr !== null);
  });

  it('computes month buckets, groups rows chronologically, and seeds Plan This Race goal time', () => {
    const buckets = computeMonthBuckets(catalog);
    assert.ok(buckets.length >= 6);
    const totalCount = buckets.reduce((acc, b) => acc + b.raceCount, 0);
    assert.equal(totalCount, catalog.length);

    const rows = enrichRaceCategories(catalog, { itraIndex: 420, comfortEffortPerHr: 5.5 }, refDate);
    const grouped = groupRowsByMonthAndRace(rows);
    assert.equal(grouped.length, buckets.length);

    // Seeded goal for Rinjani 36K (67.79 Effort-KM) at 5.5 e-km/hr ≈ 12.3h -> < 15h COT
    const rinjani36 = rows.find((r) => r.category.id === 'rinjani100-2027-36k')!;
    const seededSec = seedTargetSecondsForCategory(rinjani36.category, {
      itraIndex: 420,
      comfortEffortPerHr: 5.5,
    });
    assert.ok(seededSec >= 8 * 3600 && seededSec <= 14.5 * 3600);
  });

  it('supports onlyWithGpx filtering, cotMinutes sorting, and full precomputed GPX profile coverage', () => {
    const rows = enrichRaceCategories(catalog, null, refDate);
    const gpxOnly = filterRaceCategories(rows, {
      ...DEFAULT_CALENDAR_FILTERS,
      onlyWithGpx: true,
    });
    assert.ok(gpxOnly.length > 0);
    assert.ok(gpxOnly.every((r) => Boolean(r.category.gpxUrl)));

    const byCotDesc = sortRaceRows(rows, 'cotMinutes', 'desc');
    assert.ok((byCotDesc[0]!.category.overallCotMinutes ?? 0) >= (byCotDesc[1]!.category.overallCotMinutes ?? 0));
    assert.equal(byCotDesc[byCotDesc.length - 1]!.category.overallCotMinutes, null);

    // Every hosted gpxUrl in races.json must have a precomputed profile in public/data/gpx-profiles.json
    const profilesPath = resolve(process.cwd(), 'public/data/gpx-profiles.json');
    const profiles = JSON.parse(readFileSync(profilesPath, 'utf8')) as Record<
      string,
      { samples: number[]; minM: number; maxM: number; peakIdx: number }
    >;
    const missingProfiles = rows
      .filter((r) => Boolean(r.category.gpxUrl))
      .filter((r) => !profiles[r.category.gpxUrl!])
      .map((r) => `${r.race.id}:${r.category.id} -> ${r.category.gpxUrl}`);
    assert.deepEqual(missingProfiles, []);

    // Major mountain GPX tracks carry snapped waypoints for RaceDetailDrawer
    const bts100 = profiles['./gpx/bts100-100k.gpx'] as {
      waypoints?: Array<{ name: string; km: number; eleM: number; kind: string }>;
    };
    assert.ok(bts100.waypoints && bts100.waypoints.length >= 6);
    assert.equal(bts100.waypoints[0]!.kind, 'aid');
  });

  it('resolves accurate local race timezone offsets by region and province', () => {
    assert.deepEqual(getRaceTimezone({ region: 'indonesia', province: 'Jawa Barat' }), {
      offset: '+07:00',
      label: 'WIB',
    });
    assert.deepEqual(getRaceTimezone({ region: 'indonesia', province: 'Nusa Tenggara Barat' }), {
      offset: '+08:00',
      label: 'WITA',
    });
    assert.deepEqual(getRaceTimezone({ region: 'indonesia', province: 'Bali' }), {
      offset: '+08:00',
      label: 'WITA',
    });
    assert.deepEqual(getRaceTimezone({ region: 'asia_utmb', province: 'Japan' }), {
      offset: '+09:00',
      label: 'JST',
    });
    assert.deepEqual(getRaceTimezone({ region: 'asia_utmb', province: 'Thailand' }), {
      offset: '+07:00',
      label: 'ICT',
    });
    assert.deepEqual(getRaceTimezone({ region: 'asia_utmb', province: 'South Korea' }), {
      offset: '+09:00',
      label: 'KST',
    });
  });
});
