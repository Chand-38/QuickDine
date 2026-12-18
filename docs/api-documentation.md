# API overview

| Area | Route | Notes |
|---|---|---|
| Authentication | `POST /api/auth/register`, `POST /api/auth/login` | Register creates an owner and isolated restaurant. |
| Owner overview | `GET /api/owner/overview` | Owner/manager JWT required. |
| Menu | `GET/POST /api/menu` | Scoped to the caller's restaurant. |
| Menu updates | `PATCH/DELETE /api/menu/:id` | Owner/manager only. |
| Tables | `GET/POST /api/tables` | Creates an unguessable QR token. |
| Table QR | `GET /api/tables/:id/qr` | Returns a printable/downloadable QR image and menu link. |
| Branches | `GET/POST /api/branches` | Restaurant-scoped branch records. |
| Inventory | `GET/POST /api/inventory`, `PATCH /api/inventory/:id/adjust` | Basic stock and immutable adjustment history. |
| Analytics | `GET /api/analytics` | Live aggregation of served orders and reviews. |
| Customer menu | `GET /api/public/menu/:token` | No login required. |
| Customer order | `POST /api/public/orders/:token` | Requires a client idempotency key; prices calculated server-side and returns an opaque tracking token. |
| Kitchen | `GET /api/orders`, `PATCH /api/orders/:id/status` | Role restricted updates. |
| Service | `POST /api/public/service/:token`, `GET/PATCH /api/services` | Customer requests and waiter handling. |
| Demo bill | `POST /api/bills/:orderId` | Generates a record only; no payment processor. |
| Reviews | `POST /api/public/reviews/:token` | One review per served/completed order. |
| Customer tracking | `GET /api/public/orders/:id?trackingToken=...` | Requires the returned tracking token. |

Send `Authorization: Bearer <JWT>` for protected routes.
## Current workflow endpoints

- POST /api/public/orders/:token accepts menu lines, an optional guest name and a stable idempotency key. Retry the same checkout with the same key.
- PATCH /api/orders/:id/items/:item accepts stage Accepted, Preparing or Ready in sequence. PATCH /api/orders/:id/status accepts Served, Completed or Cancelled subject to role and current status.
- POST /api/public/reviews/:token requires orderId, trackingToken, rating and optional comment. Guest tracking also accepts the x-tracking-token header.
- GET and PATCH /api/profile manage contact details, hours, tax and images. GET and POST /api/categories and PATCH or DELETE /api/categories manage dish grouping.
- PATCH /api/menu/:id accepts recipe entries, branchId, portions, extras, allergens, station and availability.
- GET /api/reports accepts period day, week or month and optional branch. GET /api/shift returns service-day counts and stock alerts.
- GET /api/bills returns order details. PATCH /api/bills/:id accepts splitType, splitCount, assignments (one zero-based guest index per order line), discount or couponCode, paymentStatus and paymentMethod.
- POST /api/auth/forgot requests an email. POST /api/auth/reset consumes its single-use token. POST /api/auth/refresh rotates the HTTP-only session cookie and POST /api/auth/logout revokes it.
- GET and PATCH /api/admin/settings control registration approval. GET /api/admin/restaurants/:id returns staffing and activity for one restaurant.

