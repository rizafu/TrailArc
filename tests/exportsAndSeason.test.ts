import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import type { PlanWaypoint, Race, SavedPacePlan, TrailArcBackup } from '../src/lib/types/domain.ts';
import {
  buildEnrichedGpx,
  buildRaceIcs,
  buildRoadbookCsv,
  buildSavedPlanId,
  buildSeasonIcs,
  computeNutritionPlan,
  computeSeasonSummary,
  decodeCrewShareHash,
  decodePlanShareHash,
  decodeSeasonShareHash,
  describeWmoWeatherCode,
  encodeCrewShareHash,
  encodePlanShareHash,
  encodeSeasonShareHash,
  isWithinForecastWindow,
  mergeSavedPlanLists,
  parseAndPreprocessGpx,
  parseGpxXml,
  parseTrailArcBackup,
  sanitizeSavedPlans,
  savedPlanToSharePayload,
  serializeTrailArcBackup,
  solvePaceStrategy,
  upsertSavedPlanList,
  type CrewSharePayload,
  type EditablePlanSharePayload,
} from '../src/lib/engine/index.ts';
import { buildDemoMountain36kGpx } from '../src/lib/demo/demoRoute.ts';

const catalog = JSON.parse(
  readFileSync(resolve(process.cwd(), 'public/data/races.json'), 'utf8'),
) as Race[];

describe('Module 4 Logistics: Nutrition & Weather Helpers', () => {
  it('computes per-leg gels, carbs, fluids, and soft flasks accurately', () => {
    const course = parseAndPreprocessGpx(buildDemoMountain36kGpx());
    const waypoints: PlanWaypoint[] = course.waypoints.map((wp) => ({
      id: wp.id,
      name: wp.name,
      km: wp.km,
      type: wp.type,
      restSec: wp.km >= course.distanceKm - 0.1 ? 0 : wp.defaultRestSec,
      cotMin: wp.cotMin,
    }));
    const solved = solvePaceStrategy({
      points: course.points,
      targetTotalSec: 9 * 3600,
      waypoints,
    });

    const nut = computeNutritionPlan(solved.legs, { carbsPerHr: 60, fluidsMlPerHr: 500 });
    assert.equal(nut.legs.length, solved.legs.length);
    assert.ok(nut.totalCarbsGrams > 480 && nut.totalCarbsGrams < 560);
    assert.ok(nut.totalGels >= 20);
    assert.equal(nut.totalSolidServings, 0);
    assert.ok(nut.totalFluidsMl >= 4000);
    assert.ok(nut.maxFlasksPerLeg >= 2);
    assert.ok(nut.totalSodiumMg > 4500);
    assert.ok(nut.totalSaltCaps >= 20);

    // 50/50 Gel & Solid Food substitution + 800 mg/hr tropical sodium target
    const mixed = computeNutritionPlan(solved.legs, {
      carbsPerHr: 60,
      fluidsMlPerHr: 600,
      sodiumMgPerHr: 800,
      solidFoodShare: 0.5,
    });
    assert.ok(mixed.totalSolidServings >= 8, `Expected >= 8 solid servings, got ${mixed.totalSolidServings}`);
    assert.ok(mixed.totalGels < nut.totalGels, 'Solid food substitution must reduce total gels required');
    assert.ok(mixed.totalSaltCaps > nut.totalSaltCaps, 'Higher sodium target must increase SaltStick caps');
    assert.equal(mixed.cadence.sipMlPer15Min, 150);
    assert.ok(mixed.cadence.saltEveryMin !== null && mixed.cadence.saltEveryMin <= 20);
  });

  it('checks 7-day Open-Meteo forecast window and decodes WMO weather codes', () => {
    const refNow = new Date(Date.UTC(2026, 4, 1)); // 2026-05-01
    assert.equal(isWithinForecastWindow('2026-05-05', refNow), true);
    assert.equal(isWithinForecastWindow('2026-05-20', refNow), false);
    assert.equal(isWithinForecastWindow('2026-04-28', refNow), false);

    assert.equal(describeWmoWeatherCode(0).condition, 'Clear');
    assert.equal(describeWmoWeatherCode(63).condition, 'Rain');
    assert.equal(describeWmoWeatherCode(95).condition, 'Thunderstorm');
    assert.equal(describeWmoWeatherCode(null).condition, 'Unknown');
  });
});

