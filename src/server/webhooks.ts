/**
 * Outgoing webhooks: stocca POSTs selected events to URLs an administrator
 * configured, as plain JSON (signed with HMAC-SHA256 when a secret is set),
 * as a Microsoft Teams Adaptive Card or as a Slack message.
 *
 * Delivery runs in the background and never fails the request that caused
 * the event: errors only end up in `lastStatus`/`lastError` of the webhook.
 * There are no retries; webhooks are notifications, not a replication log.
 */
import "server-only";

import { createHmac } from "node:crypto";
import { createTranslator } from "next-intl";
import { BookingType, WebhookFormat, type Webhook } from "@prisma/client";
import type { db as appDb } from "~/server/db";
import messages from "~/messages/de-DE";
import { isDemoMode } from "~/server/demo/config";
import { WEBHOOK_EVENTS, type WebhookEvent } from "~/lib/validators";
import { localDate } from "~/lib/local-day";
import { isDigestDue, type DigestState } from "~/server/digest";
import { publicOrigin } from "~/server/public-origin";
import { getSettings, readState, writeState } from "~/server/settings";
import { loadReorderList } from "~/server/stock-queries";

export type { WebhookEvent };

type Db = typeof appDb;

/** A delivery waits at most this long for the receiver. */
export const WEBHOOK_TIMEOUT_MS = 5_000;
const ERROR_MAX = 500;
const DIGEST_STATE_KEY = "state.webhookDigest";

export type EventPayload = Record<string, unknown> & {
  warehouseId?: number | null;
};

/** Human-readable form of an event, for chat formats and the JSON `text`. */
export type EventMessage = {
  title: string;
  text: string | null;
  facts: [string, string][];
  /** Page of the event in stocca, when the public origin is known. */
  url: string | null;
  /** Names of the referenced objects, merged into the JSON payload. */
  context: Record<string, unknown>;
};

/** The valid event names of a stored webhook. */
export function eventsOf(value: unknown): WebhookEvent[] {
  if (!Array.isArray(value)) return [];
  return value.filter((event): event is WebhookEvent =>
    (WEBHOOK_EVENTS as readonly unknown[]).includes(event),
  );
}

/** `X-Stocca-Signature` of a JSON body. */
export function signature(secret: string, body: string) {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

/** Body and headers of one delivery in the webhook's format. */
export function buildRequest(
  hook: Pick<Webhook, "format" | "secret">,
  event: WebhookEvent | "test",
  payload: EventPayload,
  message: EventMessage,
  now = new Date(),
): { body: string; headers: Record<string, string> } {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "stocca-webhook",
  };
  const t = translator();

  if (hook.format === WebhookFormat.TEAMS) {
    const body = [
      {
        type: "TextBlock",
        text: message.title,
        weight: "Bolder",
        size: "Medium",
        wrap: true,
      },
      ...(message.text
        ? [{ type: "TextBlock", text: message.text, wrap: true }]
        : []),
      ...(message.facts.length > 0
        ? [
            {
              type: "FactSet",
              facts: message.facts.map(([title, value]) => ({ title, value })),
            },
          ]
        : []),
    ];
    return {
      headers,
      body: JSON.stringify({
        type: "message",
        attachments: [
          {
            contentType: "application/vnd.microsoft.card.adaptive",
            contentUrl: null,
            content: {
              $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
              type: "AdaptiveCard",
              version: "1.4",
              body,
              actions: message.url
                ? [
                    {
                      type: "Action.OpenUrl",
                      title: t("open"),
                      url: message.url,
                    },
                  ]
                : [],
            },
          },
        ],
      }),
    };
  }

  if (hook.format === WebhookFormat.SLACK) {
    const lines = [`*${message.title}*`];
    if (message.text) lines.push(message.text);
    for (const [title, value] of message.facts) {
      lines.push(`${title}: ${value}`);
    }
    if (message.url) lines.push(`<${message.url}|${t("open")}>`);
    return { headers, body: JSON.stringify({ text: lines.join("\n") }) };
  }

  const body = JSON.stringify({
    event,
    timestamp: now.toISOString(),
    title: message.title,
    text: message.text,
    url: message.url,
    data: { ...payload, ...message.context },
  });
  headers["X-Stocca-Event"] = event;
  if (hook.secret) headers["X-Stocca-Signature"] = signature(hook.secret, body);
  return { headers, body };
}

