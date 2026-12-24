import { describe, expect, it } from "vitest";
import {
  apiKeyListInput,
  articleIdsInput,
  controllers,
  createAuthMethodInput,
  createUserInput,
  description,
  id,
  name,
  parseRouteId,
  password,
  port,
  uidAttribute,
  userName,
  DESCRIPTION_MAX,
  TEXT_MAX,
  WEBHOOK_EVENTS,
  webhookInput,
} from "~/lib/validators";

const ok = (
  schema: { safeParse: (v: unknown) => { success: boolean } },
  v: unknown,
) => schema.safeParse(v).success;

describe("id", () => {
  it("accepts positive integers", () => {
    expect(ok(id, 1)).toBe(true);
    expect(ok(id, 2_147_483_647)).toBe(true);
  });
  it("rejects floats, zero, negatives and overflow", () => {
    for (const value of [0, -1, 1.5, NaN, Infinity, 2_147_483_648, "1"]) {
      expect(ok(id, value)).toBe(false);
    }
  });
});

describe("parseRouteId", () => {
  it("parses canonical positive integers", () => {
    expect(parseRouteId("1")).toBe(1);
    expect(parseRouteId("42")).toBe(42);
    expect(parseRouteId("2147483647")).toBe(2147483647);
  });
  it("returns null for anything else", () => {
    for (const value of [
      "",
      "0",
      "-1",
      "01",
      "1.5",
      "1e3",
      " 1",
      "abc",
      "NaN",
      "2147483648",
      "99999999999",
    ]) {
      expect(parseRouteId(value)).toBeNull();
    }
  });
});

describe("text fields", () => {
  it("trims and bounds names", () => {
    expect(name.parse("  Hauptlager  ")).toBe("Hauptlager");
    expect(ok(name, "   ")).toBe(false);
    expect(ok(name, "a".repeat(100))).toBe(true);
    expect(ok(name, "a".repeat(101))).toBe(false);
  });
  it("bounds descriptions", () => {
    expect(ok(description, "")).toBe(true);
    expect(ok(description, "a".repeat(DESCRIPTION_MAX))).toBe(true);
    expect(ok(description, "a".repeat(DESCRIPTION_MAX + 1))).toBe(false);
  });
  it("keeps TEXT column limits below the column size", () => {
    expect(DESCRIPTION_MAX).toBeLessThanOrEqual(TEXT_MAX);
  });
  it("validates user names", () => {
    expect(ok(userName, "john.doe@corp")).toBe(true);
    expect(ok(userName, "ab")).toBe(false);
    expect(ok(userName, "john doe")).toBe(false);
    expect(ok(userName, "a".repeat(65))).toBe(false);
  });
  it("validates passwords", () => {
    expect(ok(password, "12345678")).toBe(true);
    expect(ok(password, "1234567")).toBe(false);
    expect(ok(password, "a".repeat(257))).toBe(false);
  });
});

describe("auth method fields", () => {
  it("validates controller lists", () => {
    expect(ok(controllers, "dc1.example.com")).toBe(true);
    expect(ok(controllers, "dc1.example.com:636, 10.0.0.2:389")).toBe(true);
    expect(ok(controllers, "[::1]:389")).toBe(true);
    expect(ok(controllers, "")).toBe(false);
    expect(ok(controllers, "dc1:70000")).toBe(false);
    expect(ok(controllers, "ldap://dc1")).toBe(false);
    expect(ok(controllers, "dc1)(uid=*")).toBe(false);
  });
  it("validates ports", () => {
    expect(ok(port, 389)).toBe(true);
    expect(ok(port, 0)).toBe(false);
    expect(ok(port, 65536)).toBe(false);
    expect(ok(port, 389.5)).toBe(false);
  });
  it("validates uid attributes", () => {
    expect(ok(uidAttribute, "sAMAccountName")).toBe(true);
    expect(ok(uidAttribute, "uid")).toBe(true);
    expect(ok(uidAttribute, "1uid")).toBe(false);
    expect(ok(uidAttribute, "uid)(|(x=*")).toBe(false);
  });

  const base = {
    description: "Corp LDAP",
    controllers: "",
    baseDN: "",
    usersDN: "",
    uidAttribute: "",
    accountSuffix: "",
    securityType: "TLS" as const,
    port: 0,
    userName: "",
    password: "",
  };

  it("allows empty LDAP fields for LOCAL methods", () => {
    expect(ok(createAuthMethodInput, { ...base, type: "LOCAL" })).toBe(true);
  });
  it("requires valid connection settings for LDAP/AD", () => {
    expect(ok(createAuthMethodInput, { ...base, type: "LDAP" })).toBe(false);
    expect(
      ok(createAuthMethodInput, {
        ...base,
        type: "LDAP",
        controllers: "ldap.example.com",
        port: 389,
        uidAttribute: "uid",
      }),
    ).toBe(true);
    expect(
      ok(createAuthMethodInput, {
        ...base,
        type: "AD",
        controllers: "dc1.example.com",
        port: 389,
      }),
    ).toBe(true);
  });
});

describe("entity inputs", () => {
  it("allows a null password for external users", () => {
    expect(
      ok(createUserInput, {
        userName: "jdoe",
        displayName: "",
        role: "USER",
        authMethod: 1,
        password: null,
      }),
    ).toBe(true);
  });
});

describe("lists", () => {
  it("reports an oversized list once instead of once per entry", () => {
    const oversized = Array<string>(10_000).fill("x");
    const ids = articleIdsInput.safeParse({ ids: oversized });
    expect(ids.error?.issues).toHaveLength(1);

    const events = webhookInput.shape.events;
    expect(events.safeParse(oversized).error?.issues).toHaveLength(1);
    expect(ok(events, [...WEBHOOK_EVENTS])).toBe(true);
  });
});

describe("defaults", () => {
  it("fills the defaults of an omitted input", () => {
    expect(apiKeyListInput.parse(undefined)).toEqual({ all: false });
  });
});
