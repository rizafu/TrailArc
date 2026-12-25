#!/usr/bin/env node
/**
 * TrailArc Weekly Public Data Sync & Discovery Script
 *
 * Deterministic, zero-cost ($0) weekly catalog maintenance designed to run in
 * GitHub Actions (.github/workflows/weekly-data-sync.yml) or locally via:
 *   npm run sync:weekly
 *   npm run sync:weekly -- --dry-run
 *
 * What it automates safely (non-destructive, always validated):
 *   1. Transitions past races (endDate < today) from open/closed -> done.
 *   2. Polls UTMB World Public Search API (api.utmb.world/search/races-qualifiers)
 *      for Indonesia & Asia flagship races:
 *      - Non-destructively fills missing utmbUrl / utmbIndex / elevationGainM on
 *        matching existing categories (never overwrites curated values).
 *      - Lists newly discovered upcoming UTMB Index/WS races in docs/WEEKLY_SYNC_REPORT.md.
 *   3. Polls StrideIn Public API (stridein.id/api/events) for Indonesia trail races
 *      and direct official GPX files.
 *   4. Polls Ayolari.id Trail Calendar (ayolari.id/events/trail/ JSON-LD ItemList)
 *      to surface newly listed upcoming Indonesia trail events.
 *   5. Watches official organizer pages for categories currently missing GPX:
 *      - Auto-downloads & verifies unambiguous single official GPX files (strictly
 *        with parseGpxXml + preprocessParsedGpx verification and gpxSourceUrl).
 *      - Flags multi-link GPX updates in the report for human review.
 *   6. Generates docs/WEEKLY_SYNC_REPORT.md including an Instagram & ITRA manual
 *      check queue for upcoming races (next 90 days) that still need human review
 *      (Instagram & ITRA enforce login/JS challenges and are intentionally not scraped).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RACES_PATH = path.resolve("public/data/races.json");
const GPX_DIR = path.resolve("public/gpx");
const REPORT_PATH = path.resolve("docs/WEEKLY_SYNC_REPORT.md");

const DEFAULT_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  Accept: "application/json,text/html,application/xhtml+xml,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

const UTMB_MONTHS = {
  Jan: "01",
  Feb: "02",
  Mar: "03",
  Apr: "04",
  May: "05",
  Jun: "06",
  Jul: "07",
  Aug: "08",
  Sep: "09",
  Oct: "10",
  Nov: "11",
  Dec: "12",
};

/** Parse UTMB Search API date ("2026-Dec-12") into ISO "YYYY-MM-DD", or null. */
export function parseUtmbDate(raw) {
  if (typeof raw !== "string") return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const m = raw.match(/^(\d{4})-([A-Za-z]{3})-(\d{2})$/);
  if (!m) return null;
  const mm = UTMB_MONTHS[m[2]];
  if (!mm) return null;
  return `${m[1]}-${mm}-${m[3]}`;
}

/** Map UTMB Search API lowercase category ("20k", "50k", "100k", "100m") -> UtmbIndexBucket. */
export function normalizeUtmbBucket(raw) {
  if (typeof raw !== "string") return null;
  const upper = raw.trim().toUpperCase();
  return upper === "20K" || upper === "50K" || upper === "100K" || upper === "100M"
    ? upper
    : null;
}

