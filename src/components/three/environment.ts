/**
 * Studio lighting for physically based materials, generated from three's
 * RoomEnvironment (no HDR file). Cached per renderer; applied per material.
 *
 * prepareStudioEnvironment builds it without stalling the page: it first
 * compiles every program the PMREM pass will use with compileAsync (the
 * driver compiles them on its own threads), and only then renders the pass.
 * Built synchronously instead, the pass waited on the driver for each program
 * (about a second on a first visit to an integrated-GPU laptop).
 */

import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/** The blur PMREMGenerator.fromScene applies, as every caller has used. */
const SIGMA = 0.04;
/** fromScene's default output size. */
const SIZE = 256;

const cache = new WeakMap<THREE.WebGLRenderer, THREE.Texture>();
const pending = new WeakMap<THREE.WebGLRenderer, Promise<THREE.Texture>>();

/** The environment, built now (synchronously) if prepareStudioEnvironment hasn't finished it. */
export function studioEnvironment(gl: THREE.WebGLRenderer): THREE.Texture {
  let texture = cache.get(gl);
  if (!texture) {
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    texture = pmrem.fromScene(room, SIGMA).texture;
    room.dispose();
    pmrem.dispose();
    cache.set(gl, texture);
  }
  return texture;
}

/** The environment, built once its programs are compiled. The same promise every call (React's `use`). */
export function prepareStudioEnvironment(gl: THREE.WebGLRenderer): Promise<THREE.Texture> {
  let promise = pending.get(gl);
  if (!promise) {
    promise = build(gl);
    pending.set(gl, promise);
  }
  return promise;
}

async function build(gl: THREE.WebGLRenderer): Promise<THREE.Texture> {
  const done = cache.get(gl);
  if (done) return done;
  const pmrem = new THREE.PMREMGenerator(gl);
  const room = new RoomEnvironment();
  const warm = warmUp(gl, pmrem, room);
  try {
    await warm.compiled;
  } catch {
    // Compiled as it renders instead, as before.
  }
  let texture = cache.get(gl); // built synchronously meanwhile by an early caller
  if (!texture) {
    texture = pmrem.fromScene(room, SIGMA, 0.1, 100, { size: SIZE }).texture;
    cache.set(gl, texture);
  }
  warm.release();
  room.dispose();
  pmrem.dispose();
  return texture;
}

/** PMREMGenerator's internals used here; checked at runtime, so a three upgrade that renames them only loses the warm-up. */
interface PMREMInternals {
  _setSize?: (size: number) => void;
  _allocateTargets?: () => THREE.WebGLRenderTarget;
  _blurMaterial?: THREE.Material | null;
  _ggxMaterial?: THREE.Material | null;
  _lodMeshes?: THREE.Mesh[];
}

/**
 * Starts compiling what fromScene draws, under the state it draws with (a
 * half-float render target, no tone mapping), so the program cache keys match.
 * Keep the stand-ins alive (until release) so their programs aren't freed.
 */
function warmUp(gl: THREE.WebGLRenderer, pmrem: THREE.PMREMGenerator, room: THREE.Scene) {
  const internals = pmrem as unknown as PMREMInternals;
  // Only the background stand-in is ours to free; the blur and GGX stand-ins borrow pmrem's geometry and materials.
  let background: THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicMaterial> | null = null;
  const release = () => {
    background?.geometry.dispose();
    background?.material.dispose();
  };
  if (typeof internals._setSize !== "function" || typeof internals._allocateTargets !== "function") {
    return { compiled: Promise.resolve(), release };
  }

  internals._setSize(SIZE);
  const target = internals._allocateTargets();
  const previousTarget = gl.getRenderTarget();
  const previousToneMapping = gl.toneMapping;
  gl.setRenderTarget(target);
  gl.toneMapping = THREE.NoToneMapping;
  try {
    const cube = new THREE.PerspectiveCamera(90, 1, 0.1, 100);
    const flat = new THREE.OrthographicCamera();
    // fromScene paints the room's background with a back-facing box of this material (same parameters, same program).
    background = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false }),
    );
    const jobs = [gl.compileAsync(room, cube), gl.compileAsync(background, cube)];
    // On the planes they will draw: the driver may specialise a program for its vertex layout at first draw.
    const plane = internals._lodMeshes?.[0]?.geometry;
    for (const material of [internals._blurMaterial, internals._ggxMaterial]) {
      if (material && plane) jobs.push(gl.compileAsync(new THREE.Mesh(plane, material), flat));
    }
    return { compiled: Promise.all(jobs), release };
  } finally {
    gl.setRenderTarget(previousTarget);
    gl.toneMapping = previousToneMapping;
    target.dispose();
  }
}
