import "server-only";

import { isLegacySha256Hash, wrapLegacyHash } from "~/server/auth/password";
import type { db as appDb } from "~/server/db";

type Db = Pick<typeof appDb, "user">;

/**
 * Wraps the unsalted SHA-256 password hashes of earlier versions in argon2id,
 * so accounts that have not signed in since are protected as well. Their
 * passwords keep working. Returns the number of upgraded accounts.
 */
export async function upgradeLegacyPasswordHashes(db: Db): Promise<number> {
  const users = await db.user.findMany({
    where: {
      password: { not: null },
      NOT: [
        { password: { startsWith: "$argon2" } },
        { password: { startsWith: "sha256:" } },
      ],
    },
    select: { id: true, password: true },
  });

  let upgraded = 0;
  // one at a time: argon2 is deliberately slow and uses much memory
  for (const { id, password } of users) {
    if (!password || !isLegacySha256Hash(password)) continue;
    const { count } = await db.user.updateMany({
      // unless a sign-in or an administrator has replaced it meanwhile
      where: { id, password },
      data: { password: await wrapLegacyHash(password) },
    });
    upgraded += count;
  }
  return upgraded;
}

/** Runs the upgrade in the background, so the server start is not delayed. */
export function startLegacyPasswordUpgrade(db: Db) {
  void upgradeLegacyPasswordHashes(db)
    .then((count) => {
      if (count > 0) {
        console.log(`[auth] Upgraded ${count} legacy password hash(es).`);
      }
    })
    .catch((error: unknown) => {
      console.error("[auth] Upgrading legacy password hashes failed:", error);
    });
}
