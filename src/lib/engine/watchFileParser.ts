import { DOMParser as XmlDomParser, type Element as XmlElement } from '@xmldom/xmldom';
import type {
  ExtractedGpxWaypoint,
  ParsedGpx,
  PreprocessedCourse,
  RawTrackPoint,
  WatchSourceFormat,
} from '../types/domain.ts';
import {
  classifyWaypointType,
  defaultRestSecondsForType,
  extractCotMinutesFromText,
  GpxParseError,
  parseGpxXml,
  snapWaypointToTrack,
} from './gpxParser.ts';
import { computeRecordedActivityStats } from './activityStats.ts';
import {
  computeCumulativeDistances,
  preprocessParsedGpx,
} from './trackPreprocessor.ts';

export const WATCH_FILE_ACCEPT =
  '.gpx,.tcx,.fit,.gz,.zip,application/gpx+xml,application/vnd.garmin.tcx+xml,application/gzip,application/zip';

const FIT_EPOCH_UNIX_SEC = 631_065_600; // 1989-12-31T00:00:00Z
const SEMICIRCLE_TO_DEG = 180 / 2_147_483_648;
const FIT_INVALID_SINT32 = 0x7fffffff;
const FIT_INVALID_UINT16 = 0xffff;
const FIT_INVALID_UINT32 = 0xffffffff;

export function stripWatchFileExtension(fileName: string): string {
  return (
    fileName
      .replace(/\.(gz|zip)$/i, '')
      .replace(/\.(gpx|tcx|fit)$/i, '')
      .trim() || 'Uploaded Course'
  );
}

/* ── Decompression Helpers (Native Web Streams: Node 22 + Modern Browsers) ── */

async function decompressStreamBytes(
  compressed: Uint8Array,
  format: 'gzip' | 'deflate-raw',
): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new GpxParseError(
      `Browser does not support native ${format} decompression.`,
    );
  }
  const stream = new Blob([compressed as unknown as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream(format));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

function isGzipBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

function isZipBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

function isFitBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 14) return false;
  const headerSize = bytes[0] ?? 0;
  if (headerSize !== 12 && headerSize !== 14) return false;
  return (
    bytes[8] === 0x2e && // '.'
    bytes[9] === 0x46 && // 'F'
    bytes[10] === 0x49 && // 'I'
    bytes[11] === 0x54 // 'T'
  );
}

/**
 * Minimal zero-dependency PKZIP extractor using Central Directory records (supports Stored=0 & Deflate=8).
 * Returns the first `.fit`, `.tcx`, `.gpx`, or `.gz` entry found inside the archive.
 */
async function extractFirstWatchEntryFromZip(
  bytes: Uint8Array,
): Promise<{ name: string; bytes: Uint8Array }> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Locate End of Central Directory (EOCD) signature 0x06054b50 from the end of file
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65_557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new GpxParseError('Invalid .zip archive: missing central directory.');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8');

  interface ZipCandidate {
    name: string;
    method: number;
    compressedSize: number;
    localHeaderOffset: number;
    priority: number;
  }

  const candidates: ZipCandidate[] = [];
  let cursor = cdOffset;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > bytes.length || view.getUint32(cursor, true) !== 0x02014b50) {
      break;
    }
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    cursor += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/') || name.startsWith('__MACOSX/')) continue;
    const lower = name.toLowerCase();
    let priority = 0;
    if (lower.endsWith('.gpx')) priority = 3;
    else if (lower.endsWith('.fit')) priority = 2;
    else if (lower.endsWith('.tcx')) priority = 2;
    else if (lower.endsWith('.gpx.gz') || lower.endsWith('.fit.gz') || lower.endsWith('.tcx.gz')) {
      priority = 1;
    }
    if (priority > 0) {
      candidates.push({ name, method, compressedSize, localHeaderOffset, priority });
    }
  }

  candidates.sort((a, b) => b.priority - a.priority);
  const chosen = candidates[0];
  if (!chosen) {
    throw new GpxParseError('No .gpx, .tcx, or .fit file found inside the .zip archive.');
  }

  const lh = chosen.localHeaderOffset;
  if (lh + 30 > bytes.length || view.getUint32(lh, true) !== 0x04034b50) {
    throw new GpxParseError('Corrupted .zip local file header.');
  }
  const lhNameLen = view.getUint16(lh + 26, true);
  const lhExtraLen = view.getUint16(lh + 28, true);
  const dataStart = lh + 30 + lhNameLen + lhExtraLen;
  const dataEnd = dataStart + chosen.compressedSize;
  if (dataEnd > bytes.length) {
    throw new GpxParseError('Truncated .zip entry data.');
  }

  const payload = bytes.subarray(dataStart, dataEnd);
  if (chosen.method === 0) {
    return { name: chosen.name, bytes: payload };
  }
  if (chosen.method === 8) {
    const inflated = await decompressStreamBytes(payload, 'deflate-raw');
    return { name: chosen.name, bytes: inflated };
  }
  throw new GpxParseError(`Unsupported .zip compression method (${chosen.method}).`);
}