/**
 * Whether a booking took the stock from at least the minimum to below it:
 * the moment `stock.below_minimum` is sent (once, not on every withdrawal).
 */
export function crossesMinimum(booking: {
  quantity: number;
  stockAfter: number;
  minQuantity: number;
}) {
  if (booking.minQuantity <= 0) return false;
  const before = booking.stockAfter - booking.quantity;
  return (
    before >= booking.minQuantity && booking.stockAfter < booking.minQuantity
  );
}

function translator() {
  return createTranslator({
    locale: "de-DE",
    messages,
    namespace: "mail.webhook",
  });
}

function unitLabel(unit: string) {
  const units = createTranslator({
    locale: "de-DE",
    messages,
    namespace: "common",
  });
  return units(`units.${unit as "PIECE"}`);
}

function bookingTypeLabel(type: BookingType) {
  const common = createTranslator({
    locale: "de-DE",
    messages,
    namespace: "common",
  });
  return common(`bookingTypes.${type}`);
}

function link(path: string) {
  const origin = publicOrigin();
  return origin ? `${origin}${path}` : null;
}

function userLabel(user: { userName: string; displayName: string | null }) {
  return user.displayName ?? user.userName;
}

function textOf(value: unknown) {
  return typeof value === "string" ? value : "";
}

function numberOf(value: unknown) {
  return typeof value === "number" ? value : null;
}

