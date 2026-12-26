import { z } from "zod";
import { WebhookFormat } from "@prisma/client";
import { id } from "./common";

// ---------------------------------------------------------------------------
// API keys
// ---------------------------------------------------------------------------

export const API_KEY_NAME_MAX = 100;
/** Lifetimes offered when creating a key; 0 never expires. */
export const API_KEY_LIFETIMES = [0, 30, 90, 365] as const;

export const createApiKeyInput = z.object({
  name: z.string().trim().min(1).max(API_KEY_NAME_MAX),
  /** Read-only keys may only send GET requests. */
  readOnly: z.boolean().default(false),
  /** Days until the key expires; 0 never. */
  expiresInDays: z
    .number()
    .int()
    .refine((value) => (API_KEY_LIFETIMES as readonly number[]).includes(value))
    .default(0),
});

export const apiKeyListInput = z
  .object({
    /** Administrators: the keys of every user instead of their own. */
    all: z.boolean().default(false),
  })
  .prefault({});

// ---------------------------------------------------------------------------
// Webhooks
// ---------------------------------------------------------------------------

/** Events a webhook can subscribe to. */
export const WEBHOOK_EVENTS = [
  "booking.created",
  "stock.below_minimum",
  "stock.daily_digest",
  "stocktake.completed",
  "reservation.created",
  "reservation.due",
  "reservation.fulfilled",
  "reservation.cancelled",
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export const WEBHOOK_NAME_MAX = 100;
export const WEBHOOK_URL_MAX = 2048;
export const WEBHOOK_SECRET_MAX = 128;

export const webhookFields = {
  name: z.string().trim().min(1).max(WEBHOOK_NAME_MAX),
  url: z
    .string()
    .trim()
    .max(WEBHOOK_URL_MAX)
    .url()
    .refine((value) => /^https?:\/\//i.test(value), {
      message: "Only http and https URLs",
    }),
  format: z.nativeEnum(WebhookFormat),
  /** Signs JSON payloads; empty sends no signature. */
  secret: z
    .string()
    .trim()
    .max(WEBHOOK_SECRET_MAX)
    .nullish()
    .transform((value) => (value === "" ? null : (value ?? null))),
  events: z.array(z.enum(WEBHOOK_EVENTS)).min(1).max(WEBHOOK_EVENTS.length),
  /** Only events of this warehouse; null for every warehouse. */
  warehouseId: id.nullish().transform((value) => value ?? null),
  active: z.boolean().default(true),
};

export const webhookInput = z.object(webhookFields);
export const updateWebhookInput = z.object({ id, ...webhookFields });
