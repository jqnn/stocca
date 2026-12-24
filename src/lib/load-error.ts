import type { Translator } from "~/lib/i18n";
import { isRateLimitedError } from "~/lib/rate-limit";

/**
 * Turns a failed request into something the UI can explain: what went wrong,
 * whose fault it is and whether trying again can help. Client-safe.
 */
export type LoadErrorKind =
  /** The request never reached the server. */
  | "offline"
  | "rateLimited"
  | "signedOut"
  | "forbidden"
  | "notFound"
  /** stocca itself failed; carries an error ID (see `errorIdOf`). */
  | "server";

type ErrorData = { code?: unknown; errorId?: unknown };

function dataOf(error: unknown): ErrorData | null {
  if (typeof error !== "object" || error === null) return null;
  const { data } = error as { data?: unknown };
  return typeof data === "object" && data !== null ? data : null;
}

/** `fetch` rejects with a TypeError when there is no connection. */
function isNetworkError(error: unknown) {
  return (
    error instanceof TypeError ||
    (error instanceof Error && error.cause instanceof TypeError)
  );
}

export function loadErrorKind(error: unknown): LoadErrorKind {
  if (isRateLimitedError(error)) return "rateLimited";
  const data = dataOf(error);
  switch (data?.code) {
    case "UNAUTHORIZED":
      return "signedOut";
    case "FORBIDDEN":
      return "forbidden";
    case "NOT_FOUND":
      return "notFound";
  }
  return !data && isNetworkError(error) ? "offline" : "server";
}

/** The ID under which the server logged the error, if it did. */
export function errorIdOf(error: unknown): string | null {
  const id = dataOf(error)?.errorId;
  return typeof id === "string" ? id : null;
}

/** Whether the same request can succeed when it is simply sent again. */
export function isRetryableError(error: unknown) {
  const kind = loadErrorKind(error);
  return kind === "offline" || kind === "server";
}

/** One sentence on the cause, with the error ID when there is one. */
export function describeError(t: Translator, error: unknown) {
  const text = t(`errors.kinds.${loadErrorKind(error)}`);
  const id = errorIdOf(error);
  return id ? `${text} ${t("errors.idInline", { id })}` : text;
}
