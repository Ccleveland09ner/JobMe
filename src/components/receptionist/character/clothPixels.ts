/**
 * The receptionist's new texture pixels, as plain numbers: her skin tone, her
 * outfit (a teal jacket over a printed blouse) and the print itself. No
 * three.js and no DOM, so the pixel worker (three/pixels.worker.ts) can paint
 * them off the main thread; retexture.ts reads the model's pixels and makes
 * the textures. Colours come in as linear RGB, converted by three.
 */

export type RGB = readonly [number, number, number];

/** The print: terracotta ground, mustard rounds ringed in cream round a teal eye, cream diamonds between. */
export interface PrintPalette {
  ground: RGB;
  round: RGB;
  ring: RGB;
  eye: RGB;
  diamond: RGB;
}

/** sRGB byte to linear, and linear (0..1, 4096 steps) back to an sRGB byte. */
const TO_LINEAR = Float32Array.from({ length: 256 }, (_, i) => srgbToLinear(i / 255));
const TO_SRGB = Uint8ClampedArray.from({ length: 4097 }, (_, i) => Math.round(linearToSrgb(i / 4096) * 255));

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
function linearToSrgb(c: number): number {
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}
const srgbByte = (linear: number) => TO_SRGB[Math.min(4096, Math.max(0, Math.round(linear * 4096)))];

/** three's MathUtils.smoothstep, to the bit (clothPixels.test.ts). */
export function smoothstep(x: number, min: number, max: number): number {
  if (x <= min) return 0;
  if (x >= max) return 1;
  x = (x - min) / (max - min);
  return x * x * (3 - 2 * x);
}

const luminance = (d: Uint8ClampedArray, i: number) => (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;

/** The per-channel median (linear) of the pixels `keep` accepts. */
function medianColor(d: Uint8ClampedArray, keep: (i: number) => boolean): [number, number, number] | null {
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8 || !keep(i)) continue;
    hist[0][d[i]]++;
    hist[1][d[i + 1]]++;
    hist[2][d[i + 2]]++;
    n++;
  }
  if (!n) return null;
  return hist.map((h) => {
    let seen = 0;
    for (let v = 0; v < 256; v++) {
      seen += h[v];
      if (seen >= n / 2) return TO_LINEAR[v];
    }
    return TO_LINEAR[255];
  }) as [number, number, number];
}

/** The luminance below which `fraction` of the pixels fall. */
function luminanceAt(d: Uint8ClampedArray, fraction: number): number {
  const hist = new Uint32Array(256);
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    hist[Math.round(luminance(d, i) * 255)]++;
    n++;
  }
  let seen = 0;
  for (let v = 0; v < 256; v++) {
    seen += hist[v];
    if (seen >= n * fraction) return v / 255;
  }
  return 1;
}

/**
 * Skin in a new tone, in place: each pixel keeps its ratio to the skin's
 * typical colour (so pores, lips, brows and shading stay), applied to `tone`.
 * False, untouched, if the image has no skin to measure.
 */
export function retonePixels(d: Uint8ClampedArray, tone: RGB): boolean {
  // The skin, not the painted hair or the darkest details.
  const floor = luminanceAt(d, 0.35);
  const mean = medianColor(d, (i) => luminance(d, i) >= floor);
  if (!mean) return false;
  for (let i = 0; i < d.length; i += 4) {
    for (let c = 0; c < 3; c++) d[i + c] = srgbByte(tone[c] * (TO_LINEAR[d[i + c]] / Math.max(1e-4, mean[c])));
  }
  return true;
}

/** The print's colour (linear) at (x, y), in motif cells; rows alternate by half a cell. */
function printAt(x: number, y: number, out: number[], print: PrintPalette): number[] {
  const row = Math.floor(y);
  const fx = x + (row & 1 ? 0.5 : 0) - Math.floor(x + (row & 1 ? 0.5 : 0)) - 0.5;
  const fy = y - row - 0.5;
  const r = Math.hypot(fx, fy);
  const corner = Math.abs(Math.abs(fx) - 0.5) + Math.abs(Math.abs(fy) - 0.5);
  const c =
    r < 0.1 ? print.eye : r < 0.2 ? print.ring : r < 0.235 ? print.round : r < 0.27 ? print.ring : r < 0.36 ? print.round : corner < 0.13 ? print.diamond : print.ground;
  out[0] = c[0];
  out[1] = c[1];
  out[2] = c[2];
  return out;
}

const TEXEL_SAMPLES = [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]] as const;
const sample = [0, 0, 0];

/** The print averaged over a texel (4 samples), so its edges stay soft at any size. */
function printTexel(x: number, y: number, cell: number, out: number[], print: PrintPalette): number[] {
  const s = sample;
  out[0] = out[1] = out[2] = 0;
  for (const [ox, oy] of TEXEL_SAMPLES) {
    printAt((x + ox) / cell, (y + oy) / cell, s, print);
    out[0] += s[0] / 4;
    out[1] += s[1] / 4;
    out[2] += s[2] / 4;
  }
  return out;
}

/**
 * The outfit as a teal jacket over a printed blouse, in place: the dark cloth
 * (the suit) takes `jacket`, the light (the shirt) takes the print, both
 * keeping the original's folds and seams. False, untouched, if either cloth is missing.
 */
export function redressPixels(d: Uint8ClampedArray, width: number, jacket: RGB, print: PrintPalette): boolean {
  const suit = medianColor(d, (i) => luminance(d, i) < 0.3);
  const shirt = medianColor(d, (i) => luminance(d, i) > 0.62);
  if (!suit || !shirt) return false;
  // About 22 motifs across a 1024 texture.
  const cell = width / 46;
  const colour = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) {
    const blouse = smoothstep(luminance(d, i), 0.38, 0.55);
    const p = i / 4;
    // Only where the blouse shows: elsewhere the print is weighted by 0.
    if (blouse > 0) printTexel(p % width, Math.floor(p / width), cell, colour, print);
    for (let c = 0; c < 3; c++) {
      const v = TO_LINEAR[d[i + c]];
      const out = (1 - blouse) * jacket[c] * (v / Math.max(1e-4, suit[c])) + blouse * colour[c] * Math.min(1.15, v / Math.max(1e-4, shirt[c]));
      d[i + c] = srgbByte(out);
    }
  }
  return true;
}

/** The print as opaque sRGB bytes, two motifs a side (the headband fits one tile across). */
export function printPixels(size: number, print: PrintPalette): Uint8ClampedArray {
  const data = new Uint8ClampedArray(size * size * 4);
  const out = [0, 0, 0];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      printTexel(x, y, size / 2, out, print);
      const i = (y * size + x) * 4;
      data[i] = srgbByte(out[0]);
      data[i + 1] = srgbByte(out[1]);
      data[i + 2] = srgbByte(out[2]);
      data[i + 3] = 255;
    }
  }
  return data;
}
