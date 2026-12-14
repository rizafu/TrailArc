import fs from "node:fs";
import path from "node:path";

const RACES_PATH = path.resolve("public/data/races.json");
const DEFAULT_EXPORT_CSV = path.resolve("docs/races-export.csv");
const DEFAULT_TEMPLATE_CSV = path.resolve("docs/race-import-template.csv");

const CSV_COLUMNS = [
  "race_id",
  "race_name",
  "region",
  "status",
  "start_date",
  "end_date",
  "location",
  "province",
  "lat",
  "lon",
  "currency",
  "registration_url",
  "instagram_url",
  "itra_url",
  "utmb_url",
  "verification_status",
  "last_verified_at",
  "verification_note",
  "category_id",
  "category_label",
  "distance_km",
  "elevation_gain_m",
  "flag_off_time",
  "cot_hours",
  "mt_level",
  "itra_points",
  "utmb_index",
  "fee",
  "min_itra_score",
  "prev_year",
  "prev_finishers",
  "prev_dnf",
  "gpx_source_url",
  "cat_itra_url",
  "cat_utmb_url",
  // Computed read-only review columns (ignored on import)
  "effort_km",
  "effort_per_hr",
  "vertical_density",
  "dnf_rate_pct",
  "fee_per_effort",
  "fee_per_cot_hr",
];

function csvEscape(value) {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i += 1;
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

function cleanStr(v) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  if (!s || s === "-" || s === "—" || s === "N/A" || s === "#DIV/0!" || s === "#N/A") {
    return null;
  }
  return s;
}

