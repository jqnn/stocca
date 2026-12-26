/**
 * REST API and webhooks end to end against a real MySQL/MariaDB: API key
 * authentication, a booking through `/api/v1` and the signed webhook it
 * triggers. Runs only with TEST_DATABASE_URL (see
 * bookings.integration.test.ts).
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { generateApiKey } from "~/server/api-keys";
import { handleRestRequest } from "~/server/rest";
import { resetRateLimits } from "~/server/rate-limit";
import { signature } from "~/server/webhooks";

const url = process.env.TEST_DATABASE_URL;

vi.mock("~/server/db", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return {
    db: new PrismaClient({ datasourceUrl: process.env.TEST_DATABASE_URL }),
  };
});

type Received = { headers: Record<string, unknown>; body: string };

describe.skipIf(!url)("REST API and webhooks (database)", () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const suffix = `api${Date.now().toString(36)}`;
  let warehouseId: number;
  let articleId: number;
  let key: string;
  let readOnlyKey: string;
  let revokedKey: string;
  let previousApiEnabled: unknown;
  let server: Server;
  const received: Received[] = [];

  const call = (
    method: string,
    path: string,
    options: { key?: string | null; body?: unknown } = {},
  ) => {
    const token = options.key === undefined ? key : options.key;
    return handleRestRequest(
      new Request(`http://localhost/api/v1/${path}`, {
        method,
        headers: {
          ...(token && { Authorization: `Bearer ${token}` }),
          ...(options.body !== undefined && {
            "Content-Type": "application/json",
          }),
        },
        body:
          options.body === undefined ? undefined : JSON.stringify(options.body),
      }),
    );
  };

  const setApiEnabled = (value: boolean) =>
    db.setting.upsert({
      where: { key: "apiEnabled" },
      create: { key: "apiEnabled", value },
      update: { value },
    });

  beforeAll(async () => {
    resetRateLimits();
    previousApiEnabled = (
      await db.setting.findUnique({ where: { key: "apiEnabled" } })
    )?.value;

    const method =
      (await db.authMethod.findFirst({ where: { type: "LOCAL" } })) ??
      (await db.authMethod.create({
        data: { description: `local-${suffix}` },
      }));
    const user = await db.user.create({
      data: {
        userName: `api-${suffix}`,
        authMethodId: method.id,
        role: "ADMINISTRATOR",
      },
    });
    warehouseId = (
      await db.warehouse.create({ data: { name: `API ${suffix}` } })
    ).id;
    const category = await db.category.create({
      data: { name: `API ${suffix}` },
    });
    articleId = (
      await db.article.create({
        data: {
          code: `${suffix}-mouse`,
          name: `Mouse ${suffix}`,
          categoryId: category.id,
        },
      })
    ).id;
    await db.stock.create({
      data: { articleId, warehouseId, quantity: 6, minQuantity: 5 },
    });

    const createKey = async (data: {
      readOnly?: boolean;
      revoked?: boolean;
    }) => {
      const generated = generateApiKey();
      await db.apiKey.create({
        data: {
          name: "test",
          prefix: generated.prefix,
          hash: generated.hash,
          userId: user.id,
          readOnly: data.readOnly ?? false,
          revokedAt: data.revoked ? new Date() : null,
        },
      });
      return generated.key;
    };
    key = await createKey({});
    readOnlyKey = await createKey({ readOnly: true });
    revokedKey = await createKey({ revoked: true });

    server = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk: Buffer) => (body += chunk.toString()));
      request.on("end", () => {
        received.push({ headers: request.headers, body });
        response.writeHead(204).end();
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const { port } = server.address() as AddressInfo;
    await db.webhook.create({
      data: {
        name: `hook-${suffix}`,
        url: `http://127.0.0.1:${port}/hook`,
        format: "JSON",
        secret: "s3cret",
        events: ["booking.created", "stock.below_minimum"],
        warehouseId,
      },
    });
  });

  afterAll(async () => {
    await db.webhook.deleteMany({ where: { warehouseId } });
    if (previousApiEnabled === undefined) {
      await db.setting.deleteMany({ where: { key: "apiEnabled" } });
    } else {
      await setApiEnabled(previousApiEnabled as boolean);
    }
    await new Promise((resolve) => server.close(resolve));
    await db.$disconnect();
  });

  it("answers 503 while the API is switched off", async () => {
    await setApiEnabled(false);
    const response = await call("GET", "me");
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      error: { code: "API_DISABLED" },
    });
    await setApiEnabled(true);
  });

  it("rejects missing, unknown and revoked keys", async () => {
    expect((await call("GET", "me", { key: null })).status).toBe(401);
    expect((await call("GET", "me", { key: "stk_nope" })).status).toBe(401);
    expect((await call("GET", "me", { key: revokedKey })).status).toBe(401);
  });

  it("reads with a valid key", async () => {
    const me = await call("GET", "me");
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({
      user: { userName: `api-${suffix}`, role: "ADMINISTRATOR" },
      key: { readOnly: false },
    });

    const byCode = await call(
      "GET",
      `articles/by-code/${suffix}-mouse?warehouseId=${warehouseId}`,
    );
    expect(byCode.status).toBe(200);
    expect(await byCode.json()).toMatchObject({ id: articleId });

    expect((await call("GET", "articles/999999999")).status).toBe(404);
    expect((await call("GET", "nope")).status).toBe(404);
  });

  it("validates input", async () => {
    const response = await call("POST", "bookings", {
      body: { type: "WITHDRAWAL", articleId, warehouseId, quantity: -1 },
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as {
      error: { issues: { path: string }[] };
    };
    expect(body.error.issues.map((issue) => issue.path)).toContain("quantity");

    const invalidJson = await handleRestRequest(
      new Request("http://localhost/api/v1/bookings", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}` },
        body: "{",
      }),
    );
    expect(invalidJson.status).toBe(400);
  });

  it("does not let read-only keys write", async () => {
    expect((await call("GET", "me", { key: readOnlyKey })).status).toBe(200);
    const response = await call("POST", "bookings", {
      key: readOnlyKey,
      body: { type: "WITHDRAWAL", articleId, warehouseId, quantity: 1 },
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      error: { code: "READ_ONLY_KEY" },
    });
  });

  it("books and sends signed webhooks", async () => {
    const response = await call("POST", "bookings", {
      body: {
        type: "WITHDRAWAL",
        articleId,
        warehouseId,
        quantity: 2,
        recipientName: "Sales",
        ticket: "INC-1",
      },
    });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ stockAfter: 4 });

    // 6 → 4 crosses the minimum of 5: booking.created + stock.below_minimum
    await vi.waitFor(() => expect(received).toHaveLength(2), {
      timeout: 5_000,
    });
    const events = received.map(
      (entry) => (JSON.parse(entry.body) as { event: string }).event,
    );
    expect(events.sort()).toEqual(["booking.created", "stock.below_minimum"]);
    for (const entry of received) {
      expect(entry.headers["x-stocca-signature"]).toBe(
        signature("s3cret", entry.body),
      );
    }
    const booking = JSON.parse(
      received.find((entry) => entry.body.includes("booking.created"))!.body,
    ) as { data: Record<string, unknown> };
    expect(booking.data).toMatchObject({
      articleId,
      warehouseId,
      quantity: -2,
      ticket: "INC-1",
      recipient: "Sales",
    });

    // the result is stored once the receiver has answered
    await vi.waitFor(
      async () => {
        const hook = await db.webhook.findFirstOrThrow({
          where: { warehouseId },
        });
        expect(hook.lastStatus).toBe(204);
        expect(hook.lastError).toBeNull();
      },
      { timeout: 5_000 },
    );

    const journal = await call(
      "GET",
      `bookings?warehouseId=${warehouseId}&search=INC-1`,
    );
    expect(journal.status).toBe(200);
    const page = (await journal.json()) as { entries: unknown[] };
    expect(page.entries).toHaveLength(1);
  });
});