describe('Module 5 Race-Day Exports: CSV, Watch GPX, ICS, lz-string Crew & Editable Plan Share & Backup JSON', () => {
  it('exports valid RFC-4180 CSV roadbook (with altitude & night leg) and round-trip watch-ready enriched GPX 1.1', () => {
    const course = parseAndPreprocessGpx(buildDemoMountain36kGpx());
    const waypoints: PlanWaypoint[] = [
      { id: 'w1', name: 'WS 1 Pos 2', km: 11.5, type: 'water', restSec: 180, cotMin: 270, note: 'Refill 2x500ml, salt' },
      { id: 'w2', name: 'AS 2 Crater Rim', km: 18.0, type: 'drop_bag', restSec: 300, cotMin: 480, note: 'Pick up headlamp' },
      { id: 'w3', name: 'Finish', km: course.distanceKm, type: 'checkpoint', restSec: 0, cotMin: 900 },
    ];
    const solved = solvePaceStrategy({
      points: course.points,
      targetTotalSec: 9 * 3600,
      waypoints,
    });

    const csv = buildRoadbookCsv({
      planName: 'Rinjani 36K Sub-9h',
      startTimeISO: '2027-05-15T04:00:00+08:00',
      result: solved,
      waypoints,
      nutritionTargets: { carbsPerHr: 65, fluidsMlPerHr: 550 },
      course,
    });

    const lines = csv.trim().split('\r\n');
    assert.equal(lines.length, 4); // header + 3 legs
    assert.ok(lines[0]!.includes('ETA Clock') && lines[0]!.includes('COT Margin'));
    assert.ok(lines[0]!.includes('CP Altitude (m)') && lines[0]!.includes('Night Leg'));
    assert.ok(lines[1]!.includes(',YES,')); // 04:00 pre-dawn start crosses night window
    assert.ok(lines[1]!.includes('"Refill 2x500ml, salt"')); // properly CSV-quoted comma

    // Round-trip GPX export -> parseGpxXml (including watch-friendly <=15 char names + carry desc)
    const gpxXml = buildEnrichedGpx({
      planName: 'Rinjani 36K Sub-9h',
      course,
      waypoints,
      result: solved,
      startTimeISO: '2027-05-15T06:00:00+08:00',
      nutritionTargets: { carbsPerHr: 65, fluidsMlPerHr: 550, sodiumMgPerHr: 600, solidFoodShare: 0.3 },
    });
    const reparsed = parseGpxXml(gpxXml);
    assert.equal(reparsed.name, 'Rinjani 36K Sub-9h');
    assert.equal(reparsed.waypoints.length, 3);
    assert.ok(reparsed.waypoints.every((w) => w.name.length <= 15));
    assert.ok(gpxXml.includes('Carry '));
    assert.equal(reparsed.trackPoints.length, course.points.length);
  });

  it('generates valid .ics iCalendar content for a race category', () => {
    const rinjani = catalog.find((r) => r.id === 'rinjani100-2027')!;
    const cat36 = rinjani.categories.find((c) => c.id === 'rinjani100-2027-36k')!;
    const ics = buildRaceIcs(rinjani, cat36);
    assert.ok(ics.includes('BEGIN:VCALENDAR'));
    assert.ok(ics.includes(`SUMMARY:${rinjani.name} — ${cat36.label}`));
    assert.ok(ics.includes('DTSTART:20270507T060000'));
    assert.ok(ics.includes('END:VCALENDAR'));
  });

  it('round-trips lz-string Crew Share URL hash cleanly and rejects corrupted hashes', () => {
    const payload: CrewSharePayload = {
      v: 1,
      planName: 'BTS100 100K Sub-26h',
      startTimeISO: '2026-11-06T06:00:00+07:00',
      distanceKm: 100.2,
      elevationGainM: 3970,
      targetTotalSec: 26 * 3600,
      totalRestSec: 2400,
      baseFlatPaceSecPerKm: 540,
      bibNumber: '1042',
      sosContact: 'Race HQ +62 812-0000-1111',
      raceId: 'bts100-2026',
      categoryId: 'bts100-2026-100k',
      nutritionTargets: { carbsPerHr: 65, fluidsMlPerHr: 550, sodiumMgPerHr: 600 },
      legs: [
        {
          name: 'WS 2 Ranupane 1',
          km: 17.1,
          etaSec: 13200,
          restSec: 240,
          etdSec: 13440,
          cotSec: 19800,
          marginSec: 6360,
          status: 'safe',
          carry: '6g · 2×500ml · 8Na',
          note: 'Dry socks & electrolytes',
        },
      ],
    };

    const hash = encodeCrewShareHash(payload);
    assert.ok(hash.startsWith('#crew='));
    assert.ok(hash.length < 700); // compact for WhatsApp links

    const decoded = decodeCrewShareHash(hash);
    assert.deepEqual(decoded, payload);
    assert.equal(decodeCrewShareHash('#other=123'), null);
    assert.equal(decodeCrewShareHash('#crew=corrupted!!!'), null);
  });

  it('round-trips lz-string Editable Plan Share URL hash (#plan=...) and rejects invalid payloads', () => {
    const planPayload: EditablePlanSharePayload = {
      v: 1,
      raceId: 'rinjani100-2027',
      categoryId: 'rinjani100-2027-60k',
      planName: 'Rinjani100 Marvelous Trail 2027 — 60K',
      raceDateISO: '2027-05-07',
      flagOffTime: '05:30',
      targetTotalSec: 16 * 3600 + 30 * 60,
      fatigueDrift: 0.1,
      altitudeAcclimatization: 'acclimatized',
      nutritionTargets: {
        carbsPerHr: 70,
        fluidsMlPerHr: 600,
        sodiumMgPerHr: 800,
        solidFoodShare: 0.3,
      },
      waypoints: [
        {
          id: 'wp-1',
          name: 'W1 Senaru Rim',
          km: 11.5,
          type: 'aid',
          restSec: 300,
          cotMin: 360,
          note: 'Jacket + headlamp',
        },
      ],
      segmentOverrides: [
        {
          fromKm: 11.5,
          toKm: 25.6,
          terrainMult: 1.25,
          lockedPaceSecPerKm: null,
        },
      ],
    };

    const hash = encodePlanShareHash(planPayload);
    assert.ok(hash.startsWith('#plan='));
    const decoded = decodePlanShareHash(hash);
    assert.deepEqual(decoded, planPayload);
    assert.equal(decodePlanShareHash('#crew=abc'), null);
    assert.equal(decodePlanShareHash('#plan=corrupted!!!'), null);
  });

  it('serializes and validates portable v2 .trailarc.json backups with legacy altitude fallback', () => {
    const legacyBackup: TrailArcBackup = {
      version: 2,
      runnerProfile: { itraIndex: 420, comfortEffortPerHr: 5.2 },
      activePlan: null,
      seasonRaces: [
        { raceId: 'rinjani100-2027', categoryId: 'rinjani100-2027-36k', priority: 'A' },
        { raceId: 'slu-2027', categoryId: 'slu-2027-50k', priority: 'B' },
      ],
    };
    const parsedLegacy = parseTrailArcBackup(serializeTrailArcBackup(legacyBackup));
    assert.deepEqual(parsedLegacy, {
      ...legacyBackup,
      runnerProfile: {
        ...legacyBackup.runnerProfile,
        altitudeAcclimatization: 'lowland',
      },
    });

    const acclimBackup: TrailArcBackup = {
      ...legacyBackup,
      runnerProfile: {
        itraIndex: 420,
        comfortEffortPerHr: 5.2,
        altitudeAcclimatization: 'acclimatized',
      },
    };
    const parsedAcclim = parseTrailArcBackup(serializeTrailArcBackup(acclimBackup));
    assert.deepEqual(parsedAcclim, acclimBackup);

    assert.throws(() => parseTrailArcBackup('{"version": 99}'), /Unsupported TrailArc backup version/);
    assert.throws(() => parseTrailArcBackup('not json'), /Invalid JSON/);
  });
});

