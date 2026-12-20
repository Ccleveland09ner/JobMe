/**
 * What the speech bubble (DOM) and its anchor (inside the canvas) share.
 * Kept free of three.js: the bubble is in the building layout, so anything it
 * imports loads before hydration on every page.
 */

export const BUBBLE_ANCHOR = "receptionist:bubble";

/** The tail's tip, from the bubble's bottom-right corner, and how near either end it may slide (CSS px; ReceptionistBubble draws it). */
export const TAIL_TIP = { fromRight: 42, below: 13, edge: 30 } as const;
