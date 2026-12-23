import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RecruiterRig } from "./recruiterRig";
import type { Speaker } from "./types";

/** A rig on an empty model: no head or clip, but its timing is the real one. */
function rig(reduced = false) {
  return new RecruiterRig(new THREE.Group(), [], reduced);
}

const camera = new THREE.PerspectiveCamera();

describe("RecruiterRig.lively", () => {
  let now = 0;
  beforeEach(() => {
    now = 100;
    vi.spyOn(performance, "now").mockImplementation(() => now * 1000);
    // Blinks every 3 s exactly.
    vi.spyOn(Math, "random").mockReturnValue(0);
  });
  afterEach(() => vi.restoreAllMocks());

  /** Frames at `fps` for `seconds`; whether she was lively after each. */
  function run(r: RecruiterRig, speaker: Speaker, seconds: number, fps = 15) {
    const lively: boolean[] = [];
    for (let i = 0; i < seconds * fps; i++) {
      now += 1 / fps;
      r.update(camera, null, 1 / fps, speaker);
      lively.push(r.lively(speaker));
    }
    return lively;
  }

  it("is lively before her first frame, and while settling into a state", () => {
    const r = rig();
    const idle: Speaker = { state: "idle" };
    expect(r.lively(idle)).toBe(true);
    r.update(camera, null, 1 / 30, idle);
    expect(r.lively(idle)).toBe(true);
    now += 1.01;
    expect(r.lively(idle)).toBe(false);
  });

  it("asks for the full rate only around blinks while idle", () => {
    const r = rig();
    const idle: Speaker = { state: "idle" };
    r.update(camera, null, 0, idle);
    const lively = run(r, idle, 12);
    const share = lively.filter(Boolean).length / lively.length;
    // Settling (1 s), then a blink every 3 s: well under a fifth of the time.
    expect(share).toBeGreaterThan(0);
    expect(share).toBeLessThan(0.2);
  });

  it("is lively throughout speech", () => {
    const r = rig();
    const speaking: Speaker = { state: "speaking" };
    expect(run(r, speaking, 5).every(Boolean)).toBe(true);
  });

  it("is lively as soon as the state or the look-at point changes, before a frame sees it", () => {
    const r = rig();
    const idle: Speaker = { state: "idle" };
    r.update(camera, null, 0, idle);
    now += 5;
    vi.spyOn(Math, "random").mockReturnValue(0.99);
    r.update(camera, null, 0, idle);
    now += 1.5;
    expect(r.lively(idle)).toBe(false);

    expect(r.lively({ state: "listening" })).toBe(true);
    const looking: Speaker = { state: "idle", lookAt: [1, 1, 1] };
    expect(r.lively(looking)).toBe(true);
    r.update(camera, null, 0, looking);
    now += 0.5;
    expect(r.lively(looking)).toBe(true);
    now += 0.6;
    expect(r.lively(looking)).toBe(false);
  });

  it("with reduced motion, is still between changes: no blinks", () => {
    const r = rig(true);
    const idle: Speaker = { state: "idle" };
    r.update(camera, null, 0, idle);
    const lively = run(r, idle, 12);
    // Only the first second, settling.
    expect(lively.slice(15).some(Boolean)).toBe(false);
  });
});
