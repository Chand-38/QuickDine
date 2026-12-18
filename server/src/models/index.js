import mongoose from "mongoose";
const { Schema, model } = mongoose;
const tenant = {
  branchId: { type: Schema.Types.ObjectId, ref: "Branch", index: true },
  restaurantId: { type: Schema.Types.ObjectId, required: true, index: true },
};
export const User = model(
  "User",
  new Schema(
    {
      name: String,
      email: { type: String, unique: true, lowercase: true },
      active: { type: Boolean, default: true },
      resetHash: { type: String, select: false },
      resetExpires: Date,
      sessionVersion: { type: Number, default: 0 },
      mustChangePassword: { type: Boolean, default: false },
      branchId: Schema.Types.ObjectId,
      station: String,
      passwordHash: String,
      role: {
        type: String,
        enum: ["SUPER_ADMIN", "OWNER", "MANAGER", "KITCHEN", "WAITER"],
        default: "OWNER",
      },
      restaurantId: { type: Schema.Types.ObjectId, index: true },
    },
    { timestamps: true },
  ),
);
export const Restaurant = model(
  "Restaurant",
  new Schema(
    {
      name: { type: String, required: true },
      slug: { type: String, unique: true },
      address: String,
      taxRate: { type: Number, default: 5 },
      hours: String,
      phone: String,
      coverUrl: {type:String, select:false}, // Exclude archived banners on older records.
      logoUrl: String,
      moderationStatus: {type:String,enum:["Pending","Active","Suspended"]},
      active: { type: Boolean, default: true },
    },
    { timestamps: true },
  ),
);
export const Branch = model(
  "Branch",
  new Schema(
    {
      ...tenant,
      name: { type: String, required: true },
      address: String,
      phone: String,
      active: { type: Boolean, default: true },
    },
    { timestamps: true },
  ),
);
export const MenuItem = model(
  "MenuItem",
  new Schema(
    {
      ...tenant,
      name: String,
      description: String,
      category: String,
      price: Number,
      image: String,
      available: { type: Boolean, default: true },
      vegetarian: Boolean,
      allergens: [String],
      spiceLevels: [String],
      recipe: [{ ingredientId: Schema.Types.ObjectId, quantity: Number }],
      portionOptions: [{ name: String, multiplier: Number }],
      extras: [{ name: String, price: Number }],
      station: { type: String, default: "General Kitchen" },
      prepMinutes: { type: Number, default: 15 },
    },
    { timestamps: true },
  ),
);
export const Table = model(
  "Table",
  new Schema(
    {
      ...tenant,
      number: String,
      qrToken: { type: String, unique: true, index: true },
      qrGeneratedAt: Date,
      sittingId: Schema.Types.ObjectId,
      orderSequence: {type:Number, default:0},
      active: { type: Boolean, default: true },
      status: { type: String, default: "Available" },
    },
    { timestamps: true },
  ),
);
export const Order = model(
  "Order",
  new Schema(
    {
      ...tenant,
      tableId: { type: Schema.Types.ObjectId, ref: "Table" },
      sittingId: { type: Schema.Types.ObjectId, index:true },
      billId: Schema.Types.ObjectId,
      number: { type: String, unique: true },
      consumption: [{ ingredientId: Schema.Types.ObjectId, quantity: Number }],
      lineReservations: { type: [[{ ingredientId: Schema.Types.ObjectId, quantity: Number }]], default: undefined },
      cancellation: {
        reason: String, at: Date, actor: String, previousStatus: String,
        lines: [{ name: String, stage: String, quantity: Number }],
      },
      trackingToken: { type: String, unique: true, sparse: true, index: true },
      items: [
        {
          menuItemId: Schema.Types.ObjectId,
          name: String,
          quantity: Number,
          price: Number,
          extras: [{ name: String, price: Number }],
          stage: { type: String, default: "Pending" },
          prepMinutes: Number,
          category: String,
          spiceLevel: String,
          portion: String,
          station: String,
        },
      ],
      status: {
        type: String,
        enum: [
          "Pending",
          "Accepted",
          "Preparing",
          "Ready",
          "Served",
          "Completed",
          "Cancelled",
        ],
        default: "Pending",
      },
      subtotal: Number,
      tax: Number,
      total: Number,
      guestName: String,
      couponCode: String,
      discount: Number,
      baseTax: Number,
      idempotencyKey: { type: String, index: true },
    },
    { timestamps: true },
  ),
);
export const ServiceRequest = model(
  "ServiceRequest",
  new Schema(
    {
      ...tenant,
      tableId: Schema.Types.ObjectId,
      type: { type: String, enum: ["Waiter", "Water", "Napkins", "Bill"] },
      status: { type: String, default: "Open" },
    },
    { timestamps: true },
  ),
);
export const Bill = model(
  "Bill",
  new Schema(
    {
      ...tenant,
      orderId: { type: Schema.Types.ObjectId, unique: true },
      orderIds: [{ type:Schema.Types.ObjectId, ref:"Order" }],
      restaurantName: String,
      receiptAddress: String,
      tableNumber: String,
      subtotal: Number,
      tax: Number,
      total: Number,
      couponCode: String,
      discount: { type: Number, default: 0 },
      shares: [Number],
      assignments: [Number],
      history: [{ date: Date, actor: String, status: String, method: String }],
      paymentCorrections: [{
        date: Date, actorId: Schema.Types.ObjectId, actor: String, role: String,
        from: String, to: String, reason: String,
      }],
      splitType: {
        type: String,
        enum: ["None", "Equal", "By items"],
        default: "None",
      },
      splitCount: { type: Number, default: 1 },
      paymentStatus: {
        type: String,
        enum: ["Unpaid", "Pending", "Paid"],
        default: "Unpaid",
      },
      paymentMethod: { type: String, enum: ["Cash", "UPI", "Card", "Other"] },
    },
    { timestamps: true },
  ),
);
export const Review = model(
  "Review",
  new Schema(
    {
      ...tenant,
      orderId: { type: Schema.Types.ObjectId, unique: true },
      rating: { type: Number, min: 1, max: 5 },
      comment: String,
    },
    { timestamps: true },
  ),
);
export const InventoryItem = model(
  "InventoryItem",
  new Schema(
    {
      ...tenant,
      name: { type: String, required: true },
      quantity: { type: Number, default: 0 },
      unit: { type: String, default: "pcs" },
      reorderLevel: { type: Number, default: 0 },
      history: [
        {
          delta: Number,
          note: String,
          createdAt: { type: Date, default: Date.now },
        },
      ],
    },
    { timestamps: true },
  ),
);
