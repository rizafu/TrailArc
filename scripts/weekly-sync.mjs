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

/** Check if an existing catalog race matches a normalized external event title + year. */
export function findMatchingCatalogRace(races, externalName, externalYear) {
  const normExt = normalizeName(externalName);
  if (!normExt || normExt.length < 3) return null;
  const normExtCompact = normExt.replace(/\s+/g, "");
  const extTokens = normExt.split(" ").filter((t) => t.length >= 3);

  for (const race of races) {
    if (externalYear && !race.startDate.startsWith(String(externalYear))) continue;
    const normCat = normalizeName(race.name);
    if (!normCat) continue;
    const normCatCompact = normCat.replace(/\s+/g, "");
    if (
      normCat === normExt ||
      normCat.includes(normExt) ||
      normExt.includes(normCat) ||
      (normExtCompact.length >= 6 &&
        (normCatCompact.includes(normExtCompact) || normExtCompact.includes(normCatCompact)))
    ) {
      return race;
    }
    if (extTokens.length >= 2) {
      const catTokens = new Set(normCat.split(" "));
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

    const matchedRace = findMatchingCatalogRace(races, row.eventName, year);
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
        startDate: startIso,
        startPlace: row.startPlace ?? "Indonesia",
        url: row.url ?? utmbRaceUrl ?? null,
        level: row.level ?? "qualifier",
        categories: [],
      };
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
      // Skip non-downloadable aggregators & bot-challenged domains
      if (/itra\.run|instagram\.com|facebook\.com|ayolari\.id|utmb\.world\/utmb-index|finishers\.com/i.test(watchUrl)) {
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
  gpxWatch,
  discoveredIndonesiaUtmb,
  discoveredStrideIn,
  discoveredAyolari,
  manualQueue,
  sourceStatuses,
}) {
  const lines = [];
  lines.push("# TrailArc Weekly Data Sync Report");
  lines.push("");
  lines.push(`> Generated automatically on \`${todayIso}\`${dryRun ? " **(DRY RUN)**" : ""} via \`npm run sync:weekly\`.`);
  lines.push("> Policy: Non-destructive deterministic sync from public APIs & official sites only. Instagram and ITRA (JS-challenged) are listed below for quick manual review.");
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

  lines.push("## 4. Newly Discovered Upcoming Events (Not Yet in `races.json`)");
  lines.push("");
  lines.push(`### 4a. UTMB Index / World Series API — Indonesia (${discoveredIndonesiaUtmb.length})`);
  if (discoveredIndonesiaUtmb.length === 0) {
    lines.push("_No new upcoming Indonesian UTMB Index events discovered._");
  } else {
    lines.push("| Start Date | Event | Location | Categories | Link |");
    lines.push("| :--- | :--- | :--- | :--- | :--- |");
    for (const ev of discoveredIndonesiaUtmb.slice(0, 25)) {
      const link = ev.url ? `[Source](${ev.url})` : "—";
      lines.push(`| ${ev.startDate} | **${ev.eventName}** | ${ev.startPlace} | ${ev.categories.slice(0, 5).join(", ")} | ${link} |`);
    }
  }
  lines.push("");

  lines.push(`### 4b. StrideIn Public API — Indonesia Trail (${discoveredStrideIn.length})`);
  if (discoveredStrideIn.length === 0) {
    lines.push("_No new trail events discovered on StrideIn._");
  } else {
    for (const ev of discoveredStrideIn) {
      lines.push(`- **${ev.name}** (${ev.date ?? "TBD"}) — https://stridein.id/events/${ev.slug}`);
    }
  }
  lines.push("");

  lines.push(`### 4c. Ayolari.id Trail Calendar (${discoveredAyolari.length})`);
  if (discoveredAyolari.length === 0) {
    lines.push("_No new upcoming trail events discovered on Ayolari.id._");
  } else {
    for (const ev of discoveredAyolari.slice(0, 25)) {
      lines.push(`- **${ev.name}** — ${ev.url}`);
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
  let discoveredIndonesiaUtmb = [];
  try {
    const [idUtmb, asiaUtmb] = await Promise.all([
      fetchUtmbRaces(["ID"], todayIso),
      fetchUtmbRaces(["MY", "TH", "VN", "HK", "JP", "KR"], todayIso),
    ]);
    const res = enrichFromUtmbApi(races, [...idUtmb, ...asiaUtmb], todayIso);
    utmbEnrichments = res.enrichments;
    discoveredIndonesiaUtmb = res.discoveredIndonesiaUtmb;
    sourceStatuses.unshift({
      name: "UTMB Search API (`api.utmb.world`)",
      ok: true,
      detail: `${idUtmb.length} Indonesia + ${asiaUtmb.length} Asia upcoming races polled (${utmbEnrichments.length} fields enriched, ${discoveredIndonesiaUtmb.length} new ID events).`,
    });
  } catch (err) {
    sourceStatuses.unshift({
      name: "UTMB Search API (`api.utmb.world`)",
      ok: false,
      detail: `Fetch failed: ${err.message}`,
    });
  }

  // 3. StrideIn Public API
  let discoveredStrideIn = [];
  try {
    const strideEvents = await fetchStrideInTrailEvents();
    for (const ev of strideEvents) {
      const eventDate = ev.event_date ? String(ev.event_date).slice(0, 10) : null;
      if (eventDate && eventDate < todayIso) continue;
      const yr = eventDate ? Number(eventDate.slice(0, 4)) : null;
      if (!findMatchingCatalogRace(races, ev.name, yr)) {
        discoveredStrideIn.push({
          name: ev.name,
          slug: ev.slug,
          date: eventDate,
        });
      }
    }
    sourceStatuses.unshift({
      name: "StrideIn API (`stridein.id`)",
      ok: true,
      detail: `${strideEvents.length} trail events checked (${discoveredStrideIn.length} new upcoming).`,
    });
  } catch (err) {
    sourceStatuses.unshift({
      name: "StrideIn API (`stridein.id`)",
      ok: false,
      detail: `Fetch failed: ${err.message}`,
    });
  }

  // 4. Ayolari.id Trail Calendar JSON-LD
  let discoveredAyolari = [];
  const currentYear = Number(todayIso.slice(0, 4));
  try {
    const ayoEvents = await fetchAyolariTrailEvents();
    for (const ev of ayoEvents) {
      const yearMatch = ev.name.match(/\b(202[0-9])\b/);
      const yr = yearMatch ? Number(yearMatch[1]) : null;
      if (yr != null && yr < currentYear) continue;
      if (!findMatchingCatalogRace(races, ev.name, yr)) {
        discoveredAyolari.push(ev);
      }
    }
    sourceStatuses.unshift({
      name: "Ayolari Trail Calendar (`ayolari.id`)",
      ok: true,
      detail: `${ayoEvents.length} trail listings parsed (${discoveredAyolari.length} not in catalog).`,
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
    gpxWatch,
    discoveredIndonesiaUtmb,
    discoveredStrideIn,
    discoveredAyolari,
    manualQueue,
    sourceStatuses,
  });

  if (!dryRun) {
    fs.writeFileSync(REPORT_PATH, reportMd, "utf-8");
  }

  console.log(
    `✅ Weekly sync ${dryRun ? "(DRY RUN) " : ""}complete: statusChanges=${statusChanges.length}, utmbEnrichments=${utmbEnrichments.length}, newGpx=${gpxWatch.downloaded.length}, newIdUtmb=${discoveredIndonesiaUtmb.length}, newStrideIn=${discoveredStrideIn.length}, newAyolari=${discoveredAyolari.length}, manualQueue=${manualQueue.length}, racesChanged=${racesChanged}`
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
