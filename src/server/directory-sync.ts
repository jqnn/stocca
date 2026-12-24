import "server-only";

import type { Role } from "@prisma/client";
import type { db as appDb } from "~/server/db";
import {
  listDirectoryUsers,
  type DirectoryProfile,
} from "~/server/auth/directory";
import { audit } from "~/server/audit";
import {
  getLastDirectorySync,
  getSettings,
  setLastDirectorySync,
} from "~/server/settings";
import {
  availableEmail,
  createUserRecord,
  syncDirectoryEmail,
} from "~/server/users";
import { isUniqueViolation } from "~/server/api/prisma-errors";
import { userName as userNameSchema } from "~/lib/validators";
import { DISPLAY_NAME_MAX } from "~/lib/validators/limits";
import type {
  DirectorySyncMethodResult,
  DirectorySyncProgress,
  DirectorySyncResult,
} from "~/lib/settings";

type Db = typeof appDb;

/** Chunk size for `IN (...)` lookups. */
const LOOKUP_CHUNK = 500;

const globalForSync = globalThis as unknown as {
  stoccaDirectorySyncRunning: boolean | undefined;
  stoccaDirectorySyncProgress: DirectorySyncProgress | null | undefined;
};

export function isDirectorySyncRunning() {
  return globalForSync.stoccaDirectorySyncRunning === true;
}

/** How far the running sync is; null when none runs. */
export function getDirectorySyncProgress() {
  return globalForSync.stoccaDirectorySyncProgress ?? null;
}

