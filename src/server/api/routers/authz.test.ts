import { TRPCError } from "@trpc/server";
import type { Role, WarehouseRole } from "@prisma/client";
import type { Session } from "~/server/auth/session";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/server/auth", () => ({ auth: vi.fn() }));
vi.mock("~/server/db", () => ({ db: {} }));

import { createCaller } from "~/server/api/root";
import {
  assertWarehouseRole,
  getWarehouseRole,
  hasWarehouseRole,
  publicUserSelect,
} from "~/server/api/trpc";

/**
 * Authorization matrix for the tRPC API. The database is an in-memory mock
 * that only knows users (id → global role), warehouses and the stored
 * warehouse roles.
 */

type MockState = {
  users: Record<number, Role>;
  inactive: Set<number>;
  warehouses: Set<number>;
  members: Record<string, WarehouseRole>; // `${userId}:${warehouseId}`
  settings: { key: string; value: unknown }[];
};

const WAREHOUSE_A = 1;
const WAREHOUSE_B = 2;

// users
const ADMIN = 1;
const OPERATOR = 2;
const OTHER_USER = 3; // MANAGER of warehouse A
const PLAIN_USER = 4; // STAFF of warehouse A, no row in warehouse B

function createState(): MockState {
  return {
    users: {
      [ADMIN]: "ADMINISTRATOR",
      [OPERATOR]: "OPERATOR",
      [OTHER_USER]: "USER",
      [PLAIN_USER]: "USER",
    },
    inactive: new Set(),
    warehouses: new Set([WAREHOUSE_A, WAREHOUSE_B]),
    members: {
      [`${OTHER_USER}:${WAREHOUSE_A}`]: "MANAGER",
      [`${PLAIN_USER}:${WAREHOUSE_A}`]: "STAFF",
    },
    settings: [],
  };
}

type FindArgs = { where: Record<string, unknown>; select?: unknown };

