/**
 * Author-owned synthetic demo mountain 36K route generator for TrailArc Milestone 1.
 * Produces a realistic volcanic ridge out-and-back GPX (~36.0 km, ~2,800 m D+)
 * with embedded <wpt> aid/water/drop-bag stations and COT annotations.
 */
export function buildDemoMountain36kGpx(): string {
  const totalKm = 36.0;
  const stepKm = 0.25; // 250 m raw trackpoint spacing (145 points)
  const count = Math.round(totalKm / stepKm);

  // Synthetic start near a volcanic highland valley (author-owned synthetic path)
  const startLat = -8.3686;
  const startLon = 116.5269;
  const metersPerDegLat = 111_132;
  const metersPerDegLon = 111_320 * Math.cos((startLat * Math.PI) / 180);

  const trkpts: string[] = [];
  const coordsByKm = new Map<number, { lat: number; lon: number; ele: number }>();

  for (let i = 0; i <= count; i++) {
    const km = i * stepKm;
    // Out-and-back ridge with a subtle lateral arc so outbound/return have clean geometry
    const progress = km <= 18 ? km / 18 : (36 - km) / 18;
    const northMeters = progress * 17_800;
    const eastMeters =
      Math.sin(progress * Math.PI) * (km <= 18 ? 650 : -450);

    const lat = startLat + northMeters / metersPerDegLat;
    const lon = startLon + eastMeters / metersPerDegLon;

    // Realistic volcanic ridge profile (~36.0 km, ~2,700 m D+):
    // 0 -> 11.5 km: valley climb over two savanna hills (1150m -> 2050m with 250m rollers)
    // 11.5 -> 18.0 km: steep crater rim climb (2050m -> 3050m)
    // 18.0 -> 24.5 km: crater descent + 350m secondary ridge re-climb (3050m -> 2050m)
    // 24.5 -> 36.0 km: rolling savanna ridge return to valley (2050m -> 1150m with 220m rollers)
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
