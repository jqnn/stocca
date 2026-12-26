import { z } from "zod";
import { AuthMethodType, SecurityType } from "@prisma/client";
import {
  controllers,
  id,
  ldapString,
  name,
  port,
  splitControllers,
  uidAttribute,
} from "./common";
import { PASSWORD_MAX } from "./limits";

export const authMethodExistsInput = z.object({ description: name });

/**
 * Field shapes without the type-dependent rules. LOCAL methods are created
 * with empty LDAP fields and port 0 by the current dialog, so the strict
 * `controllers`/`port`/`uidAttribute` rules only apply to AD/LDAP (see
 * {@link createAuthMethodInput}).
 */
export const authMethodBaseInput = z.object({
  description: name,
  type: z.nativeEnum(AuthMethodType),
  controllers: ldapString,
  baseDN: ldapString,
  usersDN: ldapString,
  uidAttribute: ldapString,
  accountSuffix: ldapString,
  securityType: z.nativeEnum(SecurityType),
  port: z.number().int().min(0).max(65535),
  userName: ldapString,
  password: z.string().max(PASSWORD_MAX),
});

function checkDirectoryFields(
  value: z.output<typeof authMethodBaseInput>,
  ctx: z.RefinementCtx,
) {
  if (value.type === AuthMethodType.LOCAL) return;

  const check = (path: string, schema: z.ZodType, input: unknown) => {
    const result = schema.safeParse(input);
    if (result.success) return;
    for (const issue of result.error.issues) {
      ctx.addIssue({ ...issue, path: [path, ...issue.path] });
    }
  };

  check("controllers", controllers, value.controllers);
  check("port", port, value.port);
  if (value.type === AuthMethodType.LDAP || value.uidAttribute !== "") {
    check("uidAttribute", uidAttribute, value.uidAttribute);
  }
}

export const createAuthMethodInput =
  authMethodBaseInput.superRefine(checkDirectoryFields);
export type CreateAuthMethodInput = z.infer<typeof createAuthMethodInput>;

/** Where, and how well protected, the bind password is sent. */
export type DirectoryServer = {
  controllers: string | null;
  port: number | null;
  securityType: SecurityType | null;
};

/** Whether an edited method no longer talks to the same servers as before. */
export function isOtherDirectoryServer(
  before: DirectoryServer,
  after: DirectoryServer,
) {
  const hosts = ({ controllers }: DirectoryServer) =>
    splitControllers(controllers ?? "").join();
  return (
    hosts(before) !== hosts(after) ||
    before.port !== after.port ||
    before.securityType !== after.securityType
  );
}

/** The type cannot be changed; an empty password keeps the stored one. */
export const updateAuthMethodInput = authMethodBaseInput
  .extend({ id })
  .superRefine(checkDirectoryFields);
