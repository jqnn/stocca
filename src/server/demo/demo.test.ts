import { describe, expect, it, vi } from "vitest";
import { nextDemoResetAt, parseDemoConfig } from "./config";
import { DEMO_ARTICLES, DEMO_USERS, DEMO_WITHDRAWAL_NOTES } from "./data";
import { planDemoData } from "./plan";
import { compatibleDevices } from "~/lib/article-search";
import { needsReorder, surplusOf } from "~/lib/reorder";
import { DEFAULT_SETTINGS, settingsSchema } from "~/lib/settings";
import { ticketUrl } from "~/lib/ticket-url";
import { articleInput } from "~/lib/validators";

describe("parseDemoConfig", () => {
  it("is disabled unless DEMO is exactly true", () => {
    expect(parseDemoConfig({})).toEqual({ enabled: false });
    expect(parseDemoConfig({ DEMO: "1" })).toEqual({ enabled: false });
  });

  it("offers only accounts that have a password", () => {
    const config = parseDemoConfig({ DEMO: "true", DEMO_PASSWORD: "demo" });
    expect(config).toMatchObject({
      enabled: true,
      accounts: [{ userName: "demo", password: "demo" }],
    });
  });

  it("parses the reset interval and falls back to the default", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const interval = (value?: string) => {
      const config = parseDemoConfig({
        DEMO: "true",
        DEMO_RESET_INTERVAL: value,
      });
      return config.enabled ? config.resetIntervalMinutes : null;
    };
    expect(interval()).toBe(60);
    expect(interval("")).toBe(60);
    expect(interval("15")).toBe(15);
    expect(interval("0")).toBe(0);
    expect(interval("-5")).toBe(60);
    expect(interval("abc")).toBe(60);
    expect(interval("999999")).toBe(7 * 24 * 60);
  });

  it("accepts full locales and language codes", () => {
    const locale = (value?: string) => {
      const config = parseDemoConfig({ DEMO: "true", DEMO_LOCALE: value });
      return config.enabled ? config.locale : null;
    };
    expect(locale()).toBe("en-US");
    expect(locale("de")).toBe("de-DE");
    expect(locale("de-de")).toBe("de-DE");
    expect(locale("fr")).toBe("en-US");
  });
});

describe("nextDemoResetAt", () => {
  it("aligns resets to the wall clock", () => {
    const hour = 60 * 60_000;
    expect(nextDemoResetAt(60, 5 * hour)).toBe(6 * hour);
    expect(nextDemoResetAt(60, 5 * hour + 1)).toBe(6 * hour);
    expect(nextDemoResetAt(30, 5 * hour + 31 * 60_000)).toBe(6 * hour);
  });
});

