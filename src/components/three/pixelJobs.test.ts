import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { printPixels, type PrintPalette } from "@/components/receptionist/character/clothPixels";

import type { PixelJob } from "./pixelWork";

type Message = { id: number; job: PixelJob };

/** A stand-in for the browser's Worker: records what it is sent; the test answers. */
class FakeWorker {
  static made: FakeWorker[] = [];
  sent: Message[] = [];
  transfers: Transferable[][] = [];
  terminated = false;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { preventDefault: () => void }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  constructor(readonly url: URL) {
    FakeWorker.made.push(this);
  }
  postMessage(message: Message, transfer: Transferable[] = []) {
    this.sent.push(message);
    this.transfers.push(transfer);
  }
  terminate() {
    this.terminated = true;
  }
  reply(data: unknown) {
    this.onmessage?.({ data });
  }
}

/** A fresh copy of the module: it keeps its worker between calls. */
const load = async () => {
  vi.resetModules();
  return import("./pixelJobs");
};

/** A tiny job, so the tests stay quick on a busy machine. */
const PALETTE: PrintPalette = { ground: [0.5, 0.1, 0.05], round: [0.8, 0.4, 0.05], ring: [0.9, 0.8, 0.6], eye: [0.02, 0.1, 0.1], diamond: [0.9, 0.8, 0.6] };
const TINY: () => PixelJob = () => ({ kind: "print", size: 4, print: PALETTE });
const TINY_PIXELS = printPixels(4, PALETTE);

describe("pixel jobs", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    FakeWorker.made = [];
  });

  it("paints on the page, before returning, where there is no worker", async () => {
    const { paintPixels, pixelsPainted } = await load();
    const apply = vi.fn();
    paintPixels(TINY, apply);
    expect(apply).toHaveBeenCalledWith(TINY_PIXELS);
    await expect(pixelsPainted()).resolves.toBeUndefined();
  });

  describe("with a worker", () => {
    beforeEach(() => vi.stubGlobal("Worker", FakeWorker));

    it("sends the job to one worker and applies its answer before pixelsPainted resolves", async () => {
      const { paintPixels, pixelsPainted } = await load();
      const first = vi.fn();
      const second = vi.fn();
      paintPixels(TINY, first);
      paintPixels(() => ({ kind: "detail", name: "paper" }), second);
      expect(FakeWorker.made).toHaveLength(1);
      const [worker] = FakeWorker.made;
      expect(worker.url.pathname).toMatch(/pixels\.worker\.ts$/);
      expect(worker.sent.map((m) => m.job)).toEqual([TINY(), { kind: "detail", name: "paper" }]);
      expect(first).not.toHaveBeenCalled();

      let painted = false;
      const all = pixelsPainted().then(() => (painted = true));
      const pixels = new Uint8Array([1, 2, 3, 4]);
      worker.reply({ id: worker.sent[0].id, pixels });
      await Promise.resolve();
      expect(first).toHaveBeenCalledWith(pixels);
      expect(painted).toBe(false);
      worker.reply({ id: worker.sent[1].id, pixels: null });
      await all;
      expect(second).toHaveBeenCalledWith(null);
    });

    it("paints a job on the page when the worker couldn't", async () => {
      const { paintPixels, pixelsPainted } = await load();
      const apply = vi.fn();
      paintPixels(TINY, apply);
      const [worker] = FakeWorker.made;
      worker.reply({ id: worker.sent[0].id, failed: true });
      await pixelsPainted();
      expect(apply).toHaveBeenCalledWith(TINY_PIXELS);
    });

    it("paints everything owed on the page, and stops using the worker, if it fails to load", async () => {
      const { paintPixels, pixelsPainted } = await load();
      const apply = vi.fn();
      paintPixels(TINY, apply);
      const [worker] = FakeWorker.made;
      const preventDefault = vi.fn();
      worker.onerror?.({ preventDefault });
      await pixelsPainted();
      expect(apply).toHaveBeenCalledWith(TINY_PIXELS);
      expect(worker.terminated).toBe(true);
      expect(preventDefault).toHaveBeenCalled();

      // Later jobs are painted on the page at once.
      const later = vi.fn();
      paintPixels(TINY, later);
      expect(later).toHaveBeenCalledWith(TINY_PIXELS);
      expect(FakeWorker.made).toHaveLength(1);
    });

    it("stops waiting for a worker that goes quiet", async () => {
      vi.useFakeTimers();
      const { paintPixels, pixelsPainted } = await load();
      const apply = vi.fn();
      paintPixels(TINY, apply);
      await vi.advanceTimersByTimeAsync(14_000);
      expect(apply).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1_000);
      await pixelsPainted();
      expect(apply).toHaveBeenCalledWith(TINY_PIXELS);
      // A late answer changes nothing.
      const [worker] = FakeWorker.made;
      worker.reply({ id: worker.sent[0].id, pixels: new Uint8Array(4) });
      expect(apply).toHaveBeenCalledTimes(1);
    });

    it("hands a job's own buffers over rather than copying them", async () => {
      const { paintPixels } = await load();
      const data = new Uint8ClampedArray(16);
      paintPixels(() => ({ kind: "retone", data, tone: [0.1, 0.2, 0.3] }), vi.fn());
      expect(FakeWorker.made[0].transfers[0]).toEqual([data.buffer]);
    });

    it("applies nothing when the job can't be made (its pixels can't be read)", async () => {
      const { paintPixels, pixelsPainted } = await load();
      const apply = vi.fn();
      paintPixels(() => {
        throw new Error("tainted");
      }, apply);
      expect(apply).toHaveBeenCalledWith(null);
      await expect(pixelsPainted()).resolves.toBeUndefined();
    });
  });
});
