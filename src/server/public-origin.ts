/** Origin users reach stocca at, for links in mails and webhooks. */
export function publicOrigin() {
  const url = process.env.AUTH_URL ?? process.env.NEXTAUTH_URL;
  try {
    return url ? new URL(url).origin : null;
  } catch {
    return null;
  }
}