describe("demo data", () => {
  const now = new Date("2026-12-14T09:30:00Z");
  const plans = (["en-US", "de-DE"] as const).map((locale) =>
    planDemoData({ locale, now, barcodePrefix: "IT-" }),
  );

  it("has the shared accounts first, with fixed ids", () => {
    expect(DEMO_USERS.slice(0, 2).map((user) => user.userName)).toEqual([
      "admin",
      "demo",
    ]);
    expect(DEMO_USERS[0]!.role).toBe("ADMINISTRATOR");
  });

  it.each(plans.map((plan, index) => [index, plan] as const))(
    "keeps the journal consistent with the stock (locale %i)",
    (_, plan) => {
      const running = new Map<string, number>();
      let lastTime = 0;
      for (const booking of plan.bookings) {
        const key = `${booking.articleId}:${booking.warehouseId}`;
        const after = (running.get(key) ?? 0) + booking.quantity;
        running.set(key, after);
        expect(booking.stockAfter).toBe(after);
        // a sample journal never runs out of stock
        expect(booking.stockAfter, key).toBeGreaterThanOrEqual(0);
        expect(booking.createdAt.getTime()).toBeGreaterThanOrEqual(lastTime);
        expect(booking.createdAt.getTime()).toBeLessThan(now.getTime());
        lastTime = booking.createdAt.getTime();
      }
      for (const stock of plan.stocks) {
        expect(
          running.get(`${stock.articleId}:${stock.warehouseId}`) ?? 0,
        ).toBe(stock.quantity);
      }
    },
  );

  it("books only in warehouses that are not archived", () => {
    const [plan] = plans;
    const archived = new Set(
      plan!.warehouses.filter((w) => w.archived).map((w) => w.id),
    );
    expect(archived.size).toBeGreaterThan(0);
    expect(plan!.stocks.some((s) => archived.has(s.warehouseId))).toBe(false);
  });

  it("pairs transfers and lets reversals follow what they undo", () => {
    const [plan] = plans;
    const bookings = plan!.bookings;
    const transfers = new Map<string, typeof bookings>();
    for (const booking of bookings) {
      if (!booking.transferId) continue;
      transfers.set(booking.transferId, [
        ...(transfers.get(booking.transferId) ?? []),
        booking,
      ]);
    }
    expect(transfers.size).toBeGreaterThan(0);
    for (const pair of transfers.values()) {
      expect(pair.map((booking) => booking.type).sort()).toEqual([
        "TRANSFER_IN",
        "TRANSFER_OUT",
      ]);
      expect(pair[0]!.quantity + pair[1]!.quantity).toBe(0);
    }

    const reversals = bookings.filter((booking) => booking.reversalOfId);
    expect(reversals.length).toBeGreaterThan(0);
    for (const reversal of reversals) {
      const original = bookings.find((b) => b.id === reversal.reversalOfId);
      expect(original).toBeDefined();
      expect(original!.id).toBeLessThan(reversal.id);
      expect(original!.quantity + reversal.quantity).toBe(0);
    }
  });

  it("shows the reorder list: some stock is below its minimum", () => {
    const [plan] = plans;
    const low = plan!.stocks.filter(
      (stock) => stock.quantity! < stock.minQuantity!,
    );
    expect(low.length).toBeGreaterThan(0);
    expect(low.some((stock) => stock.orderedQuantity)).toBe(true);
    expect(low.some((stock) => !stock.orderedQuantity)).toBe(true);
  });

  it("offers the surplus of another warehouse before ordering", () => {
    const [plan] = plans;
    const warehouseOf = new Map(
      plan!.reservations.map((row) => [row.id, row.warehouseId]),
    );
    const states = plan!.stocks.map((stock) => ({
      articleId: stock.articleId,
      warehouseId: stock.warehouseId,
      quantity: stock.quantity!,
      minQuantity: stock.minQuantity!,
      targetQuantity: stock.targetQuantity!,
      reserved: plan!.reservationItems
        .filter(
          (item) =>
            item.articleId === stock.articleId &&
            warehouseOf.get(item.reservationId) === stock.warehouseId,
        )
        .reduce((sum, item) => sum + item.quantity - (item.issued ?? 0), 0),
    }));
    const short = states.filter(needsReorder);
    expect(
      short.some((state) =>
        states.some(
          (other) =>
            other.articleId === state.articleId &&
            other.warehouseId !== state.warehouseId &&
            surplusOf(other) > 0,
        ),
      ),
    ).toBe(true);
    // and something is only short because part of it is reserved
    expect(short.some((state) => state.quantity >= state.minQuantity)).toBe(
      true,
    );
  });

  it("waits for the rest of a partial delivery", () => {
    const [plan] = plans;
    const receipt = plan!.bookings.find((booking) => booking.orderedAt);
    expect(receipt).toMatchObject({
      type: "RECEIPT",
      orderedQuantity: receipt!.quantity,
    });
    const stock = plan!.stocks.find(
      (row) =>
        row.articleId === receipt!.articleId &&
        row.warehouseId === receipt!.warehouseId,
    );
    // the same order is still open
    expect(stock!.orderedAt).toEqual(receipt!.orderedAt);
    expect(stock!.orderedQuantity).toBeGreaterThan(0);
    expect(receipt!.createdAt.getTime()).toBeGreaterThan(
      (receipt!.orderedAt as Date).getTime(),
    );
  });

  it("takes something back", () => {
    const [plan] = plans;
    const returned = plan!.bookings.find((row) => row.type === "RETURN");
    expect(returned!.quantity).toBeGreaterThan(0);
    expect(returned!.recipientName).toBeTruthy();
    expect(returned!.ticket).toBeTruthy();
  });

  it("has handed out part of a reservation that is due soon", () => {
    const [plan] = plans;
    const partly = plan!.reservationItems.filter((item) => item.issued);
    expect(partly.length).toBeGreaterThan(0);
    for (const item of partly) {
      const reservation = plan!.reservations.find(
        (row) => row.id === item.reservationId,
      )!;
      const issues = plan!.bookings.filter(
        (booking) =>
          booking.reservationId === item.reservationId &&
          booking.articleId === item.articleId,
      );
      expect(issues.reduce((sum, row) => sum - row.quantity, 0)).toBe(
        item.issued,
      );
      for (const issue of issues) {
        expect(issue).toMatchObject({
          type: "WITHDRAWAL",
          warehouseId: reservation.warehouseId,
          recipientName: reservation.recipientName,
          ticket: reservation.ticket,
        });
        expect(issue.createdAt.getTime()).toBeGreaterThan(
          (reservation.createdAt as Date).getTime(),
        );
      }
      const days =
        ((reservation.dueDate as Date).getTime() - now.getTime()) /
        (24 * 60 * 60_000);
      expect(days).toBeLessThanOrEqual(
        DEFAULT_SETTINGS.reservationReminderDays,
      );
    }
    const open = plan!.reservationItems.filter(
      (item) =>
        item.reservationId === partly[0]!.reservationId &&
        item.quantity > (item.issued ?? 0),
    );
    expect(open.length).toBeGreaterThan(0);
  });

  it("has a completed stocktake that booked its differences", () => {
    const [plan] = plans;
    const [stocktake] = plan!.stocktakes;
    expect(stocktake).toMatchObject({ status: "COMPLETED" });
    const items = plan!.stocktakeItems.filter(
      (item) => item.stocktakeId === stocktake!.id,
    );
    const adjustments = plan!.bookings.filter(
      (booking) => booking.stocktakeId === stocktake!.id,
    );
    expect(adjustments.length).toBeGreaterThan(0);
    expect(items.map((item) => item.articleId).sort()).toEqual(
      plan!.stocks
        .filter((stock) => stock.warehouseId === stocktake!.warehouseId)
        .map((stock) => stock.articleId)
        .sort(),
    );
    for (const item of items) {
      const before = plan!.bookings
        .filter(
          (booking) =>
            booking.articleId === item.articleId &&
            booking.warehouseId === stocktake!.warehouseId &&
            booking.createdAt < (item.updatedAt as Date),
        )
        .reduce((sum, booking) => sum + booking.quantity, 0);
      expect(item.stockAtCount).toBe(before);
      const booked = adjustments.find(
        (row) => row.articleId === item.articleId,
      );
      expect(item.counted - item.stockAtCount).toBe(booked?.quantity ?? 0);
    }
  });

  it("names the devices that toner and ink fit", () => {
    const [plan] = plans;
    const devicesOf = (index: number) =>
      compatibleDevices(plan!.articles[index]!.compatibleWith ?? null);
    DEMO_ARTICLES.forEach((article, index) => {
      if (article.category !== "printing") return;
      expect(devicesOf(index).length, article.key).toBeGreaterThan(0);
    });
    const toner = DEMO_ARTICLES.findIndex((article) => article.key === "toner");
    expect(devicesOf(toner)).toContain("HP LaserJet Pro M404dn");
  });

  it("uses every sample note, with recipients and linked tickets", () => {
    const [plan] = plans;
    const withdrawals = plan!.bookings.filter(
      (booking) => booking.type === "WITHDRAWAL" && !booking.reservationId,
    );
    for (const note of DEMO_WITHDRAWAL_NOTES) {
      const used = withdrawals.some(
        (booking) =>
          (booking.comment ?? undefined) === note.comment?.[0] &&
          (booking.recipientName ?? undefined) === note.recipient?.[0] &&
          (booking.ticket ?? undefined) === note.ticket,
      );
      expect(used, JSON.stringify(note)).toBe(true);
    }

    const settings = settingsSchema
      .partial()
      .strict()
      .parse(
        Object.fromEntries(plan!.settings.map((row) => [row.key, row.value])),
      );
    // links only point to the reserved example domain
    const url = ticketUrl(settings.ticketUrlTemplate!, "INC-4711");
    expect(new URL(url!).hostname).toBe("example.com");
  });

  it("creates articles that pass the API validation", () => {
    const [plan] = plans;
    expect(plan!.articles).toHaveLength(DEMO_ARTICLES.length);
    for (const article of plan!.articles) {
      expect(article.code).toMatch(/^IT-\d{5}$/);
      expect(
        articleInput.safeParse({ ...article, image: null }).success,
        article.name,
      ).toBe(true);
      // links only point to the reserved example domain
      if (article.orderUrl) {
        expect(new URL(article.orderUrl).hostname).toMatch(/example\.com$/);
      }
    }
  });

  it("translates the names", () => {
    const [en, de] = plans;
    expect(en!.warehouses[0]!.name).not.toBe(de!.warehouses[0]!.name);
    expect(new Set(de!.articles.map((a) => a.name)).size).toBe(
      DEMO_ARTICLES.length,
    );
  });
});
