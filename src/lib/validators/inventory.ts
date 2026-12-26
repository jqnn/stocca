import { z } from "zod";
import { BookingType, Unit, WarehouseRole } from "@prisma/client";
import { description, id, name } from "./common";
import {
  ARTICLE_IMAGE_MAX,
  COMMENT_MAX,
  DESCRIPTION_MAX,
  LIST_PAGE_SIZE,
  QUANTITY_MAX,
  SEARCH_QUERY_MAX,
  TICKET_MAX,
  URL_MAX,
  VARCHAR_MAX,
} from "./limits";

/** "" and missing values become null. */
function emptyToNull(value: string | null | undefined) {
  return value === undefined || value === null || value === "" ? null : value;
}

/** Optional single-line text: trimmed, "" stored as null. */
const optionalText = z
  .string()
  .trim()
  .max(VARCHAR_MAX)
  .nullish()
  .transform(emptyToNull);

const optionalLongText = (max: number) =>
  z.string().trim().max(max).nullish().transform(emptyToNull);

/** Positive amount of a booking. */
export const quantity = z.number().int().min(1).max(QUANTITY_MAX);

/** Counted stock or minimum: zero or more. */
export const count = z.number().int().min(0).max(QUANTITY_MAX);

export const comment = optionalLongText(COMMENT_MAX);

// ---------------------------------------------------------------------------
// Warehouses
// ---------------------------------------------------------------------------

export const warehouseInput = z.object({
  name,
  description: description.nullish().transform(emptyToNull),
});

export const updateWarehouseInput = warehouseInput.extend({ id });

export const setWarehouseArchivedInput = z.object({
  id,
  archived: z.boolean(),
});

/** READER removes the stored role (everyone is READER by default). */
export const setWarehouseMemberInput = z.object({
  warehouseId: id,
  userId: id,
  role: z.nativeEnum(WarehouseRole),
});

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------

export const categoryInput = z.object({ name });
export const updateCategoryInput = categoryInput.extend({ id });

/** Article photo: a PNG, JPEG or WebP data URL, downscaled by the browser. */
export const articleImage = z
  .string()
  .max(ARTICLE_IMAGE_MAX)
  .regex(
    /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/,
    "Image must be a PNG, JPEG or WebP data URL",
  );

