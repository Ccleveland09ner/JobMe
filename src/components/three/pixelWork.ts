/**
 * The pixel jobs the worker runs (pixels.worker.ts), and the main thread too
 * when there is no worker (pixelJobs.ts): the same code either way, so the
 * pixels never depend on where they were painted.
 */

import { printPixels, redressPixels, retonePixels, type PrintPalette, type RGB } from "@/components/receptionist/character/clothPixels";

import { detailBytes, type DetailTexture } from "./detailPixels";

export type PixelJob =
  | { kind: "detail"; name: DetailTexture }
  | { kind: "retone"; data: Uint8ClampedArray; tone: RGB }
  | { kind: "redress"; data: Uint8ClampedArray; width: number; jacket: RGB; print: PrintPalette }
  | { kind: "print"; size: number; print: PrintPalette };

/** The bytes a job paints; null when the image had nothing to repaint (left as it was). */
export type PixelResult = Uint8Array | Uint8ClampedArray | null;

/** The buffers a job hands over (they move to the worker, not copied). */
export function transferOf(job: PixelJob): ArrayBuffer[] {
  return "data" in job ? [job.data.buffer as ArrayBuffer] : [];
}

export function paint(job: PixelJob): PixelResult {
  switch (job.kind) {
    case "detail":
      return detailBytes(job.name);
    case "retone":
      return retonePixels(job.data, job.tone) ? job.data : null;
    case "redress":
      return redressPixels(job.data, job.width, job.jacket, job.print) ? job.data : null;
    case "print":
      return printPixels(job.size, job.print);
  }
}
