import "server-only";

import { createHash, randomBytes } from "node:crypto";
import type { db as appDb } from "~/server/db";

type Db = typeof appDb;

/** Every key starts with this, so leaked keys are easy to find in code. */
export const API_KEY_PREFIX = "stk_";
/** Characters of a key shown in lists to recognise it. */
const SHOWN_LENGTH = API_KEY_PREFIX.length + 6;
/** `lastUsedAt` is written at most this often per key. */
const LAST_USED_EVERY_MS = 60_000;

export function hashApiKey(key: string) {
  return createHash("sha256").update(key).digest("hex");
}

/** A new random key: shown once, only its hash is stored. */
export function generateApiKey() {
  const key = `${API_KEY_PREFIX}${randomBytes(24).toString("base64url")}`;
  return { key, prefix: key.slice(0, SHOWN_LENGTH), hash: hashApiKey(key) };
}

/** The key of an `Authorization: Bearer …` header, or null. */
export function bearerToken(header: string | null) {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header ?? "");
  return match?.[1] ?? null;
}

/**
 * The key and its active user, or null when the key is unknown, revoked,
 * expired or belongs to a deactivated user.
 */
export async function authenticateApiKey(
  db: Pick<Db, "apiKey">,
  key: string,
  now = new Date(),
) {
  if (!key.startsWith(API_KEY_PREFIX)) return null;
  const found = await db.apiKey.findUnique({
    where: { hash: hashApiKey(key) },
    select: {
      id: true,
      readOnly: true,
      revokedAt: true,
      expiresAt: true,
      lastUsedAt: true,
      user: {
        select: {
          id: true,
          userName: true,
          displayName: true,
          email: true,
          image: true,
          active: true,
        },
      },
    },
  });
  if (!found || found.revokedAt || !found.user.active) return null;
  if (found.expiresAt && found.expiresAt <= now) return null;

  if (
    !found.lastUsedAt ||
    now.getTime() - found.lastUsedAt.getTime() >= LAST_USED_EVERY_MS
  ) {
    await db.apiKey
      .update({ where: { id: found.id }, data: { lastUsedAt: now } })
      .catch(() => undefined);
  }
  return found;
}
