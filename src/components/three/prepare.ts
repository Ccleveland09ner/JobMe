/**
 * Shader preparation off the main thread. Materials are compiled with
 * renderer.compileAsync, which (with KHR_parallel_shader_compile) lets the
 * driver compile on its own threads while the page stays responsive. Drawing
 * a material whose program isn't ready would instead block the main thread
 * until the driver finishes; on a first visit that was one ~8 s task.
 *
 * Two kinds of work:
 * - A scene round (request): the scene, before its next draw. Only these hold
 *   drawing back, and in practice only the first one does: the building as it
 *   first mounts. Objects waiting on their own preparation are left out.
 *   The first frame also waits for objects queued before it.
 * - An object (prepare): something added on its own, such as a character,
 *   compiled while it stays hidden. The scene keeps drawing; the caller shows
 *   the object once its promise resolves.
 *
 * Without the extension, compileAsync resolves at once and the first draw
 * compiles synchronously, exactly as before.
 */

import type { Camera, Object3D, Scene } from "three";

type Renderer = {
  compileAsync: (scene: Object3D, camera: Camera, targetScene?: Scene | null) => Promise<unknown>;
  render: (scene: Object3D, camera: Camera) => void;
};

/** How `root` is compiled for drawing in `scene`; by default the colour pass only. */
export type Compile<R extends Renderer> = (gl: R, root: Object3D, camera: Camera, scene: Scene) => Promise<unknown>;

const colourPass = <R extends Renderer>(gl: R, root: Object3D, camera: Camera, scene: Scene) =>
  gl.compileAsync(root, camera, scene);

export class ScenePreparation<R extends Renderer = Renderer> {
  private requested = true;
  private busy = false;
  private drawn = false;
  /**
   * Objects queued before the first frame (the characters): it waits for them
   * too. A character is never culled, so its first draw uploads its textures,
   * a second or more here; in the first frame that is under the loading screen,
   * not on the user's first click.
   */
  private early = 0;
  private queue: { root: Object3D; done: () => void }[] = [];

  constructor(private readonly compile: Compile<R> = colourPass) {}

  /** New visible materials are in the scene: compile them before the next draw. */
  request() {
    this.requested = true;
  }

  /** Compile `root` (hidden by the caller) without holding the scene's drawing back. */
  prepare(root: Object3D): Promise<void> {
    const early = !this.drawn;
    if (early) this.early++;
    return new Promise((resolve) =>
      this.queue.push({
        root,
        done: () => {
          if (early) this.early--;
          resolve();
        },
      }),
    );
  }

  /** One frame: start whatever is due, and draw unless a scene round is running. True for the first frame drawn. */
  frame(gl: R, scene: Scene, camera: Camera, invalidate: () => void): boolean {
    if (this.requested && !this.busy) {
      this.requested = false;
      this.busy = true;
      void withoutWaiting(scene, () => this.compile(gl, scene, camera, scene))
        .catch(() => undefined) // a failed compile surfaces at draw time, as it always did
        .finally(() => {
          this.busy = false;
          invalidate();
        });
    }
    // At once, alongside any scene round: a character ready by the first frame
    // is shown under the loading screen, not drawn for the first time later on.
    for (const { root, done } of this.queue.splice(0)) {
      void this.compile(gl, root, camera, scene)
        .catch(() => undefined)
        .finally(() => {
          done();
          invalidate();
        });
    }
    if (this.busy || (!this.drawn && this.early > 0)) return false;
    gl.render(scene, camera);
    if (this.drawn) return false;
    this.drawn = true;
    return true;
  }
}

/** Marks an object waiting on its own preparation (showWhenPrepared): scene rounds leave it out. */
const WAITING = "prepareWaiting";

/**
 * Runs `start` with every waiting object taken out of the scene graph, and puts
 * them straight back: compileAsync collects what to compile synchronously, and
 * it walks hidden objects too.
 */
function withoutWaiting<T>(scene: Object3D, start: () => T): T {
  const taken: { parent: Object3D; index: number; child: Object3D }[] = [];
  scene.traverse((o) => {
    if (o !== scene && o.userData[WAITING] && o.parent) taken.push({ parent: o.parent, index: o.parent.children.indexOf(o), child: o });
  });
  // Deepest and last first, so the recorded indices stay right as they go and come back.
  for (const t of [...taken].reverse()) t.parent.children.splice(t.index, 1);
  try {
    return start();
  } finally {
    for (const t of taken) t.parent.children.splice(t.index, 0, t.child);
  }
}

type Preparer = Pick<ScenePreparation, "request" | "prepare">;
const preparations = new WeakMap<Scene, Preparer>();

export function registerPreparation(scene: Scene, preparation: Preparer) {
  preparations.set(scene, preparation);
  return () => {
    if (preparations.get(scene) === preparation) preparations.delete(scene);
  };
}

/** Ask the scene's preparer (if it has one) to compile the whole scene before its next draw. */
export function requestPreparation(scene: Scene) {
  preparations.get(scene)?.request();
}

/**
 * Compile `root` for `scene` while the caller keeps it hidden; resolves when it
 * can be shown without waiting on the driver (at once for a scene without a preparer).
 */
export function prepareObject(scene: Scene, root: Object3D): Promise<void> {
  return preparations.get(scene)?.prepare(root) ?? Promise.resolve();
}

/** Hide `root` until it is prepared for `scene` (prepareObject), then show it and call `shown`. */
export function showWhenPrepared(scene: Scene, root: Object3D, shown: () => void) {
  root.visible = false;
  root.userData[WAITING] = true;
  void prepareObject(scene, root).then(() => {
    delete root.userData[WAITING];
    root.visible = true;
    shown();
  });
}
