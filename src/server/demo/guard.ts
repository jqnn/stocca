import { TRPCError } from "@trpc/server";
import type { db as Db } from "~/server/db";
import {
  DEMO_RESTRICTED_MESSAGE,
  isDemoMode,
  PROTECTED_DEMO_USER_NAMES,
} from "./config";

export function demoRestrictedError() {
  return new TRPCError({ code: "FORBIDDEN", message: DEMO_RESTRICTED_MESSAGE });
}

/**
 * In demo mode, the shared `admin` and `demo` accounts must stay usable for
 * every visitor: they cannot be deactivated, have their role changed or get
 * another email address or password.
 */
export async function assertNotProtectedDemoUser(
  db: Pick<typeof Db, "user">,
  userId: number,
) {
  if (!isDemoMode()) return;

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { userName: true },
  });
  if (user && PROTECTED_DEMO_USER_NAMES.includes(user.userName)) {
    throw demoRestrictedError();
  }
}

/**
 * Directory auth methods make the server connect to a host of the visitor's
 * choice on every login, which a public demo must not allow.
 */
export function assertAuthMethodAllowedInDemo(type: string) {
  if (isDemoMode() && type !== "LOCAL") {
    throw demoRestrictedError();
  }
}

/**
 * The SMTP settings let visitors make the server connect to any host and
 * send mail to any address (spam, phishing), so mail is switched off.
 */
export function assertMailAllowedInDemo() {
  if (isDemoMode()) throw demoRestrictedError();
}

type ArticleMedia = { image: string | null; orderUrl: string | null };

/**
 * Article photos and order links are content that every visitor of a public
 * demo would see (uploaded pictures, links to any site). Visitors can keep
 * the sample values but cannot set new ones.
 *
 * @param before the stored article, or null when creating one
 */
export function assertArticleMediaAllowedInDemo(
  before: ArticleMedia | null,
  input: Partial<ArticleMedia>,
) {
  if (!isDemoMode()) return;

  for (const field of ["image", "orderUrl"] as const) {
    const value = input[field] ?? null;
    // removing a sample value is fine, setting a new one is not
    if (value !== null && value !== (before?.[field] ?? null)) {
      throw demoRestrictedError();
    }
  }
}
