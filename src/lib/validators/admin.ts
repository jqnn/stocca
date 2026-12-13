import { z } from "zod";
import { AUDIT_CATEGORY_NAMES, type AuditCategory } from "~/lib/audit";
import { id } from "./common";

export const auditLogInput = z.object({
  cursor: id.nullish(),
  limit: z.number().int().min(1).max(100).default(25),
  category: z
    .enum(AUDIT_CATEGORY_NAMES as [AuditCategory, ...AuditCategory[]])
    .nullish(),
  search: z.string().trim().max(100).optional(),
});
