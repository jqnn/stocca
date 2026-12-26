import "server-only";

import { Prisma } from "@prisma/client";
import { hashPassword } from "~/server/auth/password";
import type { db as appDb } from "~/server/db";

/**
 * Stores a new password and ends the user's sessions, except for
 * `keepSession`. READ COMMITTED: MariaDB would otherwise give up when a
 * session changes at the same moment.
 */
export async function replacePassword(
  db: Pick<typeof appDb, "$transaction" | "user" | "session">,
  input: { userId: number; password: string; keepSession?: number | null },
) {
  const { userId, keepSession } = input;
  const password = await hashPassword(input.password);
  await db.$transaction(
    [
      db.user.update({
        where: { id: userId },
        data: { password },
        select: { id: true },
      }),
      db.session.deleteMany({
        where: { userId, ...(keepSession && { id: { not: keepSession } }) },
      }),
    ],
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
  );
}
