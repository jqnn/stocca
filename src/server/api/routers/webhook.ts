import { TRPCError } from "@trpc/server";
import { adminProcedure, createTRPCRouter } from "~/server/api/trpc";
import {
  idInput,
  updateWebhookInput,
  webhookInput,
  WEBHOOK_EVENTS,
} from "~/lib/validators";
import { actorOf, audit } from "~/server/audit";
import { isDemoMode } from "~/server/demo/config";
import { demoRestrictedError } from "~/server/demo/guard";
import { eventsOf, sendTestMessage } from "~/server/webhooks";

const webhookSelect = {
  id: true,
  name: true,
  url: true,
  format: true,
  secret: true,
  events: true,
  active: true,
  createdAt: true,
  lastDeliveryAt: true,
  lastStatus: true,
  lastError: true,
  warehouse: { select: { id: true, name: true } },
} as const;

/**
 * Webhooks are configured by administrators only: they make the server send
 * requests to any URL. In demo mode they cannot be created or changed.
 */
export const webhookRouter = createTRPCRouter({
  list: adminProcedure.query(async ({ ctx }) => {
    const hooks = await ctx.db.webhook.findMany({
      orderBy: { name: "asc" },
      select: webhookSelect,
    });
    return {
      demo: isDemoMode(),
      events: WEBHOOK_EVENTS,
      webhooks: hooks.map((hook) => ({
        ...hook,
        events: eventsOf(hook.events),
      })),
    };
  }),

  create: adminProcedure
    .input(webhookInput)
    .mutation(async ({ ctx, input }) => {
      if (isDemoMode()) throw demoRestrictedError();
      const created = await ctx.db.webhook.create({
        data: input,
        select: { id: true, name: true },
      });
      await audit(ctx.db, {
        action: "WEBHOOK_CREATED",
        actor: actorOf(ctx),
        target: created,
        details: { format: input.format, events: input.events },
      });
      return created;
    }),

  update: adminProcedure
    .input(updateWebhookInput)
    .mutation(async ({ ctx, input }) => {
      if (isDemoMode()) throw demoRestrictedError();
      const { id, ...data } = input;
      const updated = await ctx.db.webhook
        .update({ where: { id }, data, select: { id: true, name: true } })
        .catch(() => {
          throw new TRPCError({ code: "NOT_FOUND" });
        });
      await audit(ctx.db, {
        action: "WEBHOOK_UPDATED",
        actor: actorOf(ctx),
        target: updated,
        details: {
          format: input.format,
          events: input.events,
          active: input.active,
        },
      });
      return updated;
    }),

  delete: adminProcedure.input(idInput).mutation(async ({ ctx, input }) => {
    const deleted = await ctx.db.webhook
      .delete({ where: { id: input.id }, select: { id: true, name: true } })
      .catch(() => {
        throw new TRPCError({ code: "NOT_FOUND" });
      });
    await audit(ctx.db, {
      action: "WEBHOOK_DELETED",
      actor: actorOf(ctx),
      target: deleted,
    });
    return { ok: true };
  }),

  /** Sends a test message now and returns the receiver's answer. */
  test: adminProcedure.input(idInput).mutation(async ({ ctx, input }) => {
    if (isDemoMode()) throw demoRestrictedError();
    const hook = await ctx.db.webhook.findUnique({
      where: { id: input.id },
      select: { id: true, name: true, url: true, format: true, secret: true },
    });
    if (!hook) throw new TRPCError({ code: "NOT_FOUND" });
    return sendTestMessage(ctx.db, hook);
  }),
});