/** Normalize race/event titles for fuzzy matching across portals. */
export function normalizeName(name) {
  return String(name ?? "")
    .toLowerCase()
    .replace(/\b20\d{2}\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(by utmb|ultra trail|trail run|trail running|race|edition|indonesia|thailand|malaysia)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Extract Schema.org ItemList events from Ayolari.id HTML. */
export function extractAyolariItemList(html) {
  const results = [];
  const seen = new Set();
  for (const m of html.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(m[1].trim());
      if (parsed?.["@type"] === "ItemList" && Array.isArray(parsed.itemListElement)) {
        for (const item of parsed.itemListElement) {
          const url = typeof item?.url === "string" ? item.url : item?.item?.url;
          const name = typeof item?.name === "string" ? item.name : item?.item?.name;
          if (url && name && !seen.has(url)) {
            seen.add(url);
            results.push({ name: name.trim(), url: url.trim() });
          }
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }
  return results;
}

/** Transition races whose endDate is strictly before todayIso from open/closed -> done. */
export function transitionPastRaceStatuses(races, todayIso) {
  const changed = [];
  for (const race of races) {
    if (
      race.endDate &&
      race.endDate < todayIso &&
      (race.status === "open" || race.status === "closed")
    ) {
      const prev = race.status;
      race.status = "done";
      race.lastVerifiedAt = todayIso;
      changed.push({ id: race.id, name: race.name, from: prev, to: "done", endDate: race.endDate });
    }
  }
  return changed;
}

async function fetchWithTimeout(url, timeoutMs = 12000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: DEFAULT_HEADERS, signal: ctrl.signal });
    clearTimeout(timer);
    return res;
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

async function fetchUtmbRaces(countryCodes, dateMinIso) {
  const url = `https://api.utmb.world/search/races-qualifiers?countryCodes=${encodeURIComponent(
    countryCodes.join(",")
  )}&dateMin=${encodeURIComponent(dateMinIso)}&limit=200`;
  const res = await fetchWithTimeout(url, 15000);
  if (!res.ok) throw new Error(`UTMB API HTTP ${res.status}`);
  const json = await res.json();
  return Array.isArray(json?.races) ? json.races : [];
}

async function fetchStrideInTrailEvents() {
  const res = await fetchWithTimeout("https://stridein.id/api/events?limit=100", 12000);
  if (!res.ok) throw new Error(`StrideIn API HTTP ${res.status}`);
  const json = await res.json();
  const list = Array.isArray(json?.data) ? json.data : [];
  return list.filter((ev) =>
    /trail|ultra|mountain|hill|forest|sky|peak|caldera|ridge/i.test(
      `${ev.name ?? ""} ${ev.slug ?? ""} ${ev.description ?? ""}`
    )
  );
}

async function fetchAyolariTrailEvents() {
  const res = await fetchWithTimeout("https://ayolari.id/events/trail/", 15000);
  if (!res.ok) throw new Error(`Ayolari HTTP ${res.status}`);
  const html = await res.text();
  return extractAyolariItemList(html);
}

/** Substring match that requires the shorter key to cover a meaningful share of the longer key. */
function coveredSubstring(a, b, minRatio) {
  if (!a || !b) return false;
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
  return longer.includes(shorter) && shorter.length / longer.length >= minRatio;
}

/** Days between two ISO YYYY-MM-DD dates (absolute), or null when either is invalid. */
function daysApart(aIso, bIso) {
  const a = Date.parse(`${aIso}T00:00:00Z`);
  const b = Date.parse(`${bIso}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.abs(a - b) / 86_400_000;
}

/**
 * Check if an existing catalog race matches a normalized external event title + year.
 * When externalDateIso is given, races starting more than 75 days apart never match
 * (prevents e.g. a small "Road to FAT x Tahura" fun run matching Tahura Trail).
 */
export function findMatchingCatalogRace(races, externalName, externalYear, externalDateIso = null) {
  const normExt = normalizeName(externalName);
  if (!normExt || normExt.length < 3) return null;
  const normExtCompact = normExt.replace(/\s+/g, "");
  const extTokens = normExt.split(" ").filter((t) => t.length >= 3);

  for (const race of races) {
    if (externalYear && !race.startDate.startsWith(String(externalYear))) continue;
    if (externalDateIso) {
      const gap = daysApart(race.startDate, externalDateIso);
      if (gap != null && gap > 75) continue;
    }
    const normCat = normalizeName(race.name);
    if (!normCat) continue;
    const normCatCompact = normCat.replace(/\s+/g, "");
    const catTokens = new Set(normCat.split(" "));
    if (
      normCat === normExt ||
      normCatCompact === normExtCompact ||
      coveredSubstring(normCat, normExt, 0.4) ||
      (Math.min(normCatCompact.length, normExtCompact.length) >= 5 &&
        coveredSubstring(normCatCompact, normExtCompact, 0.4)) ||
      (normExt.length >= 4 && !normExt.includes(" ") && catTokens.has(normExt)) ||
      (normCat.length >= 4 && !normCat.includes(" ") && extTokens.includes(normCat))
    ) {
      return race;
    }
    if (extTokens.length >= 2) {
      const overlap = extTokens.filter((t) => catTokens.has(t)).length;
      if (overlap >= Math.min(extTokens.length, 2) && overlap / extTokens.length >= 0.65) {
        return race;
      }
    }
  }
  return null;
}

/** Non-destructively enrich existing catalog categories from UTMB Search API records. */
function enrichFromUtmbApi(races, utmbRows, todayIso) {
  const enrichments = [];
  const discoveredMap = new Map();

  for (const row of utmbRows) {
    const startIso = parseUtmbDate(row.startDate);
    if (!startIso) continue;
    const year = Number(startIso.slice(0, 4));
    const bucket = normalizeUtmbBucket(row.category);
    const distKm = Number.parseFloat(row.distance);
    const elevM = typeof row.elevationGain === "number" && row.elevationGain > 0 ? Math.round(row.elevationGain) : null;
    const utmbRaceUrl = row.uriResults
      ? `https://utmb.world/utmb-index/races/${row.uriResults}`
      : null;

    const matchedRace = findMatchingCatalogRace(races, row.eventName, year, startIso);
    if (matchedRace) {
      // Try matching a category by distance within 18% tolerance
      let matchedCat = null;
      if (Number.isFinite(distKm) && distKm > 0) {
        let bestDiff = Infinity;
        for (const cat of matchedRace.categories) {
          if (cat.distanceKm == null) continue;
          const relDiff = Math.abs(cat.distanceKm - distKm) / Math.max(cat.distanceKm, distKm);
          if (relDiff <= 0.18 && relDiff < bestDiff) {
            bestDiff = relDiff;
            matchedCat = cat;
          }
        }
      }

      if (matchedCat) {
        const fields = [];
        if (!matchedCat.utmbUrl && utmbRaceUrl) {
          matchedCat.utmbUrl = utmbRaceUrl;
          fields.push("utmbUrl");
        }
        if (!matchedCat.utmbIndex && bucket) {
          matchedCat.utmbIndex = bucket;
          fields.push(`utmbIndex=${bucket}`);
        }
        if (matchedCat.elevationGainM == null && elevM != null) {
          matchedCat.elevationGainM = elevM;
          fields.push(`elevationGainM=${elevM}`);
        }
        if (!matchedRace.utmbUrl && utmbRaceUrl) {
          matchedRace.utmbUrl = utmbRaceUrl;
          fields.push("race.utmbUrl");
        }
        if (fields.length > 0) {
          matchedRace.lastVerifiedAt = todayIso;
          enrichments.push({
            raceId: matchedRace.id,
            categoryId: matchedCat.id,
            fields,
            source: utmbRaceUrl ?? "api.utmb.world",
          });
        }
      }
    } else if (startIso >= todayIso && row.startCountry === "ID") {
      // Group newly discovered upcoming Indonesian UTMB Index/WS events
      const key = `${normalizeName(row.eventName)}::${startIso.slice(0, 7)}`;
      const entry = discoveredMap.get(key) ?? {
        eventName: row.eventName,
        year,
        startDate: startIso,
        endDate: startIso,
        startPlace: row.startPlace ?? "Indonesia",
        url: row.url ?? utmbRaceUrl ?? null,
        level: row.level ?? "qualifier",
        categories: [],
        rows: [],
      };
      if (startIso < entry.startDate) entry.startDate = startIso;
      if (startIso > entry.endDate) entry.endDate = startIso;
      entry.rows.push(row);
      if (Number.isFinite(distKm) && distKm > 0) {
        entry.categories.push(
          `${row.name} (${Math.round(distKm)}K${elevM ? ` +${elevM}m` : ""})`
        );
      }
      discoveredMap.set(key, entry);
    }
  }

  return {
    enrichments,
    discoveredIndonesiaUtmb: [...discoveredMap.values()].sort((a, b) =>
      a.startDate.localeCompare(b.startDate)
    ),
  };
}

/* ── Auto-add newly discovered events (unverified catalog entries) ─────────── */

const GEOCODER_HEADERS = {
  "User-Agent": "TrailArc-weekly-sync/1.0 (+https://trailarc.run; https://github.com/rizafu/TrailArc)",
  Accept: "application/json",
  "Accept-Language": "id,en;q=0.8",
};

/** URL-safe slug used for auto-generated race/category IDs. */
export function slugify(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** Title-case shouty ALL-CAPS organizer names ("POSRUNNERS CISADON 100" -> "Posrunners Cisadon 100"). */
export function tidyEventName(name) {
  const trimmed = String(name ?? "").replace(/\s+/g, " ").trim();
  const letters = trimmed.replace(/[^A-Za-z]/g, "");
  if (letters.length >= 4 && letters === letters.toUpperCase()) {
    return trimmed.toLowerCase().replace(/(^|[\s\-(/])([a-z])/g, (_, p, c) => p + c.toUpperCase());
  }
  return trimmed;
}

/** Ensure the event name carries its edition year exactly once. */
function withYear(name, year) {
  const clean = String(name).replace(/\b20\d{2}\b/g, "").replace(/\s+/g, " ").trim();
  return `${clean} ${year}`;
}

/** Shift a UTC ISO timestamp to a WIB (UTC+7) calendar date. */
export function toWibDate(isoTimestamp) {
  const ms = Date.parse(String(isoTimestamp ?? ""));
  if (!Number.isFinite(ms)) return null;
  return new Date(ms + 7 * 3_600_000).toISOString().slice(0, 10);
}

/** Extract distance categories ("9K", "21 KM", "100K") from free text, largest first. */
export function extractDistanceLabels(text) {
  const found = new Set();
  for (const m of String(text ?? "").matchAll(/(\d{1,3}(?:[.,]\d{1,2})?)\s?(?:K|KM)\b/gi)) {
    const km = Number.parseFloat(m[1].replace(",", "."));
    if (Number.isFinite(km) && km > 0 && km <= 400) found.add(km);
  }
  return [...found].sort((a, b) => b - a);
}

/** Parse the Schema.org SportsEvent JSON-LD block from an Ayolari event detail page. */
export function parseAyolariSportsEvent(html) {
  for (const m of String(html ?? "").matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    let parsed;
    try {
      parsed = JSON.parse(m[1].trim());
    } catch {
      continue;
    }
    const nodes = Array.isArray(parsed) ? parsed : [parsed];
    for (const node of nodes) {
      const type = node?.["@type"];
      if (type !== "SportsEvent" && type !== "Event") continue;
      const addr = node.location?.address ?? {};
      const offers = Array.isArray(node.offers) ? node.offers[0] : node.offers;
      return {
        name: typeof node.name === "string" ? node.name.trim() : null,
        startDate: typeof node.startDate === "string" ? node.startDate.slice(0, 10) : null,
        endDate: typeof node.endDate === "string" ? node.endDate.slice(0, 10) : null,
        venue: typeof node.location?.name === "string" ? node.location.name.trim() : null,
        locality: typeof addr.addressLocality === "string" ? addr.addressLocality.trim() : null,
        region: typeof addr.addressRegion === "string" ? addr.addressRegion.trim() : null,
        country: typeof addr.addressCountry === "string" ? addr.addressCountry.trim() : null,
        description: typeof node.description === "string" ? node.description : "",
        organizer: typeof node.organizer?.name === "string" ? node.organizer.name.trim() : null,
        eventStatus: typeof node.eventStatus === "string" ? node.eventStatus : null,
        registrationUrl: typeof offers?.url === "string" ? offers.url : null,
        price: typeof offers?.price === "number" ? offers.price : Number.parseFloat(offers?.price) || null,
        availability: typeof offers?.availability === "string" ? offers.availability : null,
        url: typeof node.url === "string" ? node.url : null,
      };
    }
  }
  return null;
}

function isHttp(url) {
  return typeof url === "string" && /^https?:\/\/\S+$/i.test(url);
}

/** Polite OpenStreetMap Nominatim geocoder (≤ 1 req/s, cached per run). Returns null on failure. */
function createGeocoder() {
  const cache = new Map();
  let lastCall = 0;
  return async function geocode(queries) {
    for (const q of queries.filter(Boolean)) {
      const key = q.toLowerCase();
      if (cache.has(key)) {
        const hit = cache.get(key);
        if (hit) return hit;
        continue;
      }
      const wait = lastCall + 1100 - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      lastCall = Date.now();
      let result = null;
      try {
        const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=1&countrycodes=id&q=${encodeURIComponent(q)}`;
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 12000);
        const res = await fetch(url, { headers: GEOCODER_HEADERS, signal: ctrl.signal });
        clearTimeout(timer);
        if (res.ok) {
          const [hit] = await res.json();
          const lat = Number.parseFloat(hit?.lat);
          const lon = Number.parseFloat(hit?.lon);
          if (Number.isFinite(lat) && Number.isFinite(lon)) {
            result = {
              coords: [Number(lat.toFixed(4)), Number(lon.toFixed(4))],
              province: hit.address?.state ?? hit.address?.region ?? null,
            };
          }
        }
      } catch {
        result = null;
      }
      cache.set(key, result);
      if (result) return result;
    }
    return null;
  };
}

function uniqueRaceId(races, base) {
  const ids = new Set(races.map((r) => r.id));
  let id = base;
  let n = 2;
  while (ids.has(id)) id = `${base}-${n++}`;
  return id;
}

function buildCategoryIds(raceId, cats) {
  const used = new Set();
  return cats.map((cat, i) => {
    const base = cat.distanceKm != null ? `${raceId}-${Math.round(cat.distanceKm)}k` : `${raceId}-cat${i + 1}`;
    let id = base;
    let n = 2;
    while (used.has(id)) id = `${base}-${n++}`;
    used.add(id);
    return { ...cat, id };
  });
}

function blankCategory(overrides) {
  return {
    label: "Trail Run",
    distanceKm: null,
    elevationGainM: null,
    flagOffTime: null,
    overallCotMinutes: null,
    mtLevel: null,
    itraPoints: null,
    utmbIndex: null,
    fee: null,
    minItraScore: null,
    prevYearStats: null,
    gpxUrl: null,
    gpxSourceUrl: null,
    officialWaypoints: [],
    ...overrides,
  };
}

function autoNote(sourceLabel) {
  return `Auto-added by weekly sync from ${sourceLabel}. Dates, categories and fees are unconfirmed — verify against the organizer's official website or Instagram before relying on them.`;
}

/** Build an unverified catalog race from a grouped UTMB Search API discovery. */
export function buildRaceFromUtmb(entry, geo, todayIso, races = []) {
  const name = withYear(tidyEventName(entry.eventName), entry.year);
  const id = uniqueRaceId(races, slugify(name));
  const seenCats = new Set();
  const cats = [];
  for (const row of [...entry.rows].sort((a, b) => Number.parseFloat(b.distance) - Number.parseFloat(a.distance))) {
    const distanceKm = Number.parseFloat(row.distance);
    const label = tidyEventName(row.name || `${Math.round(distanceKm)}K`);
    const dedupeKey = `${label}::${distanceKm}`;
    if (seenCats.has(dedupeKey)) continue;
    seenCats.add(dedupeKey);
    cats.push(
      blankCategory({
        label,
        distanceKm: Number.isFinite(distanceKm) && distanceKm > 0 ? Number(distanceKm.toFixed(1)) : null,
        elevationGainM: typeof row.elevationGain === "number" && row.elevationGain > 0 ? Math.round(row.elevationGain) : null,
        utmbIndex: normalizeUtmbBucket(row.category),
        utmbUrl: row.uriResults ? `https://utmb.world/utmb-index/races/${row.uriResults}` : null,
      })
    );
  }
  const officialUrl = isHttp(entry.url) ? entry.url : null;
  const isInstagram = officialUrl && /instagram\.com/i.test(officialUrl);
  const firstUtmb = cats.find((c) => c.utmbUrl)?.utmbUrl ?? null;
  const sources = [];
  if (firstUtmb) sources.push({ type: "utmb", label: "UTMB Index race page", url: firstUtmb });
  if (officialUrl) sources.push({ type: isInstagram ? "instagram" : "official", label: isInstagram ? "Official Instagram" : "Official website", url: officialUrl });
  return {
    id,
    name,
    region: "indonesia",
    series: null,
    status: "unclear",
    startDate: entry.startDate,
    endDate: entry.endDate ?? entry.startDate,
    location: entry.startPlace?.replace(/,\s*Indonesia$/i, "") || "Indonesia",
    province: geo.province ?? "Indonesia",
    coords: geo.coords,
    currency: "IDR",
    registrationUrl: officialUrl && !isInstagram ? officialUrl : null,
    instagramUrl: isInstagram ? officialUrl : null,
    itraUrl: null,
    utmbUrl: firstUtmb,
    sources,
    verificationStatus: "partial",
    lastVerifiedAt: todayIso,
    verificationNote: autoNote("the UTMB Index public search API (distance & D+ from UTMB)"),
    categories: buildCategoryIds(id, cats),
  };
}

/** Build an unverified catalog race from a StrideIn public API event. */
export function buildRaceFromStrideIn(ev, geo, todayIso, races = []) {
  const startDate = toWibDate(ev.event_date);
  const itemDates = (ev.items ?? []).map((it) => it.start_date).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d ?? ""));
  const allDates = [startDate, ...itemDates].filter(Boolean).sort();
  const name = withYear(tidyEventName(ev.name), (allDates[0] ?? todayIso).slice(0, 4));
  const id = uniqueRaceId(races, slugify(name));
  const cats = (ev.items ?? [])
    .filter((it) => it.status !== "inactive")
    .map((it) => {
      const distanceKm = Number.parseFloat(it.distance_km);
      const fee = Number.parseFloat(it.base_price);
      const flag = typeof it.start_time === "string" ? it.start_time.slice(0, 5) : null;
      return blankCategory({
        label: tidyEventName(it.name) || "Trail Run",
        distanceKm: Number.isFinite(distanceKm) && distanceKm > 0 ? distanceKm : null,
        elevationGainM: Number.isFinite(it.elevation_gain_m) && it.elevation_gain_m >= 0 ? it.elevation_gain_m : null,
        flagOffTime: flag && /^([01]\d|2[0-3]):[0-5]\d$/.test(flag) ? flag : null,
        overallCotMinutes: Number.isFinite(it.cut_off_time_minutes) && it.cut_off_time_minutes > 0 ? it.cut_off_time_minutes : null,
        fee: Number.isFinite(fee) && fee >= 0 ? fee : null,
      });
    })
    .sort((a, b) => (b.distanceKm ?? 0) - (a.distanceKm ?? 0));
  const now = Date.now();
  const openAt = Date.parse(ev.registration_open_at ?? "");
  const closeAt = Date.parse(ev.registration_close_at ?? "");
  let status = "unclear";
  if (Number.isFinite(closeAt) && now > closeAt) status = "closed";
  else if (Number.isFinite(openAt) && now >= openAt) status = "open";
  const regUrl = `https://stridein.id/events/${ev.slug}`;
  const city = ev.city?.name?.replace(/^(Kabupaten|Kota)\s+/i, "") ?? null;
  return {
    id,
    name,
    region: "indonesia",
    series: null,
    status,
    startDate: allDates[0] ?? startDate,
    endDate: allDates[allDates.length - 1] ?? startDate,
    location: [ev.venue_name?.trim(), city].filter(Boolean).join(", ") || "Indonesia",
    province: ev.province?.name ?? geo.province ?? "Indonesia",
    coords: geo.coords,
    currency: "IDR",
    registrationUrl: regUrl,
    instagramUrl: null,
    itraUrl: null,
    utmbUrl: null,
    sources: [{ type: "registration", label: "StrideIn registration", url: regUrl }],
    verificationStatus: "unverified",
    lastVerifiedAt: todayIso,
    verificationNote: autoNote("the StrideIn public events API"),
    categories: buildCategoryIds(id, cats.length > 0 ? cats : [blankCategory({})]),
  };
}

/** Build an unverified catalog race from an Ayolari SportsEvent detail record. */
export function buildRaceFromAyolari(evt, listingUrl, geo, todayIso, races = []) {
  const name = withYear(tidyEventName(evt.name), evt.startDate.slice(0, 4));
  const id = uniqueRaceId(races, slugify(name));
  const distances = extractDistanceLabels(evt.description);
  const cats =
    distances.length > 0
      ? distances.map((km) => blankCategory({ label: `${km}K`, distanceKm: km }))
      : [blankCategory({})];
  if (cats.length === 1 && Number.isFinite(evt.price) && evt.price > 0) cats[0].fee = evt.price;
  let status = "unclear";
  if (/Cancel/i.test(evt.eventStatus ?? "")) status = "canceled";
  else if (/Rescheduled|Postponed/i.test(evt.eventStatus ?? "")) status = "rescheduled";
  else if (/InStock|LimitedAvailability/i.test(evt.availability ?? "")) status = "open";
  else if (/OutOfStock|SoldOut|Discontinued/i.test(evt.availability ?? "")) status = "closed";
  const regUrl = isHttp(evt.registrationUrl) ? evt.registrationUrl : null;
  const isInstagram = regUrl && /instagram\.com/i.test(regUrl);
  const sources = [{ type: "community", label: "Ayolari.id listing", url: listingUrl }];
  if (regUrl) sources.push({ type: isInstagram ? "instagram" : "registration", label: isInstagram ? "Instagram" : "Registration link", url: regUrl });
  return {
    id,
    name,
    region: "indonesia",
    series: null,
    status,
    startDate: evt.startDate,
    endDate: evt.endDate && evt.endDate >= evt.startDate ? evt.endDate : evt.startDate,
    location: [evt.venue, evt.locality].filter(Boolean).join(", ") || "Indonesia",
    province: evt.region ?? geo.province ?? "Indonesia",
    coords: geo.coords,
    currency: "IDR",
    registrationUrl: regUrl && !isInstagram ? regUrl : listingUrl,
    instagramUrl: isInstagram ? regUrl : null,
    itraUrl: null,
    utmbUrl: null,
    sources,
    verificationStatus: "unverified",
    lastVerifiedAt: todayIso,
    verificationNote: autoNote(`the Ayolari.id community calendar${evt.organizer ? ` (organizer: ${evt.organizer})` : ""}`),
    categories: buildCategoryIds(id, cats),
  };
}

/** Watch official organizer pages for categories currently missing GPX files. */
async function watchOfficialGpxPages(races, { dryRun, skipGpxDownload, todayIso }) {
  const downloaded = [];
  const candidateLinks = [];
  const pageErrors = [];

  // Only inspect unique official URLs on upcoming/2026+ categories missing gpxUrl
  const urlToCats = new Map();
  for (const race of races) {
    if (race.startDate < "2026-01-01") continue;
    for (const cat of race.categories) {
      if (cat.gpxUrl) continue;
      const watchUrl = cat.gpxSourceUrl || race.registrationUrl;
      if (!watchUrl) continue;
      // Skip non-downloadable aggregators, forms & bot-challenged domains
      if (/itra\.run|instagram\.com|facebook\.com|ayolari\.id|utmb\.world\/utmb-index|finishers\.com|forms\.gle|docs\.google\.com\/forms/i.test(watchUrl)) {
        continue;
      }
      const list = urlToCats.get(watchUrl) ?? [];
      list.push({ race, cat });
      urlToCats.set(watchUrl, list);
    }
  }

  // Lazy-import GPX parser only if we actually find a downloadable official GPX
  let parserMod = null;
  let prepMod = null;

  for (const [watchUrl, targets] of urlToCats.entries()) {
    try {
      const res = await fetchWithTimeout(watchUrl, 12000);
      if (!res.ok) {
        if (res.status >= 400 && res.status !== 403 && res.status !== 406) {
          pageErrors.push({ url: watchUrl, status: res.status, races: targets.map((t) => t.race.id) });
        }
        continue;
      }
      const html = await res.text();
      const unescaped = html.replace(/\\u002F/g, "/").replace(/\\\//g, "/");
      const directGpx = [
        ...new Set(
          [...unescaped.matchAll(/https?:\/\/[^"'\s<>\\]+\.gpx(?:\?[^"'\s<>\\]*)?/gi)].map((m) => m[0])
        ),
      ].filter((u) => !/play\.google\.com|apps\.apple\.com/i.test(u));

      const driveFileIds = [
        ...new Set(
          [...unescaped.matchAll(/https?:\/\/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]{20,50})/gi)].map(
            (m) => m[1]
          )
        ),
      ];

      // Unambiguous single category + single GPX or Drive file -> auto-download & verify!
      if (!skipGpxDownload && targets.length === 1 && (directGpx.length === 1 || (directGpx.length === 0 && driveFileIds.length === 1))) {
        const { race, cat } = targets[0];
        const dlUrl =
          directGpx.length === 1
            ? directGpx[0]
            : `https://drive.google.com/uc?export=download&id=${driveFileIds[0]}`;
        try {
          const gpxRes = await fetchWithTimeout(dlUrl, 15000);
          const xml = await gpxRes.text();
          if (gpxRes.ok && xml.includes("<gpx")) {
            if (!parserMod) {
              parserMod = await import("../src/lib/engine/gpxParser.ts");
              prepMod = await import("../src/lib/engine/trackPreprocessor.ts");
            }
            const parsed = parserMod.parseGpxXml(xml);
            const proc = prepMod.preprocessParsedGpx(parsed);
            // Sanity check distance against catalog (within 35% if distanceKm is set)
            const distOk =
              cat.distanceKm == null ||
              Math.abs(proc.distanceKm - cat.distanceKm) / Math.max(proc.distanceKm, cat.distanceKm) <= 0.35;
            if (distOk && proc.points.length >= 10) {
              const filename = `${cat.id}.gpx`;
              if (!dryRun) {
                fs.writeFileSync(path.join(GPX_DIR, filename), xml, "utf-8");
                cat.gpxUrl = `./gpx/${filename}`;
                cat.gpxSourceUrl = watchUrl;
                race.lastVerifiedAt = todayIso;
              }
              downloaded.push({
                raceId: race.id,
                categoryId: cat.id,
                filename,
                distanceKm: Number(proc.distanceKm.toFixed(1)),
                elevationGainM: Math.round(proc.elevationGainM),
                waypoints: proc.waypoints.length,
                sourceUrl: watchUrl,
              });
              continue;
            }
          }
        } catch {
          // Fall through to report candidate link
        }
      }

      if (directGpx.length > 0 || driveFileIds.length > 0) {
        candidateLinks.push({
          watchUrl,
          categories: targets.map((t) => `${t.race.id}/${t.cat.id}`),
          directGpx: directGpx.slice(0, 6),
          driveFiles: driveFileIds.slice(0, 6).map((id) => `https://drive.google.com/file/d/${id}/view`),
        });
      }
    } catch (err) {
      pageErrors.push({ url: watchUrl, status: err.name === "AbortError" ? "TIMEOUT" : err.message, races: targets.map((t) => t.race.id) });
    }
  }

  return { downloaded, candidateLinks, pageErrors };
}

function buildManualCheckQueue(races, todayIso) {
  const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
  const horizonMs = todayMs + 90 * 24 * 60 * 60 * 1000;
  const items = [];

  for (const race of races) {
    const startMs = Date.parse(`${race.startDate}T00:00:00Z`);
    if (!Number.isFinite(startMs) || startMs < todayMs || startMs > horizonMs) continue;
    const missingGpx = race.categories.filter((c) => !c.gpxUrl).length;
    const missingFee = race.categories.filter((c) => c.fee == null).length;
    const missingCot = race.categories.filter((c) => c.overallCotMinutes == null).length;
    const needsCheck =
      race.status === "unclear" ||
      race.verificationStatus !== "verified" ||
      missingGpx > 0 ||
      missingFee > 0 ||
      missingCot > 0;
    if (!needsCheck) continue;

    const reasons = [];
    if (race.status === "unclear") reasons.push("status=unclear");
    if (race.verificationStatus !== "verified") reasons.push(`verification=${race.verificationStatus ?? "unverified"}`);
    if (missingGpx > 0) reasons.push(`${missingGpx}/${race.categories.length} missing GPX`);
    if (missingCot > 0) reasons.push(`${missingCot} missing COT`);
    if (missingFee > 0) reasons.push(`${missingFee} missing fee`);

    items.push({
      startDate: race.startDate,
      id: race.id,
      name: race.name,
      region: race.region,
      instagramUrl: race.instagramUrl ?? null,
      registrationUrl: race.registrationUrl ?? null,
      itraUrl: race.itraUrl ?? null,
      reasons,
    });
  }
  return items.sort((a, b) => a.startDate.localeCompare(b.startDate));
}

function renderReport({
  todayIso,
  dryRun,
  statusChanges,
  utmbEnrichments,
  autoAdded,
  gpxWatch,
  skippedDiscovery,
  manualQueue,
  sourceStatuses,
}) {
  const lines = [];
  lines.push("# TrailArc Weekly Data Sync Report");
  lines.push("");
  lines.push(`> Generated automatically on \`${todayIso}\`${dryRun ? " **(DRY RUN)**" : ""} via \`npm run sync:weekly\`.`);
  lines.push("> Policy: Non-destructive deterministic sync from public APIs & official sites only. Newly discovered upcoming Indonesian events are auto-added to `races.json` as `partial` (UTMB) or `unverified` (StrideIn/Ayolari) for review. Instagram and ITRA (JS-challenged) are listed below for quick manual review.");
  lines.push("");

  lines.push("## 1. Source Health");
  lines.push("");
  lines.push("| Source | Status | Details |");
  lines.push("| :--- | :--- | :--- |");
  for (const s of sourceStatuses) {
    lines.push(`| ${s.name} | ${s.ok ? "✅ OK" : "⚠️ Notice"} | ${s.detail} |`);
  }
  lines.push("");

  lines.push("## 2. Automated Catalog Changes");
  lines.push("");
  lines.push(`- **Past races transitioned to \`done\`:** ${statusChanges.length}`);
  for (const c of statusChanges) {
    lines.push(`  - \`${c.id}\` (${c.name}, ended ${c.endDate}): \`${c.from}\` → \`${c.to}\``);
  }
  lines.push(`- **New upcoming events auto-added to \`races.json\`:** ${autoAdded.length}`);
  for (const a of autoAdded) {
    lines.push(`  - \`${a.id}\` — **${a.name}** (${a.startDate}, ${a.location}, ${a.categoriesCount} cat, \`${a.verificationStatus}\`, via ${a.source})`);
  }
  lines.push(`- **UTMB API non-destructive enrichments:** ${utmbEnrichments.length}`);
  for (const e of utmbEnrichments) {
    lines.push(`  - \`${e.raceId}\` / \`${e.categoryId}\`: filled ${e.fields.join(", ")}`);
  }
  lines.push(`- **Official GPX auto-downloaded & verified:** ${gpxWatch.downloaded.length}`);
  for (const g of gpxWatch.downloaded) {
    lines.push(`  - \`${g.filename}\` (${g.distanceKm} km, +${g.elevationGainM}m, ${g.waypoints} wpts) from ${g.sourceUrl}`);
  }
  lines.push("");

  if (gpxWatch.candidateLinks.length > 0) {
    lines.push("## 3. Official GPX Links Detected (Needs Category Mapping)");
    lines.push("");
    for (const c of gpxWatch.candidateLinks) {
      const links = [...c.directGpx, ...c.driveFiles].join(", ");
      lines.push(`- **${c.watchUrl}** (${c.categories.join(", ")}): ${links}`);
    }
    lines.push("");
  }

  lines.push("## 4. Discovered Events Needing Manual Entry (Could Not Auto-Add)");
  lines.push("");
  if (skippedDiscovery.length === 0) {
    lines.push("_All newly discovered upcoming events were auto-added cleanly._");
  } else {
    lines.push("| Source | Event | Reason | Link |");
    lines.push("| :--- | :--- | :--- | :--- |");
    for (const item of skippedDiscovery.slice(0, 30)) {
      const link = item.url ? `[Source](${item.url})` : "—";
      lines.push(`| ${item.source} | **${item.name}** | ${item.reason} | ${link} |`);
    }
  }
  lines.push("");

  lines.push("## 5. Manual Review Queue — Upcoming Next 90 Days (Instagram / Official Site / ITRA)");
  lines.push("");
  if (manualQueue.length === 0) {
    lines.push("_All upcoming races in the next 90 days are verified with GPX, COT, and fees!_");
  } else {
    lines.push("| Date | Race | Gaps | Quick Links |");
    lines.push("| :--- | :--- | :--- | :--- |");
    for (const item of manualQueue) {
      const links = [];
      if (item.instagramUrl) links.push(`[IG](${item.instagramUrl})`);
      if (item.registrationUrl) links.push(`[Web](${item.registrationUrl})`);
      if (item.itraUrl) links.push(`[ITRA](${item.itraUrl})`);
      lines.push(`| ${item.startDate} | **${item.name}** (\`${item.id}\`) | ${item.reasons.join(", ")} | ${links.join(" · ") || "—"} |`);
    }
  }
  lines.push("");

  if (gpxWatch.pageErrors.length > 0) {
    lines.push("## 6. Broken / Unreachable Official URLs");
    lines.push("");
    for (const err of gpxWatch.pageErrors.slice(0, 20)) {
      lines.push(`- \`${err.status}\` — ${err.url} (${[...new Set(err.races)].join(", ")})`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has("--dry-run");
  const skipGpxDownload = args.has("--no-gpx-download");
  const todayIso = new Date().toISOString().slice(0, 10);

  if (!fs.existsSync(RACES_PATH)) {
    console.error("❌ public/data/races.json not found.");
    process.exit(1);
  }

  const races = JSON.parse(fs.readFileSync(RACES_PATH, "utf-8"));
  const originalSerialized = JSON.stringify(races, null, 2) + "\n";
  const geocode = createGeocoder();
  const autoAdded = [];
  const skippedDiscovery = [];

  const sourceStatuses = [
    {
      name: "ITRA (`itra.run`)",
      ok: false,
      detail: "Protected by JS challenge (HTTP 202) — check ITRA links manually in Section 5.",
    },
    {
      name: "Instagram",
      ok: false,
      detail: "Requires authenticated browser — check official IG links in Section 5 for latest posters/dates.",
    },
  ];

  // 1. Auto-transition past races -> done
  const statusChanges = transitionPastRaceStatuses(races, todayIso);

  // 2. UTMB Search API (Indonesia + Asia Tier 1 countries)
  let utmbEnrichments = [];
  let utmbAddedCount = 0;
  try {
    const [idUtmb, asiaUtmb] = await Promise.all([
      fetchUtmbRaces(["ID"], todayIso),
      fetchUtmbRaces(["MY", "TH", "VN", "HK", "JP", "KR"], todayIso),
    ]);
    const res = enrichFromUtmbApi(races, [...idUtmb, ...asiaUtmb], todayIso);
    utmbEnrichments = res.enrichments;

    for (const entry of res.discoveredIndonesiaUtmb) {
      if (findMatchingCatalogRace(races, entry.eventName, entry.year, entry.startDate)) continue;
      const placeClean = entry.startPlace?.replace(/,\s*Indonesia$/i, "").trim();
      const geo = await geocode([
        entry.startPlace,
        placeClean ? `${placeClean}, Indonesia` : null,
      ]);
      if (!geo) {
        skippedDiscovery.push({
          source: "UTMB API",
          name: `${entry.eventName} (${entry.startDate})`,
          reason: `Could not geocode "${entry.startPlace}"`,
          url: entry.url,
        });
        continue;
      }
      const newRace = buildRaceFromUtmb(entry, geo, todayIso, races);
      if (newRace.categories.length === 0) {
        skippedDiscovery.push({
          source: "UTMB API",
          name: `${entry.eventName} (${entry.startDate})`,
          reason: "No valid categories",
          url: entry.url,
        });
        continue;
      }
      races.push(newRace);
      utmbAddedCount++;
      autoAdded.push({
        id: newRace.id,
        name: newRace.name,
        startDate: newRace.startDate,
        location: newRace.location,
        categoriesCount: newRace.categories.length,
        verificationStatus: newRace.verificationStatus,
        source: "UTMB API",
      });
    }

    sourceStatuses.unshift({
      name: "UTMB Search API (`api.utmb.world`)",
      ok: true,
      detail: `${idUtmb.length} Indonesia + ${asiaUtmb.length} Asia upcoming races polled (${utmbEnrichments.length} fields enriched, ${utmbAddedCount} auto-added).`,
    });
  } catch (err) {
    sourceStatuses.unshift({
      name: "UTMB Search API (`api.utmb.world`)",
      ok: false,
      detail: `Fetch failed: ${err.message}`,
    });
  }

  // 3. StrideIn Public API
  let strideAddedCount = 0;
  try {
    const strideEvents = await fetchStrideInTrailEvents();
    for (const ev of strideEvents) {
      const eventDate = toWibDate(ev.event_date);
      if (!eventDate || eventDate < todayIso) continue;
      const yr = Number(eventDate.slice(0, 4));
      if (findMatchingCatalogRace(races, ev.name, yr, eventDate)) continue;

      const lat = Number.parseFloat(ev.latitude);
      const lon = Number.parseFloat(ev.longitude);
      const city = ev.city?.name?.replace(/^(Kabupaten|Kota)\s+/i, "") ?? null;
      const prov = ev.province?.name ?? null;
      let geo =
        Number.isFinite(lat) && Number.isFinite(lon) && (lat !== 0 || lon !== 0)
          ? { coords: [Number(lat.toFixed(4)), Number(lon.toFixed(4))], province: prov }
          : await geocode([
              ev.venue_name && city ? `${ev.venue_name}, ${city}, Indonesia` : null,
              city && prov ? `${city}, ${prov}, Indonesia` : null,
              prov ? `${prov}, Indonesia` : null,
            ]);
      if (!geo) {
        skippedDiscovery.push({
          source: "StrideIn API",
          name: `${ev.name} (${eventDate})`,
          reason: "Could not geocode location",
          url: `https://stridein.id/events/${ev.slug}`,
        });
        continue;
      }
      const newRace = buildRaceFromStrideIn(ev, geo, todayIso, races);
      races.push(newRace);
      strideAddedCount++;
      autoAdded.push({
        id: newRace.id,
        name: newRace.name,
        startDate: newRace.startDate,
        location: newRace.location,
        categoriesCount: newRace.categories.length,
        verificationStatus: newRace.verificationStatus,
        source: "StrideIn API",
      });
    }
    sourceStatuses.unshift({
      name: "StrideIn API (`stridein.id`)",
      ok: true,
      detail: `${strideEvents.length} trail events checked (${strideAddedCount} auto-added).`,
    });
  } catch (err) {
    sourceStatuses.unshift({
      name: "StrideIn API (`stridein.id`)",
      ok: false,
      detail: `Fetch failed: ${err.message}`,
    });
  }

  // 4. Ayolari.id Trail Calendar JSON-LD + detail page SportsEvent extraction
  let ayolariAddedCount = 0;
  const currentYear = Number(todayIso.slice(0, 4));
  const MAX_AYOLARI_DETAIL_FETCHES = 30;
  try {
    const ayoEvents = await fetchAyolariTrailEvents();
    let fetchedDetails = 0;
    for (const ev of ayoEvents) {
      const yearMatch = ev.name.match(/\b(202[0-9])\b/);
      const yr = yearMatch ? Number(yearMatch[1]) : null;
      if (yr != null && yr < currentYear) continue;
      if (findMatchingCatalogRace(races, ev.name, yr)) continue;
      if (fetchedDetails >= MAX_AYOLARI_DETAIL_FETCHES) {
        skippedDiscovery.push({
          source: "Ayolari.id",
          name: ev.name,
          reason: "Deferred to next run (per-run detail fetch cap)",
          url: ev.url,
        });
        continue;
      }
      fetchedDetails++;
      let evt = null;
      try {
        const detailRes = await fetchWithTimeout(ev.url, 12000);
        if (detailRes.ok) {
          evt = parseAyolariSportsEvent(await detailRes.text());
        }
      } catch {
        evt = null;
      }
      if (!evt || !evt.startDate || !/^\d{4}-\d{2}-\d{2}$/.test(evt.startDate)) {
        skippedDiscovery.push({
          source: "Ayolari.id",
          name: ev.name,
          reason: "Detail page missing structured SportsEvent date",
          url: ev.url,
        });
        continue;
      }
      if (evt.startDate < todayIso) continue;
      const evtYear = Number(evt.startDate.slice(0, 4));
      if (findMatchingCatalogRace(races, evt.name || ev.name, evtYear, evt.startDate)) continue;

      const geo = await geocode([
        evt.venue && evt.locality ? `${evt.venue}, ${evt.locality}, Indonesia` : null,
        evt.locality && evt.region ? `${evt.locality}, ${evt.region}, Indonesia` : null,
        evt.region ? `${evt.region}, Indonesia` : null,
      ]);
      if (!geo) {
        skippedDiscovery.push({
          source: "Ayolari.id",
          name: `${evt.name || ev.name} (${evt.startDate})`,
          reason: `Could not geocode "${[evt.venue, evt.locality, evt.region].filter(Boolean).join(", ")}"`,
          url: ev.url,
        });
        continue;
      }
      const newRace = buildRaceFromAyolari(evt, ev.url, geo, todayIso, races);
      races.push(newRace);
      ayolariAddedCount++;
      autoAdded.push({
        id: newRace.id,
        name: newRace.name,
        startDate: newRace.startDate,
        location: newRace.location,
        categoriesCount: newRace.categories.length,
        verificationStatus: newRace.verificationStatus,
        source: "Ayolari.id",
      });
    }
    sourceStatuses.unshift({
      name: "Ayolari Trail Calendar (`ayolari.id`)",
      ok: true,
      detail: `${ayoEvents.length} trail listings parsed (${fetchedDetails} detail pages checked, ${ayolariAddedCount} auto-added).`,
    });
  } catch (err) {
    sourceStatuses.unshift({
      name: "Ayolari Trail Calendar (`ayolari.id`)",
      ok: false,
      detail: `Fetch failed: ${err.message}`,
    });
  }

  // 5. Watch official organizer pages for newly uploaded GPX files
  const gpxWatch = await watchOfficialGpxPages(races, { dryRun, skipGpxDownload, todayIso });
  sourceStatuses.push({
    name: "Official Organizer GPX Watch",
    ok: gpxWatch.pageErrors.length === 0,
    detail: `${gpxWatch.downloaded.length} auto-downloaded, ${gpxWatch.candidateLinks.length} multi-link detections, ${gpxWatch.pageErrors.length} unreachable URL(s).`,
  });

  // 6. Manual review queue (next 90 days)
  const manualQueue = buildManualCheckQueue(races, todayIso);

  // Persist changes (unless dry-run)
  const updatedSerialized = JSON.stringify(races, null, 2) + "\n";
  const racesChanged = updatedSerialized !== originalSerialized;
  if (!dryRun && racesChanged) {
    fs.writeFileSync(RACES_PATH, updatedSerialized, "utf-8");
  }

  const reportMd = renderReport({
    todayIso,
    dryRun,
    statusChanges,
    utmbEnrichments,
    autoAdded,
    gpxWatch,
    skippedDiscovery,
    manualQueue,
    sourceStatuses,
  });

  if (!dryRun) {
    fs.writeFileSync(REPORT_PATH, reportMd, "utf-8");
  }

  console.log(
    `✅ Weekly sync ${dryRun ? "(DRY RUN) " : ""}complete: statusChanges=${statusChanges.length}, autoAdded=${autoAdded.length} (utmb=${utmbAddedCount}, stridein=${strideAddedCount}, ayolari=${ayolariAddedCount}), utmbEnrichments=${utmbEnrichments.length}, newGpx=${gpxWatch.downloaded.length}, skippedDiscovery=${skippedDiscovery.length}, manualQueue=${manualQueue.length}, racesChanged=${racesChanged}`
  );
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  main().catch((err) => {
    console.error("❌ Weekly sync failed:", err);
    process.exit(1);
  });
}