const httpUrl = z
  .string()
  .trim()
  .max(URL_MAX)
  .url()
  .refine((value) => /^https?:\/\//i.test(value), "Expected an http(s) URL");

export const articleInput = z.object({
  name,
  categoryId: id,
  unit: z.nativeEnum(Unit),
  description: optionalLongText(DESCRIPTION_MAX),
  manufacturer: optionalText,
  manufacturerNumber: optionalText,
  supplier: optionalText,
  /** Devices the article is for, one per line. */
  compatibleWith: optionalLongText(DESCRIPTION_MAX),
  orderUrl: z
    .union([httpUrl, z.literal("")])
    .nullish()
    .transform(emptyToNull),
  image: articleImage.nullish().transform((value) => value ?? null),
});
export type ArticleInput = z.input<typeof articleInput>;

/** Optional first stock entry when an article is created. */
export const initialStockInput = z.object({
  warehouseId: id,
  quantity: count,
  minQuantity: count.default(0),
  location: optionalText,
});

export const createArticleInput = articleInput.extend({
  initialStock: initialStockInput.nullish(),
  /**
   * Keeps an existing barcode (an unknown code scanned in the scan view)
   * instead of generating prefix + id.
   */
  code: z
    .string()
    .trim()
    .max(VARCHAR_MAX)
    // printable ASCII: what Code 128 labels can encode
    .regex(/^[\x20-\x7e]*$/, "Barcode must be printable ASCII")
    .nullish()
    .transform(emptyToNull),
});

export const updateArticleInput = articleInput.extend({ id });

export const setArticleActiveInput = z.object({ id, active: z.boolean() });

export const articleListInput = z.object({
  search: z.string().trim().max(SEARCH_QUERY_MAX).optional(),
  categoryId: id.nullish(),
  /** Inactive articles are hidden unless asked for. */
  includeInactive: z.boolean().default(false),
  /** Only articles whose label has not been printed yet. */
  unprintedOnly: z.boolean().default(false),
});

/** Paging of long lists: `cursor` is the last id of the previous page. */
const page = {
  cursor: id.nullish(),
  limit: z.number().int().min(1).max(200).default(LIST_PAGE_SIZE),
};

export const articlePageInput = articleListInput.extend(page);

export const articleByCodeInput = z.object({
  code: z.string().trim().min(1).max(VARCHAR_MAX),
  /** Warehouse whose stock is returned along with the article. */
  warehouseId: id.nullish(),
});

export const articleIdsInput = z.object({
  ids: z.array(id).min(1).max(500),
});

// ---------------------------------------------------------------------------
// Stock
// ---------------------------------------------------------------------------

const stockKey = { articleId: id, warehouseId: id };

const stockSettings = {
  minQuantity: count,
  /** 0 means no target; otherwise at least the minimum. */
  targetQuantity: count.default(0),
  location: optionalText,
};

/** Whether the target leaves room above the minimum; 0 is no target. */
export function isTargetValid(value: {
  minQuantity: number;
  targetQuantity: number;
}) {
  return (
    value.targetQuantity === 0 || value.targetQuantity >= value.minQuantity
  );
}

const targetIssue = {
  message: "The target must not be below the minimum",
  path: ["targetQuantity"],
};

export const updateStockSettingsInput = z
  .object({ ...stockKey, ...stockSettings })
  .refine(isTargetValid, targetIssue);

/** Rows of the table of minimums that are saved in one request. */
export const STOCK_SETTINGS_ROWS_MAX = 200;

export const updateManyStockSettingsInput = z.object({
  warehouseId: id,
  rows: z
    .array(
      z
        .object({ articleId: id, ...stockSettings })
        .refine(isTargetValid, targetIssue),
    )
    .min(1)
    .max(STOCK_SETTINGS_ROWS_MAX)
    .refine(
      (rows) => new Set(rows.map((row) => row.articleId)).size === rows.length,
      "Every article may appear only once",
    ),
});

export const markOrderedInput = z.object({
  ...stockKey,
  quantity: quantity.nullish().transform((value) => value ?? null),
});

export const clearOrderedInput = z.object(stockKey);

export const stockListInput = z.object({
  /** Null lists every (non-archived) warehouse as a column. */
  warehouseId: id.nullish(),
  search: z.string().trim().max(SEARCH_QUERY_MAX).optional(),
  categoryId: id.nullish(),
  filter: z.enum(["all", "belowMinimum", "negative"]).default("all"),
});

export const stockPageInput = stockListInput.extend(page);

/** Hours by which the first time zone is ahead of UTC. */
const EARLIEST_ZONE_HOURS = 14;

/** A day that exists and has begun somewhere, e.g. "2026-12-31". */
const pastDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const start = new Date(`${value}T00:00:00Z`);
    return (
      !Number.isNaN(start.getTime()) &&
      start.toISOString().startsWith(value) &&
      start.getTime() <= Date.now() + EARLIEST_ZONE_HOURS * 60 * 60 * 1000
    );
  }, "Must be a day up to today");

export const stockAtInput = stockListInput
  .omit({ filter: true })
  .extend({ date: pastDay });

export const reorderListInput = z.object({ warehouseId: id });

// ---------------------------------------------------------------------------
// Bookings
// ---------------------------------------------------------------------------

/** Ticket number of a request, e.g. "INC-4711". */
export const ticket = z
  .string()
  .trim()
  .max(TICKET_MAX)
  .nullish()
  .transform(emptyToNull);

/**
 * Who receives a withdrawal or brings something back: a stocca user or, as a
 * fallback, free text such as an external person or a department. A user wins
 * over the name.
 */
