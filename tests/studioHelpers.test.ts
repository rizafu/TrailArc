import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEffortSliderBounds,
  mergeCourseWaypoints,
  resolveStudioStartTimeISO,
} from '../src/lib/engine/studioHelpers.ts';
import type { PlanWaypoint } from '../src/lib/types/domain.ts';

describe('Pace Studio Helpers (mergeCourseWaypoints, slider bounds, timezone)', () => {
  it('preserves all GPX <wpt> aid stations when overallCotMinutes is set and attaches Finish COT', () => {
    const gpxWaypoints: PlanWaypoint[] = [
      { id: 'w1', name: 'POS 1', km: 14.2, type: 'aid', restSec: 300, cotMin: null },
      { id: 'w2', name: 'POS 2 Plawangan', km: 32.5, type: 'aid', restSec: 300, cotMin: null },
      { id: 'w3', name: 'Summit', km: 41.0, type: 'checkpoint', restSec: 120, cotMin: null },
    ];

    const merged = mergeCourseWaypoints(gpxWaypoints, {
      courseDistanceKm: 158.2,
      overallCotMinutes: 3360, // 56h
    });

    assert.equal(merged.length, 4, 'Must keep all 3 GPX waypoints plus Finish COT');
    assert.equal(merged[0]!.name, 'POS 1');
    assert.equal(merged[1]!.name, 'POS 2 Plawangan');
    assert.equal(merged[2]!.name, 'Summit');
    assert.equal(merged[3]!.name, 'Finish');
    assert.equal(merged[3]!.cotMin, 3360);
    assert.equal(merged[3]!.restSec, 0);
  });

  it('merges official mid-course COPs onto nearby GPX waypoints or inserts missing ones without discarding GPX CPs', () => {
    const gpxWaypoints: PlanWaypoint[] = [
      { id: 'w1', name: 'WS1 Tosari', km: 24.0, type: 'aid', restSec: 300, cotMin: null },
      { id: 'w2', name: 'WS4 Ranupane', km: 92.4, type: 'drop_bag', restSec: 600, cotMin: null },
      { id: 'w3', name: 'WS6 Jemplang', km: 138.0, type: 'aid', restSec: 300, cotMin: null },
      { id: 'w4', name: 'Finish Artotel', km: 169.8, type: 'checkpoint', restSec: 180, cotMin: null },
    ];

    const merged = mergeCourseWaypoints(gpxWaypoints, {
      courseDistanceKm: 169.8,
      officialWaypoints: [
        { name: 'Mid-Course COP', km: 93.0, type: 'checkpoint', cotMin: 1440, defaultRestSec: 300 },
        { name: 'Extra Official CP', km: 60.0, type: 'aid', cotMin: 840, defaultRestSec: 300 },
      ],
      overallCotMinutes: 2520,
    });

    assert.equal(merged.length, 5);
    // Ranupane at 92.4km matched Mid-Course COP (93.0km, within 1.5km) and inherited cotMin=1440
    const ranupane = merged.find((w) => w.name === 'WS4 Ranupane');
    assert.ok(ranupane);
    assert.equal(ranupane.cotMin, 1440);
    assert.equal(ranupane.restSec, 600, 'Preserves GPX drop-bag rest time');

    // Extra Official CP at 60km had no GPX match so it was inserted
    const extra = merged.find((w) => w.name === 'Extra Official CP');
    assert.ok(extra);
    assert.equal(extra.cotMin, 840);

    // Existing Finish Artotel inherited overallCotMinutes and zeroed restSec
    const fin = merged.find((w) => w.name === 'Finish Artotel');
    assert.ok(fin);
    assert.equal(fin.cotMin, 2520);
    assert.equal(fin.restSec, 0);
  });

  it('scales target slider bounds from Effort-KM and always accommodates overall COT', () => {
    // Rinjani 162K: 158.2 km + 11,958 m => 277.8 e-km, COT 56h (3360 min)
    const bounds = computeEffortSliderBounds({
      distanceKm: 158.2,
      elevationGainM: 11958,
      overallCotMinutes: 3360,
    });
    assert.ok(bounds.minSec >= 15 * 3600 && bounds.minSec <= 16 * 3600, `Expected ~15.4h min, got ${bounds.minSec / 3600}h`);
    assert.ok(bounds.maxSec >= 64 * 3600, `Max slider must exceed 56h COT with headroom, got ${bounds.maxSec / 3600}h`);
    assert.equal(bounds.minSec % 300, 0);
    assert.equal(bounds.maxSec % 300, 0);
  });

  it('resolves race-accurate regional timezones (WIB, WITA, JST) and avoids stale fallback dates', () => {
    const bts = resolveStudioStartTimeISO({
      race: { startDate: '2027-11-05', region: 'indonesia', province: 'East Java' },
      flagOffTime: '00:00',
    });
    assert.equal(bts.iso, '2027-11-05T00:00:00+07:00');
    assert.equal(bts.tzLabel, 'WIB');

    const rinjani = resolveStudioStartTimeISO({
      race: { startDate: '2027-05-21', region: 'indonesia', province: 'West Nusa Tenggara' },
      flagOffTime: '06:00',
    });
    assert.equal(rinjani.iso, '2027-05-21T06:00:00+08:00');
    assert.equal(rinjani.tzLabel, 'WITA');

    const fuji = resolveStudioStartTimeISO({
      race: { startDate: '2027-04-23', region: 'asia_regional', province: 'Japan' },
      flagOffTime: '17:00',
    });
    assert.equal(fuji.iso, '2027-04-23T17:00:00+09:00');
    assert.equal(fuji.tzLabel, 'JST');

    const standalone = resolveStudioStartTimeISO({
      race: null,
      flagOffTime: '06:00',
      now: new Date(2026, 11, 20), // Dec 20, 2026
    });
    assert.equal(standalone.iso, '2026-12-20T06:00:00+07:00');
    assert.equal(standalone.dateISO, '2026-12-20');

    const unsetFlagOff = resolveStudioStartTimeISO({
      race: { startDate: '2027-05-07', region: 'indonesia', province: 'West Nusa Tenggara' },
      flagOffTime: '',
    });
    assert.equal(unsetFlagOff.iso, '2027-05-07T00:00:00+08:00');
  });
});
