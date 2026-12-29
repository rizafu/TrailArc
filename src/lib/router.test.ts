import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildRouteUrl, parseRoute, resolvePublicAssetUrl } from './router.ts';

describe('Clean URL Router (src/lib/router.ts)', () => {
  it('parses root and top-level 4-tab clean paths', () => {
    assert.deepEqual(parseRoute('/'), { tab: 'home' });
    assert.deepEqual(parseRoute('/home'), { tab: 'home' });
    assert.deepEqual(parseRoute('/calendar/'), { tab: 'calendar', raceId: null, categoryId: null });
    assert.deepEqual(parseRoute('/studio'), { tab: 'studio', raceId: null, categoryId: null });
    assert.deepEqual(parseRoute('/compare', '?a=rinjani100-2027:60k&b=bts100-2026:70k'), {
      tab: 'compare',
      aKey: 'rinjani100-2027:60k',
      bKey: 'bts100-2026:70k',
    });
    assert.deepEqual(parseRoute('/debrief'), { tab: 'debrief', planId: null });
    assert.deepEqual(parseRoute('/debrief', '?plan=rinjani100-2027:60k'), {
      tab: 'debrief',
      planId: 'rinjani100-2027:60k',
    });
    assert.deepEqual(parseRoute('/race-day'), { tab: 'race-day', planId: null });
    assert.deepEqual(parseRoute('/race-day', '?plan=rinjani100-2027:60k'), {
      tab: 'race-day',
      planId: 'rinjani100-2027:60k',
    });
    assert.equal(buildRouteUrl({ tab: 'race-day', planId: 'abc' }), '/race-day?plan=abc');
    assert.deepEqual(parseRoute('/season'), { tab: 'season' });
  });

  it('parses race and studio deep-link paths with encoded IDs', () => {
    assert.deepEqual(parseRoute('/race/rinjani100-2027/60k'), {
      tab: 'calendar',
      raceId: 'rinjani100-2027',
      categoryId: '60k',
    });
    assert.deepEqual(parseRoute('/race/rinjani100-2027'), {
      tab: 'calendar',
      raceId: 'rinjani100-2027',
      categoryId: null,
    });
    assert.deepEqual(parseRoute('/studio/bts100-2026/100k'), {
      tab: 'studio',
      raceId: 'bts100-2026',
      categoryId: '100k',
    });
  });

  it('preserves backward compatibility with legacy hash tabs and ?race=&cat= queries', () => {
    assert.deepEqual(parseRoute('/', '', '#home'), { tab: 'home' });
    assert.deepEqual(parseRoute('/', '', '#calendar'), { tab: 'calendar', raceId: null, categoryId: null });
    assert.deepEqual(parseRoute('/', '', '#studio'), { tab: 'studio', raceId: null, categoryId: null });
    assert.deepEqual(parseRoute('/', '', '#season'), { tab: 'season' });
    assert.deepEqual(parseRoute('/', '?race=rinjani100-2027&cat=36k'), {
      tab: 'calendar',
      raceId: 'rinjani100-2027',
      categoryId: '36k',
    });
  });

  it('builds clean URLs with optional search and hash fragments', () => {
    assert.equal(buildRouteUrl({ tab: 'home' }), '/');
    assert.equal(buildRouteUrl({ tab: 'calendar', raceId: null, categoryId: null }), '/calendar');
    assert.equal(
      buildRouteUrl({ tab: 'calendar', raceId: 'rinjani100-2027', categoryId: '60k' }),
      '/race/rinjani100-2027/60k',
    );
    assert.equal(
      buildRouteUrl(
        { tab: 'studio', raceId: 'rinjani100-2027', categoryId: '60k' },
        { hash: '#plan=abc123' },
      ),
      '/studio/rinjani100-2027/60k#plan=abc123',
    );
    assert.equal(buildRouteUrl({ tab: 'season' }), '/season');
  });

  it('normalizes relative public asset paths to root-relative paths', () => {
    assert.equal(resolvePublicAssetUrl('./gpx/rinjani100-36k.gpx'), '/gpx/rinjani100-36k.gpx');
    assert.equal(resolvePublicAssetUrl('data/races.json'), '/data/races.json');
    assert.equal(resolvePublicAssetUrl('/brand/trailarc-logo.png'), '/brand/trailarc-logo.png');
    assert.equal(resolvePublicAssetUrl('https://trailarc.run/gpx/a.gpx'), 'https://trailarc.run/gpx/a.gpx');
  });
});
