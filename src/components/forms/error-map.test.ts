import { zodResolver } from "@hookform/resolvers/zod";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createZodErrorMap } from "~/components/forms/error-map";
import {
  createAuthMethodFormSchema,
  createUserFormSchema,
} from "~/components/forms/schemas";
import type { Translator } from "~/lib/i18n";
import { DEFAULT_SETTINGS, settingsSchema } from "~/lib/settings";

const t = ((key: string, values?: Record<string, unknown>) =>
  key.replace("forms.validation.", "") +
  (values ? ` ${JSON.stringify(values)}` : "")) as unknown as Translator;

/** The message of every invalid field, resolved the way the dialogs do it. */
async function messages(schema: unknown, values: Record<string, unknown>) {
  const resolver = zodResolver(schema as z.ZodType<object, object>, {
    error: createZodErrorMap(t),
  });
  const { errors } = await resolver(values, undefined, {
    fields: {},
    shouldUseNativeValidation: false,
  });
  return Object.fromEntries(
    Object.entries(errors).map(([field, error]) => [
      field,
      (error as { message?: string }).message,
    ]),
  );
}

describe("createZodErrorMap", () => {
  const field = async (schema: z.ZodType, value: unknown) =>
    (await messages(z.object({ field: schema }), { field: value })).field;

  it("translates missing values", async () => {
    expect(await field(z.string(), undefined)).toBe("required");
    expect(await field(z.string(), null)).toBe("required");
    expect(await field(z.number(), undefined)).toBe("required");
    expect(await field(z.string().min(1), "")).toBe("required");
  });

  it("translates numbers", async () => {
    const count = z.number().int().min(2).max(5);
    expect(await field(count, NaN)).toBe("notANumber");
    expect(await field(count, "3")).toBe("notANumber");
    expect(await field(count, 2.5)).toBe("notAnInteger");
    expect(await field(count, 1)).toBe('tooSmall {"min":2}');
    expect(await field(count, 6)).toBe('tooBig {"max":5}');
    expect(await field(count, 3)).toBeUndefined();
  });

  it("translates text", async () => {
    expect(await field(z.string().min(3), "a")).toBe('tooShort {"min":3}');
    expect(await field(z.string().max(1), "abc")).toBe('tooLong {"max":1}');
    expect(await field(z.string().email(), "a@")).toBe("invalidEmail");
    expect(await field(z.string().regex(/^a$/), "b")).toBe("invalidFormat");
  });

  it("translates selects", async () => {
    const select = z.enum(["A", "B"]);
    expect(await field(select, "")).toBe("required");
    expect(await field(select, undefined)).toBe("required");
    expect(await field(select, "C")).toBe("invalidOption");
  });

  it("falls back to a generic message and keeps explicit ones", async () => {
    expect(
      await field(
        z.string().refine(() => false),
        "x",
      ),
    ).toBe("invalid");
    expect(
      await field(
        z.string().refine(() => false, "Own text"),
        "x",
      ),
    ).toBe("Own text");
  });
});

describe("form schemas", () => {
  it("translates issues forwarded from nested schemas", async () => {
    const schema = createUserFormSchema(() => true);
    const user = { displayName: "A", role: "USER", authMethod: "1" };
    expect(
      await messages(schema, {
        ...user,
        userName: "a b",
        password: "x",
        email: "nope",
      }),
    ).toEqual({
      userName: "invalidFormat",
      email: "invalidEmail",
      password: expect.stringMatching(/^tooShort/) as string,
    });
    expect(
      await messages(schema, {
        ...user,
        userName: "anna",
        password: "x",
        email: "",
      }),
    ).toEqual({ password: expect.stringMatching(/^tooShort/) as string });
  });

  it("requires the fields of the chosen directory type", async () => {
    const method = {
      description: "Directory",
      controllers: "dc.example.org",
      baseDN: "dc=example",
      accountSuffix: "",
      usersDN: "",
      uidAttribute: "",
      securityType: "TLS",
      port: 636,
      userName: "bind",
      password: "secret",
    };
    expect(
      await messages(createAuthMethodFormSchema, { ...method, type: "AD" }),
    ).toEqual({ accountSuffix: "required" });
    expect(
      await messages(createAuthMethodFormSchema, { ...method, type: "LDAP" }),
    ).toEqual({ usersDN: "required", uidAttribute: "required" });
    expect(
      await messages(createAuthMethodFormSchema, {
        ...method,
        type: "LDAP",
        usersDN: "ou=users",
        uidAttribute: "1 2",
      }),
    ).toEqual({ uidAttribute: "invalidFormat" });
  });

  it("translates the custom limits of the settings", async () => {
    expect(
      await messages(settingsSchema, {
        ...DEFAULT_SETTINGS,
        webRateLimitPerMinute: 5,
      }),
    ).toEqual({ webRateLimitPerMinute: 'tooSmall {"min":60}' });
  });
});