function createMockDb(state: MockState) {
  const client = {
    user: {
      findUnique: vi.fn(async ({ where }: FindArgs) => {
        const id = where.id as number;
        if (where.active === true && state.inactive.has(id)) return null;
        const role = state.users[id];
        return role ? { id, role } : null;
      }),
      findMany: vi.fn(async () => []),
      findFirst: vi.fn(async () => null),
      create: vi.fn(async () => ({ id: 99 })),
      update: vi.fn(async () => ({ id: 1 })),
      deleteMany: vi.fn(async () => ({ count: 1 })),
    },
    authMethod: {
      findMany: vi.fn(async () => []),
    },
    setting: {
      findMany: vi.fn(async () => state.settings),
    },
    warehouse: {
      findUnique: vi.fn(async ({ where }: FindArgs) =>
        state.warehouses.has(where.id as number)
          ? { id: where.id, archived: false }
          : null,
      ),
      create: vi.fn(async () => ({ id: 3, name: "New" })),
    },
    // inventory tables: a forbidden call must never reach them
    stock: { upsert: vi.fn(), updateMany: vi.fn(), createMany: vi.fn() },
    booking: { create: vi.fn(), findUnique: vi.fn() },
    article: { create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    category: { create: vi.fn(), findUnique: vi.fn(async () => ({ id: 1 })) },
    auditLog: { create: vi.fn(async () => ({})) },
    warehouseMember: {
      findUnique: vi.fn(async ({ where }: FindArgs) => {
        const key = where.userId_warehouseId as {
          userId: number;
          warehouseId: number;
        };
        const role = state.members[`${key.userId}:${key.warehouseId}`];
        return role ? { role } : null;
      }),
    },
  };

  // interactive transactions run against the same mock client
  return Object.assign(client, {
    $transaction: vi.fn(async (arg: unknown) =>
      typeof arg === "function"
        ? (arg as (tx: typeof client) => Promise<unknown>)(client)
        : Promise.all(arg as Promise<unknown>[]),
    ),
  });
}

let state: MockState;
let db: ReturnType<typeof createMockDb>;

beforeEach(() => {
  state = createState();
  db = createMockDb(state);
});

function sessionFor(userId: number): Session {
  return {
    user: {
      id: String(userId),
      userName: `user${userId}`,
      displayName: null,
      email: null,
      image: null,
    },
    expires: new Date(Date.now() + 60_000).toISOString(),
  };
}

function callerFor(userId: number | null) {
  return createCaller({
    db: db as never,
    session: userId === null ? null : sessionFor(userId),
    headers: new Headers(),
  });
}

/** Authorization context of a user, as `protectedProcedure` builds it. */
function ctxFor(userId: number) {
  return { db: db as never, user: { id: userId, role: state.users[userId]! } };
}

async function expectCode(promise: Promise<unknown>, code: TRPCError["code"]) {
  const error: unknown = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(TRPCError);
  expect((error as TRPCError).code).toBe(code);
}

describe("authentication", () => {
  it("rejects anonymous callers with UNAUTHORIZED", async () => {
    const anon = callerFor(null);
    await expectCode(anon.user.findAll(), "UNAUTHORIZED");
    await expectCode(anon.user.getRole(), "UNAUTHORIZED");
    await expectCode(
      anon.user.create({
        userName: "evil",
        displayName: "evil",
        role: "ADMINISTRATOR",
        authMethod: 1,
        password: "x",
      }),
      "UNAUTHORIZED",
    );
    await expectCode(
      anon.user.updateRole({ id: 1, role: "ADMINISTRATOR" }),
      "UNAUTHORIZED",
    );
    await expectCode(anon.authMethod.findAll(), "UNAUTHORIZED");
    await expectCode(anon.database.migrate(), "UNAUTHORIZED");
    expect(db.user.create).not.toHaveBeenCalled();
  });

  it("rejects a valid JWT whose user no longer exists", async () => {
    await expectCode(callerFor(999).user.getRole(), "UNAUTHORIZED");
  });

  it("rejects the session of a deactivated user", async () => {
    state.inactive.add(ADMIN);
    await expectCode(callerFor(ADMIN).user.getRole(), "UNAUTHORIZED");
    await expectCode(callerFor(ADMIN).user.findAll(), "UNAUTHORIZED");
  });

  it("returns the role from the database, not from the token", async () => {
    await expect(callerFor(ADMIN).user.getRole()).resolves.toBe(
      "ADMINISTRATOR",
    );
    state.users[ADMIN] = "USER"; // demoted while the JWT is still valid
    await expect(callerFor(ADMIN).user.getRole()).resolves.toBe("USER");
    await expectCode(callerFor(ADMIN).authMethod.findAll(), "FORBIDDEN");
  });
});

describe("global admin procedures", () => {
  it("forbids plain users", async () => {
    const user = callerFor(PLAIN_USER);
    await expectCode(
      user.user.updateRole({ id: PLAIN_USER, role: "ADMINISTRATOR" }),
      "FORBIDDEN",
    );
    await expectCode(
      user.user.setActive({ id: ADMIN, active: false }),
      "FORBIDDEN",
    );
    await expectCode(user.user.exists({ userName: "admin" }), "FORBIDDEN");
    await expectCode(
      user.user.resetPassword({ id: ADMIN, password: "12345678" }),
      "FORBIDDEN",
    );
    await expectCode(user.authMethod.findAll(), "FORBIDDEN");
    await expectCode(user.authMethod.delete({ id: 1 }), "FORBIDDEN");
    await expectCode(user.authMethod.test({ id: 1 }), "FORBIDDEN");
    await expectCode(
      user.authMethod.update({
        id: 1,
        type: "AD",
        description: "directory",
        controllers: "ldap.example.com",
        baseDN: "dc=example,dc=com",
        usersDN: "",
        uidAttribute: "",
        accountSuffix: "@example.com",
        securityType: "TLS",
        port: 389,
        userName: "stocca",
        password: "",
      }),
      "FORBIDDEN",
    );
    // the full user directory is admin-only; pickers use user.search
    await expectCode(user.user.findAll(), "FORBIDDEN");
    await expectCode(user.settings.get(), "FORBIDDEN");
    await expectCode(user.settings.status(), "FORBIDDEN");
    await expectCode(user.settings.syncDirectories(), "FORBIDDEN");
    await expectCode(user.settings.pruneAuditLog(), "FORBIDDEN");
    await expectCode(user.settings.anonymizeRecipients(), "FORBIDDEN");
    await expectCode(
      user.settings.expiredRecipients({ days: 30 }),
      "FORBIDDEN",
    );
    // schema state and migrations
    await expectCode(user.database.status(), "FORBIDDEN");
    await expectCode(user.database.check(), "FORBIDDEN");
    await expectCode(user.database.migrate(), "FORBIDDEN");
    expect(db.user.update).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("forbids operators", async () => {
    await expectCode(
      callerFor(OPERATOR).user.updateRole({ id: 1, role: "USER" }),
      "FORBIDDEN",
    );
    await expectCode(callerFor(OPERATOR).settings.get(), "FORBIDDEN");
    await expectCode(callerFor(OPERATOR).database.migrate(), "FORBIDDEN");
  });

  it("allows administrators", async () => {
    await callerFor(ADMIN).user.updateRole({
      id: PLAIN_USER,
      role: "OPERATOR",
    });
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: PLAIN_USER },
      data: { role: "OPERATOR" },
    });
    await expect(callerFor(ADMIN).authMethod.findAll()).resolves.toEqual([]);
  });
});

