import { describe, expect, it, vi } from "vitest";
import { nextDemoResetAt, parseDemoConfig } from "./config";
import { DEMO_ARTICLES, DEMO_USERS } from "./data";
import { planDemoData } from "./plan";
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
