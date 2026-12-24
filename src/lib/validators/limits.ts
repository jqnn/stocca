/**
 * Central length/size limits for user input.
 *
 * Prisma maps `String` to `VARCHAR(191)` on MySQL, so every free-text column
 * without an explicit `@db.*` type can hold at most 191 characters. Limits for
 * such columns must not exceed {@link VARCHAR_MAX}, otherwise the database
 * rejects the write (P2000) and the client gets a 500 instead of a 400.
 *
 * Descriptions are `@db.Text` columns (65,535 bytes, i.e. at
 * least 16,383 characters in utf8mb4); their limits must stay below
 * {@link TEXT_MAX}.
 */
export const VARCHAR_MAX = 191;

/** Characters that always fit into a MySQL `TEXT` column with utf8mb4. */
export const TEXT_MAX = 16_383;

/** Largest value of a MySQL signed `INT` (Prisma `Int`). */
export const INT_MAX = 2_147_483_647;

export const NAME_MAX = 100;
export const DESCRIPTION_MAX = 2_000;

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 64;
export const DISPLAY_NAME_MAX = 100;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 256;
/** `User.email` is a unique `VARCHAR(191)`. */
export const EMAIL_MAX = VARCHAR_MAX;

export const SEARCH_QUERY_MAX = 64;
export const SEARCH_TAKE_MAX = 20;
/** Rows of a long list that are loaded or rendered at a time. */
export const LIST_PAGE_SIZE = 100;

/** Largest quantity of a single booking, stock or minimum. */
export const QUANTITY_MAX = 1_000_000;
export const COMMENT_MAX = 1_000;
/** `Booking.ticket` is a `VARCHAR(64)`. */
export const TICKET_MAX = 64;
export const URL_MAX = 2_000;
/**
 * Article photo data URL (`MEDIUMTEXT`). The browser scales photos down to
 * 512×512 before uploading (see `~/lib/article-image`), which stays far below.
 */
export const ARTICLE_IMAGE_MAX = 512 * 1024;