export const recipientFields = {
  recipientUserId: id.nullish().transform((value) => value ?? null),
  recipientName: optionalText,
  ticket,
};

/** Booking types that name a person: who got it, or who brought it back. */
const TYPES_WITH_PERSON: BookingType[] = [
  BookingType.WITHDRAWAL,
  BookingType.RETURN,
];

function personMatchesType(value: {
  type: BookingType;
  recipientUserId: number | null;
  recipientName: string | null;
}) {
  return (
    TYPES_WITH_PERSON.includes(value.type) ||
    (value.recipientUserId === null && value.recipientName === null)
  );
}

const PERSON_MISMATCH = {
  message: "Only withdrawals and returns have a recipient",
  path: ["recipientUserId"],
};

/** Direct booking from the scan view or the article page. */
export const bookInput = z
  .object({
    type: z.enum([
      BookingType.WITHDRAWAL,
      BookingType.RECEIPT,
      BookingType.RETURN,
      BookingType.INITIAL,
    ]),
    articleId: id,
    warehouseId: id,
    quantity,
    comment,
    ...recipientFields,
  })
  .refine(personMatchesType, PERSON_MISMATCH);
export type BookInput = z.input<typeof bookInput>;

export const transferInput = z
  .object({
    articleId: id,
    fromWarehouseId: id,
    toWarehouseId: id,
    quantity,
    comment,
  })
  .refine((value) => value.fromWarehouseId !== value.toWarehouseId, {
    message: "Source and target must differ",
    path: ["toWarehouseId"],
  });

/** Stocktaking: the counted quantity; the difference is booked. */
export const adjustInput = z.object({
  articleId: id,
  warehouseId: id,
  counted: count,
  comment: z.string().trim().min(1).max(COMMENT_MAX),
});

export const reverseInput = z.object({ id, comment });

