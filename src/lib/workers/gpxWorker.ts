import type {
  PaceStrategyInput,
  PaceStrategyResult,
  PreprocessedCourse,
  RawTrackPoint,
} from '../types/domain.ts';
import { parseAndPreprocessGpx } from '../engine/gpxParser.ts';
import { solvePaceStrategy } from '../engine/paceSolver.ts';
import {
  parseWatchFileBuffer,
  parseWatchFileBufferWithRaw,
} from '../engine/watchFileParser.ts';

export type GpxWorkerRequest =
  | {
      id: number;
      type: 'parse';
      xmlString: string;
      options?: {
        resampleIntervalMeters?: number;
        smoothWindowMeters?: number;
      };
    }
  | {
      id: number;
      type: 'parseFile';
      buffer: ArrayBuffer;
      fileName: string;
      options?: {
        resampleIntervalMeters?: number;
        smoothWindowMeters?: number;
      };
    }
  | {
      id: number;
      type: 'parseFileWithRaw';
      buffer: ArrayBuffer;
      fileName: string;
      options?: {
        resampleIntervalMeters?: number;
        smoothWindowMeters?: number;
      };
    }
  | {
      id: number;
      type: 'solve';
      input: PaceStrategyInput;
    };

export type GpxWorkerResponse =
  | {
      id: number;
      ok: true;
      type: 'parse';
      course: PreprocessedCourse;
    }
  | {
      id: number;
      ok: true;
      type: 'parseWithRaw';
      course: PreprocessedCourse;
      rawTrackPoints: RawTrackPoint[];
    }
  | {
      id: number;
      ok: true;
      type: 'solve';
      result: PaceStrategyResult;
    }
  | {
      id: number;
      ok: false;
      error: string;
    };

self.onmessage = async (event: MessageEvent<GpxWorkerRequest>) => {
  const req = event.data;
  try {
    if (req.type === 'parse') {
      const course = parseAndPreprocessGpx(req.xmlString, req.options);
      const res: GpxWorkerResponse = { id: req.id, ok: true, type: 'parse', course };
      self.postMessage(res);
    } else if (req.type === 'parseFile') {
      const course = await parseWatchFileBuffer(
        new Uint8Array(req.buffer),
        req.fileName,
        req.options,
      );
      const res: GpxWorkerResponse = { id: req.id, ok: true, type: 'parse', course };
      self.postMessage(res);
    } else if (req.type === 'parseFileWithRaw') {
      const { course, rawTrackPoints } = await parseWatchFileBufferWithRaw(
        new Uint8Array(req.buffer),
        req.fileName,
        req.options,
      );
      const res: GpxWorkerResponse = {
        id: req.id,
        ok: true,
        type: 'parseWithRaw',
        course,
        rawTrackPoints,
      };
      self.postMessage(res);
    } else if (req.type === 'solve') {
      const result = solvePaceStrategy(req.input);
      const res: GpxWorkerResponse = { id: req.id, ok: true, type: 'solve', result };
      self.postMessage(res);
    }
  } catch (err) {
    const res: GpxWorkerResponse = {
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(res);
  }
};
