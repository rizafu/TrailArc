import fs from "node:fs";
import path from "node:path";

const RACES_PATH = path.resolve("public/data/races.json");
const DEFAULT_OUT = path.resolve("docs/DATA_REVIEW.md");

function parseArgs(argv) {
  const args = { out: DEFAULT_OUT, stdoutOnly: false, refDate: new Date() };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--out" && argv[i + 1]) {
      args.out = path.resolve(argv[i + 1]);
      i += 1;
    } else if (token === "--stdout") {
      args.stdoutOnly = true;
    } else if (token === "--ref-date" && argv[i + 1]) {
      const parsed = new Date(`${argv[i + 1]}T00:00:00Z`);
      if (!Number.isNaN(parsed.getTime())) args.refDate = parsed;
      i += 1;
    }
  }
  return args;
}

function isNum(v) {
  return typeof v === "number" && Number.isFinite(v);
}

function fmtNum(v, decimals = 0, suffix = "") {
  if (!isNum(v)) return "—";
  return `${v.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}${suffix}`;
}

function fmtFee(amount, currency) {
  if (!isNum(amount) || amount < 0) return "—";
  return `${currency} ${Math.round(amount).toLocaleString("en-US")}`;
}

function fmtCot(cotMin) {
  if (!isNum(cotMin) || cotMin <= 0) return "—";
  const hrs = cotMin / 60;
  return Number.isInteger(hrs) ? `${hrs}h` : `${hrs.toFixed(1)}h`;
}

function computeMetrics(cat) {
  const dist = isNum(cat.distanceKm) && cat.distanceKm > 0 ? cat.distanceKm : null;
  const gain = isNum(cat.elevationGainM) && cat.elevationGainM >= 0 ? cat.elevationGainM : null;
  const cotMin = isNum(cat.overallCotMinutes) && cat.overallCotMinutes > 0 ? cat.overallCotMinutes : null;
  const fee = isNum(cat.fee) && cat.fee >= 0 ? cat.fee : null;

  const effortKm = dist !== null && gain !== null ? dist + gain / 100 : null;
  const effortPerHr = effortKm !== null && cotMin !== null ? effortKm / (cotMin / 60) : null;
  const vertDensity = dist !== null && gain !== null ? gain / dist : null;

  let dnfRate = null;
  const stats = cat.prevYearStats;
  if (stats && isNum(stats.finishers) && isNum(stats.dnf)) {
    const total = stats.finishers + stats.dnf;
    if (total > 0) dnfRate = (stats.dnf / total) * 100;
  }

  const feePerEffort = fee !== null && effortKm !== null && effortKm > 0 ? fee / effortKm : null;
  const feePerCotHr = fee !== null && cotMin !== null && cotMin > 0 ? fee / (cotMin / 60) : null;

  return { effortKm, effortPerHr, vertDensity, dnfRate, feePerEffort, feePerCotHr };
}

function collectFlags(race, refIso) {
  const flags = [];
  if (!race.verificationStatus || race.verificationStatus === "unverified") {
    flags.push("unverified");
  } else if (race.verificationStatus === "partial") {
    flags.push("partial-data");
  }
  if (!race.registrationUrl && !race.instagramUrl) {
    flags.push("missing-official/ig");
  }
  if (!race.itraUrl && !race.utmbUrl) {
    flags.push("missing-itra/utmb-link");
  }
  if (race.status === "open" && race.endDate < refIso) {
    flags.push("open-but-past-date");
  }
  if (race.status === "done" && race.startDate > refIso) {
    flags.push("done-but-future-date");
  }

  const missingCot = race.categories.filter((c) => !isNum(c.overallCotMinutes)).length;
  if (missingCot > 0) flags.push(`${missingCot} cat missing COT`);

  const missingFee = race.categories.filter((c) => !isNum(c.fee)).length;
  if (missingFee > 0) flags.push(`${missingFee} cat missing fee`);

  const missingWp = race.categories.filter(
    (c) => !Array.isArray(c.officialWaypoints) || c.officialWaypoints.length === 0
  ).length;
  if (missingWp === race.categories.length) {
    flags.push("no-cot-table");
  }

  return flags;
}

function linkBadge(label, url) {
  if (!url) return null;
  return `[${label}](${url})`;
}

