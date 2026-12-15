import type { WatermarkConfig } from '@shared/types';
import type {
  WorkerProcessError,
  WorkerProcessRequest,
  WorkerProcessResponse,
} from '@/workers/imageProcessor.worker';

export interface ProcessedProofAssets {
  width: number;
  height: number;
  proofBlob: Blob;
  thumbBlob?: Blob;
}

let sharedWorker: Worker | null = null;
const pending = new Map<
  string,
  {
    resolve: (value: ProcessedProofAssets) => void;
    reject: (reason: Error) => void;
  }
>();

function getWorker(): Worker {
  if (!sharedWorker) {
    sharedWorker = new Worker(
      new URL('../workers/imageProcessor.worker.ts', import.meta.url),
      { type: 'module' },
    );
    sharedWorker.onmessage = (
      event: MessageEvent<WorkerProcessResponse | WorkerProcessError>,
    ) => {
      const msg = event.data;
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.ok) {
        entry.resolve({
          width: msg.width,
          height: msg.height,
          proofBlob: msg.proofBlob,
          thumbBlob: msg.thumbBlob,
        });
      } else {
        entry.reject(new Error(msg.error));
      }
    };
    sharedWorker.onerror = (err) => {
      const message = err.message || 'Image processor worker crashed';
      for (const [, entry] of pending) {
        entry.reject(new Error(message));
      }
      pending.clear();
      sharedWorker?.terminate();
      sharedWorker = null;
    };
  }
  return sharedWorker;
}

export function processImageInWorker(
  file: File,
  watermark: WatermarkConfig,
  options?: {
    proofMaxEdge?: number;
    thumbMaxEdge?: number;
    includeThumb?: boolean;
  },
): Promise<ProcessedProofAssets> {
  const id = crypto.randomUUID();
  const request: WorkerProcessRequest = {
    id,
    file,
    watermark,
    proofMaxEdge: options?.proofMaxEdge ?? 1800,
    thumbMaxEdge: options?.thumbMaxEdge ?? 640,
    includeThumb: options?.includeThumb ?? true,
  };

  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage(request);
  });
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read file as data URL'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}
