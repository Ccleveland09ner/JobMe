import { Group, Object3D, Scene, type Camera } from "three";
import { describe, expect, it, vi } from "vitest";

import { prepareObject, registerPreparation, ScenePreparation, showWhenPrepared } from "./prepare";

const scene = new Scene();
const camera = {} as Camera;
const character = new Object3D();

/** A renderer whose compiles finish only when the test says so, in the order they started. */
function fakeRenderer() {
  const done: Array<() => void> = [];
  return {
    compileAsync: vi.fn<(root: unknown, camera: unknown, target?: unknown) => Promise<unknown>>(
      () => new Promise((resolve) => done.push(() => resolve(undefined))),
    ),
    render: vi.fn(),
    finish: async () => {
      done.shift()?.();
      await settle();
    },
  };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("ScenePreparation", () => {
  it("compiles the scene before its first draw, then draws and reports the first frame once", async () => {
    const gl = fakeRenderer();
    const invalidate = vi.fn();
    const prep = new ScenePreparation();

    expect(prep.frame(gl, scene, camera, invalidate)).toBe(false);
    expect(gl.compileAsync).toHaveBeenCalledWith(scene, camera, scene);
    expect(prep.frame(gl, scene, camera, invalidate)).toBe(false); // a frame while the driver is still compiling
    expect(gl.render).not.toHaveBeenCalled();

    await gl.finish();
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(prep.frame(gl, scene, camera, invalidate)).toBe(true);
    expect(prep.frame(gl, scene, camera, invalidate)).toBe(false);
    expect(gl.render).toHaveBeenCalledTimes(2);
    expect(gl.compileAsync).toHaveBeenCalledTimes(1);
  });

  it("compiles an added object while the scene keeps drawing, and resolves once it can be shown", async () => {
    const gl = fakeRenderer();
    const invalidate = vi.fn();
    const prep = new ScenePreparation();
    prep.frame(gl, scene, camera, invalidate);
    await gl.finish();
    prep.frame(gl, scene, camera, invalidate); // the first frame

    let shown = false;
    void prep.prepare(character).then(() => (shown = true));
    prep.frame(gl, scene, camera, invalidate);
    expect(gl.compileAsync).toHaveBeenLastCalledWith(character, camera, scene);
    expect(gl.render).toHaveBeenCalledTimes(2); // not held back
    prep.frame(gl, scene, camera, invalidate);
    expect(gl.render).toHaveBeenCalledTimes(3);
    expect(shown).toBe(false);

    await gl.finish();
    expect(shown).toBe(true);
    expect(invalidate).toHaveBeenCalledTimes(2);
  });

  it("holds drawing back again for a later scene round", async () => {
    const gl = fakeRenderer();
    const prep = new ScenePreparation();
    prep.frame(gl, scene, camera, () => {});
    await gl.finish();
    prep.frame(gl, scene, camera, () => {});
    expect(gl.render).toHaveBeenCalledTimes(1);

    prep.request(); // new visible content
    prep.frame(gl, scene, camera, () => {});
    expect(gl.render).toHaveBeenCalledTimes(1);
    await gl.finish();
    prep.frame(gl, scene, camera, () => {});
    expect(gl.render).toHaveBeenCalledTimes(2);
  });

  it("waits for every pass a custom compile covers (colour and shadow)", async () => {
    const gl = fakeRenderer();
    let shadowsDone: () => void = () => {};
    const shadows = new Promise<void>((resolve) => (shadowsDone = resolve));
    const prep = new ScenePreparation<ReturnType<typeof fakeRenderer>>((r, root, c, s) =>
      Promise.all([r.compileAsync(root, c, s), shadows]),
    );
    prep.frame(gl, scene, camera, () => {});

    await gl.finish(); // colour pass compiled, shadow pass not yet
    prep.frame(gl, scene, camera, () => {});
    expect(gl.render).not.toHaveBeenCalled();

    shadowsDone();
    await settle();
    prep.frame(gl, scene, camera, () => {});
    expect(gl.render).toHaveBeenCalledTimes(1);
  });

  it("still draws, and still shows the object, if a compile fails", async () => {
    const gl = { compileAsync: vi.fn(() => Promise.reject(new Error("lost context"))), render: vi.fn() };
    const prep = new ScenePreparation();
    prep.frame(gl, scene, camera, () => {});
    await settle();
    let shown = false;
    void prep.prepare(character).then(() => (shown = true));
    prep.frame(gl, scene, camera, () => {}); // starts the object
    await settle();
    prep.frame(gl, scene, camera, () => {});
    expect(gl.render).toHaveBeenCalledTimes(1);
    expect(shown).toBe(true);
  });

  it("starts an object's compile at once, alongside the scene round", () => {
    const gl = fakeRenderer();
    const prep = new ScenePreparation();
    void prep.prepare(character);
    prep.frame(gl, scene, camera, () => {});
    expect(gl.compileAsync).toHaveBeenCalledTimes(2);
    expect(gl.compileAsync).toHaveBeenLastCalledWith(character, camera, scene);
    expect(gl.render).not.toHaveBeenCalled();
  });

  it("holds the first frame for objects queued before it, but not a later frame", async () => {
    const gl = fakeRenderer();
    const prep = new ScenePreparation();
    void prep.prepare(character);
    prep.frame(gl, scene, camera, () => {});
    await gl.finish(); // the scene round
    expect(prep.frame(gl, scene, camera, () => {})).toBe(false);
    expect(gl.render).not.toHaveBeenCalled();
    await gl.finish(); // the object
    expect(prep.frame(gl, scene, camera, () => {})).toBe(true);

    void prep.prepare(new Object3D());
    prep.frame(gl, scene, camera, () => {});
    expect(gl.render).toHaveBeenCalledTimes(2);
  });

  it("leaves objects waiting on their own preparation out of a scene round, and puts them back in place", async () => {
    const own = new Scene();
    const [a, waiting, b] = [new Group(), new Group(), new Group()];
    const inner = new Object3D();
    const nested = new Object3D();
    own.add(a, waiting, b);
    a.add(inner, nested);
    const unregister = registerPreparation(own, new ScenePreparation());
    showWhenPrepared(own, waiting, () => {});
    showWhenPrepared(own, nested, () => {});
    unregister();

    let seen: Object3D[] = [];
    const gl = {
      compileAsync: vi.fn((root: Object3D) => {
        seen = [];
        root.traverse((o) => void seen.push(o));
        return Promise.resolve();
      }),
      render: vi.fn(),
    };
    new ScenePreparation().frame(gl, own, camera, () => {});
    expect(seen).toEqual([own, a, inner, b]);
    expect(own.children).toEqual([a, waiting, b]);
    expect(a.children).toEqual([inner, nested]);
  });
});

describe("showWhenPrepared", () => {
  it("keeps the object hidden until its preparation resolves", async () => {
    const own = new Scene();
    const gl = fakeRenderer();
    const prep = new ScenePreparation();
    const unregister = registerPreparation(own, prep);
    const object = new Object3D();
    const shown = vi.fn();
    showWhenPrepared(own, object, shown);
    expect(object.visible).toBe(false);
    prep.frame(gl, own, camera, () => {}); // the scene round, and the object's compile
    await gl.finish(); // the scene round
    expect(object.visible).toBe(false);
    await gl.finish();
    expect(object.visible).toBe(true);
    expect(prep.frame(gl, own, camera, () => {})).toBe(true); // the first frame, with the object
    expect(object.userData).toEqual({});
    expect(shown).toHaveBeenCalledTimes(1);
    unregister();
  });
});

describe("prepareObject", () => {
  it("resolves at once for a scene without a preparer (nothing to wait for)", async () => {
    await expect(prepareObject(new Scene(), character)).resolves.toBeUndefined();
  });

  it("reaches the registered preparer until it is unregistered", async () => {
    const own = new Scene();
    const prep = new ScenePreparation();
    const spy = vi.spyOn(prep, "prepare");
    const unregister = registerPreparation(own, prep);
    void prepareObject(own, character);
    expect(spy).toHaveBeenCalledWith(character);

    unregister();
    await expect(prepareObject(own, character)).resolves.toBeUndefined();
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
