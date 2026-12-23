/**
 * Paints textures off the main thread (pixelJobs.ts sends the jobs). Every
 * reply carries the job's id; a job that throws is answered with an error, and
 * the page paints it itself.
 */

import { paint, type PixelJob } from "./pixelWork";

type Scope = {
  onmessage: ((event: MessageEvent<{ id: number; job: PixelJob }>) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
};
const scope = globalThis as unknown as Scope;

scope.onmessage = ({ data: { id, job } }) => {
  try {
    const pixels = paint(job);
    scope.postMessage({ id, pixels }, pixels ? [pixels.buffer as ArrayBuffer] : []);
  } catch {
    scope.postMessage({ id, failed: true });
  }
};
