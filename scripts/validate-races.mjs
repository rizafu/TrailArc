import fs from "node:fs";
import path from "node:path";

const RACES_PATH = path.resolve("public/data/races.json");
const PUBLIC_DIR = path.resolve("public");
const GPX_DIR = path.resolve("public/gpx");

const ALLOWED_REGIONS = new Set(["indonesia", "asia_utmb", "asia_regional"]);
const ALLOWED_SERIES = new Set([
  "utmb_world_series",
  "world_trail_majors",
  "asia_trail_master",
  "skyrunner_world_series",
  "independent",
]);
const ALLOWED_STATUSES = new Set([
  "open",
  "closed",
  "done",
  "rescheduled",
  "canceled",
  "unclear",
]);
const ALLOWED_CURRENCIES = new Set([
  "IDR",
  "THB",
  "MYR",
  "JPY",
  "HKD",
  "USD",
  "KRW",
  "CNY",
  "VND",
  "SGD",
  "PHP",
  "TWD",
]);
const ALLOWED_UTMB_BUCKETS = new Set(["20K", "50K", "100K", "100M"]);
const ALLOWED_WAYPOINT_TYPES = new Set([
  "water",
  "aid",
  "drop_bag",
  "crew",
  "checkpoint",
]);
const ALLOWED_SOURCE_TYPES = new Set([
  "official",
  "instagram",
  "itra",
  "utmb",
  "registration",
  "community",
]);
const ALLOWED_VERIFICATION_STATUSES = new Set([
  "verified",
  "partial",
  "unverified",
]);

function isFiniteNumber(v) {
  return typeof v === "number" && Number.isFinite(v);
}

function isValidIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function isHttpUrl(value) {
  if (typeof value !== "string" || value.trim() === "") return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

if (!fs.existsSync(RACES_PATH)) {
  console.log(
    "ℹ️  public/data/races.json not found yet — skipping race catalog validation."
  );
  process.exit(0);
}

let races;
try {
  races = JSON.parse(fs.readFileSync(RACES_PATH, "utf-8"));
} catch (err) {
  console.error("❌ Failed to parse public/data/races.json:", err.message);
  process.exit(1);
}

if (!Array.isArray(races)) {
  console.error("❌ public/data/races.json must be a top-level JSON array.");
  process.exit(1);
}

const errors = [];
const seenRaceIds = new Set();
const seenCategoryIds = new Set();

for (const [idx, race] of races.entries()) {
  const prefix = `Race[${idx}] (${race?.id ?? "missing-id"})`;

  if (!race || typeof race !== "object") {
    errors.push(`${prefix}: race entry must be an object.`);
    continue;
  }

  if (!race.id || typeof race.id !== "string") {
    errors.push(`${prefix}: missing valid string 'id'.`);
  } else if (seenRaceIds.has(race.id)) {
    errors.push(`${prefix}: duplicate race 'id'.`);
  } else {
    seenRaceIds.add(race.id);
  }

  if (!race.name || typeof race.name !== "string") {
    errors.push(`${prefix}: missing valid string 'name'.`);
  }

  if (!ALLOWED_REGIONS.has(race.region)) {
    errors.push(
      `${prefix}: invalid 'region' (${race.region}); expected 'indonesia', 'asia_utmb', or 'asia_regional'.`
    );
  }

  if (
    race.series !== null &&
    race.series !== undefined &&
    !ALLOWED_SERIES.has(race.series)
  ) {
    errors.push(`${prefix}: invalid 'series' (${race.series}).`);
  }

  if (!ALLOWED_STATUSES.has(race.status)) {
    errors.push(`${prefix}: invalid 'status' (${race.status}).`);
  }

  const validStart = isValidIsoDate(race.startDate);
  if (!validStart) {
    errors.push(`${prefix}: 'startDate' must be a valid YYYY-MM-DD date.`);
  }

  const validEnd = isValidIsoDate(race.endDate);
  if (!validEnd) {
    errors.push(`${prefix}: 'endDate' must be a valid YYYY-MM-DD date.`);
  } else if (validStart && race.endDate < race.startDate) {
    errors.push(`${prefix}: 'endDate' (${race.endDate}) cannot be earlier than 'startDate' (${race.startDate}).`);
  }

  if (!race.location || typeof race.location !== "string") {
    errors.push(`${prefix}: missing valid string 'location'.`);
  }

  if (!race.province || typeof race.province !== "string") {
    errors.push(`${prefix}: missing valid string 'province'.`);
  }

  if (
    !Array.isArray(race.coords) ||
    race.coords.length !== 2 ||
    !isFiniteNumber(race.coords[0]) ||
    !isFiniteNumber(race.coords[1]) ||
    race.coords[0] < -90 ||
    race.coords[0] > 90 ||
    race.coords[1] < -180 ||
    race.coords[1] > 180
  ) {
    errors.push(
      `${prefix}: 'coords' must be [lat, lon] numbers within valid WGS84 bounds.`
    );
  }

  if (!ALLOWED_CURRENCIES.has(race.currency)) {
    errors.push(`${prefix}: invalid 'currency' (${race.currency}).`);
  }

  for (const field of ["registrationUrl", "instagramUrl", "itraUrl", "utmbUrl"]) {
    if (
      race[field] !== null &&
      race[field] !== undefined &&
      !isHttpUrl(race[field])
    ) {
      errors.push(`${prefix}: '${field}' must be a valid http(s) URL or null.`);
    }
  }

  if (race.sources !== undefined) {
    if (!Array.isArray(race.sources)) {
      errors.push(`${prefix}: 'sources' must be an array when present.`);
    } else {
      for (const [sIdx, src] of race.sources.entries()) {
        const sPrefix = `${prefix} -> Source[${sIdx}]`;
        if (!src || typeof src !== "object") {
          errors.push(`${sPrefix}: source entry must be an object.`);
          continue;
        }
        if (!ALLOWED_SOURCE_TYPES.has(src.type)) {
          errors.push(`${sPrefix}: invalid 'type' (${src.type}).`);
        }
        if (!src.label || typeof src.label !== "string") {
          errors.push(`${sPrefix}: missing valid string 'label'.`);
        }
        if (!isHttpUrl(src.url)) {
          errors.push(`${sPrefix}: 'url' must be a valid http(s) URL.`);
        }
      }
    }
  }

  if (
    race.verificationStatus !== undefined &&
    !ALLOWED_VERIFICATION_STATUSES.has(race.verificationStatus)
  ) {
    errors.push(
      `${prefix}: invalid 'verificationStatus' (${race.verificationStatus}); expected verified, partial, or unverified.`
    );
  }

  if (
    race.lastVerifiedAt !== null &&
    race.lastVerifiedAt !== undefined &&
    !isValidIsoDate(race.lastVerifiedAt)
  ) {
    errors.push(`${prefix}: 'lastVerifiedAt' must be a valid YYYY-MM-DD date or null.`);
  }

  if (
    race.verificationNote !== null &&
    race.verificationNote !== undefined &&
    typeof race.verificationNote !== "string"
  ) {
    errors.push(`${prefix}: 'verificationNote' must be a string or null.`);
  }

  if (!Array.isArray(race.categories) || race.categories.length === 0) {
    errors.push(`${prefix}: must include at least one category.`);
    continue;
  }

  for (const cat of race.categories) {
    const cPrefix = `${prefix} -> Category(${cat?.id ?? "missing-id"})`;

    if (!cat || typeof cat !== "object") {
      errors.push(`${cPrefix}: category entry must be an object.`);
      continue;
    }

    if (!cat.id || typeof cat.id !== "string") {
      errors.push(`${cPrefix}: missing valid string 'id'.`);
    } else if (seenCategoryIds.has(cat.id)) {
      errors.push(`${cPrefix}: duplicate category 'id'.`);
    } else {
      seenCategoryIds.add(cat.id);
    }

    if (!cat.label || typeof cat.label !== "string") {
      errors.push(`${cPrefix}: missing valid string 'label'.`);
    }

    if (
      cat.distanceKm !== null &&
      (!isFiniteNumber(cat.distanceKm) || cat.distanceKm <= 0)
    ) {
      errors.push(`${cPrefix}: 'distanceKm' must be a positive number or null.`);
    }

    if (
      cat.elevationGainM !== null &&
      (!isFiniteNumber(cat.elevationGainM) || cat.elevationGainM < 0)
    ) {
      errors.push(
        `${cPrefix}: 'elevationGainM' must be a non-negative number or null.`
      );
    }

    if (
      cat.summitElevationM !== null &&
      cat.summitElevationM !== undefined &&
      (!isFiniteNumber(cat.summitElevationM) ||
        cat.summitElevationM < 0 ||
        cat.summitElevationM > 8850)
    ) {
      errors.push(
        `${cPrefix}: 'summitElevationM' must be a number in [0, 8850] or null.`
      );
    }

    if (
      cat.baseElevationM !== null &&
      cat.baseElevationM !== undefined &&
      (!isFiniteNumber(cat.baseElevationM) ||
        cat.baseElevationM < -500 ||
        cat.baseElevationM > 8850)
    ) {
      errors.push(
        `${cPrefix}: 'baseElevationM' must be a number in [-500, 8850] or null.`
      );
    }

    if (
      cat.flagOffTime !== null &&
      cat.flagOffTime !== undefined &&
      (typeof cat.flagOffTime !== "string" ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(cat.flagOffTime))
    ) {
      errors.push(`${cPrefix}: 'flagOffTime' must be HH:MM (24h) or null.`);
    }

    if (
      cat.overallCotMinutes !== null &&
      (!isFiniteNumber(cat.overallCotMinutes) || cat.overallCotMinutes <= 0)
    ) {
      errors.push(
        `${cPrefix}: 'overallCotMinutes' must be a positive number or null.`
      );
    }

    if (
      cat.mtLevel !== null &&
      cat.mtLevel !== undefined &&
      (!isFiniteNumber(cat.mtLevel) || cat.mtLevel < 0)
    ) {
      errors.push(`${cPrefix}: 'mtLevel' must be a non-negative number or null.`);
    }

    if (
      cat.itraPoints !== null &&
      cat.itraPoints !== undefined &&
      (!Number.isInteger(cat.itraPoints) || cat.itraPoints < 0 || cat.itraPoints > 6)
    ) {
      errors.push(`${cPrefix}: 'itraPoints' must be an integer 0–6 or null.`);
    }

    if (
      cat.utmbIndex !== null &&
      cat.utmbIndex !== undefined &&
      !ALLOWED_UTMB_BUCKETS.has(cat.utmbIndex)
    ) {
      errors.push(`${cPrefix}: invalid 'utmbIndex' (${cat.utmbIndex}).`);
    }

    if (
      cat.fee !== null &&
      cat.fee !== undefined &&
      (!isFiniteNumber(cat.fee) || cat.fee < 0)
    ) {
      errors.push(`${cPrefix}: 'fee' must be a non-negative number or null.`);
    }

    if (
      cat.minItraScore !== null &&
      cat.minItraScore !== undefined &&
      (!isFiniteNumber(cat.minItraScore) || cat.minItraScore < 0)
    ) {
      errors.push(`${cPrefix}: 'minItraScore' must be a non-negative number or null.`);
    }

    if (cat.prevYearStats !== null && cat.prevYearStats !== undefined) {
      const stats = cat.prevYearStats;
      if (
        typeof stats !== "object" ||
        !Number.isInteger(stats.year) ||
        (stats.finishers !== null &&
          (!Number.isInteger(stats.finishers) || stats.finishers < 0)) ||
        (stats.dnf !== null && (!Number.isInteger(stats.dnf) || stats.dnf < 0))
      ) {
        errors.push(
          `${cPrefix}: 'prevYearStats' must have integer 'year' and non-negative integer or null 'finishers'/'dnf'.`
        );
      }
    }

    for (const cUrlField of ["gpxSourceUrl", "itraUrl", "utmbUrl"]) {
      if (
        cat[cUrlField] !== null &&
        cat[cUrlField] !== undefined &&
        !isHttpUrl(cat[cUrlField])
      ) {
        errors.push(
          `${cPrefix}: '${cUrlField}' must be a valid http(s) URL or null.`
        );
      }
    }

    if (cat.gpxUrl !== null && cat.gpxUrl !== undefined) {
      if (typeof cat.gpxUrl !== "string" || !cat.gpxUrl.endsWith(".gpx")) {
        errors.push(`${cPrefix}: 'gpxUrl' must be a path ending in .gpx or null.`);
      } else {
        const relPath = cat.gpxUrl.replace(/^\/+/, "");
        const resolvedPath = path.resolve(PUBLIC_DIR, relPath);
        const insideGpxDir =
          resolvedPath.startsWith(GPX_DIR + path.sep) &&
          resolvedPath !== GPX_DIR;
        if (!insideGpxDir) {
          errors.push(
            `${cPrefix}: 'gpxUrl' ('${cat.gpxUrl}') must point to a file inside public/gpx/.`
          );
        } else if (!fs.existsSync(resolvedPath)) {
          errors.push(
            `${cPrefix}: referenced gpxUrl '${cat.gpxUrl}' does not exist at ${resolvedPath}.`
          );
        }
      }

      if (!isHttpUrl(cat.gpxSourceUrl)) {
        errors.push(
          `${cPrefix}: valid 'gpxSourceUrl' attribution is required whenever 'gpxUrl' is set.`
        );
      }
    }

    if (cat.officialWaypoints !== undefined) {
      if (!Array.isArray(cat.officialWaypoints)) {
        errors.push(`${cPrefix}: 'officialWaypoints' must be an array.`);
      } else {
        for (const [wIdx, wp] of cat.officialWaypoints.entries()) {
          const wPrefix = `${cPrefix} -> Waypoint[${wIdx}]`;
          if (!wp || typeof wp !== "object") {
            errors.push(`${wPrefix}: waypoint must be an object.`);
            continue;
          }
          if (!wp.name || typeof wp.name !== "string") {
            errors.push(`${wPrefix}: missing valid string 'name'.`);
          }
          if (!isFiniteNumber(wp.km) || wp.km < 0) {
            errors.push(`${wPrefix}: 'km' must be a non-negative number.`);
          }
          if (!ALLOWED_WAYPOINT_TYPES.has(wp.type)) {
            errors.push(`${wPrefix}: invalid 'type' (${wp.type}).`);
          }
          if (
            wp.cotMin !== null &&
            (!isFiniteNumber(wp.cotMin) || wp.cotMin <= 0)
          ) {
            errors.push(`${wPrefix}: 'cotMin' must be a positive number or null.`);
          }
          if (!isFiniteNumber(wp.defaultRestSec) || wp.defaultRestSec < 0) {
            errors.push(
              `${wPrefix}: 'defaultRestSec' must be a non-negative number.`
            );
          }
        }
      }
    }
  }
}

if (errors.length > 0) {
  console.error(
    `❌ Race catalog validation failed with ${errors.length} error(s):`
  );
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

const verifiedCount = races.filter((r) => r.verificationStatus === "verified").length;
const partialCount = races.filter((r) => r.verificationStatus === "partial").length;
const unverifiedCount = races.length - verifiedCount - partialCount;

console.log(
  `✅ Validated ${races.length} races (${seenCategoryIds.size} categories) in public/data/races.json — verified: ${verifiedCount}, partial: ${partialCount}, unverified: ${unverifiedCount}.`
);