export const journalInput = z.object({
  warehouseId: id.nullish(),
  articleId: id.nullish(),
  userId: id.nullish(),
  type: z.nativeEnum(BookingType).nullish(),
  /** Adjustments booked by completing this stocktake. */
  stocktakeId: id.nullish(),
  /** Withdrawals booked by issuing this reservation. */
  reservationId: id.nullish(),
  /** Text in the recipient, ticket or comment. */
  search: z.string().trim().max(SEARCH_QUERY_MAX).nullish(),
  /** ISO dates (inclusive), e.g. "2026-12-01". */
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullish(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullish(),
  cursor: id.nullish(),
  limit: z.number().int().min(1).max(200).default(50),
});
export type JournalInput = z.input<typeof journalInput>;

// ---------------------------------------------------------------------------
// Labels, user preferences, mail
// ---------------------------------------------------------------------------

export const labelFormat = z.enum(["sheet", "single"]);
export type LabelFormat = z.infer<typeof labelFormat>;

export const setActiveWarehouseInput = z.object({ warehouseId: id.nullable() });

export const setLowStockDigestInput = z.object({ enabled: z.boolean() });

export const smtpSecurity = z.enum(["NONE", "STARTTLS", "TLS"]);

export const smtpConfigInput = z.object({
  enabled: z.boolean(),
  host: z.string().trim().max(VARCHAR_MAX),
  port: z.number().int().min(1).max(65535),
  security: smtpSecurity,
  user: z.string().trim().max(VARCHAR_MAX),
  /** Empty keeps the stored password; `clearPassword` removes it. */
  password: z.string().max(VARCHAR_MAX),
  clearPassword: z.boolean().default(false),
  from: z.string().trim().max(VARCHAR_MAX),
});
export type SmtpConfigInput = z.input<typeof smtpConfigInput>;

export const testMailInput = z.object({
  to: z.string().trim().toLowerCase().max(VARCHAR_MAX).email(),
});

/** Recipient suggestions: users and free-text names used before. */
export const recipientSearchInput = z.object({
  query: z.string().trim().min(1).max(SEARCH_QUERY_MAX),
});

// ---------------------------------------------------------------------------
// Stocktaking
// ---------------------------------------------------------------------------

export const stocktakeListInput = z.object({ warehouseId: id });

export const startStocktakeInput = z.object({
  warehouseId: id,
  comment: optionalLongText(COMMENT_MAX),
  /** Staff count without seeing the stock of the system. */
  blind: z.boolean().default(false),
});

export const countInput = z.object({
  stocktakeId: id,
  articleId: id,
  /** `add`: on top of an earlier count; `set`: replaces it. */
  mode: z.enum(["set", "add"]),
  quantity: count,
});

export const stocktakeItemInput = z.object({ stocktakeId: id, articleId: id });

export const completeStocktakeInput = z.object({
  id,
  comment: z.string().trim().min(1).max(COMMENT_MAX),
  /** Count articles with stock that were not counted as 0. */
  zeroUncounted: z.boolean().default(false),
});

// ---------------------------------------------------------------------------
// Kits
// ---------------------------------------------------------------------------

export const kitInput = z.object({
  name,
  description: optionalLongText(DESCRIPTION_MAX),
});

export const updateKitInput = kitInput.extend({ id });

export const kitListInput = z.object({
  search: z.string().trim().max(SEARCH_QUERY_MAX).optional(),
  includeInactive: z.boolean().default(false),
});

/** Sets the pieces of an article in a kit; 0 removes the article. */
export const setKitItemInput = z.object({
  kitId: id,
  articleId: id,
  quantity: count,
});

export const setKitActiveInput = z.object({ id, active: z.boolean() });

export const kitByCodeInput = z.object({
  code: z.string().trim().min(1).max(VARCHAR_MAX),
  /** Warehouse whose stock of the articles is returned. */
  warehouseId: id.nullish(),
});

/** Books `quantity` kits: one booking per article. */
export const bookKitInput = z
  .object({
    kitId: id,
    warehouseId: id,
    type: z.enum([
      BookingType.WITHDRAWAL,
      BookingType.RECEIPT,
      BookingType.RETURN,
    ]),
    quantity,
    comment,
    ...recipientFields,
  })
  .refine(personMatchesType, PERSON_MISMATCH);

// ---------------------------------------------------------------------------
// Reservations
// ---------------------------------------------------------------------------

/** A day as "YYYY-MM-DD". */
const day = z
  .preprocess(
    (value) => (value === "" ? null : value),
    z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullish(),
  )
  .transform((value) => value ?? null);

export const reservationFields = {
  title: z.string().trim().min(1).max(VARCHAR_MAX),
  ...recipientFields,
  dueDate: day,
  comment,
};

export const createReservationInput = z.object({
  warehouseId: id,
  ...reservationFields,
  /** Articles to reserve right away, e.g. from the API. */
  items: z
    .array(z.object({ articleId: id, quantity }))
    .max(500)
    .default([]),
  /** Kits whose articles are reserved right away. */
  kits: z
    .array(z.object({ kitId: id, quantity }))
    .max(50)
    .default([]),
});

export const updateReservationInput = z.object({ id, ...reservationFields });

export const reservationListInput = z.object({
  warehouseId: id,
  /** Open ones only (default) or all. */
  status: z.enum(["open", "all"]).default("open"),
});

/** Sets the reserved pieces of an article; 0 removes it. */
export const setReservationItemInput = z.object({
  reservationId: id,
  articleId: id,
  quantity: count,
});

/** Adds the articles of `quantity` kits to the reservation. */
export const addKitToReservationInput = z.object({
  reservationId: id,
  kitId: id,
  quantity,
});

export const fulfillReservationInput = z.object({
  id,
  comment,
  /**
   * What to hand out now; the rest stays reserved. Without it, everything
   * that is left. Articles with 0 are skipped.
   */
  items: z
    .array(z.object({ articleId: id, quantity: count }))
    .max(500)
    .nullish(),
});
