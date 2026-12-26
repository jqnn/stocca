import { z } from "zod";
import { AuthMethodType, Role, SecurityType } from "@prisma/client";
import {
  isValidController,
  port,
  splitControllers,
} from "~/lib/validators/common";
import {
  type DirectoryServer,
  isOtherDirectoryServer,
} from "~/lib/validators/auth-method";
import {
  DESCRIPTION_MAX,
  DISPLAY_NAME_MAX,
  EMAIL_MAX,
  NAME_MAX,
  PASSWORD_MAX,
  PASSWORD_MIN,
  USERNAME_MAX,
  USERNAME_MIN,
  VARCHAR_MAX,
} from "~/lib/validators/limits";

/*
 * Client-side form schemas for the create dialogs.
 *
 * The limits come from the server-side input validators
 * (`~/lib/validators/limits`), so client and server reject the same input.
 * Error messages are intentionally omitted: they are produced (and translated)
 * by the zod error map in `./error-map.ts`, so these schemas stay locale-free.
 * The server validators carry English messages for API clients instead,
 * which is why the dialogs do not reuse them directly.
 */

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

export const nameSchema = z.string().trim().min(1).max(NAME_MAX);
export const descriptionSchema = z.string().trim().max(DESCRIPTION_MAX);
export const requiredDescriptionSchema = descriptionSchema.pipe(
  z.string().min(1),
);
export const userNameSchema = z
  .string()
  .trim()
  .min(USERNAME_MIN)
  .max(USERNAME_MAX)
  .regex(/^[A-Za-z0-9._@-]+$/);
export const passwordSchema = z.string().min(PASSWORD_MIN).max(PASSWORD_MAX);
export const portSchema = port;
export const uidAttributeSchema = z
  .string()
  .trim()
  .max(64)
  .regex(/^[A-Za-z][A-Za-z0-9-]*$/);

/**
 * Re-reports the issues of a nested parse on `path`. The nested message is
 * dropped so the (translated) error map formats it like every other issue.
 */
function forwardIssues(
  issues: z.core.$ZodIssue[],
  ctx: z.RefinementCtx,
  path: string,
) {
  for (const issue of issues) {
    ctx.addIssue({ ...issue, message: undefined, path: [path] });
  }
}

/** Optional email address; an empty field means "none" (null). */
export const optionalEmailSchema = z
  .string()
  .trim()
  .max(EMAIL_MAX)
  .transform((value) => (value === "" ? null : value.toLowerCase()))
  .pipe(z.string().email().nullable());

/** A `<Select>` value that must be chosen (Radix uses `""` for "nothing"). */
const requiredSelect = z.string().min(1);

// ---------------------------------------------------------------------------
// Dialog schemas
// ---------------------------------------------------------------------------

export function createUserFormSchema(isLocalMethod: (id: number) => boolean) {
  return z
    .object({
      userName: userNameSchema,
      displayName: z.string().trim().min(1).max(DISPLAY_NAME_MAX),
      role: z.nativeEnum(Role),
      authMethod: requiredSelect.transform(Number),
      password: z.string().max(PASSWORD_MAX),
      email: optionalEmailSchema,
    })
    .superRefine((value, ctx) => {
      if (!isLocalMethod(value.authMethod)) return;
      const result = passwordSchema.safeParse(value.password);
      if (!result.success) forwardIssues(result.error.issues, ctx, "password");
    })
    .transform(({ password, email, ...rest }) => ({
      ...rest,
      password: isLocalMethod(rest.authMethod) ? password : null,
      // directory users get their address from LDAP/AD
      email: isLocalMethod(rest.authMethod) ? email : null,
    }));
}

export const userEmailFormSchema = z.object({ email: optionalEmailSchema });

export const resetPasswordFormSchema = z.object({ password: passwordSchema });

/** Authentication method types that can be created (LOCAL is built-in). */
export const creatableAuthMethodTypes = [
  AuthMethodType.AD,
  AuthMethodType.LDAP,
] as const;

const directoryString = z.string().trim().max(VARCHAR_MAX);

const authMethodFormFields = z.object({
  type: z.enum(creatableAuthMethodTypes),
  description: nameSchema,
  controllers: directoryString
    .pipe(z.string().min(1))
    .refine((value) => splitControllers(value).every(isValidController)),
  baseDN: directoryString.pipe(z.string().min(1)),
  accountSuffix: directoryString,
  usersDN: directoryString,
  uidAttribute: z.string().trim(),
  securityType: z.nativeEnum(SecurityType),
  port: portSchema,
  userName: directoryString.pipe(z.string().min(1)),
  password: z.string().max(PASSWORD_MAX),
});
type AuthMethodFormValues = z.output<typeof authMethodFormFields>;

/** Reports an empty field as missing, like `min(1)` does. */
function requireValue(
  value: AuthMethodFormValues,
  ctx: z.RefinementCtx,
  path: "accountSuffix" | "usersDN" | "uidAttribute" | "password",
) {
  if (value[path] !== "") return;
  ctx.addIssue({
    code: "too_small",
    minimum: 1,
    inclusive: true,
    origin: "string",
    path: [path],
  });
}

/** Fields that only one of the two types needs. */
function checkTypeFields(value: AuthMethodFormValues, ctx: z.RefinementCtx) {
  if (value.type === AuthMethodType.AD) {
    requireValue(value, ctx, "accountSuffix");
    return;
  }

  requireValue(value, ctx, "usersDN");
  requireValue(value, ctx, "uidAttribute");
  const uid = uidAttributeSchema.safeParse(value.uidAttribute);
  if (value.uidAttribute !== "" && !uid.success) {
    forwardIssues(uid.error.issues, ctx, "uidAttribute");
  }
}

export const createAuthMethodFormSchema = authMethodFormFields.superRefine(
  (value, ctx) => {
    checkTypeFields(value, ctx);
    requireValue(value, ctx, "password");
  },
);

/**
 * An empty password keeps the stored one, unless the connection goes to
 * another server than `before` (same rule as `authMethod.update`).
 */
export function updateAuthMethodFormSchema(before: DirectoryServer) {
  return authMethodFormFields.superRefine((value, ctx) => {
    checkTypeFields(value, ctx);
    if (isOtherDirectoryServer(before, value)) {
      requireValue(value, ctx, "password");
    }
  });
}

// ---------------------------------------------------------------------------
// API keys
// ---------------------------------------------------------------------------
