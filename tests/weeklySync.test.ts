import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error — plain ESM script without a .d.ts declaration file
import * as weeklySync from '../scripts/weekly-sync.mjs';

const {
  extractAyolariItemList,
  findMatchingCatalogRace,
  normalizeName,
  normalizeUtmbBucket,
  parseUtmbDate,
  transitionPastRaceStatuses,
} = weeklySync as {
  extractAyolariItemList: (html: string) => Array<{ name: string; url: string }>;
  findMatchingCatalogRace: (
    races: Array<{ id: string; name: string; startDate: string }>,
    externalName: string,
    externalYear: number | null,
  ) => { id: string; name: string; startDate: string } | null;
  normalizeName: (name: string) => string;
  normalizeUtmbBucket: (raw: string | null) => string | null;
  parseUtmbDate: (raw: string) => string | null;
  transitionPastRaceStatuses: (
    races: Array<{ id: string; name: string; status: string; endDate: string; lastVerifiedAt: string }>,
    todayIso: string,
  ) => Array<{ id: string; name: string; from: string; to: string; endDate: string }>;
};

describe('Weekly Data Sync Helpers (scripts/weekly-sync.mjs)', () => {
  it('parses UTMB Search API date strings into ISO YYYY-MM-DD', () => {
    assert.equal(parseUtmbDate('2026-Dec-12'), '2026-12-12');
    assert.equal(parseUtmbDate('2027-Jan-05'), '2027-01-05');
    assert.equal(parseUtmbDate('2027-05-07'), '2027-05-07');
    assert.equal(parseUtmbDate('invalid'), null);
  });

  it('normalizes UTMB bucket strings safely', () => {
    assert.equal(normalizeUtmbBucket('50k'), '50K');
    assert.equal(normalizeUtmbBucket('100M'), '100M');
    assert.equal(normalizeUtmbBucket('10k'), null);
    assert.equal(normalizeUtmbBucket(null), null);
  });

  it('normalizes event titles across portals and years', () => {
    assert.equal(normalizeName('Rinjani 100 2027'), 'rinjani 100');
    assert.equal(normalizeName('Amazean Jungle Thailand by UTMB 2027'), 'amazean jungle');
  });

  it('matches catalog races across spacing variations and edition years', () => {
    const catalog = [
      { id: 'rinjani100-2026', name: 'Rinjani100 Marvelous Trail 2026', startDate: '2026-05-29' },
      { id: 'rinjani100-2027', name: 'Rinjani100 Marvelous Trail 2027', startDate: '2027-05-07' },
    ];
    assert.equal(findMatchingCatalogRace(catalog, 'Rinjani 100', 2027)?.id, 'rinjani100-2027');
    assert.equal(findMatchingCatalogRace(catalog, 'Rinjani 100', 2026)?.id, 'rinjani100-2026');
    assert.equal(findMatchingCatalogRace(catalog, 'Kerinci100', 2027), null);
  });

  it('extracts Schema.org ItemList trail events from Ayolari HTML', () => {
    const html = `
      <html><head>
        <script type="application/ld+json">
          {"@context":"https://schema.org","@type":"ItemList","itemListElement":[
            {"@type":"ListItem","position":1,"name":"GP100 2026","url":"https://ayolari.id/events/detail/gp100-2026/"},
            {"@type":"ListItem","position":2,"name":"Tahura Trail 2027","url":"https://ayolari.id/events/detail/tahura-2027/"}
          ]}
        </script>
      </head></html>
    `;
    const list = extractAyolariItemList(html);
    assert.equal(list.length, 2);
    assert.equal(list[0]?.name, 'GP100 2026');
    assert.equal(list[1]?.url, 'https://ayolari.id/events/detail/tahura-2027/');
  });

  it('transitions past open/closed races to done while preserving future and canceled races', () => {
    const sample = [
      { id: 'past-open', name: 'Past Open', status: 'open', endDate: '2026-12-19', lastVerifiedAt: '2026-12-01' },
      { id: 'past-closed', name: 'Past Closed', status: 'closed', endDate: '2026-12-20', lastVerifiedAt: '2026-12-01' },
      { id: 'past-canceled', name: 'Past Canceled', status: 'canceled', endDate: '2026-12-10', lastVerifiedAt: '2026-12-01' },
      { id: 'future-open', name: 'Future Open', status: 'open', endDate: '2027-01-30', lastVerifiedAt: '2026-12-01' },
    ];
    const changes = transitionPastRaceStatuses(sample, '2026-12-22');
    assert.equal(changes.length, 2);
    assert.equal(sample[0]?.status, 'done');
    assert.equal(sample[1]?.status, 'done');
    assert.equal(sample[2]?.status, 'canceled');
    assert.equal(sample[3]?.status, 'open');
  });
});
