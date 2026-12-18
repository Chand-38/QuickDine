import mongoose from "mongoose";
const schema = new mongoose.Schema(
  {
    restaurantId: { type: mongoose.Schema.Types.ObjectId, required: true },
    code: { type: String, required: true },
    percentage: { type: Number, min: 1, max: 100, required: true },
    minimumSubtotal: { type: Number, min: 0, default: 0 },
    active: { type: Boolean, default: true },
    startsOn: String,
    endsOn: String,
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch" },
  },
  { timestamps: true },
);
schema.index({ restaurantId: 1, code: 1 }, { unique: true });
export const Coupon = mongoose.model("Coupon", schema);
export function availableOffers(restaurantId, branchId) {
  const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  return { restaurantId, active: true, branchId: { $in: [null, branchId || null] },
    $and: [{ $or: [{startsOn: null}, {startsOn: {$lte: today}}] },
           { $or: [{endsOn: null}, {endsOn: {$gte: today}}] }] };
}
