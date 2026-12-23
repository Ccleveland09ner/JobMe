/**
 * Detail textures for the building's finishes (finishes.ts), drawn in code:
 * grey maps that multiply a palette colour (and bump it), so the colours stay
 * the palette's. Seeded, so every visit draws the same (detailPixels.ts). Each
 * is made on first use and shared (never mutate one), and each has a real
 * size: box UVs are in metres (shapes.ts), so a texture keeps one scale on
 * every surface.
 *
 * The pixels are painted off the main thread (pixelJobs.ts). Until they
 * arrive a texture is plain white; scene preparation waits for them, so none
 * is drawn before then.
 */

import * as THREE from "three";

import { clamp01, detailSize, greyBytes, smooth, type DetailTexture } from "./detailPixels";
import { paintPixels } from "./pixelJobs";

export { detailPixels, type DetailTexture } from "./detailPixels";

function greyTexture(size: number, data: Uint8Array): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  // Linear greys: they scale the colour, they aren't colours.
  texture.colorSpace = THREE.NoColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

const textures = new Map<DetailTexture, THREE.DataTexture>();

export function detailTexture(name: DetailTexture): THREE.DataTexture {
  let texture = textures.get(name);
  if (!texture) {
    const { size, metres } = detailSize(name);
    const made = greyTexture(size, new Uint8Array(size * size * 4).fill(255));
    made.wrapS = made.wrapT = THREE.RepeatWrapping;
    made.repeat.setScalar(1 / metres);
    made.anisotropy = 8;
    paintPixels(
      () => ({ kind: "detail", name }),
      (pixels) => {
        if (!pixels) return;
        made.image.data = pixels as Uint8Array;
        made.needsUpdate = true;
      },
    );
    texture = made;
    textures.set(name, texture);
  }
  return texture;
}

let shade: THREE.DataTexture | null = null;

/**
 * Darker toward every edge of a face (read on uv1, 0–1 per face): soft
 * shading where walls meet the floor, the ceiling and each other.
 */
export function cornerShadeTexture(): THREE.DataTexture {
  if (shade) return shade;
  const size = 256;
  const values = new Float32Array(size * size);
  const edge = (t: number) => 0.55 + 0.45 * smooth(clamp01(Math.min(t, 1 - t) / 0.07));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) values[y * size + x] = edge((x + 0.5) / size) * edge((y + 0.5) / size);
  }
  shade = greyTexture(size, greyBytes(values));
  shade.channel = 1;
  return shade;
}