describe('Module 6: 12-Month Season Arc Summary & Recovery Spacing', () => {
  it('sorts bookmarked races chronologically, flags tight ultra recovery gaps, and totals Effort-KM & budgets', () => {
    const summary = computeSeasonSummary(
      [
        // Intentionally unsorted input; Merbabu 50K (Jun 5) and Dieng 85K (Jun 18) are only 13 days apart!
        { raceId: 'dieng-caldera-race-2027', categoryId: 'dieng-2027-85k', priority: 'A' },
        { raceId: 'merbabu-skyrace-2027', categoryId: 'merbabu-skyrace-2027-50k', priority: 'B' },
        { raceId: 'amazean-jungle-utmb-2027', categoryId: 'amazean-2027-50k', priority: 'A' },
      ],
      catalog,
    );

    assert.equal(summary.raceCount, 3);
    assert.equal(summary.priorityCounts.A, 2);
    assert.equal(summary.priorityCounts.B, 1);

    // Chronological order: Apr 29 (Amazean) -> Jun 5 (Merbabu) -> Jun 18 (Dieng)
    assert.equal(summary.entries[0]!.race.id, 'amazean-jungle-utmb-2027');
    assert.equal(summary.entries[1]!.race.id, 'merbabu-skyrace-2027');
    assert.equal(summary.entries[2]!.race.id, 'dieng-caldera-race-2027');

    // Apr 29 -> Jun 5 = 37 days -> ok
    assert.equal(summary.entries[1]!.recoveryDaysFromPrev, 37);
    assert.equal(summary.entries[1]!.recoveryStatus, 'ok');

    // Jun 5 (50K + 6118m = 111.18 Effort-KM) -> Jun 18 = 13 days (< 28 days) -> tight!
    assert.equal(summary.entries[2]!.recoveryDaysFromPrev, 13);
    assert.equal(summary.entries[2]!.recoveryStatus, 'tight');
    assert.equal(summary.tightRecoveryCount, 1);

    // Multi-currency budget: THB 3,500 + IDR 3,350,000
    const thb = summary.budgetsByCurrency.find((b) => b.currency === 'THB');
    const idr = summary.budgetsByCurrency.find((b) => b.currency === 'IDR');
    assert.equal(thb?.amount, 3500);
    assert.equal(idr?.amount, 1_650_000 + 1_700_000);
    assert.ok(summary.totalEffortKm > 300);
    assert.equal(summary.entries[2]!.recommendedMinDays, 28);
  });

  it('filters multi-year seasons by year, exposes availableYears, and flags date overlaps', () => {
    const summaryAll = computeSeasonSummary(
      [
        { raceId: 'tahura-trail-2026', categoryId: 'tahura-trail-2026-42k', priority: 'B' },
        { raceId: 'rinjani100-2027', categoryId: 'rinjani100-2027-36k', priority: 'A' },
        { raceId: 'rinjani100-2027', categoryId: 'rinjani100-2027-60k', priority: 'B' },
      ],
      catalog,
      'all',
    );
    assert.deepEqual(summaryAll.availableYears, [2026, 2027]);
    assert.equal(summaryAll.raceCount, 3);
    assert.equal(summaryAll.overlapCount, 1);
    assert.equal(summaryAll.entries[2]!.recoveryStatus, 'overlap');

    const summary2027 = computeSeasonSummary(
      [
        { raceId: 'tahura-trail-2026', categoryId: 'tahura-trail-2026-42k', priority: 'B' },
        { raceId: 'rinjani100-2027', categoryId: 'rinjani100-2027-36k', priority: 'A' },
      ],
      catalog,
      2027,
    );
    assert.deepEqual(summary2027.availableYears, [2026, 2027]);
    assert.equal(summary2027.raceCount, 1);
    assert.equal(summary2027.entries[0]!.race.id, 'rinjani100-2027');
  });

  it('encodes and decodes compact #season= share links with deduplication and validation', () => {
    const hash = encodeSeasonShareHash({
      v: 1,
      year: 2027,
      races: [
        { raceId: 'rinjani100-2027', categoryId: 'rinjani100-2027-60k', priority: 'A' },
        { raceId: 'merbabu-skyrace-2027', categoryId: 'merbabu-skyrace-2027-20k', priority: 'B' },
        // Duplicate should be deduplicated on decode
        { raceId: 'rinjani100-2027', categoryId: 'rinjani100-2027-60k', priority: 'C' },
      ],
    });
    assert.ok(hash.startsWith('#season='));
    assert.ok(hash.length < 240, `Expected compact #season= hash, got ${hash.length} chars`);

    const decoded = decodeSeasonShareHash(hash);
    assert.ok(decoded);
    assert.equal(decoded.year, 2027);
    assert.equal(decoded.races.length, 2);
    assert.equal(decoded.races[0]!.priority, 'A');
    assert.equal(decoded.races[1]!.raceId, 'merbabu-skyrace-2027');
    assert.equal(decodeSeasonShareHash('#plan=abc'), null);
    assert.equal(decodeSeasonShareHash('#season=corrupted!!!'), null);
  });

  it('builds a multi-event .ics calendar for a full Season Arc', () => {
    const summary = computeSeasonSummary(
      [
        { raceId: 'rinjani100-2027', categoryId: 'rinjani100-2027-60k', priority: 'A' },
        { raceId: 'merbabu-skyrace-2027', categoryId: 'merbabu-skyrace-2027-20k', priority: 'B' },
      ],
      catalog,
    );
    const ics = buildSeasonIcs(
      summary.entries.map((e) => ({
        race: e.race,
        category: e.category,
        priority: e.seasonRace.priority,
      })),
    );
    assert.ok(ics.includes('BEGIN:VCALENDAR'));
    assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, 2);
    assert.ok(ics.includes('SUMMARY:[A] Rinjani100'));
    assert.ok(ics.includes('SUMMARY:[B] Merbabu'));
  });
});

