import { TRPCError } from "@trpc/server";
import { adminProcedure, createTRPCRouter } from "~/server/api/trpc";
import { smtpConfigInput, testMailInput } from "~/lib/validators";
import { INVENTORY_ERRORS } from "~/lib/inventory-errors";
import { actorOf, audit } from "~/server/audit";
import {
  getSmtpConfig,
  isMailReady,
  publicSmtpConfig,
  sendMail,
  setSmtpConfig,
} from "~/server/mail";
import { getLastDigest } from "~/server/digest";
import { assertMailAllowedInDemo } from "~/server/demo/guard";

export const mailRouter = createTRPCRouter({
  /** SMTP settings without the password, and the last digest run. */
  get: adminProcedure.query(async ({ ctx }) => {
    const [config, lastDigest] = await Promise.all([
      getSmtpConfig(ctx.db),
      getLastDigest(ctx.db),
    ]);
    return { config: publicSmtpConfig(config), lastDigest };
  }),

  update: adminProcedure
    .input(smtpConfigInput)
    .mutation(async ({ ctx, input }) => {
      assertMailAllowedInDemo();
      const current = await getSmtpConfig(ctx.db);
      const { clearPassword, password, ...rest } = input;
      const next = {
        ...rest,
        password: clearPassword ? "" : password || current.password,
      };
      await setSmtpConfig(ctx.db, next);
      await audit(ctx.db, {
        action: "MAIL_SETTINGS_UPDATED",
        actor: actorOf(ctx),
        details: {
          enabled: next.enabled,
          host: next.host,
          port: next.port,
          security: next.security,
          passwordChanged: next.password !== current.password,
        },
      });
      return publicSmtpConfig(next);
    }),

  /** Sends a test mail with the stored settings. */
  sendTest: adminProcedure
    .input(testMailInput)
    .mutation(async ({ ctx, input }) => {
      assertMailAllowedInDemo();
      const config = await getSmtpConfig(ctx.db);
      if (!isMailReady(config)) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: INVENTORY_ERRORS.MAIL_DISABLED,
        });
      }
      try {
        await sendMail(config, {
          to: input.to,
          subject: "stocca: Testmail / test mail",
          text: "Die E-Mail-Einstellungen von stocca funktionieren.\n\nThe email settings of stocca work.",
        });
      } catch (error) {
        throw new TRPCError({
          code: "BAD_GATEWAY",
          message: INVENTORY_ERRORS.MAIL_FAILED,
          cause: error,
        });
      }
      return { ok: true };
    }),
});