/** Loads the names an event refers to and words it. */
export async function describeEvent(
  db: Db,
  event: WebhookEvent,
  payload: EventPayload,
): Promise<EventMessage> {
  const t = translator();

  switch (event) {
    case "booking.created": {
      const id = numberOf(payload.id);
      const booking = id
        ? await db.booking.findUnique({
            where: { id },
            select: {
              type: true,
              quantity: true,
              stockAfter: true,
              comment: true,
              ticket: true,
              recipientName: true,
              recipientUser: { select: { userName: true, displayName: true } },
              user: { select: { userName: true, displayName: true } },
              article: {
                select: { id: true, code: true, name: true, unit: true },
              },
              warehouse: { select: { id: true, name: true } },
            },
          })
        : null;
      if (!booking) {
        return { title: event, text: null, facts: [], url: null, context: {} };
      }
      const recipient = booking.recipientUser
        ? userLabel(booking.recipientUser)
        : booking.recipientName;
      const facts: [string, string][] = [
        [t("facts.warehouse"), booking.warehouse.name],
        [t("facts.article"), `${booking.article.code} ${booking.article.name}`],
        [
          t("facts.stockAfter"),
          `${booking.stockAfter} ${unitLabel(booking.article.unit)}`,
        ],
      ];
      if (booking.user) facts.push([t("facts.user"), userLabel(booking.user)]);
      if (recipient) {
        facts.push([
          t(
            booking.type === BookingType.RETURN
              ? "facts.returnedBy"
              : "facts.recipient",
          ),
          recipient,
        ]);
      }
      if (booking.ticket) facts.push([t("facts.ticket"), booking.ticket]);
      if (booking.comment) facts.push([t("facts.comment"), booking.comment]);
      return {
        title: t("booking.title", {
          type: bookingTypeLabel(booking.type),
          quantity: Math.abs(booking.quantity),
          unit: unitLabel(booking.article.unit),
          article: booking.article.name,
        }),
        text: null,
        facts,
        url: link(`/dashboard/articles/${booking.article.id}`),
        context: {
          article: booking.article,
          warehouse: booking.warehouse,
          user: booking.user,
          recipient,
          ticket: booking.ticket,
          comment: booking.comment,
        },
      };
    }

    case "stock.below_minimum": {
      const articleId = numberOf(payload.articleId);
      const warehouseId = numberOf(payload.warehouseId);
      const [article, warehouse] = await Promise.all([
        articleId
          ? db.article.findUnique({
              where: { id: articleId },
              select: {
                id: true,
                code: true,
                name: true,
                unit: true,
                supplier: true,
              },
            })
          : null,
        warehouseId
          ? db.warehouse.findUnique({
              where: { id: warehouseId },
              select: { id: true, name: true },
            })
          : null,
      ]);
      const unit = unitLabel(article?.unit ?? "PIECE");
      return {
        title: t("belowMinimum.title", { article: article?.name ?? "?" }),
        text: t("belowMinimum.text", {
          quantity: numberOf(payload.quantity) ?? 0,
          minimum: numberOf(payload.minQuantity) ?? 0,
          unit,
          warehouse: warehouse?.name ?? "?",
        }),
        facts: article ? [[t("facts.article"), article.code]] : [],
        url: link("/dashboard/reorder"),
        context: { article, warehouse },
      };
    }

    case "stock.daily_digest": {
      const rows = Array.isArray(payload.articles)
        ? (payload.articles as {
            code: string;
            name: string;
            unit: string;
            quantity: number;
            reserved: number;
            minQuantity: number;
            suggestion: number;
          }[])
        : [];
      const warehouse = textOf(payload.warehouseName);
      return {
        title: t("digest.title", { count: rows.length, warehouse }),
        text: rows
          .map((row) =>
            t("digest.line", {
              code: row.code,
              name: row.name,
              quantity: row.quantity,
              reserved: row.reserved,
              minimum: row.minQuantity,
              unit: unitLabel(row.unit),
              suggestion: row.suggestion,
            }),
          )
          .join("\n\n"),
        facts: [],
        url: link("/dashboard/reorder"),
        context: {},
      };
    }

    case "stocktake.completed": {
      const warehouseId = numberOf(payload.warehouseId);
      const warehouse = warehouseId
        ? await db.warehouse.findUnique({
            where: { id: warehouseId },
            select: { id: true, name: true },
          })
        : null;
      const adjustments = Array.isArray(payload.adjustments)
        ? payload.adjustments.length
        : 0;
      const counted = numberOf(payload.counted) ?? 0;
      return {
        title: t("stocktake.title", { warehouse: warehouse?.name ?? "?" }),
        text: t("stocktake.text", { counted, adjustments }),
        facts: [],
        url: link(`/dashboard/stocktakes/${String(payload.stocktakeId)}`),
        context: { warehouse },
      };
    }

    case "reservation.created":
    case "reservation.due":
    case "reservation.fulfilled":
    case "reservation.cancelled": {
      const id = numberOf(payload.reservationId);
      const reservation = id
        ? await db.reservation.findUnique({
            where: { id },
            select: {
              title: true,
              ticket: true,
              dueDate: true,
              recipientName: true,
              recipientUser: { select: { userName: true, displayName: true } },
              warehouse: { select: { id: true, name: true } },
              _count: { select: { items: true } },
            },
          })
        : null;
      const title = reservation?.title ?? textOf(payload.title);
      const kind = event.slice("reservation.".length) as
        "created" | "due" | "fulfilled" | "cancelled";
      const facts: [string, string][] = [];
      if (reservation) {
        facts.push([t("facts.warehouse"), reservation.warehouse.name]);
        const recipient = reservation.recipientUser
          ? userLabel(reservation.recipientUser)
          : reservation.recipientName;
        if (recipient) facts.push([t("facts.recipient"), recipient]);
        if (reservation.ticket) {
          facts.push([t("facts.ticket"), reservation.ticket]);
        }
        if (reservation.dueDate) {
          facts.push([
            t("facts.dueDate"),
            reservation.dueDate.toISOString().slice(0, 10),
          ]);
        }
        facts.push([t("facts.items"), String(reservation._count.items)]);
      }
      return {
        title: t(`reservation.${kind}`, { title }),
        text: null,
        facts,
        url: link(`/dashboard/reservations/${String(payload.reservationId)}`),
        context: reservation
          ? {
              warehouse: reservation.warehouse,
              ticket: reservation.ticket,
              dueDate: reservation.dueDate?.toISOString().slice(0, 10) ?? null,
            }
          : {},
      };
    }
  }
}

type DeliveryResult = { status: number | null; error: string | null };

