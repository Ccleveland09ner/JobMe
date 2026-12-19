"use client";

/**
 * The first thing a visit shows, in the server's HTML: white words typed over
 * black while the building gets ready, "Welcome to JobMe" and then "Ready to
 * Ace your next interview?", which stays. The typing is CSS (ui/typewriter.tsx),
 * so it starts before any script and stays smooth while the scene loads.
 *
 * Once the building's first frame is drawn and the second line has been read,
 * it opens from the centre onto the scene (.loading-screen in globals.css) and
 * is gone. Later navigation never shows it: the building stays, drawn, for the
 * whole visit.
 */

import { useEffect, useRef, useState } from "react";

import { Typewriter, typewriterTiming } from "@/components/ui/typewriter";
import { prefersReducedMotion } from "@/lib/frontend/motion";

import { useBuilding } from "./BuildingProvider";

const WORDS = ["Welcome to JobMe", "Ready to Ace your next interview?"];
const SPEED = 50;
const HOLD = 900;
/** The second line, fully typed, stays this long before the screen opens. */
const LINGER_MS = 600;
/** How long the opening takes (globals.css): then the screen is removed. */
const OPENING_MS = 1200;

const { lastTyped } = typewriterTiming(WORDS, SPEED, HOLD, false);

/** Ms until the last line has been typed and read, by the typing's own clock (it started with the first paint). */
function untilRead(screen: HTMLElement | null): number {
  if (!screen || prefersReducedMotion()) return 0;
  const started = screen.getAnimations({ subtree: true }).find((a) => typeof a.startTime === "number")?.startTime;
  const now = document.timeline.currentTime;
  if (typeof started !== "number" || typeof now !== "number") return 0;
  return Math.max(0, started + lastTyped + LINGER_MS - now);
}

export function LoadingScreen() {
  const building = useBuilding();
  const screen = useRef<HTMLDivElement>(null);
  const [leaving, setLeaving] = useState(false);
  const [gone, setGone] = useState(false);
  const ready = building?.sceneShown ?? false;

  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => setLeaving(true), untilRead(screen.current));
    return () => clearTimeout(timer);
  }, [ready]);

  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => setGone(true), OPENING_MS);
    return () => clearTimeout(timer);
  }, [leaving]);

  if (gone) return null;

  return (
    <div
      ref={screen}
      role="status"
      aria-hidden={leaving || undefined}
      data-leaving={leaving || undefined}
      className="loading-screen fixed inset-0 z-[100] grid place-items-center bg-black px-6 text-white"
    >
      <span className="sr-only">Welcome to JobMe. The building is loading.</span>
      <p aria-hidden="true" className="font-display text-balance text-center text-3xl font-semibold leading-tight sm:text-5xl">
        <Typewriter words={WORDS} speed={SPEED} delayBetweenWords={HOLD} loop={false} />
      </p>
    </div>
  );
}
