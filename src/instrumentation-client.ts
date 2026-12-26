import { NAVIGATION_START } from "~/lib/navigation-start";

/**
 * Next.js calls this in the browser whenever the router starts to open another
 * page, for links as well as for `router.push` and the back button.
 * @see https://nextjs.org/docs/app/api-reference/file-conventions/instrumentation-client
 */
export function onRouterTransitionStart() {
  window.dispatchEvent(new Event(NAVIGATION_START));
}
