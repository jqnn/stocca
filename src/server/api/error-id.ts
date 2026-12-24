import { randomBytes } from "node:crypto";
import type { TRPCError } from "@trpc/server";

const ids = new WeakMap<object, string>();

/**
 * Short ID (`7F3A-91C2`) of an unexpected server error; null for errors the
 * client caused. The same error always gets the same ID, so the one shown to
 * the user can be found in the server log.
 */
export function serverErrorId(error: TRPCError): string | null {
  if (error.code !== "INTERNAL_SERVER_ERROR") return null;
  // tRPC may wrap one failure several times; the cause stays the same
  const key = error.cause ?? error;
  let id = ids.get(key);
  if (!id) {
    const hex = randomBytes(4).toString("hex").toUpperCase();
    id = `${hex.slice(0, 4)}-${hex.slice(4)}`;
    ids.set(key, id);
  }
  return id;
}
