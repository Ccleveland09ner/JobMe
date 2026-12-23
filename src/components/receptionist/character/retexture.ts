/**
 * New textures for the receptionist, painted from the shared model's own:
 * her skin tone (the painted detail kept, only the tone moved), her outfit
 * (a teal jacket over a printed blouse) and the print itself, which her
 * headband shares. The page reads the model's pixels; the painting
 * (clothPixels.ts) runs off the main thread (three/pixelJobs.ts). Each
 * texture is returned at once and filled in when painted; scene preparation
 * waits for that, and she stays hidden until she is prepared.
 */

import * as THREE from "three";

import { paintPixels } from "@/components/three/pixelJobs";
import type { PixelJob } from "@/components/three/pixelWork";

import type { PrintPalette, RGB } from "./clothPixels";

/** A colour as linear RGB, from CSS. */
function linear(css: string): RGB {
  const c = new THREE.Color(css); // three keeps colours linear
  return [c.r, c.g, c.b];
}

const PRINT: PrintPalette = {
  ground: linear("#b4502c"),
  round: linear("#e2a42d"),
  ring: linear("#f3e5c6"),
  eye: linear("#145f5a"),
  diamond: linear("#f3e5c6"),
};

/** The texture's size, if its pixels can be read here. */
function readable(texture: THREE.Texture): { width: number; height: number } | null {
  const source = texture.image as { width?: number; height?: number } | null;
  if (!source?.width || !source?.height || typeof document === "undefined" || typeof ImageData === "undefined") return null;
  return { width: source.width, height: source.height };
}

/** The texture's pixels, read through a canvas. Throws if they can't be read. */
function pixelsOf(texture: THREE.Texture): Uint8ClampedArray {
  const source = texture.image as CanvasImageSource & { width: number; height: number };
  const canvas = document.createElement("canvas");
  canvas.width = source.width;
  canvas.height = source.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("no 2D canvas");
  ctx.drawImage(source, 0, 0);
  return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
}

/**
 * The same texture settings (UV channel, flip, wrap, colour space) as `texture`,
 * repainted by `paint` once its job is done. Until then, and if there was
 * nothing to repaint, it shows the original.
 */
function repainted(
  texture: THREE.Texture,
  job: (data: Uint8ClampedArray, width: number) => PixelJob,
): THREE.Texture | null {
  const size = readable(texture);
  if (!size) return null;
  const next = texture.clone();
  paintPixels(
    () => job(pixelsOf(texture), size.width),
    (pixels) => {
      if (!pixels) return;
      // Its own Source: a clone shares its original's, and changing that would repaint the interviewer.
      next.source = new THREE.TextureSource(new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, size.width, size.height));
      next.needsUpdate = true;
    },
  );
  return next;
}

/**
 * Skin in a new tone: each pixel keeps its ratio to the skin's typical colour
 * (so pores, lips, brows and shading stay), applied to `tone`.
 */
export function retoneSkin(texture: THREE.Texture, tone: string): THREE.Texture | null {
  const target = linear(tone);
  return repainted(texture, (data) => ({ kind: "retone", data, tone: target }));
}

/**
 * The outfit as a teal jacket over a printed blouse: the dark cloth (the
 * suit) takes `jacket`, the light (the shirt) takes the print, both keeping
 * the original's folds and seams.
 */
export function redressOutfit(texture: THREE.Texture, jacket: string): THREE.Texture | null {
  const cloth = linear(jacket);
  return repainted(texture, (data, width) => ({ kind: "redress", data, width, jacket: cloth, print: PRINT }));
}

/** The print as a tiling texture: two motifs a side (the headband fits one tile across). */
export function printTexture(): THREE.Texture | null {
  if (typeof ImageData === "undefined") return null;
  const size = 256;
  const texture = new THREE.Texture(new ImageData(size, size));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  paintPixels(
    () => ({ kind: "print", size, print: PRINT }),
    (pixels) => {
      if (!pixels) return;
      texture.image = new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, size, size);
      texture.needsUpdate = true;
    },
  );
  return texture;
}
