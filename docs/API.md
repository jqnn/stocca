# stocca REST API

Scripts and other programs (ticket systems, rollout tools, monitoring) access
stocca through `/api/v1`. The API runs the same checks as the website:
permissions, validation and booking rules are identical.

## Turning it on

1. An administrator enables **Settings → REST API** and sets the rate limit
   (requests per minute per key, default 120).
2. Every user creates personal keys under **API keys** in the sidebar. A key
   acts with the rights of its user (global role and warehouse roles).
   Options:
   - **Read only:** only `GET` requests; every other request gets `403`.
   - **Expiry:** never, 30, 90 or 365 days.
3. The key (`stk_…`) is shown only once. stocca stores only its SHA-256 hash.
   Administrators see every key and can revoke them. Revoked keys, expired
   keys and keys of deactivated users stop working immediately.

API keys cannot be created in demo mode.

## Requests

```sh
curl -H "Authorization: Bearer stk_…" https://stocca.example.com/api/v1/articles
```

- Bodies are JSON (`Content-Type: application/json`).
- Dates are ISO 8601 strings. Days such as `dueDate` use the format `YYYY-MM-DD`.
- Query parameters `true`/`false` (or `1`/`0`) are booleans.
- Every response has `RateLimit-Limit`, `RateLimit-Remaining` and
  `RateLimit-Reset` headers. A `429` response also has `Retry-After`.

### Errors

```json
{ "error": { "code": "CONFLICT", "message": "RESERVATION_CLOSED" } }
```

| Status | `code`                  | Meaning                                                                  |
| ------ | ----------------------- | ------------------------------------------------------------------------ |
| 400    | `BAD_REQUEST`           | Invalid JSON or input; `issues` lists `{ path, message }`                |
| 401    | `UNAUTHORIZED`          | Missing, unknown, revoked or expired key                                 |
| 403    | `FORBIDDEN`             | The key's user lacks the role (e.g. booking needs STAFF in the warehouse) |
| 403    | `READ_ONLY_KEY`         | A read-only key tried to write                                           |
| 404    | `NOT_FOUND`             | Unknown endpoint or object                                               |
| 405    | `METHOD_NOT_ALLOWED`    | The endpoint exists but not with this method                             |
| 409    | `CONFLICT`              | Business rule, `message` names it (see below)                            |
| 429    | `TOO_MANY_REQUESTS`     | Rate limit exceeded                                                      |
| 503    | `API_DISABLED`          | The API is switched off in the settings                                  |

Possible `message` values for business rules include:

- `WAREHOUSE_ARCHIVED`, `ARTICLE_INACTIVE`
- `NOT_REVERSIBLE`, `ALREADY_REVERSED`, `REVERSAL_WINDOW_CLOSED`
- `KIT_EMPTY`
- `RESERVATION_CLOSED`, `RESERVATION_EMPTY` (nothing left to issue) and
  `RESERVATION_EXCEEDED` (more than is still reserved)

Negative stock is allowed. The response then contains `negative: true`.

## Endpoints

### General

| Method | Path   | Description                                              |
| ------ | ------ | -------------------------------------------------------- |
| GET    | `/me`  | The key's user (`id`, `userName`, `role`) and the key     |

### Warehouses

| Method | Path                                   | Description                                                            |
| ------ | -------------------------------------- | ---------------------------------------------------------------------- |
| GET    | `/warehouses?includeArchived=`         | All warehouses with the caller's `role` and the count below minimum    |
| GET    | `/warehouses/{id}`                     | One warehouse                                                          |
| GET    | `/warehouses/{id}/reorder`             | Reorder list (see below)                                               |
| GET    | `/warehouses/{id}/reservations?status=open\|all` | Reservations                                                 |
| GET    | `/warehouses/{id}/stocktakes`          | Stocktakes (counting itself is done with a scanner on the website)     |

The reorder list has the articles that are below their minimum
(`needed: true`) and those with a pending order:

