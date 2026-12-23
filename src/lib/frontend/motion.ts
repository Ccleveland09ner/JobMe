let motionQuery: MediaQueryList | null = null;

/**
 * Whether the viewer asked for less motion: animations snap, turns jump. False on the server.
 * Cheap enough for every frame: one MediaQueryList, whose answer follows the setting.
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  motionQuery ??= window.matchMedia("(prefers-reduced-motion: reduce)");
  return motionQuery.matches;
}
