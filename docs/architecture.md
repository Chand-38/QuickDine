# Architecture

QuickDine is a two-application monorepo. React/Vite serves the owner operations pages and QR customer menu. Express exposes the REST API; Socket.IO emits restaurant-room events when orders, service requests, and statuses change. MongoDB stores operational data. Customer order tracking uses an opaque tracking token and its own per-order Socket.IO room.

Tenant isolation is enforced at the API boundary. An authenticated JWT carries `restaurantId`; every owner-facing query scopes to it. Customer flows resolve a high-entropy QR token server-side and never accept a browser-provided table or restaurant ID as authority.

```text
QR code → customer menu → Express validation → MongoDB order
                                         ├→ Socket.IO restaurant room → kitchen / waiter screens
                                         └→ Socket.IO order room → authorized customer tracking view
Owner / staff → JWT → role middleware → scoped REST API → MongoDB
```
