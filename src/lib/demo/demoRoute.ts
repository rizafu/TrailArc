/**
 * Author-owned synthetic demo GPX route generators for TrailArc (PLAN.md Module 2):
 * - Curated Steep Skyrace: Volcano Skyrace 22K (+2,100 m D+)
 * - Curated Mountain 50K+ Ultra: Highland Caldera Ultra 54K (+3,450 m D+)
 * - Classic Mountain 36K: Volcanic Ridge 36K (+2,650 m D+)
 *
 * All tracks are 100% author-owned synthetic coordinates with embedded <wpt> checkpoints.
 */

export interface DemoRouteMeta {
  id: 'skyrace-22k' | 'mountain-36k' | 'ultra-54k';
  label: string;
  subtitle: string;
  badge: string;
  defaultFlagOff: string;
  defaultTargetSec: number;
  buildGpx: () => string;
}

interface SyntheticWaypointDef {
  km: number;
  name: string;
  sym: string;
  desc: string;
}

function generateSyntheticGpx(config: {
  name: string;
  description: string;
  totalKm: number;
  stepKm: number;
  startLat: number;
  startLon: number;
  pathOffsetMeters: (km: number, totalKm: number) => { north: number; east: number };
  elevationMeters: (km: number, totalKm: number) => number;
  waypoints: SyntheticWaypointDef[];
}): string {
  const count = Math.round(config.totalKm / config.stepKm);
  const metersPerDegLat = 111_132;
  const metersPerDegLon = 111_320 * Math.cos((config.startLat * Math.PI) / 180);

  const trkpts: string[] = [];
  const coordsByKm = new Map<number, { lat: number; lon: number; ele: number }>();

  for (let i = 0; i <= count; i++) {
    const km = i * config.stepKm;
    const { north, east } = config.pathOffsetMeters(km, config.totalKm);
    const lat = config.startLat + north / metersPerDegLat;
    const lon = config.startLon + east / metersPerDegLon;
    const ele = config.elevationMeters(km, config.totalKm);

    const roundedKm = Math.round(km * 100) / 100;
    coordsByKm.set(roundedKm, { lat, lon, ele });
    trkpts.push(
      `      <trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"><ele>${ele.toFixed(1)}</ele></trkpt>`,
    );
  }

  const wptXml = config.waypoints
    .map((w) => {
      const nearestKey = Math.round(w.km / config.stepKm) * config.stepKm;
      const pt = coordsByKm.get(Math.round(nearestKey * 100) / 100) ?? [...coordsByKm.values()][0]!;
      return [
        `  <wpt lat="${pt.lat.toFixed(6)}" lon="${pt.lon.toFixed(6)}">`,
        `    <ele>${pt.ele.toFixed(1)}</ele>`,
        `    <name>${w.name}</name>`,
        `    <sym>${w.sym}</sym>`,
        `    <desc>${w.desc}</desc>`,
        `  </wpt>`,
      ].join('\n');
    })
    .join('\n');

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<gpx version="1.1" creator="TrailArc Synthetic Demo" xmlns="http://www.topografix.com/GPX/1/1">`,
    `  <metadata>`,
    `    <name>${config.name}</name>`,
    `    <desc>${config.description}</desc>`,
    `  </metadata>`,
    wptXml,
    `  <trk>`,
    `    <name>${config.name}</name>`,
    `    <desc>${config.description}</desc>`,
    `    <trkseg>`,
    ...trkpts,
    `    </trkseg>`,
    `  </trk>`,
    `</gpx>`,
  ].join('\n');
}

/**
 * Curated Demo 1 — Steep Skyrace (22K, ~2,150 m D+)
 * Technical double-ridge volcanic skyrace in Central Java highland terrain.
 */
export function buildDemoSkyrace22kGpx(): string {
  return generateSyntheticGpx({
    name: 'TrailArc Demo — Volcano Skyrace 22K',
    description:
      'Author-owned synthetic steep alpine skyrace (22 km, +2,150 m D+) with technical ridge climbs and tight COTs.',
    totalKm: 22.0,
    stepKm: 0.2,
    startLat: -7.452,
    startLon: 110.438,
    pathOffsetMeters: (km, totalKm) => {
      const angle = (km / totalKm) * Math.PI * 2;
      const rNorth = 3250;
      const rEast = 3450;
      return {
        north: rNorth * (1 - Math.cos(angle)) + Math.sin(angle * 3) * 280,
        east: rEast * Math.sin(angle) + Math.cos(angle * 2) * 220,
      };
    },
    elevationMeters: (km) => {
      if (km <= 7.0) {
        const t = km / 7.0;
        return 1420 + 1350 * Math.pow(t, 1.08) + 95 * Math.sin(t * Math.PI * 3);
      }
      if (km <= 11.4) {
        const t = (km - 7.0) / 4.4;
        return 2770 - 520 * Math.sin(t * Math.PI) + 180 * Math.sin(t * Math.PI * 3);
      }
      if (km <= 15.0) {
        const t = (km - 11.4) / 3.6;
        return 2770 + 290 * Math.sin(t * Math.PI) - 420 * t;
      }
      const t = (km - 15.0) / 7.0;
      return 2350 - 930 * t + 75 * Math.sin(t * Math.PI * 2);
    },
    waypoints: [
      {
        km: 7.0,
        name: 'WS 1 Lava Ridge (KM 7.0)',
        sym: 'Water',
        desc: 'Exposed volcanic ridge refill. COT 2:15',
      },
      {
        km: 14.0,
        name: 'AS 2 Summit Saddle (KM 14.0)',
        sym: 'Aid Station',
        desc: 'Electrolytes, gels, windbreaker check. COT 4:30',
      },
      {
        km: 22.0,
        name: 'Finish Basecamp (KM 22.0)',
        sym: 'Flag',
        desc: 'Overall skyrace cutoff. COT 6:30',
      },
    ],
  });
}

/**
 * Classic Demo 2 — Volcanic Ridge 36K (~36.0 km, ~2,650 m D+)
 * Preserved with identical signature & route profile for Milestone 1 tests.
 */
export function buildDemoMountain36kGpx(): string {
  const totalKm = 36.0;
  const stepKm = 0.25;
  const count = Math.round(totalKm / stepKm);

  const startLat = -8.3686;
  const startLon = 116.5269;
  const metersPerDegLat = 111_132;
  const metersPerDegLon = 111_320 * Math.cos((startLat * Math.PI) / 180);

  const trkpts: string[] = [];
  const coordsByKm = new Map<number, { lat: number; lon: number; ele: number }>();

  for (let i = 0; i <= count; i++) {
    const km = i * stepKm;
    const progress = km <= 18 ? km / 18 : (36 - km) / 18;
    const northMeters = progress * 17_800;
    const eastMeters = Math.sin(progress * Math.PI) * (km <= 18 ? 650 : -450);

    const lat = startLat + northMeters / metersPerDegLat;
    const lon = startLon + eastMeters / metersPerDegLon;

    let ele: number;
    if (km <= 11.5) {
      const t = km / 11.5;
      ele = 1150 + 900 * t + 160 * Math.sin(t * Math.PI * 4);
    } else if (km <= 18.0) {
      const t = (km - 11.5) / 6.5;
      ele = 2050 + 1000 * Math.pow(t, 1.1) + 40 * Math.sin(t * Math.PI * 2);
    } else if (km <= 24.5) {
      const t = (km - 18.0) / 6.5;
      ele = 3050 - 1000 * t + 260 * Math.sin(t * Math.PI * 3);
    } else {
      const t = (km - 24.5) / 11.5;
      ele = 2050 - 900 * t + 160 * Math.sin(t * Math.PI * 4);
    }

    const roundedKm = Math.round(km * 100) / 100;
    coordsByKm.set(roundedKm, { lat, lon, ele });
    trkpts.push(
      `      <trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"><ele>${ele.toFixed(1)}</ele></trkpt>`,
    );
  }

  const wptDefs = [
    {
      km: 11.5,
      name: 'WS 1 Highland Post (KM 11.5)',
      sym: 'Water',
      desc: 'Water & electrolytes refill. COT 4:30',
    },
    {
      km: 18.0,
      name: 'AS 2 Crater Rim (KM 18.0)',
      sym: 'Aid Station',
      desc: 'Hot soup, fruit, drop bag access. COT 8:00',
    },
    {
      km: 24.5,
      name: 'WS 3 Saddle Return (KM 24.5)',
      sym: 'Water',
      desc: 'Final water refill before valley descent. COT 11:30',
    },
    {
      km: 36.0,
      name: 'Finish Valley Arch (KM 36.0)',
      sym: 'Flag',
      desc: 'Overall race finish. COT 15:00',
    },
  ];

  const wptXml = wptDefs
    .map((w) => {
      const pt = coordsByKm.get(w.km)!;
      return [
        `  <wpt lat="${pt.lat.toFixed(6)}" lon="${pt.lon.toFixed(6)}">`,
        `    <ele>${pt.ele.toFixed(1)}</ele>`,
        `    <name>${w.name}</name>`,
        `    <sym>${w.sym}</sym>`,
        `    <desc>${w.desc}</desc>`,
        `  </wpt>`,
      ].join('\n');
    })
    .join('\n');

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<gpx version="1.1" creator="TrailArc Synthetic Demo" xmlns="http://www.topografix.com/GPX/1/1">`,
    `  <metadata>`,
    `    <name>TrailArc Demo — Volcanic Ridge 36K</name>`,
    `    <desc>Author-owned synthetic mountain 36K trail track for offline pacing engine verification.</desc>`,
    `  </metadata>`,
    wptXml,
    `  <trk>`,
    `    <name>TrailArc Demo — Volcanic Ridge 36K</name>`,
    `    <desc>Synthetic 36K alpine ridge out-and-back with 4 embedded checkpoints.</desc>`,
    `    <trkseg>`,
    ...trkpts,
    `    </trkseg>`,
    `  </trk>`,
    `</gpx>`,
  ].join('\n');
}

/**
 * Curated Demo 3 — Mountain 50K+ Ultra (54K, ~3,450 m D+)
 * Pre-dawn 04:00 flag-off caldera loop with Drop Bag, Crew Access, and dusk/night-section pacing.
 */
export function buildDemoUltra54kGpx(): string {
  return generateSyntheticGpx({
    name: 'TrailArc Demo — Highland Caldera Ultra 54K',
    description:
      'Author-owned synthetic 54K mountain ultramarathon (+3,450 m D+) with pre-dawn start, drop bag, and crew access.',
    totalKm: 54.0,
    stepKm: 0.25,
    startLat: -7.942,
    startLon: 112.953,
    pathOffsetMeters: (km, totalKm) => {
      const angle = (km / totalKm) * Math.PI * 2;
      const rNorth = 7800;
      const rEast = 8200;
      return {
        north: rNorth * (1 - Math.cos(angle)) + Math.sin(angle * 4) * 620,
        east: rEast * Math.sin(angle) + Math.cos(angle * 3) * 540,
      };
    },
    elevationMeters: (km) => {
      if (km <= 12.0) {
        const t = km / 12.0;
        return 1350 + 1050 * t + 140 * Math.sin(t * Math.PI * 4);
      }
      if (km <= 22.0) {
        const t = (km - 12.0) / 10.0;
        return 2400 - 350 * t + 280 * Math.sin(t * Math.PI * 3);
      }
      if (km <= 33.0) {
        const t = (km - 22.0) / 11.0;
        return 2050 + 820 * t + 190 * Math.sin(t * Math.PI * 4);
      }
      if (km <= 43.0) {
        const t = (km - 33.0) / 10.0;
        return 2870 - 920 * t + 210 * Math.sin(t * Math.PI * 3);
      }
      const t = (km - 43.0) / 11.0;
      return 1950 - 600 * t + 120 * Math.sin(t * Math.PI * 2);
    },
    waypoints: [
      {
        km: 12.0,
        name: 'WS 1 Pine Ridge (KM 12.0)',
        sym: 'Water',
        desc: 'Dawn water & isotonic refill. COT 3:30',
      },
      {
        km: 22.0,
        name: 'AS 2 Caldera Floor (KM 22.0)',
        sym: 'Aid Station',
        desc: 'Drop bag access, warm rice & broth, dry socks. COT 7:00',
      },
      {
        km: 33.0,
        name: 'AS 3 North Rim Summit (KM 33.0)',
        sym: 'Aid Station',
        desc: 'High-altitude aid & mandatory jacket check. COT 10:30',
      },
      {
        km: 43.0,
        name: 'CP 4 Highland Village Crew (KM 43.0)',
        sym: 'Crew',
        desc: 'Crew access, headlamp pickup for late finishers. COT 13:30',
      },
      {
        km: 54.0,
        name: 'Finish Caldera Gate (KM 54.0)',
        sym: 'Flag',
        desc: 'Overall 54K ultra cutoff. COT 16:30',
      },
    ],
  });
}

export const DEMO_ROUTES: DemoRouteMeta[] = [
  {
    id: 'skyrace-22k',
    label: 'Skyrace 22K',
    subtitle: 'Steep technical volcanic ridge (+2,150 m)',
    badge: '22K · SKYRACE',
    defaultFlagOff: '06:00',
    defaultTargetSec: 5 * 3600 + 15 * 60, // 05:15:00
    buildGpx: buildDemoSkyrace22kGpx,
  },
  {
    id: 'mountain-36k',
    label: 'Volcanic Ridge 36K',
    subtitle: 'Alpine out-and-back (+2,650 m)',
    badge: '36K · TRAIL',
    defaultFlagOff: '06:00',
    defaultTargetSec: 9 * 3600, // 09:00:00
    buildGpx: buildDemoMountain36kGpx,
  },
  {
    id: 'ultra-54k',
    label: 'Caldera Ultra 54K',
    subtitle: 'Pre-dawn mountain ultra (+3,450 m)',
    badge: '54K · ULTRA',
    defaultFlagOff: '04:00',
    defaultTargetSec: 13 * 3600 + 30 * 60, // 13:30:00
    buildGpx: buildDemoUltra54kGpx,
  },
];
