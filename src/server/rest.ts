/**
 * REST API (`/api/v1/...`), documented in docs/API.md.
 *
 * A thin layer over the tRPC procedures: every request is authenticated with
 * an API key (`Authorization: Bearer stk_...`) and runs the same procedure
 * the website uses, as the key's user. Permissions, validation and the
 * booking rules are therefore exactly those of the website.
 */
import "server-only";

import { TRPCError } from "@trpc/server";
import { getHTTPStatusCodeFromError } from "@trpc/server/http";
import { ZodError } from "zod";
import { createCaller } from "~/server/api/root";
import { db } from "~/server/db";
import { authenticateApiKey, bearerToken } from "~/server/api-keys";
import { consumeRateLimit, rateLimitHeaders } from "~/server/rate-limit";
import { getSettings } from "~/server/settings";

type Caller = ReturnType<typeof createCaller>;
type Method = "GET" | "POST";

type HandlerArgs = {
  api: Caller;
  /** Values of the `:name` segments, in order. */
  params: string[];
  query: URLSearchParams;
  body: unknown;
  key: { id: number; readOnly: boolean; userId: number; userName: string };
};

type Route = {
  method: Method;
  /** Path below `/api/v1`, e.g. "articles/:id". */
  path: string;
  /** HTTP status of a successful response. */
  status?: number;
  handler: (args: HandlerArgs) => Promise<unknown>;
};

// --- request helpers ------------------------------------------------------

function str(query: URLSearchParams, name: string) {
  const value = query.get(name);
  return value === null || value === "" ? undefined : value;
}

/** A number, or the raw text so validation reports it. */
function int(query: URLSearchParams, name: string): number | undefined {
  const value = str(query, name);
  if (value === undefined) return undefined;
  return /^-?\d+$/.test(value) ? Number(value) : (value as unknown as number);
}

function bool(query: URLSearchParams, name: string): boolean | undefined {
  const value = str(query, name);
  if (value === undefined) return undefined;
  if (value === "true" || value === "1") return true;
  if (value === "false" || value === "0") return false;
  return value as unknown as boolean;
}

function id(value: string | undefined) {
  return /^\d+$/.test(value ?? "") ? Number(value) : -1;
}

function object(body: unknown): Record<string, unknown> {
  if (body === undefined || body === null) return {};
  if (typeof body !== "object" || Array.isArray(body)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "The body must be a JSON object",
    });
  }
  return body as Record<string, unknown>;
}

// --- routes ---------------------------------------------------------------

