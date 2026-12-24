/**
 * Instance-wide settings, shared by the server (which stores and applies
 * them) and the admin settings page. Client-safe: zod and Prisma enums only.
 */
import { z } from "zod";
import { Role } from "@prisma/client";

export const DIRECTORY_SYNC_INTERVAL_MIN_HOURS = 1;
export const DIRECTORY_SYNC_INTERVAL_MAX_HOURS = 168;
export const AUDIT_RETENTION_MAX_DAYS = 3650;
export const RATE_LIMIT_MAX_PER_MINUTE = 100_000;
/**
 * Lowest website limit besides 0 (off): a lower value would keep the
 * administrators themselves from using the website, including this setting.
 */
export const WEB_RATE_LIMIT_MIN_PER_MINUTE = 60;

/** Requests per minute; 0 disables the limit, else at least `min`. */
function rateLimitSchema(min: number) {
  return z
    .number()
    .int()
    .min(0)
    .max(RATE_LIMIT_MAX_PER_MINUTE)
    .superRefine((value, ctx) => {
      if (value !== 0 && value < min) {
        ctx.addIssue({
          code: z.ZodIssueCode.too_small,
          minimum: min,
          inclusive: true,
          type: "number",
        });
      }
    });
}

export const BARCODE_PREFIX_MAX = 10;
export const REVERSAL_WINDOW_MAX_MINUTES = 1440;
/** Label sizes and page margins, in millimetres. */
export const LABEL_MM_MAX = 300;
export const LABEL_GRID_MAX = 20;

const millimetres = z.number().min(0).max(LABEL_MM_MAX);
const labelSize = z.number().min(10).max(LABEL_MM_MAX);
const gridCount = z.number().int().min(1).max(LABEL_GRID_MAX);

export const settingsSchema = z.object({
  /** Preselected role when creating a user; role of imported users. */
  defaultRole: z.nativeEnum(Role),
  /** Lowest global role that may create warehouses. */
  warehouseCreationRole: z.nativeEnum(Role),
  /** Create users on their first successful LDAP/AD login. */
  directoryAutoProvision: z.boolean(),
  /** Synchronise users with the LDAP/AD directories periodically. */
  directorySyncEnabled: z.boolean(),
  directorySyncIntervalHours: z
    .number()
    .int()
    .min(DIRECTORY_SYNC_INTERVAL_MIN_HOURS)
    .max(DIRECTORY_SYNC_INTERVAL_MAX_HOURS),
  /** Also create users that only exist in the directory (else update only). */
  directorySyncImportUsers: z.boolean(),
  /** Delete audit log entries older than this; 0 keeps them forever. */
  auditRetentionDays: z.number().int().min(0).max(AUDIT_RETENTION_MAX_DAYS),
  /** Requests per minute per signed-in user (else per IP) on the website. */
  webRateLimitPerMinute: rateLimitSchema(WEB_RATE_LIMIT_MIN_PER_MINUTE),
  /** Whether API keys may be used on the REST API (`/api/v1`). */
  apiEnabled: z.boolean(),
  /** Requests per minute per API key on the REST API. */
  apiRateLimitPerMinute: rateLimitSchema(1),
  /**
   * Start of the barcode of new articles, e.g. "IT-" → "IT-00042". Changing
   * it only affects articles created afterwards.
   */
  barcodePrefix: z
    .string()
    .trim()
    .max(BARCODE_PREFIX_MAX)
    .regex(/^[A-Z0-9-]*$/),
  /**
   * Minutes in which staff may reverse their own bookings; 0 turns it off.
   * Managers may always reverse bookings.
   */
  reversalWindowMinutes: z
    .number()
    .int()
    .min(0)
    .max(REVERSAL_WINDOW_MAX_MINUTES),
  /** Local time ("HH:MM") of the daily low-stock email. */
  digestTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  /** Label sheet (A4): grid, label size and page margins. */
  labelSheetColumns: gridCount,
  labelSheetRows: gridCount,
  labelSheetWidth: labelSize,
  labelSheetHeight: labelSize,
  labelSheetMarginTop: millimetres,
  labelSheetMarginLeft: millimetres,
  labelSheetGapX: millimetres,
  labelSheetGapY: millimetres,
  /** Single label for label printers: one label per page. */
  labelSingleWidth: labelSize,
  labelSingleHeight: labelSize,
});

export type Settings = z.infer<typeof settingsSchema>;
export type SettingKey = keyof Settings;

export const SETTING_KEYS = Object.keys(
  settingsSchema.shape,
) as readonly SettingKey[];

/** Values used until an administrator changes them. */
export const DEFAULT_SETTINGS: Settings = {
  defaultRole: Role.USER,
  warehouseCreationRole: Role.OPERATOR,
  directoryAutoProvision: false,
  directorySyncEnabled: false,
  directorySyncIntervalHours: 24,
  directorySyncImportUsers: false,
  auditRetentionDays: 0,
  webRateLimitPerMinute: 300,
  apiEnabled: false,
  apiRateLimitPerMinute: 120,
  barcodePrefix: "IT-",
  reversalWindowMinutes: 10,
  digestTime: "07:00",
  // Avery Zweckform 3474: 3 × 8 labels of 70 × 37 mm
  labelSheetColumns: 3,
  labelSheetRows: 8,
  labelSheetWidth: 70,
  labelSheetHeight: 37,
  labelSheetMarginTop: 0.5,
  labelSheetMarginLeft: 0,
  labelSheetGapX: 0,
  labelSheetGapY: 0,
  // e.g. Brother DK-11209 address labels (62 × 29 mm)
  labelSingleWidth: 62,
  labelSingleHeight: 29,
};

/** Settings an administrator cannot change in demo mode. */
export const DEMO_LOCKED_SETTING_KEYS: readonly SettingKey[] = [
  // the rate limits protect the public demo from its own visitors
  "webRateLimitPerMinute",
  "apiRateLimitPerMinute",
  // API keys cannot be created in demo mode either
  "apiEnabled",
];

const ROLE_RANK: Record<Role, number> = {
  USER: 0,
  OPERATOR: 1,
  ADMINISTRATOR: 2,
};

/** Whether the global `role` is at least `minRole`. */
export function hasGlobalRole(role: Role, minRole: Role) {
  return ROLE_RANK[role] >= ROLE_RANK[minRole];
}

/** Outcome of one directory during a sync, as shown on the settings page. */
export type DirectorySyncMethodResult = {
  authMethodId: number;
  description: string;
  /** Accounts found in the directory. */
  found: number;
  created: number;
  updated: number;
  /** stocca users of this method that the directory no longer lists. */
  missing: number;
  /** Directory accounts whose user name belongs to another auth method or is invalid. */
  skipped: number;
  error: string | null;
};

/** How far a running directory sync is. */
export type DirectorySyncProgress = {
  /** The directory being synced, counted from 1. */
  current: number;
  total: number;
  description: string;
  /** Accounts compared so far; null while the directory is being read. */
  users: { done: number; total: number } | null;
};

export type DirectorySyncResult = {
  startedAt: string;
  finishedAt: string;
  trigger: "manual" | "schedule";
  methods: DirectorySyncMethodResult[];
};
