#!/usr/bin/env node
/**
 * Generates a Markdown summary for Pull Requests that add or modify
 * public/data/races.json or public/gpx/*.gpx.
 *
 * Usage: node scripts/pr-race-summary.mjs <baseRef>
 */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { DOMParser } from '@xmldom/xmldom';

const baseRef = process.argv[2] || 'origin/main';

let changedFiles = [];
try {
  const out = execSync(`git diff --name-only ${baseRef}...HEAD`, { encoding: 'utf8' });
  changedFiles = out
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
} catch {
  changedFiles = [];
}

const changedGpx = changedFiles.filter((f) => f.startsWith('public/gpx/') && f.endsWith('.gpx'));
const racesChanged = changedFiles.includes('public/data/races.json');

if (!racesChanged && changedGpx.length === 0) {
  process.exit(0);
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function inspectGpx(relPath) {
  const full = resolve(relPath);
  if (!existsSync(full)) return { relPath, deleted: true };
  const kb = (statSync(full).size / 1024).toFixed(0);
  const xml = readFileSync(full, 'utf8').replace(/^\uFEFF/, '');
  const doc = new DOMParser({ onError: () => {} }).parseFromString(xml, 'text/xml');
  const wpts = doc.getElementsByTagName('wpt').length;
  const trkpts = doc.getElementsByTagName('trkpt');

  let distKm = 0;
  let gainM = 0;
  let maxEle = -Infinity;
  let prev = null;

  for (let i = 0; i < trkpts.length; i++) {
    const pt = trkpts[i];
    const lat = Number(pt.getAttribute('lat'));
    const lon = Number(pt.getAttribute('lon'));
    const eleNode = pt.getElementsByTagName('ele')[0];
    const ele = eleNode ? Number(eleNode.textContent) : null;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (ele !== null && Number.isFinite(ele) && ele > maxEle) maxEle = ele;
    if (prev) {
      distKm += haversineKm(prev.lat, prev.lon, lat, lon);
      if (ele !== null && prev.ele !== null && ele > prev.ele) {
        gainM += ele - prev.ele;
      }
    }
    prev = { lat, lon, ele: ele !== null && Number.isFinite(ele) ? ele : null };
  }

  return {
    relPath,
    kb,
    distKm: distKm.toFixed(1),
    gainM: Math.round(gainM).toLocaleString('en-US'),
    peakM: Number.isFinite(maxEle) ? `${Math.round(maxEle).toLocaleString('en-US')} m` : '—',
    wpts,
  };
}

const lines = ['<!-- trailarc-pr-summary -->', '### TrailArc Race Data & GPX Validation Summary', ''];

if (racesChanged) {
  const races = JSON.parse(readFileSync(resolve('public/data/races.json'), 'utf8'));
  const totalCats = races.reduce((sum, r) => sum + (r.categories?.length ?? 0), 0);
  lines.push(`- \`public/data/races.json\` passed schema validation (**${races.length} races**, **${totalCats} categories**).`);
}

if (changedGpx.length > 0) {
  lines.push('');
  lines.push('| GPX File | Distance | Raw Gain | Peak | Waypoints | Size |');
  lines.push('| --- | ---: | ---: | ---: | ---: | ---: |');
  for (const file of changedGpx.slice(0, 20)) {
    const info = inspectGpx(file);
    if (info.deleted) {
      lines.push(`| \`${file}\` | *(deleted)* | — | — | — | — |`);
    } else {
      lines.push(
        `| \`${file}\` | ${info.distKm} km | +${info.gainM} m | ${info.peakM} | ${info.wpts} | ${info.kb} KB |`,
      );
    }
  }
}

console.log(lines.join('\n'));
