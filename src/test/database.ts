/**
 * Fixtures for integration tests against a real MySQL/MariaDB. Every name
 * carries a unique suffix, so test files can share one database.
 */
import type { Prisma, PrismaClient, Role } from "@prisma/client";
import { createCaller } from "~/server/api/root";

/**
 * Runs `work` in a transaction that stays open, with its locks, until
 * `finish` is called. Resolves once `work` is done.
 */
export async function openTransaction(
  db: PrismaClient,
  work: (tx: Prisma.TransactionClient) => Promise<unknown>,
) {
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => (finish = resolve));
  let done!: Promise<unknown>;
  await new Promise<void>((started, failed) => {
    done = db.$transaction(
      async (tx) => {
        await work(tx);
        started();
        await finished;
      },
      // less than a test may take, so that a test that waits for it fails here
      { timeout: 3_000 },
    );
    done.catch(failed);
  });
  return async () => {
    finish();
    await done;
  };
}

export function createFixtures(db: PrismaClient, name: string) {
  const suffix = `${name}-${Date.now().toString(36)}`;
  let count = 0;
  const unique = (label: string) => `${label} ${suffix}-${++count}`;
  let categoryId: number | null = null;

  return {
    suffix,

    /** A user with a global role; local unless told otherwise. */
    async user(
      role: Role = "USER",
      data: { email?: string; password?: string; authMethodId?: number } = {},
    ) {
      const method =
        (await db.authMethod.findFirst({ where: { type: "LOCAL" } })) ??
        (await db.authMethod.create({
          data: { description: unique("local") },
        }));
      return db.user.create({
        data: {
          userName: unique("user"),
          authMethodId: method.id,
          role,
          ...data,
        },
      });
    },

    async warehouse(
      members: { userId: number; role: "MANAGER" | "STAFF" }[] = [],
    ) {
      const warehouse = await db.warehouse.create({
        data: {
          name: unique("warehouse"),
          members: { create: members },
        },
      });
      return warehouse.id;
    },

    async article(
      data: {
        name?: string;
        active?: boolean;
        manufacturer?: string;
        compatibleWith?: string;
      } = {},
    ) {
      categoryId ??= (
        await db.category.create({ data: { name: unique("category") } })
      ).id;
      const article = await db.article.create({
        data: {
          code: unique("code"),
          name: unique("article"),
          ...data,
          categoryId,
        },
      });
      return article.id;
    },

    /** Calls the API as `user`, optionally from one of their sessions. */
    as(
      user: { id: number; userName: string },
      session: { id: number } | null = null,
    ) {
      return createCaller({
        db,
        headers: new Headers(),
        session: {
          ...(session && { id: String(session.id) }),
          user: {
            id: String(user.id),
            userName: user.userName,
            displayName: null,
            email: null,
            image: null,
          },
          expires: new Date(Date.now() + 60_000).toISOString(),
        },
      });
    },
  };
}

export type ApiCaller = ReturnType<typeof createCaller>;
