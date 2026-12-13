import { z } from "zod";
import {
  DESCRIPTION_MAX,
  EMAIL_MAX,
  DISPLAY_NAME_MAX,
  INT_MAX,
  NAME_MAX,
  PASSWORD_MAX,
  PASSWORD_MIN,
  USERNAME_MAX,
  USERNAME_MIN,
  VARCHAR_MAX,
} from "./limits";

/** Database id (`Int @id @default(autoincrement())`). */
export const id = z.number().int().positive().max(INT_MAX);

/**
 * Numeric id transported as a string (legacy `userId: string` inputs that
 * carry `session.user.id`). Kept only until those inputs are removed.
 */
export const idString = z
  .string()
  .regex(/^[1-9]\d{0,9}$/, "Invalid id")
  .refine((value) => Number(value) <= INT_MAX, "Invalid id");

export const name = z.string().trim().min(1).max(NAME_MAX);

export const description = z.string().trim().max(DESCRIPTION_MAX);

export const userName = z
  .string()
  .trim()
  .min(USERNAME_MIN)
  .max(USERNAME_MAX)
  .regex(/^[A-Za-z0-9._@-]+$/, "Invalid user name");

/** Lenient user-name lookup (existing names may predate the strict rule). */
export const userNameLookup = z.string().trim().min(1).max(VARCHAR_MAX);

export const displayName = z.string().trim().max(DISPLAY_NAME_MAX);

export const password = z.string().min(PASSWORD_MIN).max(PASSWORD_MAX);

/** Email address; stored in lower case, like Better Auth does. */
export const email = z.string().trim().toLowerCase().max(EMAIL_MAX).email();

export const port = z.number().int().min(1).max(65535);

const hostLabel = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?";
const hostPattern = new RegExp(
  `^(?:${hostLabel}(?:\\.${hostLabel})*|\\[[0-9A-Fa-f:.]+\\])(?::(\\d{1,5}))?$`,
);

/** Splits a controller list (`host[:port]`, separated by commas/whitespace). */
export function splitControllers(value: string): string[] {
  return value
    .split(/[\s,;]+/)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

export function isValidController(entry: string): boolean {
  const match = hostPattern.exec(entry);
  if (!match) return false;
  const portPart = match[1];
  if (portPart === undefined) return true;
  const value = Number(portPart);
  return value >= 1 && value <= 65535;
}

/** Non-empty list of `host[:port]` entries. */
export const controllers = z
  .string()
  .trim()
  .min(1)
  .max(VARCHAR_MAX)
  .refine((value) => {
    const entries = splitControllers(value);
    return entries.length > 0 && entries.every(isValidController);
  }, "Expected a list of host[:port] entries");

export const uidAttribute = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z][A-Za-z0-9-]*$/, "Invalid LDAP attribute name");

/** Distinguished names, bind user names, suffixes etc. */
export const ldapString = z.string().trim().max(VARCHAR_MAX);

/** `{ id }` input used by find/delete procedures. */
export const idInput = z.object({ id });
