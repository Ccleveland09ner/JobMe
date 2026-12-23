import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { printPixels, redressPixels, retonePixels, smoothstep, type PrintPalette } from "./clothPixels";

const lin = (css: string) => {
  const c = new THREE.Color(css);
  return [c.r, c.g, c.b] as const;
};
const PRINT: PrintPalette = { ground: lin("#b4502c"), round: lin("#e2a42d"), ring: lin("#f3e5c6"), eye: lin("#145f5a"), diamond: lin("#f3e5c6") };

describe("cloth pixels", () => {
  it("smoothsteps exactly as three does (the worker can't import three)", () => {
    for (let i = -20; i <= 120; i++) {
      const x = i / 100 + 0.0003 * i;
      expect(smoothstep(x, 0.38, 0.55)).toBe(THREE.MathUtils.smoothstep(x, 0.38, 0.55));
    }
  });

  it("leaves an image with nothing to measure untouched", () => {
    const clear = new Uint8ClampedArray(64); // every pixel transparent
    expect(retonePixels(clear, lin("#6f432c"))).toBe(false);
    expect(clear.every((v) => v === 0)).toBe(true);
    // No light cloth (a shirt) to print on.
    const dark = new Uint8ClampedArray(64).map((_, i) => (i % 4 === 3 ? 255 : 20));
    expect(redressPixels(dark, 4, lin("#1d5c58"), PRINT)).toBe(false);
    expect(dark.every((v, i) => v === (i % 4 === 3 ? 255 : 20))).toBe(true);
  });

  it("paints an opaque print, the same every time", () => {
    const a = printPixels(64, PRINT);
    expect(a).toHaveLength(64 * 64 * 4);
    expect(a.filter((_, i) => i % 4 === 3).every((v) => v === 255)).toBe(true);
    expect(printPixels(64, PRINT)).toEqual(a);
  });
});
