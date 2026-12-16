import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebhookFormat } from "@prisma/client";
import {
  buildRequest,
  crossesMinimum,
  deliver,
  eventsOf,
  signature,
  type EventMessage,
} from "~/server/webhooks";
import { createMockDb } from "~/test/trpc";

const message: EventMessage = {
  title: "Entnahme: 2 Stk. Maus",
  text: "Ein Text",
  facts: [["Lager", "Zentrale"]],
  url: "https://stocca.example.com/dashboard/articles/3",
  context: { article: { id: 3, name: "Maus" } },
};

describe("eventsOf", () => {
  it("keeps only known event names", () => {
    expect(
      eventsOf(["booking.created", "nope", 3, "stock.below_minimum"]),
    ).toEqual(["booking.created", "stock.below_minimum"]);
    expect(eventsOf(null)).toEqual([]);
    expect(eventsOf("booking.created")).toEqual([]);
  });
});

describe("crossesMinimum", () => {
  it("fires only when the stock falls from the minimum or more to below it", () => {
    // 6 → 4 with minimum 5
    expect(
      crossesMinimum({ quantity: -2, stockAfter: 4, minQuantity: 5 }),
    ).toBe(true);
    // 5 → 4: was exactly at the minimum
    expect(
      crossesMinimum({ quantity: -1, stockAfter: 4, minQuantity: 5 }),
    ).toBe(true);
    // 4 → 3: already below, no repeated alert
    expect(
      crossesMinimum({ quantity: -1, stockAfter: 3, minQuantity: 5 }),
    ).toBe(false);
    // receipt
    expect(crossesMinimum({ quantity: 3, stockAfter: 6, minQuantity: 5 })).toBe(
      false,
    );
    // no minimum
    expect(
      crossesMinimum({ quantity: -1, stockAfter: -1, minQuantity: 0 }),
    ).toBe(false);
  });
});

describe("buildRequest", () => {
  it("signs JSON payloads with the secret", () => {
    const request = buildRequest(
      { format: WebhookFormat.JSON, secret: "geheim" },
      "booking.created",
      { id: 7, warehouseId: 1 },
      message,
      new Date("2026-12-15T10:00:00Z"),
    );
    const body = JSON.parse(request.body) as Record<string, unknown>;
    expect(body).toMatchObject({
      event: "booking.created",
      timestamp: "2026-12-15T10:00:00.000Z",
      title: message.title,
      data: { id: 7, warehouseId: 1, article: { id: 3, name: "Maus" } },
    });
    expect(request.headers["X-Stocca-Event"]).toBe("booking.created");
    const expected = `sha256=${createHmac("sha256", "geheim").update(request.body).digest("hex")}`;
    expect(request.headers["X-Stocca-Signature"]).toBe(expected);
    expect(signature("geheim", request.body)).toBe(expected);
  });

  it("sends no signature without a secret", () => {
    const request = buildRequest(
      { format: WebhookFormat.JSON, secret: null },
      "booking.created",
      {},
      message,
    );
    expect(request.headers["X-Stocca-Signature"]).toBeUndefined();
  });

  it("builds a Teams Adaptive Card", () => {
    const request = buildRequest(
      { format: WebhookFormat.TEAMS, secret: "ignored" },
      "booking.created",
      {},
      message,
    );
    const body = JSON.parse(request.body) as {
      type: string;
      attachments: {
        contentType: string;
        content: {
          type: string;
          body: { type: string; text?: string }[];
          actions: { url: string }[];
        };
      }[];
    };
    expect(body.type).toBe("message");
    const card = body.attachments[0]!;
    expect(card.contentType).toBe("application/vnd.microsoft.card.adaptive");
    expect(card.content.type).toBe("AdaptiveCard");
    expect(card.content.body[0]).toMatchObject({ text: message.title });
    expect(card.content.body.map((block) => block.type)).toEqual([
      "TextBlock",
      "TextBlock",
      "FactSet",
    ]);
    expect(card.content.actions[0]!.url).toBe(message.url);
    expect(request.headers["X-Stocca-Signature"]).toBeUndefined();
  });

  it("builds a Slack message", () => {
    const request = buildRequest(
      { format: WebhookFormat.SLACK, secret: null },
      "booking.created",
      {},
      message,
    );
    const body = JSON.parse(request.body) as { text: string };
    expect(body.text).toContain(`*${message.title}*`);
    expect(body.text).toContain("Lager: Zentrale");
    expect(body.text).toContain(`<${message.url}|`);
  });
});

describe("deliver", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const hook = {
    id: 1,
    url: "https://hooks.example.com/x",
    format: WebhookFormat.JSON,
    secret: null,
  };

  it("records a successful delivery", async () => {
    const fetch = vi.fn(async () => new Response("ok", { status: 202 }));
    vi.stubGlobal("fetch", fetch);
    const db = createMockDb();

    const result = await deliver(db, hook, "booking.created", {}, message);

    expect(result).toEqual({ status: 202, error: null });
    expect(fetch).toHaveBeenCalledWith(
      hook.url,
      expect.objectContaining({ method: "POST", redirect: "manual" }),
    );
    expect(db.webhook.update.mock.calls.at(-1)?.[0]).toMatchObject({
      where: { id: 1 },
      data: { lastStatus: 202, lastError: null },
    });
  });

  it("records HTTP errors and network failures", async () => {
    const db = createMockDb();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("bad", { status: 400 })),
    );
    expect(await deliver(db, hook, "test", {}, message)).toEqual({
      status: 400,
      error: "HTTP 400: bad",
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("getaddrinfo ENOTFOUND");
      }),
    );
    expect(await deliver(db, hook, "test", {}, message)).toEqual({
      status: null,
      error: "getaddrinfo ENOTFOUND",
    });
    expect(db.webhook.update.mock.calls.at(-1)?.[0]).toMatchObject({
      data: { lastStatus: null, lastError: "getaddrinfo ENOTFOUND" },
    });
  });
});
