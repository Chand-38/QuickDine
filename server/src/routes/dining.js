import { Coupon, availableOffers } from "../models/coupon.js";
import express from "express";
import crypto from "node:crypto";
import mongoose from "mongoose";
import { z } from "zod";
import { auth, allow } from "../middleware/auth.js";
import {
  Restaurant,
  Branch,
  MenuItem,
  Table,
  Order,
  Bill,
  InventoryItem,
  Review,
} from "../models/index.js";
import {
  priceLine,
  lineTotal,
  billAmounts,
  ticketStage,
  money,
  check,
} from "../services/dining.js";

export const dining = express.Router();
const manage = [auth, allow("OWNER", "MANAGER")];
const floor = [auth, allow("OWNER", "MANAGER", "WAITER")];
const wrap = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
const id = z.string().regex(/^[a-f\d]{24}$/i);
const label = z.string().trim().min(1).max(100);
const amount = z.number().finite().min(0).max(1000000);
export const picture = z
  .string()
  .max(600000)
  .refine(
    (v) =>
      !v ||
      /^https:\/\//i.test(v) ||
      /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(v),
    "Use a JPEG, PNG, WebP or HTTPS image",
  );
export const scope = (user) => ({
  restaurantId: user.restaurantId,
  ...(user.branchId ? { branchId: user.branchId } : {}),
});
const dishSchema = z.object({
  name: label,
  category: label,
  price: amount.positive(),
  description: z.string().max(1200).optional(),
  station: label.optional(),
  prepMinutes: z.number().int().min(1).max(240).optional(),
  image: picture.optional(),
  available: z.boolean().optional(),
  vegetarian: z.boolean().optional(),
  allergens: z.array(label).max(30).optional(),
  spiceLevels: z.array(label).max(10).optional(),
  portionOptions: z
    .array(z.object({ name: label, multiplier: z.number().positive().max(10) }))
    .max(12)
    .optional(),
  extras: z
    .array(z.object({ name: label, price: amount }))
    .max(25)
    .optional(),
  recipe: z
    .array(
      z.object({
        ingredientId: id,
        quantity: z.number().positive().max(10000),
      }),
    )
    .max(80)
    .optional(),
  branchId: id.nullable().optional(),
});
async function validateBranch(user, branchId) {
  if (branchId)
    check(
      await Branch.exists({
        _id: branchId,
        restaurantId: user.restaurantId,
        active: true,
      }),
      "Invalid branch",
    );
}
async function saveDish(req, res) {
  const editing = !!req.params.id,
    data = (editing ? dishSchema.partial() : dishSchema).parse(req.body);
  const dish = editing
    ? await MenuItem.findOne({ _id: req.params.id, ...scope(req.user) })
    : new MenuItem(scope(req.user));
  check(dish, "Dish not found", 404);
  Object.assign(dish, data);
  await validateBranch(req.user, dish.branchId);
  const ingredients = dish.recipe.map((r) => r.ingredientId);
  const eligible = await InventoryItem.countDocuments({
    _id: { $in: ingredients },
    restaurantId: req.user.restaurantId,
    branchId: { $in: [null, dish.branchId || null] },
  });
  check(
    eligible === ingredients.length,
    "Choose distinct ingredients from this branch or shared stock",
  );
  await dish.save();
  res.status(editing ? 200 : 201).json(dish);
}
dining.post("/menu", ...manage, wrap(saveDish));
dining.patch("/menu/:id", ...manage, wrap(saveDish));
const portionFactor = (portion) => portion.toLowerCase() === "half" ? 0.5 : 1;
dining.get("/kitchen/shortages", auth, allow("KITCHEN", "OWNER", "MANAGER"), wrap(async (req, res) => {
  const filter = { restaurantId: req.user.restaurantId };
  if (req.user.branchId) filter.branchId = { $in: [null, req.user.branchId] };
  const dishes = await MenuItem.find({ ...filter, available: true, "recipe.0": { $exists: true },
    ...(req.user.station ? { station: req.user.station } : {}) }).populate("branchId", "name").lean();
  res.json(await stockShortages(dishes,filter));
}));
async function stockShortages(dishes,filter) {
  const stock = await InventoryItem.find({ ...filter, _id: { $in: dishes.flatMap(d => d.recipe.map(r => r.ingredientId)) } })
    .select("name quantity unit").lean();
  const byId = new Map(stock.map(i => [String(i._id), i]));
  const shortages = [];
  for (const dish of dishes) {
    for (const portion of dish.portionOptions?.length ? dish.portionOptions : [{ name: "Full" }]) {
      const missing = [];
      for (const ingredient of dish.recipe) {
        const item = byId.get(String(ingredient.ingredientId));
        const needed = Math.round(ingredient.quantity * portionFactor(portion.name) * 1e6) / 1e6;
        if (!item || item.quantity < needed) missing.push(item?.name || "Unavailable ingredient");
      }
      if (missing.length) shortages.push({ id: dish._id, dish: dish.name, branch: dish.branchId?.name || "All branches", station: dish.station, portion: portion.name, missing });
    }
  }
  return shortages;
}
dining.get(
  "/workspace/identity", auth, allow("OWNER","MANAGER","WAITER","KITCHEN"),
  wrap(async (req,res)=>{
    const r=await Restaurant.findById(req.user.restaurantId).select("name logoUrl").lean();
    check(r,"Restaurant unavailable",404);
    res.json({name:r.name,image:r.logoUrl || ""});
  }),
);
dining.get(
  "/profile",
  ...manage,
  wrap(async (req, res) =>
    res.json(await Restaurant.findById(req.user.restaurantId)),
  ),
);
dining.patch(
  "/profile",
  ...manage,
  wrap(async (req, res) => {
    const data = z
      .object({
        name: label,
        address: z.string().max(300),
        phone: z.string().max(40),
        hours: z.string().max(150),
        taxRate: z.number().min(0).max(100),
        logoUrl: picture,
      })
      .partial()
      .parse(req.body);
    res.json(
      await Restaurant.findByIdAndUpdate(req.user.restaurantId, data, {
        new: true,
      }),
    );
  }),
);
dining.post(
  "/tables",
  ...manage,
  wrap(async (req, res) => {
    const { number, branchId } = z
      .object({ number: label, branchId: id.nullable().optional() })
      .parse(req.body);
    await validateBranch(req.user, branchId);
    res.status(201).json(
      await Table.create({
        ...scope(req.user),
        number,
        branchId,
        qrToken: crypto.randomBytes(24).toString("base64url"),
      }),
    );
  }),
);
dining.use(
  "/public/:action/:token",
  wrap(async (req, res, next) => {
    if (
      !["menu", "orders", "coupon", "service", "reviews", "quiz-result"].includes(
        req.params.action,
      ) ||
      (req.method === "GET" && req.params.action === "orders")
    )
      return next();
    const table = await Table.findOne({
      qrToken: req.params.token,
      active: true,
    });
    check(table, "Table QR unavailable", 404);
    const restaurant = await Restaurant.findOne({
      _id: table.restaurantId,
      active: true,
    });
    check(restaurant, "Restaurant unavailable", 404);
    req.table = table;
    req.restaurant = restaurant;
    next();
  }),
);
const menuScope = (table) => ({
  restaurantId: table.restaurantId,
  branchId: { $in: [null, table.branchId || null] },
  available: true,
});
dining.get(
  "/public/menu/:token",
  wrap(async (req, res) => {
    const {available,...stockScope} = menuScope(req.table);
    const dishes = await MenuItem.find({...stockScope,available}).lean();
    const shortages = await stockShortages(dishes,stockScope);
    res.json({
      restaurant: req.restaurant,
      table: { number: req.table.number, id: req.table.id },
      items:dishes.map(({recipe,...dish})=>({...dish,soldOutPortions:shortages.filter(s=>String(s.id)===String(dish._id)).map(s=>s.portion)})),
      offers: await Coupon.find(availableOffers(req.restaurant._id, req.table.branchId)).select("code percentage minimumSubtotal endsOn").sort("code"),
    });
  }),
);
const couponCodeSchema = z.string().trim().min(1).max(24).toUpperCase();
async function activeCoupon(restaurantId, branchId, code, session = null) {
  const coupon = await Coupon.findOne({ ...availableOffers(restaurantId, branchId), code }).session(session);
  check(coupon, "This coupon is unavailable at this restaurant.");
  return coupon;
}
dining.post("/public/coupon/:token", wrap(async (req, res) => {
  const { code, percentage, minimumSubtotal = 0 } = await activeCoupon(req.restaurant._id, req.table.branchId, couponCodeSchema.parse(req.body.code));
  res.json({ code, percentage, minimumSubtotal });
}));
function checkCouponMinimum(coupon, subtotal) {
  check(subtotal >= (coupon.minimumSubtotal || 0), `Minimum order for ${coupon.code} is ₹${coupon.minimumSubtotal} before tax.`);
}
const lineSchema = z.object({
  menuItemId: id,
  quantity: z.number().int().min(1).max(20),
  portion: label.optional(),
  spiceLevel: label.optional(),
  extraNames: z.array(label).max(25).default([]),
});
dining.post(
  "/public/orders/:token",
  wrap(async (req, res) => {
    const data = z
      .object({
        items: z.array(lineSchema).min(1).max(80),
        guestName: z.string().max(80).optional(),
        couponCode: couponCodeSchema.optional(),
        idempotencyKey: z.string().min(8).max(100),
      })
      .parse(req.body);
    const { table, restaurant } = req,
      key = {
        restaurantId: restaurant._id,
        tableId: table._id,
        idempotencyKey: data.idempotencyKey,
      };
    // Deterministic ID serializes concurrent retries, including stock movements.
    const _id = new mongoose.Types.ObjectId(
      crypto
        .createHash("sha256")
        .update(JSON.stringify(key))
        .digest("hex")
        .slice(0, 24),
    );
    let created = false,
      order;
    try {
      order = await mongoose.connection.transaction(async (session) => {
        const existing = await Order.findOne(key).session(session);
        if (existing) {
          created = false;
          return existing;
        }
        const dishes = await MenuItem.find({
          ...menuScope(table),
          _id: { $in: data.items.map((l) => l.menuItemId) },
        }).session(session);
        const items = [], lineReservations = [],
          usage = new Map();
        for (const line of data.items) {
          const dish = dishes.find((d) => d.id === line.menuItemId),
            item = priceLine(dish, line);
          items.push(item);
          const factor = portionFactor(item.portion) * line.quantity;
          const reserved = [];
          for (const ingredient of dish.recipe) {
            const k = String(ingredient.ingredientId);
            usage.set(k, (usage.get(k) || 0) + ingredient.quantity * factor);
            reserved.push({ ingredientId: ingredient.ingredientId, quantity: ingredient.quantity * factor });
          }
          lineReservations.push(reserved);
        }
        for (const [ingredient, raw] of usage) {
          const quantity = Math.round(raw * 1e6) / 1e6;
          const result = await InventoryItem.updateOne(
            {
              _id: ingredient,
              restaurantId: restaurant._id,
              branchId: { $in: [null, table.branchId || null] },
              quantity: { $gte: quantity },
            },
            {
              $inc: { quantity: -quantity },
              $push: { history: { delta: -quantity, note: "Order " + _id } },
            },
            { session },
          );
          check(result.modifiedCount, "Insufficient ingredient stock", 409);
        }
        const subtotal = money(items.reduce((sum, i) => sum + lineTotal(i), 0)),
          baseTax = money((subtotal * restaurant.taxRate) / 100);
        const coupon = data.couponCode && await activeCoupon(restaurant._id, table.branchId, data.couponCode, session);
        if (coupon) checkCouponMinimum(coupon, subtotal);
        const discount = coupon ? money(subtotal * coupon.percentage / 100) : 0;
        const { tax, total } = billAmounts({ subtotal, tax: baseTax }, discount, "None", 1, []);
        // Write the same table document as checkout so a concurrent round belongs to exactly one sitting.
        const activeTable = await Table.findOneAndUpdate({_id:table._id,active:true},
          [{$set:{sittingId:{$ifNull:["$sittingId",new mongoose.Types.ObjectId()]},orderSequence:{$add:[{$ifNull:["$orderSequence",0]},1]}}}],
          {new:true,session});
        check(activeTable,"Table unavailable",409);
        const [saved] = await Order.create(
          [
            {
              ...key,
              sittingId: activeTable.sittingId,
              _id,
              branchId: table.branchId,
              number:
                "QD-" + crypto.randomBytes(6).toString("hex").toUpperCase(),
              trackingToken: crypto.randomBytes(24).toString("base64url"),
              guestName: data.guestName,
              consumption: Array.from(usage, ([ingredientId, q]) => ({
                ingredientId,
                quantity: Math.round(q * 1e6) / 1e6,
              })),
              items,
              lineReservations,
              subtotal,
              tax,
              baseTax,
              couponCode: coupon?.code,
              discount,
              total,
            },
          ],
          { session },
        );
        created = true;
        return saved;
      });
    } catch (err) {
      if (err.code !== 11000) throw err;
      order = await Order.findOne(key);
      if (!order) throw err;
      created = false;
    }
    if (created) {
      const room = req.app.get("io")?.to("restaurant:" + restaurant.id);
      room?.emit("order:new", {});
      const alertRooms = [];
      for (const branch of new Set(["*",String(table.branchId || "*")]))
        for (const station of new Set(["*",...order.items.map(i=>i.station || "General Kitchen")]))
          alertRooms.push(["staff-alert",restaurant.id,branch,station].join(":"));
      req.app.get("io")?.to(alertRooms).emit("kitchen:ticket",{number:order.number,table:table.number});
      if (
        order.consumption.length &&
        (await InventoryItem.exists({
          _id: { $in: order.consumption.map((x) => x.ingredientId) },
          $expr: { $lte: ["$quantity", "$reorderLevel"] },
        }))
      )
        room?.emit("stock:low", {});
    }
    const result = order.toObject();
    delete result.lineReservations;
    delete result.consumption;
    res.status(created ? 201 : 200).json(result);
  }),
);
function broadcast(req, order) {
  const io = req.app.get("io");
  io?.to("restaurant:" + order.restaurantId).emit("order:updated", {});
  io?.to("order:" + order.id).emit("order:updated", {
    status: order.status,
    total: order.total,
    number: order.number,
  });
}
dining.patch(
  "/orders/:id/items/:item",
  auth,
  allow("OWNER", "MANAGER", "KITCHEN"),
  wrap(async (req, res) => {
    const stage = z
      .enum(["Accepted", "Preparing", "Ready"])
      .parse(req.body.stage);
    const saved = await mongoose.connection.transaction(async (session) => {
      const order = await Order.findOne({
        _id: req.params.id,
        ...scope(req.user),
      }).session(session);
      check(order, "Order unavailable", 404);
      check(
        ["Pending", "Accepted", "Preparing"].includes(order.status),
        "Order already closed",
        409,
      );
      for (const item of order.items)
        if (item.$isDefault("stage")) item.stage = order.status;
      const line = order.items.id(req.params.item);
      check(line, "Item unavailable", 404);
      check(
        !req.user.station || line.station === req.user.station,
        "Wrong station",
        403,
      );
      const current = line.stage || "Pending";
      check(
        { Pending: "Accepted", Accepted: "Preparing", Preparing: "Ready" }[
          current
        ] === stage,
        "Refresh the ticket and follow its preparation sequence",
        409,
      );
      line.stage = stage;
      order.status = ticketStage(order.items);
      await order.save({ session });
      return order;
    });
    broadcast(req, saved);
    if (saved.status === "Ready") {
      const table = await Table.findById(saved.tableId).select("number");
      const rooms = ["*",String(saved.branchId || "*")].map(branch=>["staff-alert",saved.restaurantId,branch,"*"].join(":"));
      req.app.get("io")?.to(rooms).emit("floor:ready",{table:table?.number,items:saved.items.map(i=>i.name)});
    }
    res.json(saved);
  }),
);
dining.patch(
  "/orders/:id/status",
  ...floor,
  wrap(async (req, res) => {
    const status = z
      .enum(["Served", "Completed", "Cancelled"])
      .parse(req.body.status);
    check(
      req.user.role !== "WAITER" || status === "Served",
      "Manager access required",
      403,
    );
    const reason = status === "Cancelled" ? z.string().trim().min(1).max(300).parse(req.body.reason) : undefined;
    const previous = {
      Served: "Ready",
      Completed: "Served",
      Cancelled: { $in: ["Pending", "Accepted", "Preparing", "Ready"] },
    }[status];
    const order = await mongoose.connection.transaction(async (session) => {
      const saved = await Order.findOne({ _id: req.params.id, ...scope(req.user), status: previous }).session(session);
      if (!saved) return null;
      if (status === "Cancelled") {
        check(!saved.billId && !(await Bill.exists({orderId:saved._id}).session(session)), "This order already has a receipt.",409);
        const lines = saved.items.map(i => ({ name: i.name, quantity: i.quantity,
          stage: i.$isDefault("stage") ? saved.status : i.stage || saved.status }));
        saved.cancellation = { reason, at: new Date(), actor: req.user.name, previousStatus: saved.status, lines };
        const unstarted = line => ["Accepted", "Pending"].includes(line.stage);
        // Legacy tickets only have aggregate stock, so mixed-stage reservations cannot be safely split.
        const entries = lines.every(unstarted) ? saved.consumption :
          (saved.lineReservations || []).flatMap((entries, i) => unstarted(lines[i]) ? entries : []);
        const returns = new Map();
        for (const entry of entries) {
          const id = String(entry.ingredientId);
          returns.set(id, (returns.get(id) || 0) + entry.quantity);
        }
        for (const [ingredientId, raw] of returns) {
          const quantity = Math.round(raw * 1e6) / 1e6;
          await InventoryItem.updateOne(
            { _id: ingredientId, restaurantId: saved.restaurantId },
            {
              $inc: { quantity },
              $push: {
                history: {
                  delta: quantity,
                  note: "Cancelled " + saved.id,
                  createdAt: new Date(),
                },
              },
            },
            { session },
          );
        }
      }
      saved.status = status;
      await saved.save({ session });
      return saved;
    });
    check(order, "Order unavailable for this transition", 409);
    broadcast(req, order);
    res.json(order);
  }),
);
const paymentMethod = z.enum(["Cash", "UPI", "Card", "Other"]);
dining.post("/bills/:id/payment-corrections", ...manage, wrap(async (req, res) => {
  const input = z.object({
    method: paymentMethod, reason: z.string().trim().min(1).max(300),
    revision: z.number().int().nonnegative(),
  }).strict().parse(req.body);
  const filter = { _id: id.parse(req.params.id), ...scope(req.user) };
  const bill = await Bill.findOne(filter).select("paymentStatus paymentMethod paymentCorrections").lean();
  check(bill, "Receipt unavailable", 404);
  check(bill.paymentStatus === "Paid", "Only paid receipts can have payment corrections.", 409);
  const entries = bill.paymentCorrections || [];
  check(entries.length === input.revision, "The payment record changed. Review its latest method.", 409);
  const from = entries.at(-1)?.to || bill.paymentMethod;
  check(from !== input.method, "Choose a different payment method.");
  const entry = { from, to: input.method, reason: input.reason, date: new Date(),
    actorId: req.user.id, actor: req.user.name, role: req.user.role };
  const updated = await Bill.updateOne({
    ...filter, paymentStatus: "Paid",
    $expr: { $eq: [{ $size: { $ifNull: ["$paymentCorrections", []] } }, input.revision] },
  }, { $push: { paymentCorrections: entry } });
  check(updated.modifiedCount, "The payment record changed. Review its latest method.", 409);
  res.status(201).json(entry);
}));
dining.patch(
  "/bills/:id",
  ...floor,
  wrap(async (req, res) => {
    const data = z
      .object({
        discount: amount.optional(),
        couponCode: z.string().trim().max(24).optional(),
        splitType: z.enum(["None", "Equal", "By items"]).optional(),
        splitCount: z.number().int().min(1).max(20).optional(),
        assignments: z.array(z.number().int()).optional(),
        paymentMethod: paymentMethod.optional(),
        paymentStatus: z.enum(["Unpaid", "Pending", "Paid"]).optional(),
      })
      .parse(req.body);
    const bill = await mongoose.connection.transaction(async (session) => {
      const b = await Bill.findOne({
        _id: req.params.id,
        ...scope(req.user),
      }).session(session);
      check(b, "Bill unavailable", 404);
      check(b.paymentStatus !== "Paid", "Paid receipt is final.",409);
      const rounds = await Order.find({_id:{$in:b.orderIds?.length ? b.orderIds : [b.orderId]},restaurantId:b.restaurantId}).sort({createdAt:1,_id:1}).session(session);
      const order = {subtotal:b.subtotal,tax:b.tax,discount:b.discount,items:rounds.flatMap(o=>o.items),baseTax:money(rounds.reduce((sum,o)=>sum+(o.baseTax ?? o.tax),0))};
      if (data.couponCode && data.couponCode.toUpperCase() === b.couponCode) {
        data.discount = b.discount;
        data.couponCode = b.couponCode;
      } else if (data.couponCode) {
        const coupon = await activeCoupon(b.restaurantId, b.branchId, data.couponCode.toUpperCase(), session);
        checkCouponMinimum(coupon, order.subtotal);
        data.discount = money((order.subtotal * coupon.percentage) / 100);
        data.couponCode = coupon.code;
      }
      Object.assign(
        b,
        data,
        billAmounts(
          order,
          data.discount ?? b.discount ?? 0,
          data.splitType ?? b.splitType,
          data.splitCount ?? b.splitCount,
          data.assignments ?? b.assignments,
        ),
      );
      check(
        b.paymentStatus !== "Paid" || b.paymentMethod,
        "Select a demo method first",
      );
      b.history.push({
        date: new Date(),
        actor: req.user.name,
        status: b.paymentStatus,
        method: b.paymentMethod,
      });
      await b.save({ session });
      return b;
    });
    const io = req.app.get("io");
    io?.to("restaurant:" + bill.restaurantId).emit("bill:updated", {});
    for (const id of bill.orderIds?.length ? bill.orderIds : [bill.orderId])
      io?.to("order:" + id).emit("bill:updated", {});
    res.json(bill);
  }),
);
dining.get(
  "/public/orders/:id",
  wrap(async (req, res) => {
    const trackingToken = z
      .string()
      .min(24)
      .parse(req.headers["x-tracking-token"] || req.query.trackingToken);
    const order = await Order.findOne({
      _id: req.params.id,
      trackingToken,
    }).select("number status total createdAt items sittingId");
    check(order, "Order unavailable", 404);
    const bill = await Bill.findOne({ $or:[{orderId:order.id},{orderIds:order.id}] }).select(
      "subtotal tax discount total shares paymentStatus",
    );
    const sittingTotal = order.sittingId && !bill ? (await Order.aggregate([
      {$match:{sittingId:order.sittingId,status:{$ne:"Cancelled"}}},
      {$group:{_id:null,total:{$sum:"$total"}}},
    ]))[0]?.total ?? 0 : undefined;
    res.json({ ...order.toObject(), bill, sittingTotal });
  }),
);
dining.post(
  "/public/reviews/:token",
  wrap(async (req, res) => {
    const data = z
      .object({
        orderId: id,
        trackingToken: z.string().min(24),
        rating: z.number().int().min(1).max(5),
        comment: z.string().max(600).optional(),
      })
      .parse(req.body);
    check(
      await Order.exists({
        _id: data.orderId,
        tableId: req.table.id,
        trackingToken: data.trackingToken,
        status: { $in: ["Served", "Completed"] },
      }),
      "Feedback opens after service",
      403,
    );
    res.status(201).json(
      await Review.create({
        restaurantId: req.table.restaurantId,
        orderId: data.orderId,
        rating: data.rating,
        comment: data.comment,
      }),
    );
  }),
);
