#!/usr/bin/env node
/**
 * Slims official GPX files under public/gpx/ to dramatically cut GitHub Pages bandwidth
 * and mobile download times without losing trail geometry, elevation accuracy, or waypoints.
 *
 * - Preserves all <wpt> elements (name, cmt, desc, sym, type, ele) verbatim.
 * - Strips verbose <time> / <extensions> tags from <trkpt>.
 * - Rounds lat/lon to 5 decimal places (~1.1 m) and ele to 1 decimal place (0.1 m).
 * - Thins dense trackpoints (< 15 m spacing) while preserving segment endpoints and
 *   any point with >= 4 m vertical change.
 *
 * Usage:
 *   node scripts/slim-gpx.mjs           # slim all public/gpx/*.gpx in-place
 *   node scripts/slim-gpx.mjs --dry-run # preview size savings without writing
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DOMParser } from '@xmldom/xmldom';

const GPX_DIR = resolve('public/gpx');
const DRY_RUN = process.argv.includes('--dry-run');
const MIN_SPACING_M = 15;
const MIN_ELE_DELTA_M = 4;

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function haversineM(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function childText(parent, tagName) {
  const nodes = parent.getElementsByTagName(tagName);
  if (!nodes || nodes.length === 0) return null;
  const txt = nodes[0]?.textContent?.trim();
  return txt ? txt : null;
}

function formatNum(n, decimals) {
  return Number(n.toFixed(decimals)).toString();
}

function slimGpxXml(rawXml) {
  const cleaned = rawXml.replace(/^\uFEFF/, '');
  const doc = new DOMParser({
    onError: (level, msg) => {
      if (level === 'fatalError') throw new Error(String(msg));
    },
  }).parseFromString(cleaned, 'text/xml');

  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="TrailArc" xmlns="http://www.topografix.com/GPX/1/1">',
  ];

  // Preserve metadata name if present
  const metaNodes = doc.getElementsByTagName('metadata');
  if (metaNodes.length > 0) {
    const metaName = childText(metaNodes[0], 'name');
    if (metaName) {
      lines.push(`<metadata><name>${escapeXml(metaName)}</name></metadata>`);
    }
  }

  // Preserve ALL <wpt> elements verbatim (rounded coords)
  const wpts = doc.getElementsByTagName('wpt');
  for (let i = 0; i < wpts.length; i++) {
    const wp = wpts[i];
    const lat = Number(wp.getAttribute('lat'));
    const lon = Number(wp.getAttribute('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const parts = [`<wpt lat="${formatNum(lat, 5)}" lon="${formatNum(lon, 5)}">`];
    const eleStr = childText(wp, 'ele');
    if (eleStr !== null && Number.isFinite(Number(eleStr))) {
      parts.push(`<ele>${formatNum(Number(eleStr), 1)}</ele>`);
    }
    for (const tag of ['name', 'cmt', 'desc', 'sym', 'type']) {
      const val = childText(wp, tag);
      if (val) parts.push(`<${tag}>${escapeXml(val)}</${tag}>`);
    }
    parts.push('</wpt>');
    lines.push(parts.join(''));
  }

  // Process <trk> / <trkseg> / <trkpt>
  const trks = doc.getElementsByTagName('trk');
  for (let t = 0; t < trks.length; t++) {
    const trk = trks[t];
    const trkName = childText(trk, 'name');
    lines.push('<trk>');
    if (trkName) lines.push(`<name>${escapeXml(trkName)}</name>`);

    const segs = trk.getElementsByTagName('trkseg');
    for (let s = 0; s < segs.length; s++) {
      const pts = segs[s].getElementsByTagName('trkpt');
      if (pts.length === 0) continue;

      const kept = [];
      let lastLat = null;
      let lastLon = null;
      let lastEle = null;

      for (let i = 0; i < pts.length; i++) {
        const pt = pts[i];
        const lat = Number(pt.getAttribute('lat'));
        const lon = Number(pt.getAttribute('lon'));
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        const eleStr = childText(pt, 'ele');
        const ele = eleStr !== null && Number.isFinite(Number(eleStr)) ? Number(eleStr) : null;

        const isEndpoint = i === 0 || i === pts.length - 1;
        if (!isEndpoint && lastLat !== null && lastLon !== null) {
          const distM = haversineM(lastLat, lastLon, lat, lon);
          const eleDelta =
            ele !== null && lastEle !== null ? Math.abs(ele - lastEle) : 0;
          if (distM < MIN_SPACING_M && eleDelta < MIN_ELE_DELTA_M) {
            continue;
          }
        }

        kept.push({ lat, lon, ele });
        lastLat = lat;
        lastLon = lon;
        lastEle = ele;
      }

      if (kept.length > 0) {
        lines.push('<trkseg>');
        for (const p of kept) {
          if (p.ele !== null) {
            lines.push(
              `<trkpt lat="${formatNum(p.lat, 5)}" lon="${formatNum(p.lon, 5)}"><ele>${formatNum(p.ele, 1)}</ele></trkpt>`,
            );
          } else {
            lines.push(`<trkpt lat="${formatNum(p.lat, 5)}" lon="${formatNum(p.lon, 5)}"/>`);
          }
        }
        lines.push('</trkseg>');
      }
    }
    lines.push('</trk>');
  }

  // Also preserve <rte> if a file only contains routes
  if (trks.length === 0) {
    const rtes = doc.getElementsByTagName('rte');
    for (let r = 0; r < rtes.length; r++) {
      const rte = rtes[r];
      const rteName = childText(rte, 'name');
      lines.push('<rte>');
      if (rteName) lines.push(`<name>${escapeXml(rteName)}</name>`);
      const rpts = rte.getElementsByTagName('rtept');
      for (let i = 0; i < rpts.length; i++) {
        const pt = rpts[i];
        const lat = Number(pt.getAttribute('lat'));
        const lon = Number(pt.getAttribute('lon'));
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        const eleStr = childText(pt, 'ele');
        const ele = eleStr !== null && Number.isFinite(Number(eleStr)) ? Number(eleStr) : null;
        if (ele !== null) {
          lines.push(
            `<rtept lat="${formatNum(lat, 5)}" lon="${formatNum(lon, 5)}"><ele>${formatNum(ele, 1)}</ele></rtept>`,
          );
        } else {
          lines.push(`<rtept lat="${formatNum(lat, 5)}" lon="${formatNum(lon, 5)}"/>`);
        }
      }
      lines.push('</rte>');
    }
  }

  lines.push('</gpx>\n');
  return lines.join('\n');
}

const files = readdirSync(GPX_DIR).filter((f) => f.endsWith('.gpx')).sort();
let totalBefore = 0;
let totalAfter = 0;
let modifiedCount = 0;

for (const file of files) {
  const fullPath = join(GPX_DIR, file);
  const beforeBytes = statSync(fullPath).size;
  const raw = readFileSync(fullPath, 'utf8');
  const slimmed = slimGpxXml(raw);
  const afterBytes = Buffer.byteLength(slimmed, 'utf8');

  totalBefore += beforeBytes;
  // Only overwrite if slimmed is actually smaller (never bloat an already-compact file)
  if (afterBytes < beforeBytes) {
    totalAfter += afterBytes;
    modifiedCount++;
    if (!DRY_RUN) {
      writeFileSync(fullPath, slimmed, 'utf8');
    }
  } else {
    totalAfter += beforeBytes;
  }
}

const savedPct = totalBefore > 0 ? (((totalBefore - totalAfter) / totalBefore) * 100).toFixed(1) : '0.0';
console.log(
  `${DRY_RUN ? '[DRY RUN] ' : ''}Slimmed ${modifiedCount}/${files.length} GPX files: ` +
    `${(totalBefore / 1024 / 1024).toFixed(2)} MB -> ${(totalAfter / 1024 / 1024).toFixed(2)} MB (-${savedPct}%)`,
);