describe("secrets", () => {
  it("user.findAll only selects non-secret fields", async () => {
    await callerFor(ADMIN).user.findAll();
    const [args] = db.user.findMany.mock.calls[0] as unknown as [
      { select: Record<string, boolean> },
    ];
    expect(args.select).toBeDefined();
    expect(args.select).not.toHaveProperty("password");
  });

  it("user.find only selects public fields", async () => {
    await callerFor(PLAIN_USER).user.find({ id: OTHER_USER });
    expect(db.user.findUnique).toHaveBeenLastCalledWith({
      where: { id: OTHER_USER },
      select: publicUserSelect,
    });
    expect(publicUserSelect).not.toHaveProperty("password");
  });
});

describe("warehouse roles", () => {
  it("ranks MANAGER above STAFF above READER", () => {
    expect(hasWarehouseRole("MANAGER", "STAFF")).toBe(true);
    expect(hasWarehouseRole("STAFF", "STAFF")).toBe(true);
    expect(hasWarehouseRole("STAFF", "MANAGER")).toBe(false);
    expect(hasWarehouseRole("READER", "STAFF")).toBe(false);
    expect(hasWarehouseRole("READER", "READER")).toBe(true);
  });

  it("makes every user at least READER without a stored role", async () => {
    await expect(
      getWarehouseRole(ctxFor(PLAIN_USER), WAREHOUSE_B),
    ).resolves.toBe("READER");
    await expect(getWarehouseRole(ctxFor(OPERATOR), WAREHOUSE_A)).resolves.toBe(
      "READER",
    );
  });

  it("returns the stored role", async () => {
    await expect(
      getWarehouseRole(ctxFor(PLAIN_USER), WAREHOUSE_A),
    ).resolves.toBe("STAFF");
    await expect(
      getWarehouseRole(ctxFor(OTHER_USER), WAREHOUSE_A),
    ).resolves.toBe("MANAGER");
  });

  it("makes administrators MANAGER in every warehouse", async () => {
    await expect(getWarehouseRole(ctxFor(ADMIN), WAREHOUSE_B)).resolves.toBe(
      "MANAGER",
    );
    expect(db.warehouseMember.findUnique).not.toHaveBeenCalled();
  });

  it("returns NOT_FOUND for unknown warehouses", async () => {
    await expectCode(getWarehouseRole(ctxFor(ADMIN), 999), "NOT_FOUND");
    await expectCode(
      assertWarehouseRole(ctxFor(PLAIN_USER), 999, "READER"),
      "NOT_FOUND",
    );
  });

  it("asserts the minimum role", async () => {
    await expect(
      assertWarehouseRole(ctxFor(PLAIN_USER), WAREHOUSE_A, "STAFF"),
    ).resolves.toBe("STAFF");
    await expectCode(
      assertWarehouseRole(ctxFor(PLAIN_USER), WAREHOUSE_A, "MANAGER"),
      "FORBIDDEN",
    );
    await expectCode(
      assertWarehouseRole(ctxFor(PLAIN_USER), WAREHOUSE_B, "STAFF"),
      "FORBIDDEN",
    );
    await expect(
      assertWarehouseRole(ctxFor(PLAIN_USER), WAREHOUSE_B, "READER"),
    ).resolves.toBe("READER");
  });
});

