# QuickDine — Smart Dining. Simplified.

QuickDine is a QR-led, multi-restaurant restaurant operations application for a B.Tech portfolio. It provides restaurant-scoped authentication, menu management, table QR tokens, guest ordering, kitchen and waiter work queues, demo billing, feedback, and live Socket.IO updates.

## Run locally

1. Copy `server/.env.example` to `server/.env` and set `MONGODB_URI` and `JWT_SECRET`.
2. `npm install && npm run install:all`
3. `npm run dev`
4. Open `http://localhost:5173`.

For a safe classroom demonstration, run `npm run seed --prefix server`. It creates two isolated demo restaurants, owner accounts, and a super administrator. Use `admin@quickdine.demo`, `owner@saffrontabledemo.demo`, or `owner@coastalspicedemo.demo`; each uses the documented demo password `QuickDine@123`.

## Included modules

For an isolated local demonstration run `npm run demo:local` and open `http://127.0.0.1:5174/login`. It uses a temporary MongoDB replica set and discards demo changes when stopped. The first run may download the MongoDB binary. Each seeded restaurant has owner, waiter and kitchen accounts. For Saffron Table use `owner@saffrontabledemo.demo`, `waiter@saffrontabledemo.demo` or `kitchen@saffrontabledemo.demo` with the demo password `QuickDine@123`. For Coastal Spice use the same prefixes at `coastalspicedemo.demo`. To add missing staff to existing seeded restaurants only, run `npm run seed --prefix server -- --staff-only`.

- Owner workspace: menu CRUD, tables, downloadable QR codes, live order operations, sales analytics, staff/inventory/branch APIs.
- Customer interface: QR menu, category search, portions and spice-aware ordering, extras, service requests, order tracking, feedback, and quiz data.
- Staff workspaces: Socket.IO-enabled kitchen tickets and waiter service queue.
- Platform admin: restaurant count, user/order activity, and restaurant activation or suspension.

The API runs at port 5000. Use `POST /api/auth/register` to create the first owner and restaurant. API routes are prefixed with `/api`.

## Demo payment note

Payment records are internal demonstration records only. No payment gateway is connected or simulated.

## Future scope

Live payment gateways, subscriptions, automated payment verification, and paid onboarding are explicitly future scope.
## Local verification and walkthrough

Use a MongoDB replica set for transactions. Atlas supports this configuration. Run the following commands from the project root.

```powershell
npm test --prefix server
npm run test:browser --prefix server
npm run build --prefix client
```

The tests create isolated temporary MongoDB replica sets. The first run downloads the test database binary. Browser tests use installed Microsoft Edge by default. They exercise a desktop owner and a 390px-wide guest and save screenshots under `docs/screenshots`.

1. Open Operations to create a branch and ingredients. Set the reorder threshold and assign a kitchen employee to a branch and station.
2. In Menu & tables, create a dish, select its branch, set portions, add extras and map its full-portion recipe. Shared menu items and shared stock work across locations. Existing unassigned tables use the main location.
3. Open Tables, create a table and open its QR menu. Customize a dish, review quantities and submit. The server calculates prices and reserves ingredients in one transaction.
4. Open Kitchen to accept, cook and ready each line. The dining room shows the order as ready when all lines are ready. The waiter records service and the guest can submit feedback.
5. In Billing, generate the demo receipt, assign lines to guests or divide equally, enter an optional discount or coupon and save. Open Print receipt for a printable copy.
6. Reports shows daily, weekly and monthly aggregates, categories, peak ordering hours and branch filters. Platform administrators can require approval for new registrations and inspect restaurant activity.

Password recovery requires SMTP_HOST and MAIL_FROM. Set SMTP_PORT, SMTP_USER and SMTP_PASS for your mail provider in the server environment. Reset links expire after 15 minutes.

![Station ticket](docs/screenshots/kitchen.png)
![Customer tracking at mobile width](docs/screenshots/mobile-tracking.png)
![Sales report](docs/screenshots/reports.png)

