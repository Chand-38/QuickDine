import { Coupon } from "../models/coupon.js";
import express from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { User, MenuItem, Branch } from "../models/index.js";
import { auth, allow } from "../middleware/auth.js";
import { check } from "../services/dining.js";
const categorySchema = new mongoose.Schema(
  {
    restaurantId: { type: mongoose.Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
  },
  { timestamps: true },
);
categorySchema.index({ restaurantId: 1, name: 1 }, { unique: true });
const Category = mongoose.model("Category", categorySchema);
export const catalog = express.Router();
const access = [auth, allow("OWNER", "MANAGER")],
  wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const name = z.string().trim().min(1).max(100);
catalog.get(
  "/categories",
  ...access,
  wrap(async (req, res) => {
    const tenant = { restaurantId: req.user.restaurantId };
    const [custom, used] = await Promise.all([
      Category.distinct("name", tenant),
      MenuItem.distinct("category", tenant),
    ]);
    res.json([...new Set([...custom, ...used])].sort());
  }),
);
catalog.post(
  "/categories",
  ...access,
  wrap(async (req, res) => {
    const value = name.parse(req.body.name);
    res.status(201).json(
      await Category.create({
        restaurantId: req.user.restaurantId,
        name: value,
      }),
    );
  }),
);
catalog.patch(
  "/categories",
  ...access,
  wrap(async (req, res) => {
    const { oldName, newName } = z
      .object({ oldName: name, newName: name })
      .parse(req.body);
    const tenant = { restaurantId: req.user.restaurantId };
    await mongoose.connection.transaction(async (session) => {
      await Category.updateOne(
        { ...tenant, name: newName },
        { $setOnInsert: tenant },
        { upsert: true, session },
      );
      await MenuItem.updateMany(
        { ...tenant, category: oldName },
        { category: newName },
        { session },
      );
      if (oldName !== newName)
        await Category.deleteOne({ ...tenant, name: oldName }, { session });
    });
    res.sendStatus(204);
  }),
);
catalog.delete(
  "/categories",
  ...access,
  wrap(async (req, res) => {
    const value = name.parse(req.query.name);
    const tenant = { restaurantId: req.user.restaurantId };
    check(
      !(await MenuItem.exists({ ...tenant, category: value })),
      "Move the dishes to another category first",
      409,
    );
    await Category.deleteOne({ ...tenant, name: value });
    res.sendStatus(204);
  }),
);
catalog.patch(
  "/employees/:id",
  ...access,
  wrap(async (req, res) => {
    const data = z
      .object({
        name: name.optional(),
        active: z.boolean().optional(),
        role: z.enum(["MANAGER", "KITCHEN", "WAITER"]).optional(),
        branchId: z
          .string()
          .regex(/^[a-f0-9]{24}$/i)
          .nullable()
          .optional(),
        station: z.string().max(80).optional(),
      })
      .parse(req.body);
    const target = await User.findOne({
      _id: req.params.id,
      restaurantId: req.user.restaurantId,
      role: { $in: ["MANAGER", "KITCHEN", "WAITER"] },
    });
    check(
      target && target.id !== req.user.id,
      "Staff account unavailable",
      404,
    );
    check(
      req.user.role === "OWNER" ||
        (target.role !== "MANAGER" && data.role !== "MANAGER"),
      "Owner access required",
      403,
    );
    if (data.branchId)
      check(
        await Branch.exists({
          _id: data.branchId,
          restaurantId: req.user.restaurantId,
        }),
        "Invalid branch",
      );
    Object.assign(target, data);
    if (target.role === "MANAGER") target.branchId = null;
    if (target.role !== "KITCHEN") target.station = "";
    target.sessionVersion = (target.sessionVersion || 0) + 1;
    await target.save();
    res.sendStatus(204);
  }),
);
catalog.get(
  "/coupons",
  ...access,
  wrap(async (req, res) =>
    res.json(
      await Coupon.find({ restaurantId: req.user.restaurantId }).sort("code"),
    ),
  ),
);
const minimumSubtotal = z.number().nonnegative().multipleOf(0.01);
const schedule = z.object({
  startsOn: z.string().date().nullable(), endsOn: z.string().date().nullable(),
  branchId: z.string().regex(/^[a-f\d]{24}$/i).nullable(),
});
async function validateSchedule(data, user) {
  check(!data.startsOn || !data.endsOn || data.startsOn <= data.endsOn, "End date must follow the start date.");
  if (data.branchId) check(await Branch.exists({_id:data.branchId, restaurantId:user.restaurantId}), "Unknown branch.");
}
catalog.post(
  "/coupons",
  ...access,
  wrap(async (req, res) => {
    const data = z
      .object({
        code: z.string().regex(/^[a-z0-9-]{2,24}$/i),
        percentage: z.number().int().min(1).max(100),
        minimumSubtotal: minimumSubtotal.default(0),
        schedule: schedule.optional(),
      })
      .parse(req.body);
    const { schedule: dates = {}, ...fields } = data;
    await validateSchedule(dates, req.user);
    res
      .status(201)
      .json(
        await Coupon.create({
          ...fields, ...dates,
          code: data.code.toUpperCase(),
          restaurantId: req.user.restaurantId,
        }),
      );
  }),
);
catalog.patch(
  "/coupons/:id",
  ...access,
  wrap(async (req, res) => {
    const {schedule: dates = {}, ...fields} = z.object({active:z.boolean().optional(), minimumSubtotal:minimumSubtotal.optional(), schedule:schedule.optional()})
      .refine(update => Object.keys(update).length > 0).parse(req.body);
    await validateSchedule(dates, req.user);
    const coupon = await Coupon.findOneAndUpdate(
      { _id: req.params.id, restaurantId: req.user.restaurantId },
      { ...fields, ...dates },
      { new: true },
    );
    check(coupon, "Coupon unavailable", 404);
    res.json(coupon);
  }),
);
