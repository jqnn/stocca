import "server-only";

import { hash, verify } from "@node-rs/argon2";
import { createHash, timingSafeEqual } from "node:crypto";
import { ARGON2_OPTIONS } from "~/server/auth/argon2-options";

const LEGACY_SHA256_PATTERN = /^[0-9a-f]{64}$/i;
/** Marks an argon2id hash of a legacy SHA-256 digest, see `wrapLegacyHash`. */
const WRAPPED_SHA256_PREFIX = "sha256:";

export type PasswordVerification = {
  valid: boolean;
  /** True when the stored hash uses a legacy scheme and should be replaced. */
  needsRehash: boolean;
};

export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

/** Unsalted SHA-256 hex digests written by earlier versions of the app. */
export function isLegacySha256Hash(storedHash: string): boolean {
  return LEGACY_SHA256_PATTERN.test(storedHash);
}

/** The digest earlier versions stored; only used to check their hashes. */
function legacyDigest(password: string): string {
  return createHash("sha256").update(password, "utf8").digest("hex");
}

/**
 * Protects a legacy hash without knowing the password: argon2id of the digest.
 * The next sign-in replaces it with a plain argon2id hash of the password.
 */
export async function wrapLegacyHash(legacyHash: string): Promise<string> {
  return `${WRAPPED_SHA256_PREFIX}${await hash(legacyHash.toLowerCase(), ARGON2_OPTIONS)}`;
}

export async function verifyPassword(
  storedHash: string,
  password: string,
): Promise<PasswordVerification> {
  if (isLegacySha256Hash(storedHash)) {
    const expected = Buffer.from(storedHash.toLowerCase(), "utf8");
    const actual = Buffer.from(legacyDigest(password), "utf8");
    const valid =
      expected.length === actual.length && timingSafeEqual(expected, actual);
    return { valid, needsRehash: valid };
  }

  try {
    if (storedHash.startsWith(WRAPPED_SHA256_PREFIX)) {
      const valid = await verify(
        storedHash.slice(WRAPPED_SHA256_PREFIX.length),
        legacyDigest(password),
      );
      return { valid, needsRehash: valid };
    }
    return { valid: await verify(storedHash, password), needsRehash: false };
  } catch {
    // Malformed or unsupported hash string.
    return { valid: false, needsRehash: false };
  }
}

let dummyHash: Promise<string> | undefined;

/**
 * Burns roughly the same time as a real verification so that unknown user
 * names cannot be told apart from wrong passwords by response time.
 */
export async function verifyDummyPassword(password: string): Promise<void> {
  dummyHash ??= hashPassword("stocca-timing-equalizer");
  await verifyPassword(await dummyHash, password);
}
