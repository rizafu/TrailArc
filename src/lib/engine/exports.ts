import type {
  NutritionTargets,
  PaceStrategyResult,
  PlanWaypoint,
  PreprocessedCourse,
  Race,
  RaceCategory,
} from '../types/domain.ts';
import {
  formatClockTime,
  formatCotMargin,
  formatDuration,
  formatElevation,
  formatGrade,
  formatMetric,
  formatPace,
} from './format.ts';
import { computeNightBands, interpolatePointAtKm } from './geoHelpers.ts';
import { computeNutritionPlan } from './logistics.ts';

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function waypointSymbolForWatch(type: PlanWaypoint['type']): string {
  switch (type) {
    case 'water':
      return 'Water Source';
    case 'aid':
      return 'Food Source';
    case 'drop_bag':
      return 'Campground';
    case 'crew':
      return 'Flag, Green';
    case 'checkpoint':
      return 'Flag, Red';
  }
}

/**
 * Generates an RFC-4180 CSV Pace Roadbook with leg-by-leg splits, ETA, ETD,
 * COT margin, altitude, night-leg cues, nutrition carry targets, and checkpoint gear notes (PLAN.md Module 5).
 */
export function buildRoadbookCsv(params: {
  planName: string;
  startTimeISO: string;
  result: PaceStrategyResult;
  waypoints: PlanWaypoint[];
  nutritionTargets: NutritionTargets;
  course?: PreprocessedCourse | null;
}): string {
  const { startTimeISO, result, waypoints, nutritionTargets, course } = params;
  const nutrition = computeNutritionPlan(result.legs, nutritionTargets);
  const nightBands = computeNightBands(startTimeISO, result.intervals);
  const noteById = new Map<string, string>();
  for (const wp of waypoints) {
    if (wp.note) noteById.set(wp.id, wp.note);
  }

  const headers = [
    'Leg',
    'From',
    'To Checkpoint',
    'Type',
    'From KM',
    'To KM',
    'Leg Dist (km)',
    'Gain +D (m)',
    'Loss -D (m)',
    'CP Altitude (m)',
    'Avg Grade',
    'Target Pace (/km)',
    'Moving Time',
    'ETA Clock',
    'ETA Elapsed',
    'Night Leg',
    'Rest (min)',
    'ETD Clock',
    'COT Clock',
    'COT Margin',
    'COT Status',
    'Carbs (g)',
    'Gels',
    'Solid Servings',
    'Fluids (ml)',
    'Flasks (500ml)',
    'Sodium (mg)',
    'SaltStick Caps',
    'Note',
  ];

  const rows: string[][] = [headers];

  for (let i = 0; i < result.legs.length; i++) {
    const leg = result.legs[i]!;
    const nut = nutrition.legs[i];
    const note = leg.waypointId ? (noteById.get(leg.waypointId) ?? '') : '';
    const cpPt = course && course.points.length > 0 ? interpolatePointAtKm(course.points, leg.toKm) : null;
    const cpAlt = cpPt?.ele !== null && cpPt?.ele !== undefined ? String(Math.round(cpPt.ele)) : '—';
    const touchesNight = nightBands.some(
      (b) => b.toKm > leg.fromKm + 0.05 && b.fromKm < leg.toKm - 0.05,
    );

    rows.push([
      String(leg.index + 1),
      leg.fromName,
      leg.toName,
      leg.waypointType,
      leg.fromKm.toFixed(2),
      leg.toKm.toFixed(2),
      leg.distKm.toFixed(2),
      String(Math.round(leg.gainM)),
      String(Math.round(leg.lossM)),
      cpAlt,
      formatGrade(leg.avgGrade),
      formatPace(leg.avgPaceSecPerKm, false),
      formatDuration(leg.movingSec),
      formatClockTime(startTimeISO, leg.arrivalSec),
      formatDuration(leg.arrivalSec),
      touchesNight ? 'YES' : 'NO',
      String(Math.round(leg.restSec / 60)),
      formatClockTime(startTimeISO, leg.departureSec),
      leg.cotSec !== null ? formatClockTime(startTimeISO, leg.cotSec) : '—',
      formatCotMargin(leg.cotMarginSec),
      leg.cotStatus.toUpperCase(),
      nut ? String(nut.carbsGrams) : '0',
      nut ? String(nut.gelsCount) : '0',
      nut ? String(nut.solidServings) : '0',
      nut ? String(nut.fluidsMl) : '0',
      nut ? String(nut.flasksCount) : '0',
      nut ? String(nut.sodiumMg) : '0',
      nut ? String(nut.saltCapsCount) : '0',
      note,
    ]);
  }

  return rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n') + '\r\n';
}

