# Database outline

All restaurant data has `restaurantId` and timestamps. The current MVP includes `users`, `restaurants`, `menuitems`, `tables`, `orders`, `servicerequests`, `bills`, and `reviews`.

Orders embed immutable item details and calculated line prices, so later menu edits cannot alter historical bills. QR tokens and order idempotency keys are indexed. The server recalculates subtotal and tax from current eligible menu records instead of trusting a client total.
## Operational relationships

```mermaid
erDiagram
    RESTAURANT ||--o{ BRANCH : operates
    BRANCH ||--o{ TABLE : contains
    TABLE ||--o{ ORDER : receives
    ORDER ||--|{ ORDER_ITEM : snapshots
    MENU_ITEM ||--o{ RECIPE_ENTRY : uses
    INVENTORY_ITEM ||--o{ RECIPE_ENTRY : supplies
    ORDER ||--o| BILL : generates
    ORDER ||--o| REVIEW : receives
```

An order snapshots its prices, extras and recipe consumption. Cancelled pending orders restore the recorded quantities. Bill shares allocate rounding remainders in paise. Stock movements and demo payment updates retain their history on the corresponding document.

