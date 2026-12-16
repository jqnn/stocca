import { describe, expect, it } from "vitest";
import { TRPCError } from "@trpc/server";
import { z, type ZodError } from "zod";
import { bearerToken, generateApiKey, hashApiKey } from "~/server/api-keys";
import {
  errorFromException,
  matchRoute,
  ROUTES,
  segmentsOf,
} from "~/server/rest";

describe("matchRoute", () => {
  it("matches literal paths and parameters", () => {
    const match = matchRoute("GET", ["articles", "12"]);
    expect(match).not.toBeTypeOf("string");
    if (typeof match === "string") return;
    expect(match.route.path).toBe("articles/:id");
    expect(match.params).toEqual(["12"]);
  });

  it("prefers literal segments over parameters", () => {
    const match = matchRoute("GET", ["articles", "by-code", "IT-00042"]);
    if (typeof match === "string") throw new Error(match);
    expect(match.route.path).toBe("articles/by-code/:code");
    expect(match.params).toEqual(["IT-00042"]);
  });

  it("tells unknown paths from wrong methods", () => {
    expect(matchRoute("GET", ["nope"])).toBe("NOT_FOUND");
    expect(matchRoute("DELETE", ["articles"])).toBe("METHOD_NOT_ALLOWED");
    expect(matchRoute("GET", [])).toBe("NOT_FOUND");
  });

  it("has no two routes for the same method and path", () => {
    const keys = ROUTES.map((route) => `${route.method} ${route.path}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("segmentsOf", () => {
  it("splits before decoding", () => {
    expect(
      segmentsOf("http://x/api/v1/articles/by-code/A%2FB%20C?warehouseId=1"),
    ).toEqual(["articles", "by-code", "A/B C"]);
    expect(segmentsOf("http://x/api/v1")).toEqual([]);
    expect(segmentsOf("http://x/api/v1/")).toEqual([]);
  });
});

describe("errorFromException", () => {
  it("maps tRPC codes to HTTP statuses and keeps machine-readable messages", async () => {
    const response = errorFromException(
      new TRPCError({ code: "CONFLICT", message: "RESERVATION_CLOSED" }),
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: { code: "CONFLICT", message: "RESERVATION_CLOSED" },
    });
    expect(
      errorFromException(new TRPCError({ code: "FORBIDDEN" })).status,
    ).toBe(403);
    expect(
      errorFromException(new TRPCError({ code: "NOT_FOUND" })).status,
    ).toBe(404);
  });

  it("lists validation issues", async () => {
    const parsed = z.object({ quantity: z.number() }).safeParse({});
    const cause = parsed.error as ZodError;
    const response = errorFromException(
      new TRPCError({ code: "BAD_REQUEST", cause }),
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as {
      error: { issues: { path: string }[] };
    };
    expect(body.error.issues[0]!.path).toBe("quantity");
  });

  it("hides internal errors", async () => {
    const response = errorFromException(new Error("database password wrong"));
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("password");
  });
});

describe("api keys", () => {
  it("generates prefixed random keys and stores only the hash", () => {
    const a = generateApiKey();
    const b = generateApiKey();
    expect(a.key).toMatch(/^stk_[A-Za-z0-9_-]{32}$/);
    expect(a.key).not.toBe(b.key);
    expect(a.prefix).toBe(a.key.slice(0, 10));
    expect(a.hash).toBe(hashApiKey(a.key));
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("reads bearer tokens", () => {
    expect(bearerToken("Bearer stk_abc")).toBe("stk_abc");
    expect(bearerToken("bearer   stk_abc ")).toBe("stk_abc");
    expect(bearerToken("Basic xyz")).toBeNull();
    expect(bearerToken(null)).toBeNull();
  });
});
