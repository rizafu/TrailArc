import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Race } from '../types/domain.ts';
import {
  buildCatalogCompareItem,
  buildOverlaySeries,
  findSimilarRaceCategories,
} from './compare.ts';

const catalog = JSON.parse(
  readFileSync(resolve(process.cwd(), 'public/data/races.json'), 'utf8'),
) as Race[];

describe('Route Comparison & Similar Courses Engine (compare.ts)', () => {
  it('finds similar courses for Rinjani100 60K excluding Rinjani itself and deduplicating by race', () => {
    const rinjani = catalog.find((r) => r.id === 'rinjani100-2027');
    assert.ok(rinjani, 'rinjani100-2027 should exist in catalog');
    const cat60 = rinjani.categories.find((c) => c.label.includes('60'));
    assert.ok(cat60, 'Rinjani 60K category should exist');

    const matches = findSimilarRaceCategories(rinjani, cat60, catalog, 4);
    assert.ok(matches.length > 0 && matches.length <= 4);

    const seenRaces = new Set<string>();
    for (const m of matches) {
      assert.notEqual(m.race.id, rinjani.id);
      assert.ok(!seenRaces.has(m.race.id), 'should return at most one category per race');
      seenRaces.add(m.race.id);
      assert.ok(m.similarityPct >= 55 && m.similarityPct <= 99);
    }
  });

  it('builds comparable catalog items and km/pct overlay series cleanly', () => {
    const rinjani = catalog.find((r) => r.id === 'rinjani100-2027')!;
    const cat60 = rinjani.categories.find((c) => c.label.includes('60'))!;
    const item = buildCatalogCompareItem(rinjani, cat60, {
      samples: [600, 1800, 3572, 1200],
      minM: 600,
      maxM: 3572,
      peakIdx: 2,
    });

    assert.equal(item.key, `${rinjani.id}:${cat60.id}`);
    assert.equal(item.peakElevationM, 3572);
    assert.equal(item.highAltitudePct, 50);

    const pctSeries = buildOverlaySeries(item, 'pct');
    assert.equal(pctSeries.length, 4);
    assert.deepEqual(pctSeries[0], [0, 600]);
    assert.deepEqual(pctSeries[3], [100, 1200]);

    const kmSeries = buildOverlaySeries(item, 'km');
    assert.equal(kmSeries[0]![0], 0);
    assert.equal(kmSeries[3]![0], cat60.distanceKm);
  });
});
