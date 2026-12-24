"use client";

import type { ReactNode } from "react";

/**
 * Put this between an HTML element and the `children` of a layout.
 *
 * The page is streamed, so `children` may still be loading when React takes
 * over the HTML. If they sit directly in an element such as `<main>`, React
 * 19 restarts that element without going back to its place in the HTML and
 * reports a hydration mismatch that does not exist. A component in between
 * is restarted instead, which works.
 */
export function PageSlot({ children }: { children: ReactNode }) {
  return children;
}
