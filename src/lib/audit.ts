/**
 * Audit log vocabulary, shared by the server (which writes entries) and the
 * admin dashboard (which filters and labels them).
 */

/**
 * Entries per page of the admin dashboard's audit log. Lives here, not in the
 * client component, because the overview page (a server component) needs the
 * number for its prefetch: values exported from a "use client" module are
 * client references on the server.
 */
export const AUDIT_PAGE_SIZE = 25;

/**
 * Every event the audit log knows, grouped by the categories the admin
 * dashboard filters on. Stored as plain strings so new actions need no
 * migration.
 */
export const AUDIT_CATEGORIES = {
  auth: ["LOGIN_SUCCEEDED", "LOGIN_FAILED"],
  users: [
    "USER_CREATED",
    "USER_PROVISIONED",
    "USER_DEACTIVATED",
    "USER_ACTIVATED",
    "USER_ROLE_CHANGED",
    "USER_EMAIL_CHANGED",
    "USER_PASSWORD_CHANGED",
    "USER_PASSWORD_RESET",
    "AUTH_METHOD_CREATED",
    "AUTH_METHOD_UPDATED",
    "AUTH_METHOD_DELETED",
  ],
  warehouses: [
    "WAREHOUSE_CREATED",
    "WAREHOUSE_UPDATED",
    "WAREHOUSE_ARCHIVED",
    "WAREHOUSE_RESTORED",
    "MEMBER_ROLE_CHANGED",
    "STOCKTAKE_STARTED",
    "STOCKTAKE_COMPLETED",
    "STOCKTAKE_CANCELLED",
  ],
  catalog: [
    "ARTICLE_CREATED",
    "ARTICLE_UPDATED",
    "ARTICLE_DEACTIVATED",
    "ARTICLE_ACTIVATED",
    "CATEGORY_CREATED",
    "CATEGORY_UPDATED",
    "CATEGORY_DELETED",
    "KIT_CREATED",
    "KIT_UPDATED",
    "KIT_DEACTIVATED",
    "KIT_ACTIVATED",
  ],
  system: [
    "SETTINGS_UPDATED",
    "MAIL_SETTINGS_UPDATED",
    "DIRECTORY_SYNCED",
    "AUDIT_LOG_PRUNED",
    "RECIPIENTS_ANONYMIZED",
    "SETUP_COMPLETED",
    "DATABASE_MIGRATED",
    "API_KEY_CREATED",
    "API_KEY_REVOKED",
    "WEBHOOK_CREATED",
    "WEBHOOK_UPDATED",
    "WEBHOOK_DELETED",
  ],
} as const;

export type AuditCategory = keyof typeof AUDIT_CATEGORIES;
export type AuditAction = (typeof AUDIT_CATEGORIES)[AuditCategory][number];

export const AUDIT_CATEGORY_NAMES = Object.keys(
  AUDIT_CATEGORIES,
) as AuditCategory[];

export function isAuditAction(value: string): value is AuditAction {
  return AUDIT_CATEGORY_NAMES.some((category) =>
    (AUDIT_CATEGORIES[category] as readonly string[]).includes(value),
  );
}

export function auditCategoryOf(action: string): AuditCategory | null {
  return (
    AUDIT_CATEGORY_NAMES.find((category) =>
      (AUDIT_CATEGORIES[category] as readonly string[]).includes(action),
    ) ?? null
  );
}