function chunks<T>(items: T[], size: number) {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

function clipDisplayName(value: string | null) {
  return value ? value.slice(0, DISPLAY_NAME_MAX) : null;
}

/**
 * Brings one directory's accounts into stocca: updates display names and
 * email addresses of existing users of this auth method and, if
 * `importUsers` is set, creates
 * the accounts that do not exist yet. Never deletes users.
 */
async function syncMethod(
  db: Db,
  method: Awaited<ReturnType<typeof loadDirectoryMethods>>[number],
  options: {
    importUsers: boolean;
    role: Role;
    onProgress: (users: DirectorySyncProgress["users"]) => void;
  },
): Promise<DirectorySyncMethodResult> {
  const result: DirectorySyncMethodResult = {
    authMethodId: method.id,
    description: method.description,
    found: 0,
    created: 0,
    updated: 0,
    missing: 0,
    skipped: 0,
    error: null,
  };

  let profiles: DirectoryProfile[];
  try {
    profiles = await listDirectoryUsers(method);
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
    return result;
  }
  result.found = profiles.length;

  const existing = new Map<
    string,
    {
      id: number;
      displayName: string | null;
      email: string | null;
      authMethodId: number;
    }
  >();
  for (const names of chunks(
    profiles.map((profile) => profile.userName),
    LOOKUP_CHUNK,
  )) {
    const users = await db.user.findMany({
      where: { userName: { in: names } },
      select: {
        id: true,
        userName: true,
        displayName: true,
        email: true,
        authMethodId: true,
      },
    });
    for (const user of users) existing.set(user.userName, user);
  }

  for (const [index, profile] of profiles.entries()) {
    options.onProgress({ done: index, total: profiles.length });
    const displayName = clipDisplayName(profile.displayName);
    const user = existing.get(profile.userName);

    if (user) {
      if (user.authMethodId !== method.id) {
        // same name, but signs in elsewhere: never take it over
        result.skipped++;
      } else {
        let changed = false;
        if (displayName && user.displayName !== displayName) {
          await db.user.update({
            where: { id: user.id },
            data: { displayName },
          });
          changed = true;
        }
        if (await syncDirectoryEmail(db, user, profile.email)) changed = true;
        if (changed) result.updated++;
      }
      continue;
    }

    if (!options.importUsers) continue;
    if (!userNameSchema.safeParse(profile.userName).success) {
      result.skipped++;
      continue;
    }

    const email = await availableEmail(db, profile.email);
    try {
      await db.$transaction((tx) =>
        createUserRecord(tx, {
          userName: profile.userName,
          displayName,
          role: options.role,
          authMethodId: method.id,
          password: null,
          email,
        }),
      );
      result.created++;
    } catch (error) {
      // created concurrently, e.g. by a first login
      if (isUniqueViolation(error)) {
        result.skipped++;
        continue;
      }
      throw error;
    }
  }

  const listed = new Set(profiles.map((profile) => profile.userName));
  const members = await db.user.findMany({
    where: { authMethodId: method.id },
    select: { userName: true },
  });
  result.missing = members.filter((user) => !listed.has(user.userName)).length;

  return result;
}

function loadDirectoryMethods(db: Db, authMethodId?: number) {
  return db.authMethod.findMany({
    where: { type: { in: ["LDAP", "AD"] }, id: authMethodId },
    omit: { password: false },
    orderBy: { id: "asc" },
  });
}

/** `old` with the directories in `fresh` replaced or added. */
function mergeResults(
  old: DirectorySyncMethodResult[],
  fresh: DirectorySyncMethodResult[],
) {
  const byId = new Map(old.map((method) => [method.authMethodId, method]));
  for (const method of fresh) byId.set(method.authMethodId, method);
  return [...byId.values()];
}

/**
 * Synchronises users with every LDAP/AD auth method and stores the result
 * for the settings page. Only one sync runs per process at a time; returns
 * null if one is already running.
 *
 * With `authMethodId` only that directory is synced, e.g. to retry the one
 * that failed. Its result replaces the old one; those of the other
 * directories and the time of the last full sync (which the schedule goes
 * by) stay.
 */
export async function runDirectorySync(
  db: Db,
  {
    trigger,
    actor = null,
    authMethodId,
  }: {
    trigger: DirectorySyncResult["trigger"];
    actor?: { id: number | null; name?: string | null } | null;
    authMethodId?: number;
  },
): Promise<DirectorySyncResult | null> {
  if (isDirectorySyncRunning()) return null;
  globalForSync.stoccaDirectorySyncRunning = true;

  try {
    const startedAt = new Date().toISOString();
    const settings = await getSettings(db);
    const methods = await loadDirectoryMethods(db, authMethodId);

    const results: DirectorySyncMethodResult[] = [];
    for (const [index, method] of methods.entries()) {
      const onProgress = (users: DirectorySyncProgress["users"]) => {
        globalForSync.stoccaDirectorySyncProgress = {
          current: index + 1,
          total: methods.length,
          description: method.description,
          users,
        };
      };
      onProgress(null);
      try {
        results.push(
          await syncMethod(db, method, {
            importUsers: settings.directorySyncImportUsers,
            role: settings.defaultRole,
            onProgress,
          }),
        );
      } catch (error) {
        console.error(
          `[sync] Directory sync of auth method ${method.id} failed:`,
          error,
        );
        results.push({
          authMethodId: method.id,
          description: method.description,
          found: 0,
          created: 0,
          updated: 0,
          missing: 0,
          skipped: 0,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    const result: DirectorySyncResult = {
      startedAt,
      finishedAt: new Date().toISOString(),
      trigger,
      methods: results,
    };
    const last =
      authMethodId === undefined ? null : await getLastDirectorySync(db);
    await setLastDirectorySync(
      db,
      last ? { ...last, methods: mergeResults(last.methods, results) } : result,
    );

    const total = (key: "created" | "updated" | "missing") =>
      results.reduce((sum, method) => sum + method[key], 0);
    await audit(db, {
      action: "DIRECTORY_SYNCED",
      actor,
      details: {
        trigger,
        directories: results.length,
        failed: results.filter((method) => method.error).length,
        created: total("created"),
        updated: total("updated"),
        missing: total("missing"),
      },
    });

    return result;
  } finally {
    globalForSync.stoccaDirectorySyncRunning = false;
    globalForSync.stoccaDirectorySyncProgress = null;
  }
}
