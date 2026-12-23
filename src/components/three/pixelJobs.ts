/**
 * Texture painting off the main thread: the building's detail textures
 * (textures.ts) and the receptionist's skin, outfit and print (retexture.ts),
 * about 1.3 s of work on the audit laptop, run in one worker while the page
 * goes on loading. Scene preparation waits for whatever is still being
 * painted (pixelsPainted), so nothing is drawn before its pixels are in.
 *
 * Without a worker (or if it fails, or goes quiet), the page paints the job
 * itself, with the same code (pixelWork.ts).
 */

import { paint, transferOf, type PixelJob, type PixelResult } from "./pixelWork";

/** A worker that hasn't answered by then is passed over (a few seconds is the most it should need). */
const WATCHDOG_MS = 15_000;

interface Pending {
  /** Makes the job: again, if the page has to paint it (the first copy's buffers went to the worker). */
  make: () => PixelJob;
  resolve: (pixels: PixelResult) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** undefined until first needed; null where there is none. */
let worker: Worker | null | undefined;
let nextId = 0;
const pending = new Map<number, Pending>();
const outstanding = new Set<Promise<unknown>>();

function settle(id: number, pixels: PixelResult) {
  const job = pending.get(id);
  if (!job) return;
  pending.delete(id);
  clearTimeout(job.timer);
  job.resolve(pixels);
}

function paintHere(make: () => PixelJob): PixelResult {
  try {
    return paint(make());
  } catch {
    return null;
  }
}

/** The page paints every job the worker still owes, and stops using it. */
function abandon(w: Worker) {
  if (worker === w) worker = null;
  w.terminate();
  for (const [id, job] of [...pending]) settle(id, paintHere(job.make));
}

function startWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    if (typeof Worker === "undefined") return (worker = null);
    const w = new Worker(new URL("./pixels.worker.ts", import.meta.url));
    w.onmessage = ({ data }: MessageEvent<{ id: number; pixels?: PixelResult; failed?: true }>) => {
      const job = pending.get(data.id);
      if (job) settle(data.id, data.failed ? paintHere(job.make) : (data.pixels ?? null));
    };
    w.onerror = (event) => {
      event.preventDefault();
      abandon(w);
    };
    w.onmessageerror = () => abandon(w);
    return (worker = w);
  } catch {
    return (worker = null);
  }
}

/**
 * Paints a job, in the worker if there is one, and hands the pixels to `apply`
 * (null if there was nothing to repaint). Without a worker, before returning.
 */
export function paintPixels(make: () => PixelJob, apply: (pixels: PixelResult) => void) {
  const w = startWorker();
  if (!w) return apply(paintHere(make));
  let job: PixelJob;
  try {
    job = make();
  } catch {
    return apply(null);
  }
  const id = nextId++;
  const painted = new Promise<PixelResult>((resolve) => {
    const timer = setTimeout(() => {
      const job = pending.get(id);
      if (job) settle(id, paintHere(job.make));
    }, WATCHDOG_MS);
    pending.set(id, { make, resolve, timer });
  });
  try {
    w.postMessage({ id, job }, transferOf(job));
  } catch {
    settle(id, paintHere(make));
  }
  const applied = painted.then(apply).catch(() => undefined);
  outstanding.add(applied);
  void applied.then(() => outstanding.delete(applied));
}

/** Resolves once every job asked for so far is painted and applied; never rejects. */
export function pixelsPainted(): Promise<void> {
  return Promise.all(outstanding).then(() => undefined);
}
