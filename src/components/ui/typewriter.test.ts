import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Typewriter, typewriterTiming } from "./typewriter";

describe("typewriterTiming", () => {
  it("types, holds, deletes at twice the speed, pauses, then types the next word", () => {
    const { plan, period, lastTyped } = typewriterTiming(["Hi", "Yes"], 100, 1000, false);
    expect(plan[0]).toMatchObject({ start: 0, typedAt: 200, holdEnd: 1200, next: 1400 }); // 2 × 50 ms deleting, 100 ms pause
    expect(plan[1]).toMatchObject({ start: 1400, typedAt: 1700, stays: true });
    expect(lastTyped).toBe(1700);
    expect(period).toBe(1700);
  });

  it("deletes the last word too, and starts over, when it loops", () => {
    const { plan, period } = typewriterTiming(["Hi", "Yes"], 100, 1000);
    expect(plan[1].stays).toBe(false);
    expect(period).toBe(1700 + 1000 + 150 + 100);
  });
});

describe("Typewriter", () => {
  const html = renderToStaticMarkup(
    createElement(Typewriter, { words: ["Hi there", "Yes"], speed: 100, delayBetweenWords: 1000, loop: false }),
  );

  it("lays every word out in full from the start, with each character animated in CSS", () => {
    expect(html.match(/class="typewriter-layer"/g)).toHaveLength(2);
    expect(html.match(/class="typewriter-char"/g)).toHaveLength(7 + 3); // the space is not a box of its own
    expect(html).toContain('<span class="sr-only">Hi there Yes</span>');
  });

  it("writes step keyframes from the timing: the first character on after one keystroke, off as it is deleted", () => {
    // "Hi there": typed by 800, held to 1800, deleted by 2200, a pause; "Yes" typed by 2600, the period.
    const first = /@keyframes tw\w*?t0_0\{[^@]*/.exec(html)?.[0] ?? "";
    expect(first).toContain("0%{opacity:0}");
    expect(first).toContain(`${+((100 / 2600) * 100).toFixed(4)}%{opacity:1}`);
    expect(first).toContain(`${+(((1800 + 8 * 50) / 2600) * 100).toFixed(4)}%{opacity:0}`);
  });

  it("keeps the last word once typed, its cursor blinking for good", () => {
    expect(html).toMatch(/t1_2\{0%\{opacity:0\}[^@]*100%\{opacity:1\}\}/);
    // One cursor at the end: the one before the last character goes as it is typed.
    expect(html).toMatch(/c1_2\{0%\{opacity:0\}[^@]*100%\{opacity:0\}\}/);
    expect(html).toContain("typewriter-blink 1000ms step-end 2600ms infinite");
    expect(html).not.toContain(" infinite;"); // the typing itself runs once
  });
});