/* ── TCX XML Parser (Garmin Training Center XML) ─────────────────────────── */

function readChildText(parent: XmlElement, localName: string): string | null {
  const nodes = parent.getElementsByTagName(localName);
  const first = nodes.item(0);
  const text = first?.textContent?.trim();
  return text && text.length > 0 ? text : null;
}

export function parseTcxXml(xmlString: string, fallbackName = 'Uploaded TCX'): ParsedGpx {
  const trimmed = xmlString.trim();
  if (!trimmed || !trimmed.includes('<')) {
    throw new GpxParseError('Invalid TCX file: expected XML content.');
  }

  const parser = new XmlDomParser({
    onError: () => {
      // Tolerate minor XML quirks in third-party TCX exports
    },
  });
  const doc = parser.parseFromString(trimmed, 'text/xml');
  if (!doc || !doc.documentElement) {
    throw new GpxParseError('Invalid TCX file: unable to parse XML document.');
  }

  const trackPoints: RawTrackPoint[] = [];
  const tpNodes = doc.getElementsByTagName('Trackpoint');
  let hasElevation = false;

  for (let i = 0; i < tpNodes.length; i++) {
    const node = tpNodes.item(i);
    if (!node) continue;
    const latStr = readChildText(node, 'LatitudeDegrees');
    const lonStr = readChildText(node, 'LongitudeDegrees');
    if (latStr === null || lonStr === null) continue;
    const lat = Number(latStr);
    const lon = Number(lonStr);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;

    const eleStr = readChildText(node, 'AltitudeMeters');
    const eleNum = eleStr !== null ? Number(eleStr) : NaN;
    const ele = Number.isFinite(eleNum) ? eleNum : null;
    if (ele !== null) hasElevation = true;

    const time = readChildText(node, 'Time') ?? undefined;
    trackPoints.push({ lat, lon, ele, time });
  }

  if (trackPoints.length < 2) {
    throw new GpxParseError('TCX file contains fewer than 2 valid GPS trackpoints.');
  }

  const cumDistances = computeCumulativeDistances(trackPoints);
  const rawDistanceKm = (cumDistances[cumDistances.length - 1] ?? 0) / 1000;

  // Optional CoursePoints -> waypoints
  const waypoints: ExtractedGpxWaypoint[] = [];
  const cpNodes = doc.getElementsByTagName('CoursePoint');
  for (let i = 0; i < cpNodes.length; i++) {
    const node = cpNodes.item(i);
    if (!node) continue;
    const latStr = readChildText(node, 'LatitudeDegrees');
    const lonStr = readChildText(node, 'LongitudeDegrees');
    if (latStr === null || lonStr === null) continue;
    const lat = Number(latStr);
    const lon = Number(lonStr);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const name = readChildText(node, 'Name') ?? `CP ${i + 1}`;
    const pointType = readChildText(node, 'PointType') ?? undefined;
    const notes = readChildText(node, 'Notes') ?? undefined;
    const snapped = snapWaypointToTrack(lat, lon, trackPoints, cumDistances);
    const type = classifyWaypointType(name, pointType, notes);
    waypoints.push({
      id: `tcx-cp-${i + 1}`,
      name,
      desc: notes,
      sym: pointType,
      lat,
      lon,
      ele: null,
      km: snapped.km,
      snapDistMeters: snapped.snapDistMeters,
      type,
      defaultRestSec: defaultRestSecondsForType(type),
      cotMin: extractCotMinutesFromText(notes),
    });
  }
  waypoints.sort((a, b) => a.km - b.km);

  const courseName =
    readChildText(doc.documentElement, 'Name') ??
    readChildText(doc.documentElement, 'Notes') ??
    fallbackName;

  return {
    name: courseName,
    description: null,
    trackPoints,
    waypoints,
    rawDistanceKm,
    hasElevation,
  };
}

