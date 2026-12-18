import express from "express";
import mongoose from "mongoose";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import nodemailer from "nodemailer";
import { z } from "zod";
import {
  User,
  Restaurant,
  Order,
  InventoryItem,
  Bill,
  ServiceRequest,
  Review,
  Table,
  Branch,
  MenuItem,
} from "../models/index.js";
import { auth, allow } from "../middleware/auth.js";
import { check } from "../services/dining.js";
import { scope } from "./dining.js";
export const workspace = express.Router();
const wrap = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res)).catch(next);
const managers = [auth, allow("OWNER", "MANAGER")],
  admin = [auth, allow("SUPER_ADMIN")];
const { Schema } = mongoose;
const Event = mongoose.model(
  "AuditEvent",
  new Schema(
    { restaurantId: Schema.Types.ObjectId, restaurantName:String, actorId:Schema.Types.ObjectId, actor: String, action: String, reason:String },
    { timestamps: true },
  ),
);
const Settings = mongoose.model(
  "PlatformSettings",
  new Schema({ _id: String, approvalRequired: Boolean }),
);
const Quiz = mongoose.model(
  "QuizResult",
  new Schema(
    {
      restaurantId: Schema.Types.ObjectId,
      tableId: Schema.Types.ObjectId,
      heat: String,
      flavour: String,
    },
    { timestamps: true },
  ),
);
export async function approvalRequired() {
  return !!(await Settings.findById("platform"))?.approvalRequired;
}
workspace.use((req, res, next) => {
  if (req.method !== "GET")
    res.once("finish", () => {
      if (req.user && res.statusCode < 400 && !res.locals.auditRecorded)
        Event.create({
          restaurantId: req.user.restaurantId,
          actor: req.user.name,
          action: req.method + " " + req.path.replace(/[a-f\d]{24}/g, "record"),
        }).catch(() => {});
    });
  next();
});
workspace.post(
  "/auth/forgot",
  wrap(async (req, res) => {
    const email = z.string().email().parse(req.body.email);
    check(
      process.env.SMTP_HOST && process.env.MAIL_FROM,
      "Password reset email requires SMTP configuration",
      503,
    );
    const user = await User.findOne({ email });
    if (user) {
      const token = crypto.randomBytes(32).toString("hex");
      await User.updateOne(
        { _id: user.id },
        {
          resetHash: crypto.createHash("sha256").update(token).digest("hex"),
          resetExpires: new Date(Date.now() + 900000),
        },
      );
      const transport = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: process.env.SMTP_PORT === "465",
        auth: process.env.SMTP_USER
          ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
          : undefined,
      });
      await transport.sendMail({
        from: process.env.MAIL_FROM,
        to: user.email,
        subject: "Reset your QuickDine password",
        text:
          "Open this link within 15 minutes: " +
          process.env.CLIENT_ORIGIN.split(",")[0] +
          "/reset#" +
          token,
      });
    }
    res.json({
      message: "If your account exists, check your email for a reset link.",
    });
  }),
);
workspace.post(
  "/auth/reset",
  wrap(async (req, res) => {
    const { token, password } = z
      .object({
        token: z.string().regex(/^[a-f0-9]{64}$/),
        password: z.string().min(8).max(72),
      })
      .parse(req.body);
    const result = await User.updateOne(
      {
        resetHash: crypto.createHash("sha256").update(token).digest("hex"),
        resetExpires: { $gt: new Date() },
      },
      {
        $set: { passwordHash: await bcrypt.hash(password, 12), mustChangePassword: false },
        $unset: { resetHash: 1, resetExpires: 1 },
        $inc: { sessionVersion: 1 },
      },
    );
    check(result.modifiedCount, "Reset link expired or already used");
    res.json({ message: "Password updated. Sign in again." });
  }),
);
workspace.get(
  "/admin/settings",
  ...admin,
  wrap(async (req, res) =>
    res.json({
      approvalRequired: await approvalRequired(),
      events: await Event.find().sort("-createdAt").limit(50),
      active: await Restaurant.countDocuments({ active: true }),
    }),
  ),
);
workspace.patch(
  "/admin/settings",
  ...admin,
  wrap(async (req, res) =>
    res.json(
      await Settings.findByIdAndUpdate(
        "platform",
        { approvalRequired: z.boolean().parse(req.body.approvalRequired) },
        { upsert: true, new: true },
      ),
    ),
  ),
);
workspace.get(
  "/reviews",
  ...managers,
  wrap(async (req, res) =>
    res.json(await Review.find(scope(req.user)).sort("-createdAt").limit(100)),
  ),
);
workspace.post(
  "/public/quiz-result/:token",
  wrap(async (req, res) => {
    const { heat, flavour } = z
      .object({
        heat: z.enum(["Mild & mellow", "Medium heat", "Bring the fire!"]),
        flavour: z.enum(["Creamy", "Tangy", "Smoky"]),
      })
      .parse(req.body);
    const table = await Table.findOne({
      qrToken: req.params.token,
      active: true,
    });
    check(
      table &&
        (await Restaurant.exists({ _id: table.restaurantId, active: true })),
      "Table unavailable",
      404,
    );
    await Quiz.create({
      restaurantId: table.restaurantId,
      tableId: table.id,
      heat,
      flavour,
    });
    res.json({
      recommendation: {
        "Mild & mellow": "Mild",
        "Medium heat": "Medium",
        "Bring the fire!": "Hot",
      }[heat],
    });
  }),
);
workspace.get(
  "/reports",
  ...managers,
  wrap(async (req, res) => {
    const period = z
      .enum(["day", "week", "month"])
      .parse(req.query.period || "day");
    const match = {
      restaurantId: new mongoose.Types.ObjectId(req.user.restaurantId),
    };
    if (req.query.branch) {
      check(
        mongoose.isObjectIdOrHexString(req.query.branch) &&
          (await Branch.exists({ _id: req.query.branch, ...scope(req.user) })),
        "Invalid branch",
      );
      match.branchId = new mongoose.Types.ObjectId(req.query.branch);
    }
    const since = new Date();
    since.setUTCDate(
      since.getUTCDate() - { day: 14, week: 84, month: 365 }[period],
    );
    const fulfilled = { $match: { status: { $in: ["Completed", "Served"] } } };
    const [report] = await Order.aggregate([
      { $match: { ...match, createdAt: { $gte: since } } },
      {
        $facet: {
          sales: [
            fulfilled,
            {
              $group: {
                _id: {
                  $dateTrunc: {
                    date: "$createdAt",
                    unit: period,
                    timezone: "Asia/Kolkata",
                  },
                },
                sales: { $sum: "$total" },
                orders: { $sum: 1 },
              },
            },
            { $sort: { _id: 1 } },
          ],
          statuses: [{ $group: { _id: "$status", count: { $sum: 1 } } }],
          categories: [
            fulfilled,
            { $unwind: "$items" },
            {
              $group: {
                _id: { $ifNull: ["$items.category", "Uncategorized"] },
                units: { $sum: "$items.quantity" },
              },
            },
            { $sort: { units: -1 } },
          ],
          hours: [
            {
              $group: {
                _id: {
                  $hour: { date: "$createdAt", timezone: "Asia/Kolkata" },
                },
                orders: { $sum: 1 },
              },
            },
            { $sort: { orders: -1 } },
          ],
        },
      },
    ]);
    res.json({
      ...report,
      lowStock: await InventoryItem.find({
        ...match,
        $expr: { $lte: ["$quantity", "$reorderLevel"] },
      }).select("name quantity unit"),
      recent: await Order.find(match)
        .sort("-createdAt")
        .limit(8)
        .select("number status total createdAt"),
    });
  }),
);
workspace.patch(
  "/inventory/:id/adjust",
  ...managers,
  wrap(async (req, res) => {
    const { delta, note } = z
      .object({
        delta: z.number().finite(),
        note: z.string().max(120).default("Adjustment"),
      })
      .parse(req.body);
    const stock = await InventoryItem.findOneAndUpdate(
      {
        _id: req.params.id,
        ...scope(req.user),
        quantity: { $gte: Math.max(0, -delta) },
      },
      {
        $inc: { quantity: delta },
        $push: { history: { delta, note, createdAt: new Date() } },
      },
      { new: true },
    );
    check(stock, "Insufficient stock or item unavailable", 409);
    res.json(stock);
  }),
);
workspace.patch(
  "/inventory/:id",
  ...managers,
  wrap(async (req, res) => {
    const data = z
      .object({
        name: z.string().min(2),
        unit: z.string().min(1),
        reorderLevel: z.number().min(0),
      })
      .partial()
      .parse(req.body);
    const result = await InventoryItem.findOneAndUpdate(
      { _id: req.params.id, ...scope(req.user) },
      data,
      { new: true },
    );
    check(result, "Ingredient unavailable", 404);
    res.json(result);
  }),
);
workspace.get(
  "/shift",
  ...managers,
  wrap(async (req, res) => {
    const scope = {
      restaurantId: new mongoose.Types.ObjectId(req.user.restaurantId),
    };
    const now = new Date(),
      start = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) -
          19800000,
      );
    if (now.getTime() - start.getTime() >= 86400000)
      start.setUTCDate(start.getUTCDate() + 1);
    if (req.user.branchId) scope.branchId = req.user.branchId;
    const [today, totals, completed, recent, low, pendingBills, tickets, closing, ready] = await Promise.all([
      Order.countDocuments({ ...scope, createdAt: { $gte: start } }),
      Order.aggregate([
        {
          $match: {
            ...scope,
            createdAt: { $gte: start },
            status: { $in: ["Completed", "Served"] },
          },
        },
        { $group: { _id: null, sales: { $sum: "$total" } } },
      ]),
      Order.countDocuments({ ...scope, status: "Completed" }),
      Order.find(scope)
        .select("number total status")
        .sort("-createdAt")
        .limit(6),
      InventoryItem.find({
        ...scope,
        $expr: { $lte: ["$quantity", "$reorderLevel"] },
      }).select("name quantity unit"),
      Bill.countDocuments({...scope, paymentStatus:{$ne:"Paid"}}),
      Order.find({...scope,status:{$in:["Pending","Accepted","Preparing"]}}).select("createdAt items.stage items.prepMinutes").lean(),
      Bill.aggregate([{$match:{...scope,createdAt:{$gte:start}}},{$group:{_id:null,
        billed:{$sum:"$total"},discount:{$sum:"$discount"},
        collected:{$sum:{$cond:[{$eq:["$paymentStatus","Paid"]},"$total",0]}},
        outstanding:{$sum:{$cond:[{$eq:["$paymentStatus","Paid"]},0,"$total"]}},
      }}]),
      Order.countDocuments({...scope,status:"Ready"}),
    ]);
    const delayed = tickets.filter(t => t.items.some(i => i.stage !== "Ready" && Math.floor((now-t.createdAt)/60000) > (i.prepMinutes || 15))).length;
    res.json({ today, sales: totals[0]?.sales || 0, completed, recent, low, pendingBills, delayed, ready, closing:closing[0] || {billed:0,collected:0,outstanding:0,discount:0} });
  }),
);
workspace.get(
  "/admin/restaurants/:id",
  ...admin,
  wrap(async (req, res) => {
    const tenant = { restaurantId: req.params.id };
    const restaurant = await Restaurant.findById(req.params.id);
    check(restaurant, "Restaurant unavailable", 404);
    const [branches, staff, orders, events] = await Promise.all([
      Branch.find(tenant),
      User.find(tenant).select("name email role active"),
      Order.countDocuments(tenant),
      Event.find(tenant).sort("-createdAt").limit(10),
    ]);
    res.json({ restaurant, branches, staff, orders, events });
  }),
);
workspace.patch("/admin/restaurants/:id", ...admin, wrap(async(req,res)=>{
  const input = z.object({
    active:z.boolean(), expectedStatus:z.enum(["Pending","Active","Suspended","Needs review"]).optional(),
    confirmedName:z.string().optional(), reason:z.string().trim().max(300).optional(),
  }).parse(req.body);
  const updated = await mongoose.connection.transaction(async session=>{
    const restaurant = await Restaurant.findById(req.params.id).session(session);
    check(restaurant,"Restaurant not found",404);
    const current = restaurant.moderationStatus || (restaurant.active ? "Active" : "Needs review");
    check(!input.expectedStatus || input.expectedStatus===current,"Status changed. Review the restaurant again.",409);
    check(input.active !== restaurant.active,"Restaurant already has this access status.",409);
    if (!input.active) {
      check(input.confirmedName === restaurant.name,"Enter the restaurant name to confirm.");
      check(input.reason,"Enter a reason for suspension.");
    }
    restaurant.active=input.active;
    restaurant.moderationStatus=input.active?"Active":"Suspended";
    await restaurant.save({session});
    await Event.create([{restaurantId:restaurant._id,restaurantName:restaurant.name,actorId:req.user.id,
      actor:req.user.name,action:input.active?(current==="Pending"?"Approved":"Activated"):"Suspended",
      reason:input.active?undefined:input.reason}],{session});
    return restaurant;
  });
  res.locals.auditRecorded=true;
  if (!updated.active) req.app.get("io")?.in("restaurant:"+updated.id).disconnectSockets(true);
  res.json(updated);
}));
workspace.patch(
  "/branches/:id",
  ...managers,
  wrap(async (req, res) => {
    const data = z
      .object({
        name: z.string().trim().min(2),
        address: z.string().max(300),
        phone: z.string().max(50),
      })
      .partial()
      .parse(req.body);
    const branch = await Branch.findOneAndUpdate(
      { _id: req.params.id, ...scope(req.user) },
      data,
      { new: true },
    );
    check(branch, "Branch unavailable", 404);
    res.json(branch);
  }),
);