- `reserved`, `missing` (up to the minimum) and `suggestion` (order quantity).
- `orderedAt` and `orderedQuantity`: the pending order and how much of it has
  not arrived yet (`null` if no quantity was noted).
- `transfers`: warehouses with more than their own minimum, largest `surplus`
  first. `canTransfer` tells whether the caller may book in both warehouses.

### Articles and stock

| Method | Path                                         | Description                                           |
| ------ | -------------------------------------------- | ----------------------------------------------------- |
| GET    | `/articles?search=&categoryId=&includeInactive=` | Catalog                                           |
| GET    | `/articles/{id}`                             | Article with stock, minimum, target and reserved per warehouse |
| GET    | `/articles/by-code/{code}?warehouseId=`      | Lookup by barcode, e.g. from a scanner app            |
| GET    | `/stock?warehouseId=&search=&categoryId=&filter=all\|belowMinimum\|negative` | Stock list |
| GET    | `/stock?date=YYYY-MM-DD&warehouseId=&search=&categoryId=` | Stock at the end of a past day        |

- `search` finds articles that contain every word, in any of the name, code,
  manufacturer, manufacturer number, supplier or `compatibleWith` (the devices
  an article fits, one per line). `/articles?search=m404dn` finds the toner.
- With `date`, the stock is worked out from the bookings until the end of that
  day (time zone of the server). Minimums and locations have no history, so
  these fields and `filter` are not available.

### Bookings

| Method | Path                     | Description                                                   |
| ------ | ------------------------ | ------------------------------------------------------------- |
| GET    | `/bookings`              | Journal, newest first. Filters: `warehouseId`, `articleId`, `userId`, `type`, `stocktakeId`, `reservationId`, `search` (ticket, recipient, comment), `from`, `to` (`YYYY-MM-DD`), `limit` (≤ 200), `cursor` (`nextCursor` of the previous page) |
| POST   | `/bookings`              | Withdrawal, receipt, return or initial stock                  |
| POST   | `/bookings/{id}/reverse` | Reverse a booking, body `{ "comment": "…" }` (optional)       |
| POST   | `/transfers`             | Transfer between warehouses                                   |

`POST /bookings`:

```json
{
  "type": "WITHDRAWAL",
  "articleId": 12,
  "warehouseId": 1,
  "quantity": 2,
  "comment": "Replacement",
  "recipientUserId": 7,
  "recipientName": null,
  "ticket": "INC-4711"
}
```

- `type`: `WITHDRAWAL`, `RECEIPT`, `RETURN` or `INITIAL`. `quantity` is always
  positive.
- The recipient (`recipientUserId`, or the free text `recipientName`) is only
  allowed on withdrawals and returns, where it names who brings something back.
  A user wins over the name.
- A receipt lowers the open quantity of a pending order and ends the order once
  everything has arrived. A return does not touch the order.
- The response has `stockAfter`, `reserved`, `belowMinimum` (the available
  stock is below the minimum), `negative`, `belowReserved` and, after a
  receipt, `openOrder` (pieces still on order, or `null`).

`POST /transfers`: `{ "articleId", "fromWarehouseId", "toWarehouseId", "quantity", "comment" }`.

### Kits

| Method | Path                              | Description                                                                 |
| ------ | --------------------------------- | --------------------------------------------------------------------------- |
| GET    | `/kits?search=&includeInactive=`  | Kits (code `SET-00001`)                                                     |
| GET    | `/kits/{id}`                      | Kit with articles and the number of complete kits available per warehouse  |
| POST   | `/kits/{id}/book`                 | Book `quantity` kits; one booking per article                               |

`POST /kits/{id}/book`: `{ "warehouseId", "type": "WITHDRAWAL" | "RECEIPT" | "RETURN", "quantity", "comment", "recipientUserId", "recipientName", "ticket" }`.

### Reservations