describe("inventory procedures", () => {
  const untouched = () => {
    expect(db.stock.upsert).not.toHaveBeenCalled();
    expect(db.stock.createMany).not.toHaveBeenCalled();
    expect(db.booking.create).not.toHaveBeenCalled();
    expect(db.article.create).not.toHaveBeenCalled();
  };

  it("lets only staff and managers book", async () => {
    const booking = {
      type: "WITHDRAWAL" as const,
      articleId: 1,
      quantity: 1,
    };
    // READER (no stored role) in warehouse B
    await expectCode(
      callerFor(PLAIN_USER).booking.book({
        ...booking,
        warehouseId: WAREHOUSE_B,
      }),
      "FORBIDDEN",
    );
    await expectCode(
      callerFor(PLAIN_USER).booking.transfer({
        articleId: 1,
        fromWarehouseId: WAREHOUSE_A,
        toWarehouseId: WAREHOUSE_B,
        quantity: 1,
      }),
      "FORBIDDEN",
    );
    untouched();
  });

  it("reserves stocktaking, minimums and roles for managers", async () => {
    const staff = callerFor(PLAIN_USER); // STAFF in A
    await expectCode(
      staff.booking.adjust({
        articleId: 1,
        warehouseId: WAREHOUSE_A,
        counted: 3,
        comment: "count",
      }),
      "FORBIDDEN",
    );
    await expectCode(
      staff.stock.updateSettings({
        articleId: 1,
        warehouseId: WAREHOUSE_A,
        minQuantity: 5,
      }),
      "FORBIDDEN",
    );
    await expectCode(
      staff.warehouse.setMemberRole({
        warehouseId: WAREHOUSE_A,
        userId: PLAIN_USER,
        role: "MANAGER",
      }),
      "FORBIDDEN",
    );
    await expectCode(
      staff.warehouse.setArchived({ id: WAREHOUSE_A, archived: true }),
      "FORBIDDEN",
    );
    await expectCode(
      staff.warehouse.update({ id: WAREHOUSE_A, name: "x" }),
      "FORBIDDEN",
    );
    untouched();
  });

  it("lets only operators and administrators maintain the catalog", async () => {
    const user = callerFor(OTHER_USER); // manager of A, but global USER
    await expectCode(user.category.create({ name: "Cables" }), "FORBIDDEN");
    await expectCode(user.category.delete({ id: 1 }), "FORBIDDEN");
    await expectCode(
      user.article.create({ name: "Cable", categoryId: 1, unit: "PIECE" }),
      "FORBIDDEN",
    );
    await expectCode(
      user.article.setActive({ id: 1, active: false }),
      "FORBIDDEN",
    );
    expect(db.category.create).not.toHaveBeenCalled();
    untouched();
  });

  it("needs STAFF for the initial stock of a new article", async () => {
    await expectCode(
      callerFor(OPERATOR).article.create({
        name: "Cable",
        categoryId: 1,
        unit: "PIECE",
        initialStock: { warehouseId: WAREHOUSE_A, quantity: 5 },
      }),
      "FORBIDDEN",
    );
    untouched();
  });

  it("creates warehouses from the configured global role on", async () => {
    // default: OPERATOR
    await expectCode(
      callerFor(PLAIN_USER).warehouse.create({ name: "Branch" }),
      "FORBIDDEN",
    );
    await callerFor(OPERATOR).warehouse.create({ name: "Branch" });
    expect(db.warehouse.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          members: { create: { userId: OPERATOR, role: "MANAGER" } },
        }) as unknown,
      }),
    );

    state.settings = [{ key: "warehouseCreationRole", value: "USER" }];
    await callerFor(PLAIN_USER).warehouse.create({ name: "Branch 2" });
    expect(db.warehouse.create).toHaveBeenCalledTimes(2);
  });

  it("keeps the mail settings admin-only", async () => {
    await expectCode(callerFor(OPERATOR).mail.get(), "FORBIDDEN");
    await expectCode(
      callerFor(OPERATOR).mail.sendTest({ to: "a@example.com" }),
      "FORBIDDEN",
    );
  });
});
