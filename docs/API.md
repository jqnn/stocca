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
- `KIT_EMPTY`, `RESERVATION_CLOSED`, `RESERVATION_EMPTY`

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
| GET    | `/warehouses/{id}/reorder`             | Reorder list with `reserved`, `missing` and `suggestion` (order quantity) |
| GET    | `/warehouses/{id}/reservations?status=open\|all` | Reservations                                                 |
| GET    | `/warehouses/{id}/stocktakes`          | Stocktakes (counting itself is done with a scanner on the website)     |

### Articles and stock

| Method | Path                                         | Description                                           |
| ------ | -------------------------------------------- | ----------------------------------------------------- |
| GET    | `/articles?search=&categoryId=&includeInactive=` | Catalog                                           |
| GET    | `/articles/{id}`                             | Article with stock, minimum, target and reserved per warehouse |
| GET    | `/articles/by-code/{code}?warehouseId=`      | Lookup by barcode, e.g. from a scanner app            |
| GET    | `/stock?warehouseId=&search=&categoryId=&filter=all\|belowMinimum\|negative` | Stock list |

### Bookings

| Method | Path                     | Description                                                   |
| ------ | ------------------------ | ------------------------------------------------------------- |
| GET    | `/bookings`              | Journal, newest first. Filters: `warehouseId`, `articleId`, `userId`, `type`, `stocktakeId`, `reservationId`, `search` (ticket, recipient, comment), `from`, `to` (`YYYY-MM-DD`), `limit` (≤ 200), `cursor` (`nextCursor` of the previous page) |
| POST   | `/bookings`              | Withdrawal, receipt or initial stock                          |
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

- `type`: `WITHDRAWAL`, `RECEIPT` or `INITIAL`. `quantity` is always positive.
- The recipient (`recipientUserId`, or the free text `recipientName`) is only
  allowed on withdrawals. A user wins over the name.
- The response has `stockAfter`, `belowMinimum`, `negative` and
  `belowReserved`.

`POST /transfers`: `{ "articleId", "fromWarehouseId", "toWarehouseId", "quantity", "comment" }`.

### Kits

| Method | Path                              | Description                                                                 |
| ------ | --------------------------------- | --------------------------------------------------------------------------- |
| GET    | `/kits?search=&includeInactive=`  | Kits (code `SET-00001`)                                                     |
| GET    | `/kits/{id}`                      | Kit with articles and the number of complete kits available per warehouse  |
| POST   | `/kits/{id}/book`                 | Book `quantity` kits; one booking per article                               |

`POST /kits/{id}/book`: `{ "warehouseId", "type": "WITHDRAWAL" | "RECEIPT", "quantity", "comment", "recipientUserId", "recipientName", "ticket" }`.

### Reservations

| Method | Path                          | Description                                                   |
| ------ | ----------------------------- | ------------------------------------------------------------- |
| GET    | `/reservations/{id}`          | Reservation with articles, stock and availability             |
| POST   | `/reservations`               | Create (needs STAFF in the warehouse)                         |
| POST   | `/reservations/{id}/fulfill`  | Issue everything: one withdrawal per article, `{ "comment" }` |
| POST   | `/reservations/{id}/cancel`   | Cancel                                                        |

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

Reserved stock still counts as stock, but it is no longer available. The
reorder list orders the missing quantity. Withdrawals of reserved stock are
allowed, and the response warns with `belowReserved`.

### Stocktakes

| Method | Path               | Description                                     |
| ------ | ------------------ | ----------------------------------------------- |
| GET    | `/stocktakes/{id}` | Counts, differences and the uncounted articles  |

## Webhooks

Administrators configure webhooks under **Webhooks**. A webhook has a URL, a
format and the events it receives. It can be limited to one warehouse.

| Event                   | When                                                                |
| ----------------------- | ------------------------------------------------------------------- |
| `booking.created`       | Any booking (also from kits, stocktakes, reservations and reversals) |
| `stock.below_minimum`   | A booking takes the stock from the minimum or above to below it     |
| `stock.daily_digest`    | Daily at the digest time, per warehouse with articles below minimum |
| `stocktake.completed`   | A stocktake was completed                                           |
| `reservation.created`   | A reservation was created                                           |
| `reservation.fulfilled` | A reservation was issued                                            |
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
