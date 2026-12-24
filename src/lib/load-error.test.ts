import { describe, expect, it } from "vitest";
import {
  errorIdOf,
  isRetryableError,
  loadErrorKind,
  type LoadErrorKind,
} from "~/lib/load-error";

const trpcError = (code: string, errorId: string | null = null) =>
  Object.assign(new Error(code), { data: { code, errorId } });

describe("loadErrorKind", () => {
  it.each<[string, LoadErrorKind]>([
    ["UNAUTHORIZED", "signedOut"],
    ["FORBIDDEN", "forbidden"],
    ["NOT_FOUND", "notFound"],
    ["TOO_MANY_REQUESTS", "rateLimited"],
    ["INTERNAL_SERVER_ERROR", "server"],
  ])("maps %s to %s", (code, kind) => {
    expect(loadErrorKind(trpcError(code))).toBe(kind);
  });

  it("blames the connection only when the request never got through", () => {
    const failedFetch = new TypeError("Failed to fetch");
    expect(loadErrorKind(failedFetch)).toBe("offline");
    expect(loadErrorKind(new Error("x", { cause: failedFetch }))).toBe(
      "offline",
    );
    // e.g. the HTML error page of a reverse proxy
    expect(
      loadErrorKind(new Error("x", { cause: new SyntaxError("<html>") })),
    ).toBe("server");
    expect(loadErrorKind(undefined)).toBe("server");
  });
});

it("only retries what can succeed on a second try", () => {
  expect(isRetryableError(new TypeError("Failed to fetch"))).toBe(true);
  expect(isRetryableError(trpcError("INTERNAL_SERVER_ERROR"))).toBe(true);
  expect(isRetryableError(trpcError("FORBIDDEN"))).toBe(false);
  expect(isRetryableError(trpcError("TOO_MANY_REQUESTS"))).toBe(false);
});

it("reads the error ID of server errors", () => {
  expect(errorIdOf(trpcError("INTERNAL_SERVER_ERROR", "AB12-CD34"))).toBe(
    "AB12-CD34",
  );
  expect(errorIdOf(trpcError("FORBIDDEN"))).toBeNull();
  expect(errorIdOf(null)).toBeNull();
});