function formatWatchWaypointName(name: string): string {
  const cleaned = name
    .replace(/\s*\(KM\s*[\d.]+\)/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= 15) return cleaned || 'CP';
  return cleaned.slice(0, 15).trimEnd();
}

/**
 * Generates a watch-ready GPX 1.1 file with custom <wpt> aid stations injected
 * (compatible with COROS, Garmin, Suunto, and Polar watches — PLAN.md Module 5).
 */
export function buildEnrichedGpx(params: {
  planName: string;
  course: PreprocessedCourse;
  waypoints: PlanWaypoint[];
  result: PaceStrategyResult | null;
  startTimeISO: string;
  nutritionTargets?: NutritionTargets;
}): string {
  const { planName, course, waypoints, result, startTimeISO, nutritionTargets } = params;
  const solvedById = new Map(result?.waypoints.map((w) => [w.id, w]) ?? []);
  const legByWaypointId = new Map(
    result && nutritionTargets
      ? computeNutritionPlan(result.legs, nutritionTargets).legs.map((nl, i) => [
          result.legs[i]?.waypointId ?? '',
          nl,
        ])
      : [],
  );

  const wptLines = waypoints
    .map((wp) => {
      const pt = interpolatePointAtKm(course.points, wp.km);
      if (!pt) return null;
      const solved = solvedById.get(wp.id);
      const watchName = formatWatchWaypointName(wp.name);
      const descParts: string[] = [];
      if (watchName !== wp.name.trim()) {
        descParts.push(wp.name.trim());
      }
      descParts.push(`KM ${wp.km.toFixed(1)}`);
      if (solved) {
        descParts.push(`ETA ${formatClockTime(startTimeISO, solved.arrivalSec)}`);
        if (solved.restSec > 0) descParts.push(`Rest ${Math.round(solved.restSec / 60)}m`);
        if (solved.cotSec !== null) {
          descParts.push(
            `COT ${formatClockTime(startTimeISO, solved.cotSec)} (${formatCotMargin(solved.cotMarginSec)})`,
          );
        }
      }
      const nutLeg = legByWaypointId.get(wp.id);
      if (nutLeg) {
        descParts.push(
          `Carry ${nutLeg.gelsCount}g${nutLeg.solidServings > 0 ? `+${nutLeg.solidServings}s` : ''} ${nutLeg.flasksCount}x500ml ${nutLeg.saltCapsCount}Na`,
        );
      }
      if (wp.note) descParts.push(wp.note);

      const eleLine = pt.ele !== null ? `\n    <ele>${pt.ele.toFixed(1)}</ele>` : '';
      return [
        `  <wpt lat="${pt.lat.toFixed(6)}" lon="${pt.lon.toFixed(6)}">${eleLine}`,
        `    <name>${escapeXml(watchName)}</name>`,
        `    <sym>${escapeXml(waypointSymbolForWatch(wp.type))}</sym>`,
        `    <desc>${escapeXml(descParts.join(' · '))}</desc>`,
        `  </wpt>`,
      ].join('\n');
    })
    .filter((v): v is string => v !== null);

  const trkptLines = course.points.map((pt) => {
    const eleTag = pt.ele !== null ? `<ele>${pt.ele.toFixed(1)}</ele>` : '';
    return `      <trkpt lat="${pt.lat.toFixed(6)}" lon="${pt.lon.toFixed(6)}">${eleTag}</trkpt>`;
  });

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<gpx version="1.1" creator="TrailArc (trailarc.run)" xmlns="http://www.topografix.com/GPX/1/1">`,
    `  <metadata>`,
    `    <name>${escapeXml(planName)}</name>`,
    `    <desc>${escapeXml(`Waypoint-enriched GPX generated by TrailArc (${formatMetric(course.distanceKm, 1, ' km')}, ${formatElevation(course.elevationGainM, { signed: true })})`)}</desc>`,
    `  </metadata>`,
    ...wptLines,
    `  <trk>`,
    `    <name>${escapeXml(planName)}</name>`,
    `    <trkseg>`,
    ...trkptLines,
    `    </trkseg>`,
    `  </trk>`,
    `</gpx>`,
    '',
  ].join('\n');
}

/**
 * Generates a standard .ics iCalendar event file for a bookmarked race (PLAN.md Module 1 V2).
 */
function buildRaceVeventLines(
  race: Race,
  category: RaceCategory,
  priority?: 'A' | 'B' | 'C',
): string[] {
  const startDateCompact = race.startDate.replace(/-/g, '');
  const endDateCompact = race.endDate.replace(/-/g, '');
  const uid = `${race.id}-${category.id}@trailarc.run`;
  const prioPrefix = priority ? `[${priority}] ` : '';
  const summary = `${prioPrefix}${race.name} — ${category.label}`;
  const desc = [
    priority ? `Priority: ${priority}-Race` : null,
    `Distance: ${formatMetric(category.distanceKm, 1, ' km')}`,
    `Elevation Gain: ${formatElevation(category.elevationGainM, { signed: true })}`,
    `Flag-Off: ${category.flagOffTime ?? 'TBD'}`,
    category.overallCotMinutes
      ? `Overall COT: ${formatDuration(category.overallCotMinutes * 60, { compact: true })}`
      : null,
    race.registrationUrl ? `Official Link: ${race.registrationUrl}` : null,
    'Planned with TrailArc (https://trailarc.run)',
  ]
    .filter(Boolean)
    .join('\\n');

  // If flag-off time is known, create timed local event; otherwise all-day event
  let dtStartLine = `DTSTART;VALUE=DATE:${startDateCompact}`;
  let dtEndLine = `DTEND;VALUE=DATE:${endDateCompact}`;
  if (category.flagOffTime && /^\d{2}:\d{2}$/.test(category.flagOffTime)) {
    const hhmm = category.flagOffTime.replace(':', '') + '00';
    dtStartLine = `DTSTART:${startDateCompact}T${hhmm}`;
    const cotMins = category.overallCotMinutes ?? 360;
    const [y, m, d] = race.startDate.split('-').map(Number);
    const [hh, mm] = category.flagOffTime.split(':').map(Number);
    if (y && m && d && hh !== undefined && mm !== undefined) {
      const endDt = new Date(Date.UTC(y, m - 1, d, hh, mm + cotMins));
      const pad = (n: number) => String(n).padStart(2, '0');
      const endStr = `${endDt.getUTCFullYear()}${pad(endDt.getUTCMonth() + 1)}${pad(endDt.getUTCDate())}T${pad(endDt.getUTCHours())}${pad(endDt.getUTCMinutes())}00`;
      dtEndLine = `DTEND:${endStr}`;
    }
  }

  return [
    'BEGIN:VEVENT',
    `UID:${uid}`,
    dtStartLine,
    dtEndLine,
    `SUMMARY:${summary}`,
    `LOCATION:${race.location}, ${race.province}`,
    `DESCRIPTION:${desc}`,
    'END:VEVENT',
  ];
}

export function buildRaceIcs(race: Race, category: RaceCategory): string {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TrailArc//Race Calendar//EN',
    ...buildRaceVeventLines(race, category),
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

/**
 * Generates a single .ics calendar containing all races in a Season Arc.
 */
export function buildSeasonIcs(
  entries: Array<{ race: Race; category: RaceCategory; priority?: 'A' | 'B' | 'C' }>,
): string {
  const eventLines: string[] = [];
  for (const item of entries) {
    eventLines.push(...buildRaceVeventLines(item.race, item.category, item.priority));
  }
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TrailArc//Season Arc//EN',
    'X-WR-CALNAME:TrailArc Season Arc',
    ...eventLines,
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

/**
 * Triggers a client-side file download in the browser.
 */
export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
