import type {
  PaceStrategyInput,
  PaceStrategyResult,
  PreprocessedCourse,
} from '../types/domain.ts';
import { parseAndPreprocessGpx } from '../engine/gpxParser.ts';
import { solvePaceStrategy } from '../engine/paceSolver.ts';
import {
  parseWatchFileBuffer,
  parseWatchFileBufferWithRaw,
  type ParsedWatchFileBundle,
} from '../engine/watchFileParser.ts';
import type { GpxWorkerRequest, GpxWorkerResponse } from './gpxWorker.ts';
import GpxWorker from './gpxWorker.ts?worker';

interface PendingCall {
  req: GpxWorkerRequest;
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
}

/**
 * Typed Promise wrapper around the TrailArc GPX & Pacing Web Worker.
 * Runs GPX/TCX/FIT/GZ/ZIP parsing, resampling, smoothing, and GAP/COT solving off the main thread in browsers,
 * with transparent main-thread fallback if Workers are unavailable or fail to initialize.
 */
export class GpxEngineWorkerClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingCall>();

  constructor() {
    if (typeof Worker !== 'undefined') {
      try {
        this.worker = new GpxWorker();
        this.worker.onmessage = (event: MessageEvent<GpxWorkerResponse>) => {
          const res = event.data;
          const entry = this.pending.get(res.id);
          if (!entry) return;
          this.pending.delete(res.id);
          if (!res.ok) {
            entry.reject(new Error(res.error));
          } else if (res.type === 'parse') {
            entry.resolve(res.course);
          } else if (res.type === 'parseWithRaw') {
            entry.resolve({ course: res.course, rawTrackPoints: res.rawTrackPoints });
          } else {
            entry.resolve(res.result);
          }
        };
        this.worker.onerror = () => {
          this.fallbackPendingToMainThread();
        };
        this.worker.onmessageerror = () => {
          this.fallbackPendingToMainThread();
        };
      } catch {
        this.worker = null;
      }
    }
  }

  private runOnMainThread(
    req: GpxWorkerRequest,
  ): Promise<PreprocessedCourse | ParsedWatchFileBundle | PaceStrategyResult> {
    if (req.type === 'parse') {
      try {
        return Promise.resolve(parseAndPreprocessGpx(req.xmlString, req.options));
      } catch (err) {
        return Promise.reject(err);
      }
    }
    if (req.type === 'parseFile') {
      return parseWatchFileBuffer(new Uint8Array(req.buffer), req.fileName, req.options);
    }
    if (req.type === 'parseFileWithRaw') {
      return parseWatchFileBufferWithRaw(new Uint8Array(req.buffer), req.fileName, req.options);
    }
    try {
      return Promise.resolve(solvePaceStrategy(req.input));
    } catch (err) {
      return Promise.reject(err);
    }
  }

  private fallbackPendingToMainThread(): void {
    this.worker?.terminate();
    this.worker = null;
    const queued = [...this.pending.values()];
    this.pending.clear();
    for (const entry of queued) {
      this.runOnMainThread(entry.req).then(entry.resolve, entry.reject);
    }
  }

  parseGpx(
    xmlString: string,
    options?: { resampleIntervalMeters?: number; smoothWindowMeters?: number },
  ): Promise<PreprocessedCourse> {
    if (!this.worker) {
      try {
        return Promise.resolve(parseAndPreprocessGpx(xmlString, options));
      } catch (err) {
        return Promise.reject(err);
      }
    }
    const id = this.nextId++;
    const req: GpxWorkerRequest = { id, type: 'parse', xmlString, options };
    return new Promise<PreprocessedCourse>((resolve, reject) => {
      this.pending.set(id, {
        req,
        resolve: resolve as (v: unknown) => void,
        reject,
      });
      this.worker?.postMessage(req);
    });
  }

  parseWatchFile(
    buffer: ArrayBuffer,
    fileName: string,
    options?: { resampleIntervalMeters?: number; smoothWindowMeters?: number },
  ): Promise<PreprocessedCourse> {
    if (!this.worker) {
      return parseWatchFileBuffer(new Uint8Array(buffer), fileName, options);
    }
    const id = this.nextId++;
    const req: GpxWorkerRequest = { id, type: 'parseFile', buffer, fileName, options };
    return new Promise<PreprocessedCourse>((resolve, reject) => {
      this.pending.set(id, {
        req,
        resolve: resolve as (v: unknown) => void,
        reject,
      });
      this.worker?.postMessage(req);
    });
  }

  parseWatchFileWithRaw(
    buffer: ArrayBuffer,
    fileName: string,
    options?: { resampleIntervalMeters?: number; smoothWindowMeters?: number },
  ): Promise<ParsedWatchFileBundle> {
    if (!this.worker) {
      return parseWatchFileBufferWithRaw(new Uint8Array(buffer), fileName, options);
    }
    const id = this.nextId++;
    const req: GpxWorkerRequest = { id, type: 'parseFileWithRaw', buffer, fileName, options };
    return new Promise<ParsedWatchFileBundle>((resolve, reject) => {
      this.pending.set(id, {
        req,
        resolve: resolve as (v: unknown) => void,
        reject,
      });
      this.worker?.postMessage(req);
    });
  }

  solvePace(input: PaceStrategyInput): Promise<PaceStrategyResult> {
    if (!this.worker) {
      try {
        return Promise.resolve(solvePaceStrategy(input));
      } catch (err) {
        return Promise.reject(err);
      }
    }
    const id = this.nextId++;
    const req: GpxWorkerRequest = { id, type: 'solve', input };
    return new Promise<PaceStrategyResult>((resolve, reject) => {
      this.pending.set(id, {
        req,
        resolve: resolve as (v: unknown) => void,
        reject,
      });
      this.worker!.postMessage(req);
    });
  }

  terminate(): void {
    this.worker?.terminate();
    this.worker = null;
    this.pending.clear();
  }
}
