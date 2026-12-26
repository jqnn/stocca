import { describe, expect, it } from "vitest";
import {
  createAuthMethodFormSchema,
  updateAuthMethodFormSchema,
} from "~/components/forms/schemas";

const values = {
  type: "AD" as const,
  description: "Head office",
  controllers: "dc1.example.com",
  baseDN: "DC=example,DC=com",
  accountSuffix: "@example.com",
  usersDN: "",
  uidAttribute: "",
  securityType: "TLS" as const,
  port: 389,
  userName: "stocca",
  password: "",
};

/** The fields the schema complains about. */
function problems(schema: typeof createAuthMethodFormSchema, input: unknown) {
  const result = schema.safeParse(input);
  return result.success ? [] : result.error.issues.map((i) => i.path.join());
}

describe("directory method forms", () => {
  it("need a password to create a method", () => {
    expect(problems(createAuthMethodFormSchema, values)).toEqual(["password"]);
    expect(
      problems(createAuthMethodFormSchema, { ...values, password: "secret" }),
    ).toEqual([]);
  });

  it("keep the stored password while the server stays the same", () => {
    const schema = updateAuthMethodFormSchema(values);
    expect(problems(schema, { ...values, userName: "svc-stocca" })).toEqual([]);
    expect(problems(schema, { ...values, port: 636 })).toEqual(["password"]);
    expect(
      problems(schema, { ...values, port: 636, password: "secret" }),
    ).toEqual([]);
  });

  it("ask for the fields of the type", () => {
    const ldap = { ...values, type: "LDAP" as const, password: "secret" };
    expect(problems(createAuthMethodFormSchema, ldap)).toEqual([
      "usersDN",
      "uidAttribute",
    ]);
    expect(
      problems(createAuthMethodFormSchema, {
        ...values,
        accountSuffix: "",
        password: "secret",
      }),
    ).toEqual(["accountSuffix"]);
  });
});
