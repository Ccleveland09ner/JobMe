"use client";

/**
 * Types each word out, holds it, deletes it and moves on to the next; in a
 * loop, or (loop={false}) stopping on the last word with the cursor blinking.
 *
 * Driven by CSS alone: each character and each cursor position has its own
 * step animation, written out below from the timing. So it starts with the
 * server's HTML, before any script, and keeps time while the main thread is
 * busy (opacity animations run on the compositor). Nothing moves as it types:
 * every word is laid out in full from the start, stacked in one place, and
 * typing only reveals characters already in their places (no layout shift).
 * Styles: .typewriter* in globals.css.
 */

import { useId } from "react";

interface TypewriterProps {
  words: string[];
  /** Milliseconds per character typed; deleting runs at twice the speed. */
  speed?: number;
  /** Milliseconds a finished word holds before it is deleted. */
  delayBetweenWords?: number;
  cursor?: boolean;
  /** False: stop on the last word, typed, instead of starting over. */
  loop?: boolean;
}

interface Planned {
  word: string;
  start: number;
  typedAt: number;
  holdEnd: number;
  /** When the next word starts; for a last word that stays, when it is typed. */
  next: number;
  stays: boolean;
}

/** When each word is typed and deleted, in ms from the start. */
export function typewriterTiming(words: string[], speed: number, delayBetweenWords: number, loop = true) {
  const erase = speed / 2;
  let t = 0;
  const plan: Planned[] = words.map((word, j) => {
    const stays = !loop && j === words.length - 1;
    const start = t;
    const typedAt = start + word.length * speed;
    const holdEnd = typedAt + delayBetweenWords;
    const next = stays ? typedAt : holdEnd + word.length * erase + speed;
    t = next;
    return { word, start, typedAt, holdEnd, next, stays };
  });
  return { plan, erase, period: t, lastTyped: plan[plan.length - 1].typedAt };
}

const BLINK = 500;

type Span = [on: number, off: number];

/** Step keyframes: opacity 1 within the spans, 0 outside; an open-ended (Infinity) span stays on at 100%. */
function keyframes(name: string, spans: Span[], period: number): string {
  const at = new Map<string, number>([["0", 0]]);
  const pct = (ms: number) => String(+((Math.min(ms, period) / period) * 100).toFixed(4));
  for (const [on, off] of spans) {
    at.set(pct(on), 1);
    if (Number.isFinite(off)) at.set(pct(off), 0); // off at the very end too: the next position takes over
  }
  if (!at.has("100")) at.set("100", [...at.values()].at(-1) ?? 0);
  return `@keyframes ${name}{${[...at].map(([p, v]) => `${p}%{opacity:${v}}`).join("")}}`;
}

/** The blinking within [from, to): on first. */
function blinking(from: number, to: number): Span[] {
  const spans: Span[] = [];
  for (let t = from; t < to; t += 2 * BLINK) spans.push([t, Math.min(t + BLINK, to)]);
  return spans;
}

export function Typewriter({ words, speed = 100, delayBetweenWords = 2000, cursor = true, loop = true }: TypewriterProps) {
  const id = `tw${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const { plan, erase, period } = typewriterTiming(words, speed, delayBetweenWords, loop);
  const run = `${period}ms step-end both${loop ? " infinite" : ""}`;
  const rules: string[] = [];

  const layers = plan.map(({ word, start, typedAt, holdEnd, next, stays }, j) => {
    const n = word.length;
    // Character i shows from its keystroke until its deletion.
    const charOn = (i: number): Span => [start + (i + 1) * speed, stays ? Infinity : holdEnd + (n - i) * erase];
    // The cursor at position k (after k characters): while typing, holding, then deleting.
    const caretAt = (k: number): Span[] => {
      if (k === n) return stays ? [] : [...blinking(typedAt, holdEnd), [holdEnd, holdEnd + erase]];
      const back: Span = [holdEnd + (n - k) * erase, k === 0 ? next : holdEnd + (n - k + 1) * erase];
      return [[start + k * speed, start + (k + 1) * speed], ...(stays ? [] : [back])];
    };
    const caret = (k: number) => {
      if (!cursor) return null;
      const name = `${id}c${j}_${k}`;
      rules.push(keyframes(name, caretAt(k), period));
      // A word that stays: its cursor blinks at the end once it is typed, for good.
      const animation = stays && k === n ? `${name} ${run}, typewriter-blink ${2 * BLINK}ms step-end ${typedAt}ms infinite` : `${name} ${run}`;
      return <span className="typewriter-caret" style={{ animation }} />;
    };

    let i = 0;
    return (
      <span key={j} aria-hidden="true" className="typewriter-layer">
        <span className="typewriter-mark">{caret(0)}</span>
        {word.split(/(\s+)/).map((token, t) => {
          if (/^\s+$/.test(token)) {
            const spaces = [...token].map(() => caret(++i));
            return (
              <span key={t} className="typewriter-space">
                {token}
                {spaces}
              </span>
            );
          }
          return (
            <span key={t} className="typewriter-word">
              {[...token].map((char) => {
                const index = i++;
                const name = `${id}t${j}_${index}`;
                rules.push(keyframes(name, [charOn(index)], period));
                return (
                  <span key={index} className="typewriter-char" style={{ animation: `${name} ${run}` }}>
                    {char}
                    {caret(index + 1)}
                  </span>
                );
              })}
            </span>
          );
        })}
      </span>
    );
  });

  return (
    <span className="typewriter">
      <style>{rules.join("")}</style>
      {layers}
      <span className="sr-only">{words.join(" ")}</span>
    </span>
  );
}