function cleanNum(v) {
  const s = cleanStr(v);
  if (s === null) return null;
  // Strip currency commas/spaces cleanly
  const normalized = s.replace(/,/g, "").replace(/\s+/g, "");
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

function cleanInt(v) {
  const n = cleanNum(v);
  return n !== null ? Math.round(n) : null;
}

function normalizeStatus(raw) {
  const s = (cleanStr(raw) ?? "unclear").toLowerCase();
  if (s.includes("open")) return "open";
  if (s.includes("close")) return "closed";
  if (s === "done" || s.includes("finish") || s.includes("complete")) return "done";
  if (s.includes("resched") || s.includes("postpon")) return "rescheduled";
  if (s.includes("cancel")) return "canceled";
  return "unclear";
}

function normalizeUtmb(raw) {
  const s = (cleanStr(raw) ?? "").toUpperCase();
  if (s === "20K" || s === "50K" || s === "100K" || s === "100M") return s;
  return null;
}

function slugify(str) {
  return String(str)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function loadRaces() {
  if (!fs.existsSync(RACES_PATH)) return [];
  return JSON.parse(fs.readFileSync(RACES_PATH, "utf-8"));
}

function exportCsv(outPath) {
  const races = loadRaces();
  const sorted = [...races].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const lines = [CSV_COLUMNS.join(",")];

  for (const race of sorted) {
    for (const cat of race.categories) {
      const dist = typeof cat.distanceKm === "number" ? cat.distanceKm : null;
      const gain = typeof cat.elevationGainM === "number" ? cat.elevationGainM : null;
      const cotHrs =
        typeof cat.overallCotMinutes === "number" && cat.overallCotMinutes > 0
          ? Number((cat.overallCotMinutes / 60).toFixed(2))
          : null;
      const effortKm = dist !== null && gain !== null ? Number((dist + gain / 100).toFixed(2)) : null;
      const effortPerHr =
        effortKm !== null && cotHrs !== null && cotHrs > 0
          ? Number((effortKm / cotHrs).toFixed(2))
          : null;
      const vertDensity =
        dist !== null && gain !== null && dist > 0 ? Math.round(gain / dist) : null;
      let dnfPct = null;
      if (
        cat.prevYearStats &&
        typeof cat.prevYearStats.finishers === "number" &&
        typeof cat.prevYearStats.dnf === "number"
      ) {
        const tot = cat.prevYearStats.finishers + cat.prevYearStats.dnf;
        if (tot > 0) dnfPct = Number(((cat.prevYearStats.dnf / tot) * 100).toFixed(1));
      }
      const feePerEffort =
        typeof cat.fee === "number" && effortKm !== null && effortKm > 0
          ? Math.round(cat.fee / effortKm)
          : null;
      const feePerCotHr =
        typeof cat.fee === "number" && cotHrs !== null && cotHrs > 0
          ? Math.round(cat.fee / cotHrs)
          : null;

      const values = [
        race.id,
        race.name,
        race.region,
        race.status,
        race.startDate,
        race.endDate,
        race.location,
        race.province,
        race.coords?.[0] ?? "",
        race.coords?.[1] ?? "",
        race.currency,
        race.registrationUrl ?? "",
        race.instagramUrl ?? "",
        race.itraUrl ?? "",
        race.utmbUrl ?? "",
        race.verificationStatus ?? "unverified",
        race.lastVerifiedAt ?? "",
        race.verificationNote ?? "",
        cat.id,
        cat.label,
        dist ?? "",
        gain ?? "",
        cat.flagOffTime ?? "",
        cotHrs ?? "",
        cat.mtLevel ?? "",
        cat.itraPoints ?? "",
        cat.utmbIndex ?? "",
        cat.fee ?? "",
        cat.minItraScore ?? "",
        cat.prevYearStats?.year ?? "",
        cat.prevYearStats?.finishers ?? "",
        cat.prevYearStats?.dnf ?? "",
        cat.gpxSourceUrl ?? "",
        cat.itraUrl ?? "",
        cat.utmbUrl ?? "",
        effortKm ?? "",
        effortPerHr ?? "",
        vertDensity ?? "",
        dnfPct ?? "",
        feePerEffort ?? "",
        feePerCotHr ?? "",
      ];
      lines.push(values.map(csvEscape).join(","));
    }
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${lines.join("\n")}\n`, "utf-8");
  console.log(
    `📊 Exported ${lines.length - 1} category rows across ${races.length} races to ${path.relative(
      process.cwd(),
      outPath
    )}.`
  );
}

function writeTemplateCsv(outPath) {
  const sampleRow = [
    "example-trail-2027",
    "Example Mountain Trail",
    "indonesia",
    "open",
    "2027-06-20",
    "2027-06-21",
    "Bandung, Jawa Barat",
    "Jawa Barat",
    "-6.8586",
    "107.6326",
    "IDR",
    "https://example.com",
    "https://www.instagram.com/exampletrail",
    "https://itra.run/Races/RaceCalendar",
    "https://utmb.world/utmb-index/races",
    "partial",
    "2026-12-14",
    "Imported from ITRA + Official Instagram",
    "example-trail-2027-42k",
    "42K",
    "42",
    "2015",
    "05:30",
    "13",
    "6",
    "2",
    "50K",
    "1175000",
    "280",
    "2026",
    "312",
    "41",
    "https://example.com/routes",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
  ];
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(
    outPath,
    `${CSV_COLUMNS.join(",")}\n${sampleRow.map(csvEscape).join(",")}\n`,
    "utf-8"
  );
  console.log(`📝 Wrote CSV import template to ${path.relative(process.cwd(), outPath)}.`);
}

function importCsv(csvPath, shouldWrite) {
  if (!fs.existsSync(csvPath)) {
    console.error(`❌ CSV file not found: ${csvPath}`);
    process.exit(1);
  }
  const rows = parseCsv(fs.readFileSync(csvPath, "utf-8"));
  if (rows.length < 2) {
    console.error("❌ CSV must include a header row and at least one data row.");
    process.exit(1);
  }

  const header = rows[0].map((h) => h.trim().toLowerCase());
  const colIdx = new Map(header.map((name, i) => [name, i]));
  const get = (row, col) => {
    const idx = colIdx.get(col);
    return idx !== undefined ? row[idx] : undefined;
  };

  const existing = loadRaces();
  const raceById = new Map(existing.map((r) => [r.id, structuredClone(r)]));
  let addedRaces = 0;
  let updatedRaces = 0;
  let addedCats = 0;
  let updatedCats = 0;

  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r];
    const raceName = cleanStr(get(row, "race_name"));
    const startDate = cleanStr(get(row, "start_date"));
    if (!raceName || !startDate) {
      console.warn(`⚠️  Skipping row ${r + 1}: missing race_name or start_date.`);
      continue;
    }

    const raceId =
      cleanStr(get(row, "race_id")) ?? `${slugify(raceName)}-${startDate.slice(0, 4)}`;
    let race = raceById.get(raceId);
    const isNewRace = !race;

    const lat = cleanNum(get(row, "lat"));
    const lon = cleanNum(get(row, "lon"));
    const coords =
      lat !== null && lon !== null ? [lat, lon] : race?.coords ?? [-6.9, 107.6];

    if (!race) {
      race = {
        id: raceId,
        name: raceName,
        region: cleanStr(get(row, "region")) ?? "indonesia",
        status: normalizeStatus(get(row, "status")),
        startDate,
        endDate: cleanStr(get(row, "end_date")) ?? startDate,
        location: cleanStr(get(row, "location")) ?? "Indonesia",
        province: cleanStr(get(row, "province")) ?? "Indonesia",
        coords,
        currency: (cleanStr(get(row, "currency")) ?? "IDR").toUpperCase(),
        registrationUrl: cleanStr(get(row, "registration_url")),
        instagramUrl: cleanStr(get(row, "instagram_url")),
        itraUrl: cleanStr(get(row, "itra_url")),
        utmbUrl: cleanStr(get(row, "utmb_url")),
        verificationStatus: cleanStr(get(row, "verification_status")) ?? "partial",
        lastVerifiedAt: cleanStr(get(row, "last_verified_at")),
        verificationNote: cleanStr(get(row, "verification_note")),
        categories: [],
      };
      raceById.set(raceId, race);
      addedRaces += 1;
    } else {
      race.name = raceName;
      race.region = cleanStr(get(row, "region")) ?? race.region;
      race.status = normalizeStatus(get(row, "status") ?? race.status);
      race.startDate = startDate;
      race.endDate = cleanStr(get(row, "end_date")) ?? race.endDate;
      race.location = cleanStr(get(row, "location")) ?? race.location;
      race.province = cleanStr(get(row, "province")) ?? race.province;
      race.coords = coords;
      race.currency = (cleanStr(get(row, "currency")) ?? race.currency).toUpperCase();
      if (colIdx.has("registration_url")) race.registrationUrl = cleanStr(get(row, "registration_url"));
      if (colIdx.has("instagram_url")) race.instagramUrl = cleanStr(get(row, "instagram_url"));
      if (colIdx.has("itra_url")) race.itraUrl = cleanStr(get(row, "itra_url"));
      if (colIdx.has("utmb_url")) race.utmbUrl = cleanStr(get(row, "utmb_url"));
      if (colIdx.has("verification_status")) {
        race.verificationStatus = cleanStr(get(row, "verification_status")) ?? race.verificationStatus;
      }
      if (colIdx.has("last_verified_at")) {
        race.lastVerifiedAt = cleanStr(get(row, "last_verified_at"));
      }
      if (colIdx.has("verification_note")) {
        race.verificationNote = cleanStr(get(row, "verification_note"));
      }
      if (!isNewRace) updatedRaces += 1;
    }

    const catLabel = cleanStr(get(row, "category_label"));
    if (!catLabel) continue;
    const catId = cleanStr(get(row, "category_id")) ?? `${raceId}-${slugify(catLabel)}`;
    const existingCat = race.categories.find((c) => c.id === catId);

    const cotHours = cleanNum(get(row, "cot_hours"));
    const prevYear = cleanInt(get(row, "prev_year"));
    const prevFin = cleanInt(get(row, "prev_finishers"));
    const prevDnf = cleanInt(get(row, "prev_dnf"));
    const prevYearStats =
      prevYear !== null ? { year: prevYear, finishers: prevFin, dnf: prevDnf } : null;

    const mergedCat = {
      id: catId,
      label: catLabel,
      distanceKm: cleanNum(get(row, "distance_km")),
      elevationGainM: cleanInt(get(row, "elevation_gain_m")),
      flagOffTime: cleanStr(get(row, "flag_off_time")) ?? existingCat?.flagOffTime ?? null,
      overallCotMinutes: cotHours !== null ? Math.round(cotHours * 60) : null,
      mtLevel: cleanInt(get(row, "mt_level")),
      itraPoints: cleanInt(get(row, "itra_points")),
      utmbIndex: normalizeUtmb(get(row, "utmb_index")),
      fee: cleanNum(get(row, "fee")),
      minItraScore: cleanInt(get(row, "min_itra_score")),
      prevYearStats: prevYearStats ?? existingCat?.prevYearStats ?? null,
      // Always preserve curated local GPX and official waypoints
      gpxUrl: existingCat?.gpxUrl ?? null,
      gpxSourceUrl: cleanStr(get(row, "gpx_source_url")) ?? existingCat?.gpxSourceUrl ?? null,
      itraUrl: cleanStr(get(row, "cat_itra_url")) ?? existingCat?.itraUrl ?? null,
      utmbUrl: cleanStr(get(row, "cat_utmb_url")) ?? existingCat?.utmbUrl ?? null,
      officialWaypoints: existingCat?.officialWaypoints ?? [],
    };

    if (existingCat) {
      Object.assign(existingCat, mergedCat);
      updatedCats += 1;
    } else {
      race.categories.push(mergedCat);
      addedCats += 1;
    }
  }

  const nextRaces = [...raceById.values()].sort((a, b) =>
    a.startDate.localeCompare(b.startDate)
  );

  console.log(
    `🔄 CSV merge summary: +${addedRaces} new races, ~${updatedRaces} race updates, +${addedCats} new categories, ~${updatedCats} category updates (total: ${nextRaces.length} races).`
  );

  if (shouldWrite) {
    fs.writeFileSync(RACES_PATH, `${JSON.stringify(nextRaces, null, 2)}\n`, "utf-8");
    console.log("💾 Updated public/data/races.json. Run `npm run validate:races` to verify.");
  } else {
    console.log("ℹ️  Dry run only (pass --write to apply changes to public/data/races.json).");
  }
}

async function checkSingleUrl(url, timeoutMs = 8000) {
  const host = new URL(url).hostname;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const headers = {
    "User-Agent": "TrailArc-Catalog-LinkChecker/1.0 (+https://trailarc.run)",
    Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
  };
  try {
    let res = await fetch(url, {
      method: "HEAD",
      redirect: "follow",
      signal: controller.signal,
      headers,
    });
    if (res.status === 405 || res.status === 403 || res.status === 400) {
      res = await fetch(url, {
        method: "GET",
        redirect: "follow",
        signal: controller.signal,
        headers,
      });
    }
    const ok = res.status >= 200 && res.status < 400;
    const isIgWall = host.includes("instagram.com") && (res.status === 401 || res.status === 429 || res.status === 403);
    return {
      url,
      status: res.status,
      outcome: ok ? "OK" : isIgWall ? "AUTH/IG" : "WARN",
    };
  } catch (err) {
    return {
      url,
      status: null,
      outcome: "ERR",
      error: err?.name === "AbortError" ? "timeout" : err?.message ?? "fetch failed",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function checkLinks() {
  const races = loadRaces();
  const urlRefs = new Map();
  const addRef = (url, label) => {
    if (!url) return;
    if (!urlRefs.has(url)) urlRefs.set(url, []);
    urlRefs.get(url).push(label);
  };

  for (const race of races) {
    addRef(race.registrationUrl, `${race.id}:registrationUrl`);
    addRef(race.instagramUrl, `${race.id}:instagramUrl`);
    addRef(race.itraUrl, `${race.id}:itraUrl`);
    addRef(race.utmbUrl, `${race.id}:utmbUrl`);
    for (const s of race.sources ?? []) addRef(s.url, `${race.id}:source(${s.label})`);
    for (const cat of race.categories) {
      addRef(cat.gpxSourceUrl, `${cat.id}:gpxSourceUrl`);
      addRef(cat.itraUrl, `${cat.id}:itraUrl`);
      addRef(cat.utmbUrl, `${cat.id}:utmbUrl`);
    }
  }

  const urls = [...urlRefs.keys()];
  console.log(`🔎 Checking ${urls.length} unique source URLs across ${races.length} races...`);

  const results = [];
  const concurrency = 6;
  for (let i = 0; i < urls.length; i += concurrency) {
    const batch = urls.slice(i, i + concurrency);
    const batchResults = await Promise.all(batch.map((u) => checkSingleUrl(u)));
    results.push(...batchResults);
  }

  const okCount = results.filter((r) => r.outcome === "OK").length;
  const igCount = results.filter((r) => r.outcome === "AUTH/IG").length;
  const warnOrErr = results.filter((r) => r.outcome === "WARN" || r.outcome === "ERR");

  for (const r of warnOrErr) {
    const refs = urlRefs.get(r.url).join(", ");
    console.log(
      `  [${r.outcome}] ${r.status ?? r.error}  ${r.url}  (${refs})`
    );
  }
  console.log(
    `✅ Link check complete: ${okCount} OK, ${igCount} Instagram auth/rate-limited, ${warnOrErr.length} warnings/errors.`
  );
}

function printHelp() {
  console.log(`TrailArc Race Source Sync & CSV Utility

Usage:
  node scripts/sync-race-sources.mjs export-csv [output.csv]
      Export public/data/races.json to a flat spreadsheet CSV (default: docs/races-export.csv).

  node scripts/sync-race-sources.mjs import-csv <input.csv> [--write]
      Merge a CSV into public/data/races.json (preserves hosted gpxUrl & officialWaypoints).
      Dry-run by default; pass --write to save changes.

  node scripts/sync-race-sources.mjs template-csv [output.csv]
      Write a sample CSV import template (default: docs/race-import-template.csv).

  node scripts/sync-race-sources.mjs check-links
      Verify HTTP reachability of registrationUrl, itraUrl, utmbUrl, instagramUrl, and gpxSourceUrl.
`);
}

async function main() {
  const [cmd, arg1, ...rest] = process.argv.slice(2);
  if (cmd === "export-csv") {
    exportCsv(arg1 ? path.resolve(arg1) : DEFAULT_EXPORT_CSV);
  } else if (cmd === "template-csv") {
    writeTemplateCsv(arg1 ? path.resolve(arg1) : DEFAULT_TEMPLATE_CSV);
  } else if (cmd === "import-csv") {
    if (!arg1) {
      console.error("❌ Missing CSV file path.");
      process.exit(1);
    }
    importCsv(path.resolve(arg1), rest.includes("--write"));
  } else if (cmd === "check-links") {
    await checkLinks();
  } else {
    printHelp();
  }
}

main();
