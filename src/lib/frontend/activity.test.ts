import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { watchActivity } from "./activity";

/** A window and a document, with a document that can be hidden. */
function page(hidden = false) {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { hidden });
  const hide = (h: boolean) => {
    doc.hidden = h;
    doc.dispatchEvent(new Event("visibilitychange"));
  };
  return { win, doc, hide, input: (type = "pointermove") => win.dispatchEvent(new Event(type)) };
}

describe("watchActivity", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("goes idle after the idle time without input, and comes back with the next", () => {
    const { win, doc, input } = page();
    const seen: boolean[] = [];
    watchActivity(20_000, (a) => seen.push(a), win, doc);

    vi.advanceTimersByTime(19_999);
    expect(seen).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(seen).toEqual([false]);

    input("keydown");
    expect(seen).toEqual([false, true]);
  });

  it("restarts the countdown with each input, on one timer", () => {
    const { win, doc, input } = page();
    const seen: boolean[] = [];
    watchActivity(20_000, (a) => seen.push(a), win, doc);

    for (let i = 0; i < 30; i++) {
      vi.advanceTimersByTime(1_000);
      input();
    }
    expect(vi.getTimerCount()).toBe(1);
    expect(seen).toEqual([]);
    vi.advanceTimersByTime(20_000);
    expect(seen).toEqual([false]);
  });

  it("is idle while the page is hidden, and active again when it shows", () => {
    const { win, doc, hide, input } = page();
    const seen: boolean[] = [];
    watchActivity(20_000, (a) => seen.push(a), win, doc);

    hide(true);
    expect(seen).toEqual([false]);
    expect(vi.getTimerCount()).toBe(0);
    input();
    expect(seen).toEqual([false]);

    hide(false);
    expect(seen).toEqual([false, true]);
    vi.advanceTimersByTime(20_000);
    expect(seen).toEqual([false, true, false]);
  });

  it("starts idle on a hidden page", () => {
    const { win, doc, hide } = page(true);
    const seen: boolean[] = [];
    watchActivity(20_000, (a) => seen.push(a), win, doc);
    expect(vi.getTimerCount()).toBe(0);
    hide(false);
    expect(seen).toEqual([true]);
  });

  it("poke counts as input", () => {
    const { win, doc } = page();
    const seen: boolean[] = [];
    const watch = watchActivity(20_000, (a) => seen.push(a), win, doc);
    vi.advanceTimersByTime(20_000);
    watch.poke();
    expect(seen).toEqual([false, true]);
  });

  it("stops listening and counting when stopped", () => {
    const { win, doc, input, hide } = page();
    const seen: boolean[] = [];
    watchActivity(20_000, (a) => seen.push(a), win, doc).stop();
    expect(vi.getTimerCount()).toBe(0);
    input();
    hide(true);
    vi.advanceTimersByTime(60_000);
    expect(seen).toEqual([]);
  });
});