function buildSourceCell(race, cat) {
  const links = [];
  const reg = linkBadge("Web", race.registrationUrl);
  const ig = linkBadge("IG", race.instagramUrl);
  const itra = linkBadge("ITRA", cat?.itraUrl || race.itraUrl);
  const utmb = linkBadge("UTMB", cat?.utmbUrl || race.utmbUrl);
  if (reg) links.push(reg);
  if (ig) links.push(ig);
  if (itra) links.push(itra);
  if (utmb) links.push(utmb);
  if (Array.isArray(race.sources)) {
    for (const s of race.sources) {
      if (
        s?.url &&
        s.url !== race.registrationUrl &&
        s.url !== race.instagramUrl &&
        s.url !== race.itraUrl &&
        s.url !== race.utmbUrl
      ) {
        links.push(`[${s.label}](${s.url})`);
      }
    }
  }
  return links.length > 0 ? links.join(" · ") : "—";
}

function escapeCell(str) {
  return String(str ?? "—").replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(RACES_PATH)) {
    console.error("❌ public/data/races.json not found.");
    process.exit(1);
  }

  const races = JSON.parse(fs.readFileSync(RACES_PATH, "utf-8"));
  const sortedRaces = [...races].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const refIso = args.refDate.toISOString().slice(0, 10);

  const totalRaces = sortedRaces.length;
  const totalCats = sortedRaces.reduce((sum, r) => sum + r.categories.length, 0);
  const idRaces = sortedRaces.filter((r) => r.region === "indonesia").length;
  const asiaUtmbRaces = sortedRaces.filter((r) => r.region === "asia_utmb").length;
  const asiaRegionalRaces = sortedRaces.filter((r) => r.region === "asia_regional").length;
  const verified = sortedRaces.filter((r) => r.verificationStatus === "verified").length;
  const partial = sortedRaces.filter((r) => r.verificationStatus === "partial").length;
  const unverified = totalRaces - verified - partial;
  const withItra = sortedRaces.filter(
    (r) => r.itraUrl || r.categories.some((c) => c.itraUrl)
  ).length;
  const withUtmb = sortedRaces.filter(
    (r) => r.utmbUrl || r.categories.some((c) => c.utmbUrl)
  ).length;
  const withIg = sortedRaces.filter((r) => r.instagramUrl).length;
  const withHostedGpx = sortedRaces.reduce(
    (sum, r) => sum + r.categories.filter((c) => Boolean(c.gpxUrl)).length,
    0
  );

  const lines = [];
  lines.push("# TrailArc Race Catalog — Data Review & Audit Sheet");
  lines.push("");
  lines.push(
    `> Generated from [\`public/data/races.json\`](../public/data/races.json) via \`npm run audit:races\` (reference date: \`${refIso}\`).`
  );
  lines.push(
    "> Companion spreadsheet view: [`docs/races-export.csv`](./races-export.csv) (generated via `npm run export:races-csv`)."
  );
  lines.push("");
  lines.push("## 1. Catalog Summary");
  lines.push("");
  lines.push("| Metric | Count |");
  lines.push("| :--- | ---: |");
  lines.push(
    `| Total Races | ${totalRaces} (${idRaces} Indonesia, ${asiaUtmbRaces} Asia UTMB, ${asiaRegionalRaces} Asia Trail Non-UTMB) |`
  );
  lines.push(`| Total Categories | ${totalCats} |`);
  lines.push(`| Verification: \`verified\` | ${verified} |`);
  lines.push(`| Verification: \`partial\` | ${partial} |`);
  lines.push(`| Verification: \`unverified\` | ${unverified} |`);
  lines.push(`| Races with ITRA link | ${withItra} / ${totalRaces} |`);
  lines.push(`| Races with UTMB link | ${withUtmb} / ${totalRaces} |`);
  lines.push(`| Races with Official Instagram | ${withIg} / ${totalRaces} |`);
  lines.push(`| Categories with hosted GPX (\`public/gpx/\`) | ${withHostedGpx} / ${totalCats} |`);
  lines.push("");

  lines.push("## 2. Event-Level Overview & Review Flags");
  lines.push("");
  lines.push(
    "| Start Date | Race | Region | Location | Status | Verification | Sources | Review Flags / Notes |"
  );
  lines.push("| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |");

  for (const race of sortedRaces) {
    const flags = collectFlags(race, refIso);
    const verLabel = `${race.verificationStatus ?? "unverified"}${
      race.lastVerifiedAt ? ` (${race.lastVerifiedAt})` : ""
    }`;
    const notesParts = [];
    if (flags.length > 0) notesParts.push(`Flags: ${flags.join(", ")}`);
    if (race.verificationNote) notesParts.push(race.verificationNote);
    lines.push(
      `| ${race.startDate} | **${escapeCell(race.name)}** (\`${race.id}\`) | ${race.region} | ${escapeCell(
        `${race.location}, ${race.province}`
      )} | \`${race.status}\` | ${verLabel} | ${buildSourceCell(race, null)} | ${escapeCell(
        notesParts.join(" — ") || "OK"
      )} |`
    );
  }

  lines.push("");
  lines.push("## 3. Full Category Matrix (Comparable to Komparasi Race)");
  lines.push("");
  lines.push(
    "| Date | Race | Cat | Dist (km) | +D (m) | COT | Mt.Lv | Eff-KM | Eff/hr | Vert (m/km) | ITRA | UTMB | Fee | Fee/Eff | DNF% (Prev) | Waypoints | Sources |"
  );
  lines.push(
    "| :--- | :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- | ---: | ---: | ---: | ---: | :--- |"
  );

  for (const race of sortedRaces) {
    for (const cat of race.categories) {
      const m = computeMetrics(cat);
      const dnfStr =
        m.dnfRate !== null && cat.prevYearStats
          ? `${m.dnfRate.toFixed(1)}% (${cat.prevYearStats.finishers}/${cat.prevYearStats.dnf}, ${cat.prevYearStats.year})`
          : "—";
      const wpCount = Array.isArray(cat.officialWaypoints) ? cat.officialWaypoints.length : 0;
      lines.push(
        `| ${race.startDate} | ${escapeCell(race.name)} | **${escapeCell(cat.label)}** | ${fmtNum(
          cat.distanceKm,
          1
        )} | ${fmtNum(cat.elevationGainM, 0)} | ${fmtCot(cat.overallCotMinutes)} | ${fmtNum(
          cat.mtLevel,
          0
        )} | ${fmtNum(m.effortKm, 1)} | ${fmtNum(m.effortPerHr, 2)} | ${fmtNum(
          m.vertDensity,
          0
        )} | ${fmtNum(cat.itraPoints, 0)} | ${cat.utmbIndex ?? "—"} | ${fmtFee(
          cat.fee,
          race.currency
        )} | ${fmtFee(m.feePerEffort, race.currency)} | ${dnfStr} | ${wpCount} | ${buildSourceCell(
          race,
          cat
        )} |`
      );
    }
  }

  lines.push("");
  lines.push("## 4. How to Update & Re-Verify Data");
  lines.push("");
  lines.push("1. **Review directly in JSON or CSV:** Edit `public/data/races.json` directly, or edit `docs/races-export.csv` in Excel/Google Sheets and merge back with:");
  lines.push("   ```bash");
  lines.push("   node scripts/sync-race-sources.mjs import-csv docs/races-export.csv --write");
  lines.push("   ```");
  lines.push("2. **Check live URLs:**");
  lines.push("   ```bash");
  lines.push("   npm run check:race-links");
  lines.push("   ```");
  lines.push("3. **Validate schema & regenerate this review sheet:**");
  lines.push("   ```bash");
  lines.push("   npm run validate:races && npm run audit:races && npm run export:races-csv");
  lines.push("   ```");
  lines.push("");

  const markdown = lines.join("\n");
  if (args.stdoutOnly) {
    process.stdout.write(markdown);
    return;
  }

  fs.mkdirSync(path.dirname(args.out), { recursive: true });
  fs.writeFileSync(args.out, markdown, "utf-8");
  console.log(
    `📋 Wrote race audit report to ${path.relative(process.cwd(), args.out)} (${totalRaces} races, ${totalCats} categories; verified=${verified}, partial=${partial}, unverified=${unverified}).`
  );
}

main();
