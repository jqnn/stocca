/**
 * Replaces the whole database content with the demo data set.
 */
import type { PrismaClient } from "@prisma/client";
import { hash } from "@node-rs/argon2";
import { ARGON2_OPTIONS } from "../auth/argon2-options";
import { DEFAULT_SETTINGS } from "../../lib/settings";
import { ADMIN_USER_NAME, DEMO_USER_NAME, type DemoLocale } from "./config";
import { DEMO_AUTH_METHOD_ID, planDemoData } from "./plan";

export type DemoResetOptions = {
  locale: DemoLocale;
  /** Password of the `admin` account; without one it cannot sign in. */
  adminPassword?: string;
  /** Password of the `demo` account; without one it cannot sign in. */
  demoPassword?: string;
  now?: Date;
  log?: (message: string) => void;
};

/**
 * Replaces ALL users, warehouses, articles, bookings, settings and auth
 * methods with the demo data set, in one transaction: visitors never see a
 * half-reset instance.
 *
 * Users, warehouses and articles get fixed ids, so sessions of the seeded
 * accounts, links and printed sample barcodes keep working across resets.
 */
export async function resetDemoDatabase(
  prisma: PrismaClient,
  options: DemoResetOptions,
) {
  const log = options.log ?? ((message) => console.log(message));
  const now = options.now ?? new Date();

  if (!options.adminPassword) {
    log(
      `[DEMO] ADMIN_PASSWORD is not set, the "${ADMIN_USER_NAME}" account cannot sign in.`,
    );
  }
  if (!options.demoPassword) {
    log(
      `[DEMO] DEMO_PASSWORD is not set, the "${DEMO_USER_NAME}" account cannot sign in.`,
    );
  }

  // argon2 is deliberately slow: hash before the transaction starts
  const passwords = new Map<string, string>();
  if (options.adminPassword) {
    passwords.set(
      ADMIN_USER_NAME,
      await hash(options.adminPassword, ARGON2_OPTIONS),
    );
  }
  if (options.demoPassword) {
    passwords.set(
      DEMO_USER_NAME,
      await hash(options.demoPassword, ARGON2_OPTIONS),
    );
  }

  const plan = planDemoData({
    locale: options.locale,
    now,
    // like the other settings, reset to its default below
    barcodePrefix: DEFAULT_SETTINGS.barcodePrefix,
  });

  await prisma.$transaction(
    async (tx) => {
      // Sessions cascade with their users. The demo users come back with the
      // same ids, so their sessions are restored below: visitors stay signed in.
      const sessions = await tx.session.findMany({
        where: { expiresAt: { gt: now } },
        include: { user: { select: { userName: true } } },
      });

      await tx.auditLog.deleteMany();
      await tx.setting.deleteMany();
      // reversals first: they point at the booking they undo
      await tx.booking.deleteMany({ where: { reversalOfId: { not: null } } });
      await tx.booking.deleteMany();
      await tx.webhook.deleteMany();
      await tx.apiKey.deleteMany();
      await tx.kit.deleteMany();
      // members, stock, stocktakes and reservations cascade with their
      // warehouse and article
      await tx.warehouse.deleteMany();
      await tx.article.deleteMany();
      await tx.category.deleteMany();
      await tx.user.deleteMany();
      await tx.authMethod.deleteMany();

      await tx.authMethod.create({
        data: { id: DEMO_AUTH_METHOD_ID, description: "local", type: "LOCAL" },
      });
      await tx.user.createMany({
        data: plan.users.map((user) => ({
          ...user,
          password: passwords.get(user.userName) ?? null,
        })),
      });

      // only sessions of the same account (id and user name), never of a
      // user that merely had the id of a demo user before
      const demoUsers = new Map(
        plan.users.map((user) => [user.id, user.userName]),
      );
      const keptSessions = sessions
        .filter(
          (session) => demoUsers.get(session.userId) === session.user.userName,
        )
        .map(({ user: _user, ...session }) => session);
      if (keptSessions.length > 0) {
        await tx.session.createMany({ data: keptSessions });
      }

      await tx.warehouse.createMany({ data: plan.warehouses });
      await tx.warehouseMember.createMany({ data: plan.members });
      for (const { userId, warehouseId } of plan.activeWarehouses) {
        await tx.user.update({
          where: { id: userId },
          data: { activeWarehouseId: warehouseId },
        });
      }
      await tx.category.createMany({ data: plan.categories });
      await tx.article.createMany({ data: plan.articles });
      await tx.stock.createMany({ data: plan.stocks });
      // before the bookings that refer to them
      await tx.reservation.createMany({ data: plan.reservations });
      await tx.reservationItem.createMany({ data: plan.reservationItems });
      await tx.stocktake.createMany({ data: plan.stocktakes });
      await tx.stocktakeItem.createMany({ data: plan.stocktakeItems });
      // reversals last: the booking they undo must exist
      await tx.booking.createMany({
        data: plan.bookings.filter((booking) => !booking.reversalOfId),
      });
      await tx.booking.createMany({
        data: plan.bookings.filter((booking) => booking.reversalOfId),
      });
      await tx.kit.createMany({ data: plan.kits });
      await tx.kitItem.createMany({ data: plan.kitItems });
      await tx.setting.createMany({ data: plan.settings });
    },
    { maxWait: 10_000, timeout: 60_000 },
  );

  log("[DEMO] Demo data has been reset.");
}
