import type {
  PaceStrategyInput,
  PaceStrategyResult,
  PreprocessedCourse,
} from '../types/domain.ts';
import { parseAndPreprocessGpx } from '../engine/gpxParser.ts';
import { solvePaceStrategy } from '../engine/paceSolver.ts';
import type { GpxWorkerRequest, GpxWorkerResponse } from './gpxWorker.ts';

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
}

/**
 * Typed Promise wrapper around the TrailArc GPX & Pacing Web Worker.
 * Runs GPX resampling, smoothing, and GAP/COT solving off the main thread in browsers,
 * with transparent synchronous fallback in non-Worker environments.
 */
export class GpxEngineWorkerClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingCall>();

  constructor() {
    if (typeof Worker !== 'undefined') {
      this.worker = new Worker(new URL('./gpxWorker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (event: MessageEvent<GpxWorkerResponse>) => {
        const res = event.data;
        const entry = this.pending.get(res.id);
        if (!entry) return;
        this.pending.delete(res.id);
        if (!res.ok) {
          entry.reject(new Error(res.error));
        } else if (res.type === 'parse') {
          entry.resolve(res.course);
        } else {
          entry.resolve(res.result);
        }
      };
      this.worker.onerror = (err) => {
        for (const entry of this.pending.values()) {
          entry.reject(new Error(err.message || 'GPX Web Worker error'));
        }
        this.pending.clear();
      };
    }
  }

  parseGpx(
    xmlString: string,
    options?: { resampleIntervalMeters?: number; smoothWindowMeters?: number },
  ): Promise<PreprocessedCourse> {
    if (!this.worker) {
      return Promise.resolve(parseAndPreprocessGpx(xmlString, options));
    }
    const id = this.nextId++;
    const req: GpxWorkerRequest = { id, type: 'parse', xmlString, options };
    return new Promise<PreprocessedCourse>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
      });
      this.worker!.postMessage(req);
    });
  }

  solvePace(input: PaceStrategyInput): Promise<PaceStrategyResult> {
    if (!this.worker) {
      return Promise.resolve(solvePaceStrategy(input));
    }
    const id = this.nextId++;
    const req: GpxWorkerRequest = { id, type: 'solve', input };
    return new Promise<PaceStrategyResult>((resolve, reject) => {
      this.pending.set(id, {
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