/** Sends one request and records its outcome on the webhook. */
export async function deliver(
  db: Pick<Db, "webhook">,
  hook: Pick<Webhook, "id" | "url" | "format" | "secret">,
  event: WebhookEvent | "test",
  payload: EventPayload,
  message: EventMessage,
): Promise<DeliveryResult> {
  const request = buildRequest(hook, event, payload, message);
  let result: DeliveryResult;
  try {
    const response = await fetch(hook.url, {
      method: "POST",
      headers: request.headers,
      body: request.body,
      // a redirect could point anywhere; receivers answer directly
      redirect: "manual",
      signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
    });
    const ok = response.status >= 200 && response.status < 300;
    let error: string | null = null;
    if (!ok) {
      const text = await response.text().catch(() => "");
      error = `HTTP ${response.status}${text ? `: ${text}` : ""}`;
    }
    result = { status: response.status, error };
  } catch (error) {
    result = {
      status: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }

  try {
    await db.webhook.update({
      where: { id: hook.id },
      data: {
        lastDeliveryAt: new Date(),
        lastStatus: result.status,
        lastError: result.error?.slice(0, ERROR_MAX) ?? null,
      },
    });
  } catch {
    // the webhook was deleted meanwhile
  }
  return result;
}

/** Sends `event` to every active webhook that subscribed to it. */
export async function dispatchEvent(
  db: Db,
  event: WebhookEvent,
  payload: EventPayload,
) {
  const warehouseId = numberOf(payload.warehouseId);
  const hooks = await db.webhook.findMany({
    where: {
      active: true,
      OR: [
        { warehouseId: null },
        ...(warehouseId !== null ? [{ warehouseId }] : []),
      ],
    },
    select: { id: true, url: true, format: true, secret: true, events: true },
  });
  const subscribed = hooks.filter((hook) =>
    eventsOf(hook.events).includes(event),
  );
  if (subscribed.length === 0) return 0;

  const message = await describeEvent(db, event, payload);
  await Promise.all(
    subscribed.map((hook) => deliver(db, hook, event, payload, message)),
  );
  return subscribed.length;
}

/**
 * Sends `event` to the subscribed webhooks in the background. Never throws
 * and never delays the caller. Off in demo mode: visitors must not make the
 * server send requests to hosts of their choice.
 */
export function emitEvent(db: Db, event: WebhookEvent, payload: EventPayload) {
  if (isDemoMode()) return;
  void dispatchEvent(db, event, payload).catch((error: unknown) => {
    console.error(`[webhook] Could not send ${event}:`, error);
  });
}

/** Emits `booking.created` per booking and `stock.below_minimum` on crossing. */
export function emitBookingEvents(
  db: Db,
  bookings: readonly {
    id: number;
    articleId: number;
    warehouseId: number;
    quantity: number;
    stockAfter: number;
    minQuantity: number;
  }[],
) {
  for (const booking of bookings) {
    emitEvent(db, "booking.created", { ...booking });
    if (crossesMinimum(booking)) {
      emitEvent(db, "stock.below_minimum", {
        articleId: booking.articleId,
        warehouseId: booking.warehouseId,
        quantity: booking.stockAfter,
        minQuantity: booking.minQuantity,
      });
    }
  }
}

/** Sends a test message to one webhook right away. */
export function sendTestMessage(
  db: Pick<Db, "webhook">,
  hook: Pick<Webhook, "id" | "name" | "url" | "format" | "secret">,
) {
  const t = translator();
  return deliver(
    db,
    hook,
    "test",
    {},
    {
      title: t("test.title"),
      text: t("test.text", { name: hook.name }),
      facts: [],
      url: link("/dashboard"),
      context: {},
    },
  );
}

/**
 * Once a day at the digest time: one `stock.daily_digest` per warehouse with
 * articles below their minimum that are not ordered yet. Never throws.
 */
export async function runWebhookDigest(db: Db, now = new Date()) {
  try {
    if (isDemoMode()) return;
    const hooks = await db.webhook.findMany({
      where: { active: true },
      select: { events: true },
    });
    if (
      !hooks.some((hook) =>
        eventsOf(hook.events).includes("stock.daily_digest"),
      )
    ) {
      return;
    }
    const [settings, last] = await Promise.all([
      getSettings(db),
      readState<DigestState>(db, DIGEST_STATE_KEY),
    ]);
    if (!isDigestDue(settings.digestTime, last, now)) return;
    await writeState(db, DIGEST_STATE_KEY, {
      date: localDate(now),
      at: now.toISOString(),
      sent: 0,
      failed: 0,
    });

    const warehouses = await db.warehouse.findMany({
      where: { archived: false },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    });
    for (const warehouse of warehouses) {
      const rows = await loadReorderList(db, warehouse.id, { onlyOpen: true });
      if (rows.length === 0) continue;
      await dispatchEvent(db, "stock.daily_digest", {
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        articles: rows.map((row) => ({
          id: row.article.id,
          code: row.article.code,
          name: row.article.name,
          unit: row.article.unit,
          supplier: row.article.supplier,
          quantity: row.quantity,
          minQuantity: row.minQuantity,
          targetQuantity: row.targetQuantity,
          reserved: row.reserved,
          suggestion: row.suggestion,
        })),
      });
    }
  } catch (error) {
    console.error("[webhook] Daily digest failed:", error);
  }
}
