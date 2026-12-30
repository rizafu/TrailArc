#!/usr/bin/env node
/**
 * Post-build static route & OG card generator for TrailArc (trailarc.run).
 *
 * 1. Emits dist/404.html for GitHub Pages SPA fallback on any dynamic URL.
 * 2. Emits HTTP-200 static HTML entrypoints for /calendar, /studio, /season.
 * 3. Renders crisp 1200x630 Cartographic PNG og:image cards per race in dist/og/<raceId>.png.
 * 4. Emits race- and category-specific static HTML shells at:
 *    - dist/race/<raceId>/index.html
 *    - dist/race/<raceId>/<categoryId>/index.html
 *    - dist/studio/<raceId>/<categoryId>/index.html
 *    with tailored <title>, og:title, og:description, og:image, and canonical URLs so
 *    WhatsApp / Telegram / X link previews look sharp without any backend server.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Resvg } from '@resvg/resvg-js';

const DIST_DIR = resolve('dist');
const INDEX_HTML_PATH = join(DIST_DIR, 'index.html');
const RACES_JSON_PATH = resolve('public/data/races.json');
const PROFILES_JSON_PATH = resolve('public/data/gpx-profiles.json');
const ORIGIN = 'https://trailarc.run';

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeXml(str) {
  return escapeHtml(str).replace(/'/g, '&apos;');
}

function truncate(str, max) {
  const s = String(str ?? '').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function formatDateShort(iso) {
  if (!iso || typeof iso !== 'string') return '';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function replaceMetaHtml(baseHtml, { title, description, url, image }) {
  let html = baseHtml;
  const t = escapeHtml(title);
  const d = escapeHtml(description);
  const u = escapeHtml(url);
  const img = escapeHtml(image);

  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${t}</title>`);
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${d}" />`,
  );
  html = html.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${t}" />`,
  );
  html = html.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${d}" />`,
  );
  html = html.replace(
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:url" content="${u}" />`,
  );
  html = html.replace(
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image" content="${img}" />`,
  );
  html = html.replace(
    /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:image" content="${img}" />`,
  );
  html = html.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${u}" />`,
  );
  return html;
}

function writeFileEnsureDir(filePath, content) {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content);
}

function buildElevationPath(samples, x0, y0, width, height) {
  if (!Array.isArray(samples) || samples.length < 2) return null;
  const min = Math.min(...samples);
  const max = Math.max(...samples);
  const span = Math.max(1, max - min);
  const coords = samples.map((val, idx) => {
    const x = x0 + (idx / (samples.length - 1)) * width;
    const y = y0 + height - ((val - min) / span) * height;
    return [Number(x.toFixed(1)), Number(y.toFixed(1))];
  });
  const line = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x} ${y}`).join(' ');
  const area = `${line} L ${(x0 + width).toFixed(1)} ${(y0 + height).toFixed(1)} L ${x0.toFixed(1)} ${(y0 + height).toFixed(1)} Z`;
  return { line, area };
}

function buildRaceOgSvg(race, gpxProfiles) {
  const cats = Array.isArray(race.categories) ? race.categories : [];
  const dists = cats.map((c) => c.distanceKm).filter((n) => typeof n === 'number' && Number.isFinite(n));
  const gains = cats
    .map((c) => c.elevationGainM)
    .filter((n) => typeof n === 'number' && Number.isFinite(n));
  const peaks = cats
    .map((c) => c.summitElevationM)
    .filter((n) => typeof n === 'number' && Number.isFinite(n));

  const minDist = dists.length > 0 ? Math.min(...dists) : null;
  const maxDist = dists.length > 0 ? Math.max(...dists) : null;
  const distLabel =
    minDist !== null && maxDist !== null
      ? Math.abs(maxDist - minDist) < 1
        ? `${Math.round(maxDist)} km`
        : `${Math.round(minDist)}–${Math.round(maxDist)} km`
      : '—';

  const maxGain = gains.length > 0 ? `+${Math.round(Math.max(...gains)).toLocaleString('en-US')} m` : '—';
  const maxPeak = peaks.length > 0 ? `${Math.round(Math.max(...peaks)).toLocaleString('en-US')} m` : '—';

  // Pick longest category with a GPX profile for the elevation silhouette
  const profileCat = [...cats]
    .sort((a, b) => (b.distanceKm ?? 0) - (a.distanceKm ?? 0))
    .find((c) => c.gpxUrl && gpxProfiles[c.gpxUrl]?.samples?.length > 2);
  const spark = profileCat
    ? buildElevationPath(gpxProfiles[profileCat.gpxUrl].samples, 70, 410, 1060, 125)
    : null;

  const dateText = formatDateShort(race.startDate);
  const locText = truncate(race.location || race.province || 'Trail Race', 54);
  const titleText = truncate(race.name, 36);
  const catPills = cats.slice(0, 6).map((c) => c.label);

  const gridLines = [];
  for (let x = 120; x < 1200; x += 120) {
    gridLines.push(`<line x1="${x}" y1="0" x2="${x}" y2="630" stroke="#1E293B" stroke-width="1" />`);
  }
  for (let y = 90; y < 630; y += 90) {
    gridLines.push(`<line x1="0" y1="${y}" x2="1200" y2="${y}" stroke="#1E293B" stroke-width="1" />`);
  }

  let pillX = 70;
  const pillSvg = catPills
    .map((label) => {
      const w = Math.max(66, label.length * 13 + 26);
      const out = `<g>
        <rect x="${pillX}" y="330" width="${w}" height="36" rx="2" fill="#1E293B" stroke="#334155" stroke-width="1.5" />
        <text x="${pillX + w / 2}" y="354" text-anchor="middle" font-family="DejaVu Sans Mono, monospace" font-size="17" font-weight="700" fill="#F8FAFC">${escapeXml(label)}</text>
      </g>`;
      pillX += w + 12;
      return out;
    })
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="eleFill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#22C55E" stop-opacity="0.30" />
      <stop offset="100%" stop-color="#22C55E" stop-opacity="0.02" />
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="#0F172A" />
  ${gridLines.join('\n  ')}
  <rect x="0" y="0" width="1200" height="8" fill="#15803D" />
  <rect x="0" y="0" width="320" height="8" fill="#F97316" />

  <!-- Top brand bar -->
  <rect x="70" y="48" width="212" height="36" rx="2" fill="#15803D" />
  <text x="86" y="72" font-family="DejaVu Sans, sans-serif" font-size="18" font-weight="700" letter-spacing="2" fill="#FFFFFF">TRAILARC.RUN</text>
  <text x="1130" y="72" text-anchor="end" font-family="DejaVu Sans Mono, monospace" font-size="18" font-weight="600" fill="#94A3B8">${escapeXml(dateText.toUpperCase())}</text>

  <!-- Race Title & Location -->
  <text x="70" y="152" font-family="DejaVu Sans, sans-serif" font-size="54" font-weight="700" fill="#F8FAFC">${escapeXml(titleText)}</text>
  <text x="70" y="196" font-family="DejaVu Sans, sans-serif" font-size="24" fill="#94A3B8">${escapeXml(locText)}</text>

  <!-- 3 Telemetry Boxes -->
  <rect x="70" y="226" width="335" height="82" rx="2" fill="#111C33" stroke="#334155" stroke-width="1.5" />
  <text x="90" y="254" font-family="DejaVu Sans, sans-serif" font-size="14" font-weight="700" letter-spacing="1.5" fill="#94A3B8">DISTANCES</text>
  <text x="90" y="292" font-family="DejaVu Sans Mono, monospace" font-size="30" font-weight="700" fill="#F8FAFC">${escapeXml(distLabel)}</text>

  <rect x="432" y="226" width="335" height="82" rx="2" fill="#111C33" stroke="#334155" stroke-width="1.5" />
  <text x="452" y="254" font-family="DejaVu Sans, sans-serif" font-size="14" font-weight="700" letter-spacing="1.5" fill="#94A3B8">MAX ELEVATION GAIN</text>
  <text x="452" y="292" font-family="DejaVu Sans Mono, monospace" font-size="30" font-weight="700" fill="#22C55E">${escapeXml(maxGain)}</text>

  <rect x="795" y="226" width="335" height="82" rx="2" fill="#111C33" stroke="#334155" stroke-width="1.5" />
  <text x="815" y="254" font-family="DejaVu Sans, sans-serif" font-size="14" font-weight="700" letter-spacing="1.5" fill="#94A3B8">SUMMIT PEAK</text>
  <text x="815" y="292" font-family="DejaVu Sans Mono, monospace" font-size="30" font-weight="700" fill="#F97316">${escapeXml(maxPeak)}</text>

  <!-- Category Pills -->
  ${pillSvg}

  <!-- Elevation Silhouette -->
  ${
    spark
      ? `<path d="${spark.area}" fill="url(#eleFill)" />
         <path d="${spark.line}" fill="none" stroke="#22C55E" stroke-width="3.5" stroke-linejoin="round" />`
      : `<line x1="70" y1="535" x2="1130" y2="535" stroke="#334155" stroke-width="2" stroke-dasharray="6 6" />`
  }

  <!-- Footer Strip -->
  <line x1="70" y1="560" x2="1130" y2="560" stroke="#334155" stroke-width="1" />
  <text x="70" y="594" font-family="DejaVu Sans, sans-serif" font-size="18" fill="#CBD5E1">GPX Pace Strategy · COT Margin Solver · Bassett (1999) Altitude Model</text>
  <text x="1130" y="594" text-anchor="end" font-family="DejaVu Sans Mono, monospace" font-size="18" font-weight="700" fill="#22C55E">100% FREE · STATIC</text>
</svg>`;
}

const baseHtml = readFileSync(INDEX_HTML_PATH, 'utf8');
const races = JSON.parse(readFileSync(RACES_JSON_PATH, 'utf8'));
const gpxProfiles = JSON.parse(readFileSync(PROFILES_JSON_PATH, 'utf8'));

// 1. GitHub Pages SPA fallback
writeFileSync(join(DIST_DIR, '404.html'), baseHtml, 'utf8');

// 2. Top-level HTTP-200 clean-path entrypoints
const topRoutes = [
  {
    dir: 'calendar',
    title: 'Trail Race Calendar · TrailArc',
    description:
      'Browse upcoming Indonesia & Asia trail and ultramarathon races with ITRA/UTMB qualifiers, COT tightness, and personal readiness scoring.',
    url: `${ORIGIN}/calendar`,
  },
  {
    dir: 'studio',
    title: 'GPX Pace Studio · TrailArc',
    description:
      'Interactive 2D/3D GPX visualizer, Minetti/GAP + Bassett (1999) altitude pace & COT solver, nutrition calculator, and lock-screen pace card exporter.',
    url: `${ORIGIN}/studio`,
  },
  {
    dir: 'compare',
    title: 'Compare Trail Races & GPX Routes · TrailArc',
    description:
      'Compare two trail or ultramarathon races or GPX routes side-by-side: overlaid elevation profiles, Effort-KM, climb density, peak altitude, and COT tightness.',
    url: `${ORIGIN}/compare`,
  },
  {
    dir: 'debrief',
    title: 'Post-Race Plan vs. Actual Debrief · TrailArc',
    description:
      'Audit your actual race watch recording (.fit, .tcx, .gpx) against your TrailArc pace plan: per-leg deltas, aid-station rest overages, VAM decay, and pacing takeaways.',
    url: `${ORIGIN}/debrief`,
  },
  {
    dir: 'race-day',
    title: 'Offline Race-Day Companion · TrailArc',
    description:
      'Launch your saved TrailArc pace plan in always-dark OLED Race-Day Mode with live elapsed clock, big-thumb CP check-ins, fueling cadence, offline topo map cache, and GPS radar.',
    url: `${ORIGIN}/race-day`,
  },
  {
    dir: 'season',
    title: 'Season Arc · TrailArc',
    description:
      'Plan your 12-month A/B/C trail race calendar with recovery spacing alerts, Effort-KM totals, and portable .trailarc.json backups.',
    url: `${ORIGIN}/season`,
  },
];

for (const r of topRoutes) {
  const html = replaceMetaHtml(baseHtml, {
    title: r.title,
    description: r.description,
    url: r.url,
    image: `${ORIGIN}/brand/trailarc-banner.jpg`,
  });
  writeFileEnsureDir(join(DIST_DIR, r.dir, 'index.html'), html);
}

// 3. Per-race OG PNG cards + static HTML entrypoints for /race/:id, /race/:id/:cat, /studio/:id/:cat
let ogCount = 0;
let routeHtmlCount = 0;

for (const race of races) {
  const svg = buildRaceOgSvg(race, gpxProfiles);
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: 1200 },
    font: { loadSystemFonts: true },
  });
  const pngBuffer = resvg.render().asPng();
  writeFileEnsureDir(join(DIST_DIR, 'og', `${race.id}.png`), pngBuffer);
  ogCount++;

  const ogImageUrl = `${ORIGIN}/og/${encodeURIComponent(race.id)}.png`;
  const dateStr = formatDateShort(race.startDate);
  const catList = (race.categories ?? []).map((c) => c.label).join(' · ');
  const raceDesc = `${dateStr} · ${race.location}. Categories: ${catList}. Check COT tightness, elevation profiles, and GPX pace splits on TrailArc.`;

  const raceHtml = replaceMetaHtml(baseHtml, {
    title: `${race.name} — TrailArc`,
    description: raceDesc,
    url: `${ORIGIN}/race/${encodeURIComponent(race.id)}`,
    image: ogImageUrl,
  });
  writeFileEnsureDir(join(DIST_DIR, 'race', race.id, 'index.html'), raceHtml);
  routeHtmlCount++;

  for (const cat of race.categories ?? []) {
    const distPart = cat.distanceKm ? `${cat.distanceKm} km` : '';
    const gainPart = cat.elevationGainM ? `+${Math.round(cat.elevationGainM).toLocaleString('en-US')} m` : '';
    const spec = [distPart, gainPart].filter(Boolean).join(' · ');
    const catDesc = `${dateStr} · ${race.location}${spec ? ` (${spec})` : ''}. Plan aid-station splits, COT margins, and lock-screen pace cards on TrailArc.`;

    const raceCatHtml = replaceMetaHtml(baseHtml, {
      title: `${race.name} (${cat.label}) — TrailArc`,
      description: catDesc,
      url: `${ORIGIN}/race/${encodeURIComponent(race.id)}/${encodeURIComponent(cat.id)}`,
      image: ogImageUrl,
    });
    writeFileEnsureDir(join(DIST_DIR, 'race', race.id, cat.id, 'index.html'), raceCatHtml);
    routeHtmlCount++;

    const studioCatHtml = replaceMetaHtml(baseHtml, {
      title: `${race.name} (${cat.label}) — Pace Studio · TrailArc`,
      description: catDesc,
      url: `${ORIGIN}/studio/${encodeURIComponent(race.id)}/${encodeURIComponent(cat.id)}`,
      image: ogImageUrl,
    });
    writeFileEnsureDir(join(DIST_DIR, 'studio', race.id, cat.id, 'index.html'), studioCatHtml);
    routeHtmlCount++;
  }
}

// 4. Generate dist/sitemap.xml for search engine indexing
const todayIso = new Date().toISOString().slice(0, 10);
const sitemapUrls = [
  { loc: `${ORIGIN}/`, priority: '1.0' },
  ...topRoutes.map((r) => ({ loc: r.url, priority: '0.8' })),
];
for (const race of races) {
  sitemapUrls.push({
    loc: `${ORIGIN}/race/${encodeURIComponent(race.id)}`,
    priority: '0.7',
  });
  for (const cat of race.categories ?? []) {
    sitemapUrls.push({
      loc: `${ORIGIN}/race/${encodeURIComponent(race.id)}/${encodeURIComponent(cat.id)}`,
      priority: '0.6',
    });
    sitemapUrls.push({
      loc: `${ORIGIN}/studio/${encodeURIComponent(race.id)}/${encodeURIComponent(cat.id)}`,
      priority: '0.6',
    });
  }
}

const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapUrls
  .map(
    (entry) => `  <url>
    <loc>${escapeXml(entry.loc)}</loc>
    <lastmod>${todayIso}</lastmod>
    <priority>${entry.priority}</priority>
  </url>`,
  )
  .join('\n')}
</urlset>
`;
writeFileSync(join(DIST_DIR, 'sitemap.xml'), sitemapXml, 'utf8');

console.log(
  `[postbuild-static-routes] Generated dist/404.html, ${topRoutes.length} top routes, ${ogCount} OG PNG cards, ${routeHtmlCount} race/studio HTML entrypoints, and sitemap.xml (${sitemapUrls.length} URLs).`,
);