| Method | Path                          | Description                                                   |
| ------ | ----------------------------- | ------------------------------------------------------------- |
| GET    | `/reservations/{id}`          | Reservation with articles, stock and availability             |
| POST   | `/reservations`               | Create (needs STAFF in the warehouse)                         |
| POST   | `/reservations/{id}/fulfill`  | Issue everything or a part: one withdrawal per article        |
| POST   | `/reservations/{id}/cancel`   | End it without issuing the rest                               |

`POST /reservations`:

```json
{
  "warehouseId": 1,
  "title": "Rollout sales",
  "recipientUserId": null,
  "recipientName": "Sales team",
  "ticket": "CHG-1042",
  "dueDate": "2026-12-20",
  "comment": null,
  "items": [{ "articleId": 12, "quantity": 3 }],
  "kits": [{ "kitId": 1, "quantity": 2 }]
}
```

`POST /reservations/{id}/fulfill`:
`{ "comment", "items": [{ "articleId": 12, "quantity": 1 }] }`.

- Without `items`, everything that is left is issued.
- The response has the `bookings` and `closed`. The reservation closes once
  nothing is left; until then the rest stays reserved. The articles of a
  reservation show the planned `quantity` and what was already `issued`.
- Ending a partly issued reservation with `/cancel` frees the rest. Its status
  is then `FULFILLED`; it is `CANCELLED` if nothing was issued.

Reserved stock still counts as stock, but it is no longer available. The
reorder list orders the missing quantity. Withdrawals of reserved stock are
allowed, and the response warns with `belowReserved`.

### Stocktakes

| Method | Path               | Description                                     |
| ------ | ------------------ | ----------------------------------------------- |
| GET    | `/stocktakes/{id}` | Counts, differences and the uncounted articles  |

In a stocktake that is counted without the stock on record (`blind: true`),
`stockAtCount`, `currentStock`, `difference` and the `quantity` of uncounted
articles are `null` until it is completed, except for managers.

## Webhooks

Administrators configure webhooks under **Webhooks**. A webhook has a URL, a
format and the events it receives. It can be limited to one warehouse.

| Event                   | When                                                                |
| ----------------------- | ------------------------------------------------------------------- |
| `booking.created`       | Any booking (also from kits, stocktakes, reservations and reversals) |
| `stock.below_minimum`   | A booking takes the stock on hand (including reserved pieces) from the minimum or above to below it |
| `stock.daily_digest`    | Daily at the digest time, per warehouse with articles below minimum |
| `stocktake.completed`   | A stocktake was completed                                           |
| `reservation.created`   | A reservation was created                                           |
| `reservation.due`       | An open reservation is due within the days set for reminders, once, at the digest time |
| `reservation.fulfilled` | A reservation was issued completely, or ended after a part was issued |
| `reservation.cancelled` | A reservation was cancelled                                         |

Formats:

- **Microsoft Teams:** an Adaptive Card. Set up the Teams workflow
  *"Post to a channel when a webhook request is received"* and use its URL.
- **Slack:** `{ "text": "…" }` for an *Incoming Webhook*.
- **JSON:** for your own services:

  ```json
  {
    "event": "booking.created",
    "timestamp": "2026-12-15T09:30:00.000Z",
    "title": "Entnahme: 2 Stk. USB mouse",
    "text": null,
    "url": "https://stocca.example.com/dashboard/articles/12",
    "data": {
      "id": 4711,
      "type": "WITHDRAWAL",
      "articleId": 12,
      "warehouseId": 1,
      "quantity": -2,
      "stockAfter": 4,
      "article": { "id": 12, "code": "IT-00012", "name": "USB mouse", "unit": "PIECE" },
      "warehouse": { "id": 1, "name": "Main store" },
      "recipient": "Sales team",
      "ticket": "INC-4711"
    }
  }
  ```

  Headers: `X-Stocca-Event` and, with a secret,
  `X-Stocca-Signature: sha256=<HMAC-SHA256 of the raw body, hex>`.

Delivery details:

- stocca sends in the background with a 5-second timeout and does not follow
  redirects.
- There are no retries. The list shows the last status or error per webhook,
  and the **Test** button sends a test message.
- Webhooks are disabled in demo mode.
