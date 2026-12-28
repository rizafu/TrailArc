#!/usr/bin/env node
/**
 * CI Asset & Bundle Budget Gate for TrailArc (trailarc.run).
 * Fails the build if any single file in dist/ exceeds MAX_FILE_BYTES (5 MB)
 * or if total dist/ size exceeds MAX_TOTAL_BYTES (45 MB).
 */
import { readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const DIST_DIR = resolve('dist');
const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB single-file guardrail
const MAX_TOTAL_BYTES = 45 * 1024 * 1024; // 45 MB total site budget

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
    } else if (entry.isFile()) {
      out.push({ path: relative(DIST_DIR, full), bytes: statSync(full).size });
    }
  }
  return out;
}

const files = walk(DIST_DIR).sort((a, b) => b.bytes - a.bytes);
const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0);
const oversized = files.filter((f) => f.bytes > MAX_FILE_BYTES);

console.log(`Bundle budget check: ${files.length} files, total ${(totalBytes / 1024 / 1024).toFixed(2)} MB`);
console.log('Top 5 largest files:');
for (const f of files.slice(0, 5)) {
  console.log(`  - ${f.path}: ${(f.bytes / 1024 / 1024).toFixed(2)} MB`);
}

let failed = false;
if (oversized.length > 0) {
  console.error(`ERROR: ${oversized.length} file(s) exceed single-file limit (5 MB):`);
  for (const f of oversized) {
    console.error(`  - ${f.path}: ${(f.bytes / 1024 / 1024).toFixed(2)} MB`);
  }
  failed = true;
}

if (totalBytes > MAX_TOTAL_BYTES) {
  console.error(
    `ERROR: Total dist/ size ${(totalBytes / 1024 / 1024).toFixed(2)} MB exceeds budget ${(MAX_TOTAL_BYTES / 1024 / 1024).toFixed(0)} MB`,
  );
  failed = true;
}

if (failed) {
  process.exit(1);
}
console.log('PASS: All files and total dist/ size are within budget.');
