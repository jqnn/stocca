"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { NAVIGATION_START } from "~/lib/navigation-start";

const UPDATE_EVERY_MS = 100;
const GIVE_UP_AFTER_MS = 10_000;

/**
 * Makes pages open on the first click. The React version inside Next.js 15
 * can miss that the code of a page has arrived, and then does not show the
 * page until something else updates (facebook/react#35821). So this component
 * updates itself from the start of a navigation until the page is there.
 *
 * Next.js 16 has the fix: delete this file, `instrumentation-client.ts` and
 * `navigation-start.ts` after the upgrade.
 */
export function NavigationWatch() {
  const [, update] = React.useReducer((count: number) => count + 1, 0);
  const timer = React.useRef<ReturnType<typeof setInterval>>(undefined);
  const pathname = usePathname();

  React.useEffect(() => {
    const start = () => {
      clearInterval(timer.current);
      const giveUpAt = Date.now() + GIVE_UP_AFTER_MS;
      timer.current = setInterval(() => {
        if (Date.now() < giveUpAt) update();
        else clearInterval(timer.current);
      }, UPDATE_EVERY_MS);
    };
    window.addEventListener(NAVIGATION_START, start);
    return () => window.removeEventListener(NAVIGATION_START, start);
  }, []);

  // a new path means that the page is there
  React.useEffect(() => () => clearInterval(timer.current), [pathname]);

  return null;
}