describe('Saved GPX Plans Storage Helpers & Backup v2 Compatibility', () => {
  const samplePlan: SavedPacePlan = {
    id: buildSavedPlanId({
      raceId: 'rinjani100-2027',
      categoryId: 'rinjani100-2027-60k',
      planName: 'Rinjani 100 — 60K',
    }),
    source: 'hosted',
    raceId: 'rinjani100-2027',
    categoryId: 'rinjani100-2027-60k',
    planName: 'Rinjani 100 — 60K',
    gpxFileName: null,
    distanceKm: 60.2,
    elevationGainM: 4200,
    raceDateISO: '2027-05-15',
    flagOffTime: '00:00',
    targetTotalSec: 54000,
    fatigueDrift: 0.1,
    altitudeAcclimatization: 'lowland',
    nutritionTargets: { carbsPerHr: 70, fluidsMlPerHr: 600, sodiumMgPerHr: 650, solidFoodShare: 0.25 },
    waypoints: [
      { id: 'wp-1', name: 'Pelawangan', km: 14.5, type: 'aid', restSec: 420, cotMin: 360 },
    ],
    segmentOverrides: [{ fromKm: 0, toKm: 14.5, terrainMult: 1.25, lockedPaceSecPerKm: null }],
    updatedAt: '2026-12-27T10:00:00.000Z',
  };

  it('generates deterministic plan IDs, upserts/merges by recency, and converts to #plan= payload', () => {
    assert.equal(samplePlan.id, 'rinjani100-2027:rinjani100-2027-60k');
    assert.equal(
      buildSavedPlanId({
        raceId: null,
        categoryId: null,
        gpxFileName: 'My Mt Prau Loop.gpx',
        planName: 'Mt Prau',
      }),
      'custom:my-mt-prau-loop',
    );

    const updated = { ...samplePlan, targetTotalSec: 50400, updatedAt: '2026-12-27T11:00:00.000Z' };
    const list = upsertSavedPlanList([samplePlan], updated);
    assert.equal(list.length, 1);
    assert.equal(list[0]!.targetTotalSec, 50400);

    const customPlan: SavedPacePlan = {
      ...samplePlan,
      id: 'custom:mt-prau',
      source: 'custom',
      raceId: null,
      categoryId: null,
      planName: 'Mt Prau Loop',
      updatedAt: '2026-12-27T12:00:00.000Z',
    };
    const merged = mergeSavedPlanLists(list, [customPlan]);
    assert.equal(merged.length, 2);
    assert.equal(merged[0]!.id, 'custom:mt-prau');

    const sharePayload = savedPlanToSharePayload(samplePlan);
    assert.equal(sharePayload.v, 1);
    assert.equal(sharePayload.nutritionTargets.sodiumMgPerHr, 650);
    assert.equal(sharePayload.nutritionTargets.solidFoodShare, 0.25);

    assert.equal(sanitizeSavedPlans([null, { id: '' }, samplePlan]).length, 1);
  });

  it('preserves savedPlans and full nutritionTargets in .trailarc.json backup round-trip', () => {
    const backup: TrailArcBackup = {
      version: 2,
      runnerProfile: { itraIndex: 480, comfortEffortPerHr: 5.5, altitudeAcclimatization: 'lowland' },
      activePlan: {
        raceId: samplePlan.raceId,
        categoryId: samplePlan.categoryId,
        planName: samplePlan.planName,
        startTimeISO: '2027-05-15T00:00:00+07:00',
        targetTotalSec: samplePlan.targetTotalSec,
        fatigueDrift: samplePlan.fatigueDrift,
        altitudeAcclimatization: samplePlan.altitudeAcclimatization,
        nutritionTargets: samplePlan.nutritionTargets,
        waypoints: samplePlan.waypoints,
        segmentOverrides: samplePlan.segmentOverrides,
      },
      seasonRaces: [{ raceId: 'rinjani100-2027', categoryId: 'rinjani100-2027-60k', priority: 'A' }],
      savedPlans: [samplePlan],
    };

    const parsed = parseTrailArcBackup(serializeTrailArcBackup(backup));
    assert.equal(parsed.savedPlans?.length, 1);
    assert.equal(parsed.savedPlans?.[0]?.id, samplePlan.id);
    assert.equal(parsed.activePlan?.nutritionTargets.sodiumMgPerHr, 650);
    assert.equal(parsed.activePlan?.nutritionTargets.solidFoodShare, 0.25);
  });
});