/* ── Binary FIT Parser (Garmin / COROS / Suunto .fit) ────────────────────── */

interface FitFieldDef {
  fieldNum: number;
  size: number;
  baseType: number;
}

interface FitMessageDef {
  globalMsgNum: number;
  littleEndian: boolean;
  fields: FitFieldDef[];
  devDataSize: number;
}

function readFitFieldValue(
  view: DataView,
  bytes: Uint8Array,
  offset: number,
  field: FitFieldDef,
  littleEndian: boolean,
): number | string | null {
  const baseTypeNum = field.baseType & 0x1f;
  if (offset + field.size > bytes.length) return null;

  switch (baseTypeNum) {
    case 0: // enum
    case 2: // uint8
    case 10: // uint8z
      return field.size >= 1 ? view.getUint8(offset) : null;
    case 1: // sint8
      return field.size >= 1 ? view.getInt8(offset) : null;
    case 3: // sint16
      return field.size >= 2 ? view.getInt16(offset, littleEndian) : null;
    case 4: // uint16
    case 11: // uint16z
      return field.size >= 2 ? view.getUint16(offset, littleEndian) : null;
    case 5: // sint32
      return field.size >= 4 ? view.getInt32(offset, littleEndian) : null;
    case 6: // uint32
    case 12: // uint32z
      return field.size >= 4 ? view.getUint32(offset, littleEndian) : null;
    case 7: {
      // null-terminated UTF-8 string
      let end = offset + field.size;
      for (let i = offset; i < offset + field.size; i++) {
        if (bytes[i] === 0) {
          end = i;
          break;
        }
      }
      return new TextDecoder('utf-8').decode(bytes.subarray(offset, end)).trim();
    }
    case 8: // float32
      return field.size >= 4 ? view.getFloat32(offset, littleEndian) : null;
    case 9: // float64
      return field.size >= 8 ? view.getFloat64(offset, littleEndian) : null;
    default:
      return null;
  }
}

