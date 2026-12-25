import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error — plain ESM script without a .d.ts declaration file
import * as weeklySync from '../scripts/weekly-sync.mjs';

const {
  buildRaceFromAyolari,
  buildRaceFromStrideIn,
  buildRaceFromUtmb,
  extractAyolariItemList,
  extractDistanceLabels,
  findMatchingCatalogRace,
  normalizeName,
  normalizeUtmbBucket,
  parseAyolariSportsEvent,
  parseUtmbDate,
  toWibDate,
  transitionPastRaceStatuses,
} = weeklySync as {
  buildRaceFromAyolari: (
    evt: Record<string, unknown>,
    listingUrl: string,
    geo: { coords: [number, number]; province: string | null },
    todayIso: string,
    races?: Array<{ id: string }>,
  ) => Record<string, unknown>;
  buildRaceFromStrideIn: (
    ev: Record<string, unknown>,
    geo: { coords: [number, number]; province: string | null },
    todayIso: string,
    races?: Array<{ id: string }>,
  ) => Record<string, unknown>;
  buildRaceFromUtmb: (
    entry: Record<string, unknown>,
    geo: { coords: [number, number]; province: string | null },
    todayIso: string,
    races?: Array<{ id: string }>,
  ) => Record<string, unknown>;
  extractAyolariItemList: (html: string) => Array<{ name: string; url: string }>;
  extractDistanceLabels: (text: string) => number[];
  findMatchingCatalogRace: (
    races: Array<{ id: string; name: string; startDate: string }>,
    externalName: string,
    externalYear: number | null,
    externalDateIso?: string | null,
  ) => { id: string; name: string; startDate: string } | null;
  normalizeName: (name: string) => string;
  normalizeUtmbBucket: (raw: string | null) => string | null;
  parseAyolariSportsEvent: (html: string) => Record<string, unknown> | null;
  parseUtmbDate: (raw: string) => string | null;
  toWibDate: (isoTimestamp: string) => string | null;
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

  it('matches catalog races across spacing variations, acronyms, edition years, and date proximity', () => {
    const catalog = [
      { id: 'rinjani100-2026', name: 'Rinjani100 Marvelous Trail 2026', startDate: '2026-05-29' },
      { id: 'rinjani100-2027', name: 'Rinjani100 Marvelous Trail 2027', startDate: '2027-05-07' },
      { id: 'tahura-trail-2027', name: 'Tahura Trail Running Race 2027', startDate: '2027-01-30' },
      { id: 'gp100-2026', name: 'Gede Pangrango 100 (GP100)', startDate: '2026-12-25' },
    ];
    assert.equal(findMatchingCatalogRace(catalog, 'Rinjani 100', 2027, '2027-05-07')?.id, 'rinjani100-2027');
    assert.equal(findMatchingCatalogRace(catalog, 'Rinjani 100', 2026, '2026-05-29')?.id, 'rinjani100-2026');
    assert.equal(findMatchingCatalogRace(catalog, 'GP100 2026', 2026, '2026-12-25')?.id, 'gp100-2026');
    assert.equal(findMatchingCatalogRace(catalog, 'Kerinci100', 2027, '2027-04-03'), null);
    assert.equal(findMatchingCatalogRace(catalog, 'Road to FAT x Tahura Mangkunagoro', 2026, '2026-12-27'), null);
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

  it('parses Ayolari SportsEvent JSON-LD and builds a valid unverified race entry', () => {
    const html = `
      <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"SportsEvent","name":"Society Trail Run 2027",
         "startDate":"2027-01-10","endDate":"2027-01-10","eventStatus":"https://schema.org/EventScheduled",
         "location":{"@type":"Place","name":"Gunung Sanggabuana","address":{"addressLocality":"Karawang","addressRegion":"Jawa Barat","addressCountry":"ID"}},
         "description":"Trail run dengan kategori 9K dan 21K.",
         "offers":{"@type":"Offer","url":"https://forms.gle/example","availability":"https://schema.org/InStock","price":175000}}
      </script>
    `;
    const parsed = parseAyolariSportsEvent(html);
    assert.ok(parsed);
    assert.deepEqual(extractDistanceLabels(String(parsed.description)), [21, 9]);
    const race = buildRaceFromAyolari(
      parsed,
      'https://ayolari.id/events/detail/society-trail-run-2027/',
      { coords: [-6.5781, 107.2488], province: 'Jawa Barat' },
      '2026-12-25',
    ) as { id: string; status: string; verificationStatus: string; categories: Array<{ distanceKm: number }> };
    assert.equal(race.id, 'society-trail-run-2027');
    assert.equal(race.status, 'open');
    assert.equal(race.verificationStatus, 'unverified');
    assert.equal(race.categories.length, 2);
    assert.equal(race.categories[0]?.distanceKm, 21);
  });

  it('builds a partial race entry from UTMB API rows and converts StrideIn UTC dates to WIB', () => {
    assert.equal(toWibDate('2026-12-26T23:00:00.000Z'), '2026-12-27');
    const utmbRace = buildRaceFromUtmb(
      {
        eventName: 'POSRUNNERS CISADON 100',
        year: 2026,
        startDate: '2026-12-26',
        endDate: '2026-12-26',
        startPlace: 'BOGOR, Indonesia',
        url: 'https://posrunners.com',
        rows: [
          {
            name: 'CISADON 100K',
            distance: '98.00',
            elevationGain: 3500,
            category: '100k',
            uriResults: '49502.posrunnerscisadon100cisadon100k.2026',
          },
        ],
      },
      { coords: [-6.5971, 106.806], province: 'Jawa Barat' },
      '2026-12-25',
    ) as { id: string; name: string; verificationStatus: string; categories: Array<{ utmbIndex: string; elevationGainM: number }> };
    assert.equal(utmbRace.id, 'posrunners-cisadon-100-2026');
    assert.equal(utmbRace.name, 'Posrunners Cisadon 100 2026');
    assert.equal(utmbRace.verificationStatus, 'partial');
    assert.equal(utmbRace.categories[0]?.utmbIndex, '100K');
    assert.equal(utmbRace.categories[0]?.elevationGainM, 3500);

    const strideRace = buildRaceFromStrideIn(
      {
        name: 'ROAD TO FAT X TAHURA MANGKUNAGORO',
        slug: 'road-to-fat-x-tahura-mangkunagoro',
        event_date: '2026-12-26T23:00:00.000Z',
        venue_name: 'Tahura Mangkunagoro I',
        city: { name: 'Kabupaten Karanganyar' },
        province: { name: 'Jawa Tengah' },
        items: [
          {
            name: 'TEST RUTE FAT',
            distance_km: '8.00',
            elevation_gain_m: 574,
            cut_off_time_minutes: 180,
            base_price: '50000.00',
            start_time: '06:00:00',
            start_date: '2026-12-27',
            status: 'active',
          },
        ],
      },
      { coords: [-7.6001, 111.1234], province: 'Jawa Tengah' },
      '2026-12-25',
    ) as { id: string; startDate: string; verificationStatus: string; categories: Array<{ overallCotMinutes: number; fee: number }> };
    assert.equal(strideRace.startDate, '2026-12-27');
    assert.equal(strideRace.verificationStatus, 'unverified');
    assert.equal(strideRace.categories[0]?.overallCotMinutes, 180);
    assert.equal(strideRace.categories[0]?.fee, 50000);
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
