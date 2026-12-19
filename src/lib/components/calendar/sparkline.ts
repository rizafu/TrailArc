import type { Race, RaceCategory } from '../../types/domain.ts';

export interface GpxWaypointPreview {
  name: string;
  km: number;
  eleM: number;
  kind: 'aid' | 'summit' | 'cp';
}

export interface GpxElevationProfile {
  samples: number[];
  minM: number;
  maxM: number;
  peakIdx: number;
  waypoints?: GpxWaypointPreview[];
}

export type GpxProfileMap = Record<string, GpxElevationProfile>;

export interface SparklineGeometry {
  linePath: string;
  areaPath: string;
  summitX: number;
  summitY: number;
  summitMeters: number;
  minMeters: number;
  gradId: string;
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Builds SVG path geometry strictly from a precomputed real GPX elevation profile.
 * Returns null if the category has no hosted GPX or its elevation profile is unavailable,
 * ensuring we never render synthetic/invented curves on races without GPX tracks.
 */
export function buildRealGpxSparkline(
  raceId: string,
  category: RaceCategory,
  profiles: GpxProfileMap,
  width = 260,
  height = 48,
): SparklineGeometry | null {
  const gpxUrl = category.gpxUrl;
  if (!gpxUrl) return null;

  const profile = profiles[gpxUrl];
  if (!profile || !Array.isArray(profile.samples) || profile.samples.length < 2) {
    return null;
  }

  const { samples, minM, maxM, peakIdx } = profile;
  if (!Number.isFinite(minM) || !Number.isFinite(maxM)) {
    return null;
  }

  const padTop = 7;
  const padBottom = 4;
  const usableH = height - padTop - padBottom;
  const span = Math.max(1, maxM - minM);
  const steps = samples.length - 1;

  const coords = samples.map((ele, i) => {
    const x = Number(((i / steps) * width).toFixed(1));
    const norm = Math.min(1, Math.max(0, (ele - minM) / span));
    const y = Number((height - padBottom - norm * usableH).toFixed(1));
    return [x, y] as const;
  });

  const linePath = coords
    .map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x} ${y}`)
    .join(' ');
  const areaPath = `${linePath} L ${width} ${height} L 0 ${height} Z`;

  const clampedPeak = Math.max(0, Math.min(steps, peakIdx));
  const [summitX, summitY] = coords[clampedPeak]!;
  const gradId = `spark-${hashString(`${raceId}:${category.id}:${width}x${height}`).toString(36)}`;

  return {
    linePath,
    areaPath,
    summitX,
    summitY,
    summitMeters: Math.round(maxM),
    minMeters: Math.round(minM),
    gradId,
  };
}

/**
 * Builds a pre-filled GitHub issue URL for submitting an official organizer GPX file.
 */
export function buildGpxSubmissionUrl(race: Race, category: RaceCategory): string {
  const title = `GPX Submission: ${race.name} (${category.label})`;
  const body = [
    `Race: ${race.name}`,
    `Category: ${category.label}`,
    `Date: ${race.startDate}`,
    '',
    'Official organizer GPX URL (or attach official .gpx file):',
    '',
  ].join('\n');
  return `https://github.com/rizafu/TrailArc/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}