export function parseFitBuffer(bytes: Uint8Array, fallbackName = 'Uploaded FIT'): ParsedGpx {
  if (!isFitBytes(bytes)) {
    throw new GpxParseError('Invalid FIT file: missing .FIT binary header.');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerSize = view.getUint8(0);
  const dataSize = view.getUint32(4, true);
  const dataEnd = Math.min(bytes.length, headerSize + dataSize);

  const definitions = new Map<number, FitMessageDef>();
  const trackPoints: RawTrackPoint[] = [];
  const rawCoursePoints: Array<{ name: string; lat: number; lon: number }> = [];
  let courseName: string | null = null;
  let hasElevation = false;
  let lastTimestamp = 0;

  let offset = headerSize;

  while (offset < dataEnd) {
    const recordHeader = view.getUint8(offset);
    offset += 1;

    const isCompressedTs = (recordHeader & 0x80) !== 0;

    if (!isCompressedTs && (recordHeader & 0x40) !== 0) {
      // Definition message
      const hasDevData = (recordHeader & 0x20) !== 0;
      const localMsgType = recordHeader & 0x0f;
      if (offset + 5 > dataEnd) break;

      offset += 1; // reserved byte
      const arch = view.getUint8(offset);
      offset += 1;
      const littleEndian = arch === 0;
      const globalMsgNum = view.getUint16(offset, littleEndian);
      offset += 2;
      const numFields = view.getUint8(offset);
      offset += 1;

      const fields: FitFieldDef[] = [];
      for (let i = 0; i < numFields; i++) {
        if (offset + 3 > dataEnd) break;
        const fieldNum = view.getUint8(offset);
        const size = view.getUint8(offset + 1);
        const baseType = view.getUint8(offset + 2);
        offset += 3;
        fields.push({ fieldNum, size, baseType });
      }

      let devDataSize = 0;
      if (hasDevData && offset < dataEnd) {
        const numDevFields = view.getUint8(offset);
        offset += 1;
        for (let i = 0; i < numDevFields; i++) {
          if (offset + 3 > dataEnd) break;
          devDataSize += view.getUint8(offset + 1);
          offset += 3;
        }
      }

      definitions.set(localMsgType, {
        globalMsgNum,
        littleEndian,
        fields,
        devDataSize,
      });
      continue;
    }

    // Data message (normal or compressed timestamp)
    const localMsgType = isCompressedTs
      ? (recordHeader >> 5) & 0x03
      : recordHeader & 0x0f;

    if (isCompressedTs && lastTimestamp > 0) {
      const timeOffset = recordHeader & 0x1f;
      if (timeOffset >= (lastTimestamp & 0x1f)) {
        lastTimestamp = (lastTimestamp & ~0x1f) + timeOffset;
      } else {
        lastTimestamp = (lastTimestamp & ~0x1f) + 0x20 + timeOffset;
      }
    }

    const def = definitions.get(localMsgType);
    if (!def) break;

    let latRaw: number | null = null;
    let lonRaw: number | null = null;
    let altRaw: number | null = null;
    let enhancedAltRaw: number | null = null;
    let timestampRaw: number | null = null;
    let cpName: string | null = null;

    for (const field of def.fields) {
      if (offset + field.size > dataEnd) {
        offset = dataEnd;
        break;
      }

      if (def.globalMsgNum === 20) {
        // Record message
        if (field.fieldNum === 0 || field.fieldNum === 1 || field.fieldNum === 2 || field.fieldNum === 78 || field.fieldNum === 253) {
          const val = readFitFieldValue(view, bytes, offset, field, def.littleEndian);
          if (typeof val === 'number') {
            if (field.fieldNum === 0 && val !== FIT_INVALID_SINT32) latRaw = val;
            else if (field.fieldNum === 1 && val !== FIT_INVALID_SINT32) lonRaw = val;
            else if (field.fieldNum === 2 && val !== FIT_INVALID_UINT16) altRaw = val;
            else if (field.fieldNum === 78 && val !== FIT_INVALID_UINT32) enhancedAltRaw = val;
            else if (field.fieldNum === 253 && val !== FIT_INVALID_UINT32) {
              timestampRaw = val;
              lastTimestamp = val;
            }
          }
        }
      } else if (def.globalMsgNum === 32) {
        // Course point message
        if (field.fieldNum === 2 || field.fieldNum === 3 || field.fieldNum === 6) {
          const val = readFitFieldValue(view, bytes, offset, field, def.littleEndian);
          if (field.fieldNum === 2 && typeof val === 'number' && val !== FIT_INVALID_SINT32) latRaw = val;
          else if (field.fieldNum === 3 && typeof val === 'number' && val !== FIT_INVALID_SINT32) lonRaw = val;
          else if (field.fieldNum === 6 && typeof val === 'string' && val.length > 0) cpName = val;
        }
      } else if (def.globalMsgNum === 31 && field.fieldNum === 5) {
        // Course message -> name
        const val = readFitFieldValue(view, bytes, offset, field, def.littleEndian);
        if (typeof val === 'string' && val.length > 0) courseName = val;
      }

      offset += field.size;
    }

    offset += def.devDataSize;

    if (def.globalMsgNum === 20 && latRaw !== null && lonRaw !== null) {
      const lat = latRaw * SEMICIRCLE_TO_DEG;
      const lon = lonRaw * SEMICIRCLE_TO_DEG;
      if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
        let ele: number | null = null;
        if (enhancedAltRaw !== null) {
          ele = enhancedAltRaw / 5 - 500;
        } else if (altRaw !== null) {
          ele = altRaw / 5 - 500;
        }
        if (ele !== null && Number.isFinite(ele)) {
          hasElevation = true;
        } else {
          ele = null;
        }

        const ts = timestampRaw ?? (isCompressedTs && lastTimestamp > 0 ? lastTimestamp : null);
        const time =
          ts !== null && ts > 0
            ? new Date((ts + FIT_EPOCH_UNIX_SEC) * 1000).toISOString()
            : undefined;
        trackPoints.push({ lat, lon, ele, time });
      }
    } else if (def.globalMsgNum === 32 && latRaw !== null && lonRaw !== null) {
      const lat = latRaw * SEMICIRCLE_TO_DEG;
      const lon = lonRaw * SEMICIRCLE_TO_DEG;
      if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
        rawCoursePoints.push({
          name: cpName ?? `CP ${rawCoursePoints.length + 1}`,
          lat,
          lon,
        });
      }
    }
  }

  if (trackPoints.length < 2) {
    throw new GpxParseError('FIT file contains fewer than 2 valid GPS trackpoints.');
  }

  const cumDistances = computeCumulativeDistances(trackPoints);
  const rawDistanceKm = (cumDistances[cumDistances.length - 1] ?? 0) / 1000;

  const waypoints: ExtractedGpxWaypoint[] = rawCoursePoints
    .map((cp, idx) => {
      const snapped = snapWaypointToTrack(cp.lat, cp.lon, trackPoints, cumDistances);
      const type = classifyWaypointType(cp.name);
      return {
        id: `fit-cp-${idx + 1}`,
        name: cp.name,
        lat: cp.lat,
        lon: cp.lon,
        ele: null,
        km: snapped.km,
        snapDistMeters: snapped.snapDistMeters,
        type,
        defaultRestSec: defaultRestSecondsForType(type),
        cotMin: null,
      };
    })
    .sort((a, b) => a.km - b.km);

  return {
    name: courseName ?? fallbackName,
    description: null,
    trackPoints,
    waypoints,
    rawDistanceKm,
    hasElevation,
  };
}

