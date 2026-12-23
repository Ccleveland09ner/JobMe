/** Input that shows someone is at the page. */
const INPUT = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"] as const;

export interface ActivityWatch {
  /** Counts as input: restarts the countdown (unless the page is hidden). */
  poke: () => void;
  stop: () => void;
}

/**
 * Tells `onChange` when someone stops using the page (no input for `idleMs`,
 * or the page hidden) and when they come back. Starts active unless the page
 * is hidden; `onChange` is called only on a change. One timer for the whole
 * countdown, not one per event.
 */
export function watchActivity(
  idleMs: number,
  onChange: (active: boolean) => void,
  win: Pick<Window, "addEventListener" | "removeEventListener"> = window,
  doc: Pick<Document, "hidden" | "addEventListener" | "removeEventListener"> = document,
): ActivityWatch {
  let active = !doc.hidden;
  let last = Date.now();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const set = (next: boolean) => {
    if (next === active) return;
    active = next;
    onChange(next);
  };
  const check = () => {
    timer = null;
    const left = last + idleMs - Date.now();
    if (left > 0) timer = setTimeout(check, left);
    else set(false);
  };
  const poke = () => {
    if (doc.hidden) return;
    last = Date.now();
    set(true);
    timer ??= setTimeout(check, idleMs);
  };
  const visibility = () => {
    if (!doc.hidden) return poke();
    if (timer !== null) clearTimeout(timer);
    timer = null;
    set(false);
  };

  for (const type of INPUT) win.addEventListener(type, poke, { passive: true });
  doc.addEventListener("visibilitychange", visibility);
  if (active) timer = setTimeout(check, idleMs);

  return {
    poke,
    stop() {
      for (const type of INPUT) win.removeEventListener(type, poke);
      doc.removeEventListener("visibilitychange", visibility);
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}