export const ROUTES: Route[] = [
  {
    method: "GET",
    path: "me",
    handler: async ({ api, key }) => ({
      user: {
        id: key.userId,
        userName: key.userName,
        role: await api.user.getRole(),
      },
      key: { id: key.id, readOnly: key.readOnly },
    }),
  },

  // warehouses
  {
    method: "GET",
    path: "warehouses",
    handler: ({ api, query }) =>
      api.warehouse.list({ includeArchived: bool(query, "includeArchived") }),
  },
  {
    method: "GET",
    path: "warehouses/:id",
    handler: ({ api, params }) => api.warehouse.get({ id: id(params[0]) }),
  },
  {
    method: "GET",
    path: "warehouses/:id/reorder",
    handler: ({ api, params }) =>
      api.stock.reorderList({ warehouseId: id(params[0]) }),
  },

  // articles and stock
  {
    method: "GET",
    path: "articles",
    handler: ({ api, query }) =>
      api.article.list({
        search: str(query, "search"),
        categoryId: int(query, "categoryId"),
        includeInactive: bool(query, "includeInactive"),
      }),
  },
  {
    method: "GET",
    path: "articles/by-code/:code",
    handler: ({ api, params, query }) =>
      api.article.byCode({
        code: params[0] ?? "",
        warehouseId: int(query, "warehouseId"),
      }),
  },
  {
    method: "GET",
    path: "articles/:id",
    handler: ({ api, params }) => api.article.get({ id: id(params[0]) }),
  },
  {
    method: "GET",
    path: "stock",
    handler: ({ api, query }) => {
      const input = {
        warehouseId: int(query, "warehouseId"),
        search: str(query, "search"),
        categoryId: int(query, "categoryId"),
      };
      const date = str(query, "date");
      return date === undefined
        ? api.stock.list({
            ...input,
            filter: str(query, "filter") as "all" | undefined,
          })
        : api.stock.at({ ...input, date });
    },
  },

  // bookings
  {
    method: "GET",
    path: "bookings",
    handler: ({ api, query }) =>
      api.booking.journal({
        warehouseId: int(query, "warehouseId"),
        articleId: int(query, "articleId"),
        userId: int(query, "userId"),
        type: str(query, "type") as "WITHDRAWAL" | undefined,
        stocktakeId: int(query, "stocktakeId"),
        reservationId: int(query, "reservationId"),
        search: str(query, "search"),
        from: str(query, "from"),
        to: str(query, "to"),
        cursor: int(query, "cursor"),
        limit: int(query, "limit"),
      }),
  },
  {
    method: "POST",
    path: "bookings",
    status: 201,
    handler: ({ api, body }) => api.booking.book(object(body) as never),
  },
  {
    method: "POST",
    path: "bookings/:id/reverse",
    status: 201,
    handler: ({ api, params, body }) =>
      api.booking.reverse({ ...object(body), id: id(params[0]) }),
  },
  {
    method: "POST",
    path: "transfers",
    status: 201,
    handler: ({ api, body }) => api.booking.transfer(object(body) as never),
  },

  // kits
  {
    method: "GET",
    path: "kits",
    handler: ({ api, query }) =>
      api.kit.list({
        search: str(query, "search"),
        includeInactive: bool(query, "includeInactive"),
      }),
  },
  {
    method: "GET",
    path: "kits/:id",
    handler: ({ api, params }) => api.kit.get({ id: id(params[0]) }),
  },
  {
    method: "POST",
    path: "kits/:id/book",
    status: 201,
    handler: ({ api, params, body }) =>
      api.kit.book({ ...object(body), kitId: id(params[0]) } as never),
  },

  // reservations
  {
    method: "GET",
    path: "warehouses/:id/reservations",
    handler: ({ api, params, query }) =>
      api.reservation.list({
        warehouseId: id(params[0]),
        status: str(query, "status") as "open" | undefined,
      }),
  },
  {
    method: "GET",
    path: "reservations/:id",
    handler: ({ api, params }) => api.reservation.get({ id: id(params[0]) }),
  },
  {
    method: "POST",
    path: "reservations",
    status: 201,
    handler: ({ api, body }) => api.reservation.create(object(body) as never),
  },
  {
    method: "POST",
    path: "reservations/:id/fulfill",
    handler: ({ api, params, body }) =>
      api.reservation.fulfill({ ...object(body), id: id(params[0]) }),
  },
  {
    method: "POST",
    path: "reservations/:id/cancel",
    handler: ({ api, params }) => api.reservation.cancel({ id: id(params[0]) }),
  },

  // stocktakes (read only: counting is done with a scanner on the website)
  {
    method: "GET",
    path: "warehouses/:id/stocktakes",
    handler: ({ api, params }) =>
      api.stocktake.list({ warehouseId: id(params[0]) }),
  },
  {
    method: "GET",
    path: "stocktakes/:id",
    handler: ({ api, params }) => api.stocktake.get({ id: id(params[0]) }),
  },
];

/**
 * The route for `segments`, its `:name` values, or why there is none.
 * Literal segments win over parameters ("articles/by-code/x" is not "articles/:id").
 */
export function matchRoute(
  method: string,
  segments: string[],
  routes: readonly Route[] = ROUTES,
): { route: Route; params: string[] } | "NOT_FOUND" | "METHOD_NOT_ALLOWED" {
  let pathMatched = false;
  for (const route of routes) {
    const parts = route.path.split("/");
    if (parts.length !== segments.length) continue;
    const params: string[] = [];
    const matches = parts.every((part, index) => {
      const segment = segments[index] ?? "";
      if (part.startsWith(":")) {
        params.push(segment);
        return segment !== "";
      }
      return part === segment;
    });
    if (!matches) continue;
    pathMatched = true;
    if (route.method === method) return { route, params };
  }
  return pathMatched ? "METHOD_NOT_ALLOWED" : "NOT_FOUND";
}

// --- responses ------------------------------------------------------------