/* ── Unified Multi-Format Watch Intake Pipeline ──────────────────────────── */

export interface ParsedWatchFileBundle {
  course: PreprocessedCourse;
  rawTrackPoints: RawTrackPoint[];
}

export async function parseWatchFileBufferWithRaw(
  bytes: Uint8Array,
  fileName: string,
  options?: {
    resampleIntervalMeters?: number;
    smoothWindowMeters?: number;
  },
): Promise<ParsedWatchFileBundle> {
  let workingBytes = bytes;
  let workingName = fileName;

  // Unwrap .zip container if present
  if (isZipBytes(workingBytes) || workingName.toLowerCase().endsWith('.zip')) {
    const extracted = await extractFirstWatchEntryFromZip(workingBytes);
    workingBytes = extracted.bytes;
    workingName = extracted.name;
  }

  // Unwrap .gz container if present
  if (isGzipBytes(workingBytes) || workingName.toLowerCase().endsWith('.gz')) {
    workingBytes = await decompressStreamBytes(workingBytes, 'gzip');
    workingName = workingName.replace(/\.gz$/i, '');
  }

  const cleanFallbackName = stripWatchFileExtension(workingName);
  const lower = workingName.toLowerCase();

  let parsed: ParsedGpx;
  let sourceFormat: WatchSourceFormat;

  if (isFitBytes(workingBytes) || lower.endsWith('.fit')) {
    parsed = parseFitBuffer(workingBytes, cleanFallbackName);
    sourceFormat = 'fit';
  } else {
    const text = new TextDecoder('utf-8').decode(workingBytes);
    if (lower.endsWith('.tcx') || /<TrainingCenterDatabase\b/i.test(text.slice(0, 1024))) {
      parsed = parseTcxXml(text, cleanFallbackName);
      sourceFormat = 'tcx';
    } else {
      parsed = parseGpxXml(text);
      sourceFormat = 'gpx';
    }
  }

  const course = preprocessParsedGpx(parsed, options);
  return {
    course: {
      ...course,
      sourceFormat,
      activityStats: computeRecordedActivityStats(parsed.trackPoints),
    },
    rawTrackPoints: parsed.trackPoints,
  };
}

export async function parseWatchFileBuffer(
  bytes: Uint8Array,
  fileName: string,
  options?: {
    resampleIntervalMeters?: number;
    smoothWindowMeters?: number;
  },
): Promise<PreprocessedCourse> {
  const { course } = await parseWatchFileBufferWithRaw(bytes, fileName, options);
  return course;
}