export function json(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: {
      ...(body !== undefined && {
        "Content-Type": "application/json; charset=utf-8",
      }),
      "Cache-Control": "no-store",
      ...headers,
    },
  });
}

function errorResponse(
  status: number,
  code: string,
  message: string,
  extra: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) {
  return json(status, { error: { code, message, ...extra } }, headers);
}

/** Maps an error of a procedure to an HTTP response. */
export function errorFromException(error: unknown) {
  if (error instanceof TRPCError) {
    const status = getHTTPStatusCodeFromError(error);
    if (error.cause instanceof ZodError) {
      return errorResponse(400, "BAD_REQUEST", "Invalid input", {
        issues: error.cause.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }
    if (status >= 500) {
      console.error("[api] Request failed:", error);
      return errorResponse(500, "INTERNAL_SERVER_ERROR", "Internal error");
    }
    // the message is a machine-readable code such as INSUFFICIENT_STOCK,
    // or tRPC's generic text for the code
    return errorResponse(status, error.code, error.message);
  }
  console.error("[api] Request failed:", error);
  return errorResponse(500, "INTERNAL_SERVER_ERROR", "Internal error");
}

/** Path segments below `/api/v1`, split before decoding ("a%2Fb" stays one). */
export function segmentsOf(url: string) {
  const path = new URL(url).pathname.replace(/^\/api\/v1\/?/, "");
  return path
    .split("/")
    .filter((segment) => segment !== "")
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    });
}

/** Handles one request below `/api/v1`. */
export async function handleRestRequest(request: Request) {
  const segments = segmentsOf(request.url);
  const settings = await getSettings(db);
  if (!settings.apiEnabled) {
    return errorResponse(
      503,
      "API_DISABLED",
      "The REST API is switched off in the settings",
    );
  }

  const token = bearerToken(request.headers.get("authorization"));
  const key = token ? await authenticateApiKey(db, token) : null;
  if (!key) {
    return errorResponse(
      401,
      "UNAUTHORIZED",
      "Missing, invalid, expired or revoked API key",
      {},
      { "WWW-Authenticate": 'Bearer realm="stocca"' },
    );
  }

  const limit = await consumeRateLimit(db, "api", `key:${key.id}`);
  const limitHeaders = rateLimitHeaders(limit);
  if (!limit.allowed) {
    return errorResponse(
      429,
      "TOO_MANY_REQUESTS",
      "Rate limit exceeded",
      {},
      limitHeaders,
    );
  }

  const match = matchRoute(request.method, segments);
  if (match === "NOT_FOUND") {
    return errorResponse(
      404,
      "NOT_FOUND",
      "Unknown endpoint",
      {},
      limitHeaders,
    );
  }
  if (match === "METHOD_NOT_ALLOWED") {
    return errorResponse(
      405,
      "METHOD_NOT_ALLOWED",
      "Method not allowed",
      {},
      limitHeaders,
    );
  }
  if (key.readOnly && match.route.method !== "GET") {
    return errorResponse(
      403,
      "READ_ONLY_KEY",
      "This API key may only read",
      {},
      limitHeaders,
    );
  }

  let body: unknown = undefined;
  if (match.route.method === "POST") {
    const text = await request.text();
    if (text.trim() !== "") {
      try {
        body = JSON.parse(text);
      } catch {
        return errorResponse(
          400,
          "BAD_REQUEST",
          "The body is not valid JSON",
          {},
          limitHeaders,
        );
      }
    }
  }

  const api = createCaller({
    db,
    headers: request.headers,
    session: {
      user: {
        id: String(key.user.id),
        userName: key.user.userName,
        displayName: key.user.displayName,
        email: key.user.email,
        image: key.user.image,
      },
      // valid for this request only
      expires: new Date(Date.now() + 60_000).toISOString(),
    },
  });

  try {
    const result = await match.route.handler({
      api,
      params: match.params,
      query: new URL(request.url).searchParams,
      body,
      key: {
        id: key.id,
        readOnly: key.readOnly,
        userId: key.user.id,
        userName: key.user.userName,
      },
    });
    return json(match.route.status ?? 200, result ?? null, limitHeaders);
  } catch (error) {
    const response = errorFromException(error);
    for (const [name, value] of Object.entries(limitHeaders)) {
      response.headers.set(name, value);
    }
    return response;
  }
}
