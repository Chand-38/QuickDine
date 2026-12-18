import { sessionRoutes, startSession } from "./services/sessions.js";
import {closeSitting} from "./services/table-billing.js";
import { catalog } from "./routes/catalog.js";
import { workspace, approvalRequired } from "./routes/workspace.js";
import { dining, scope, picture } from "./routes/dining.js";
import express from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import bcrypt from "bcryptjs";

import crypto from "crypto";
import mongoose from "mongoose";
import QRCode from "qrcode";
import { z } from "zod";
import {
  User,
  Restaurant,
  Branch,
  MenuItem,
  Table,
  Order,
  ServiceRequest,
  Bill,
  Review,
  InventoryItem,
} from "./models/index.js";
import { auth, allow } from "./middleware/auth.js";
export const app = express();
app.use(
  cors({
    credentials: true,
    origin: process.env.CLIENT_ORIGIN?.split(",") || [
      "http://localhost:5173",
      "http://127.0.0.1:5173",
    ],
  }),
);
app.use(express.json({ limit: "2mb" }));
app.use("/api", rateLimit({ windowMs: 60_000, max: 180 }));
app.use("/api", workspace, dining, catalog);
sessionRoutes(app);
app.post("/api/auth/register", async (req, res, next) => {
  try {
    const body = z
      .object({
        name: z.string().trim().min(2).max(100),
        email: z.string().email(),
        password: z.string().min(8),
        restaurantName: z.string().trim().min(2).max(100),
        address:z.string().trim().min(1).max(300),
        phone:z.string().trim().regex(/^[+\d][\d ()-]{5,38}\d$/).refine(v=>v.replace(/\D/g,"").length>=7,"Enter a valid phone number"),
        hours:z.string().trim().min(1).max(150),
        logoUrl:picture.optional(),
      })
      .parse(req.body);
    const passwordHash = await bcrypt.hash(body.password, 12),
      active = !(await approvalRequired());
    const { restaurant, user } = await mongoose.connection.transaction(
      async (session) => {
        const [restaurant] = await Restaurant.create(
          [{ active, moderationStatus:active?"Active":"Pending", name: body.restaurantName, slug: crypto.randomUUID(),
             address:body.address, phone:body.phone,hours:body.hours,logoUrl:body.logoUrl }],
          { session },
        );
        const [user] = await User.create(
          [
            {
              name: body.name,
              email: body.email,
              passwordHash,
              restaurantId: restaurant._id,
            },
          ],
          { session },
        );
        return { restaurant, user };
      },
    );
    if (!restaurant.active) return res.status(201).json({ pending: true });
    res.status(201).json({
      token: await startSession(user, res),
      user: { name: user.name, role: user.role, station: user.station },
      restaurant,
    });
  } catch (e) {
    next(e);
  }
});
app.post(
  "/api/auth/login",
  rateLimit({ windowMs: 60000, max: 20 }),
  async (req, res, next) => {
    try {
      const { email, password } = z
        .object({ email: z.string().email(), password: z.string().min(1) })
        .parse(req.body);
      const user = await User.findOne({ email });
      if (
        !user ||
        user.active === false ||
        !(await bcrypt.compare(password, user.passwordHash))
      )
        return res.status(401).json({ message: "Invalid email or password" });
      if (user.role !== "SUPER_ADMIN") {
        const workspace = await Restaurant.findById(user.restaurantId).select("active moderationStatus").lean();
        if (!workspace?.active) return res.status(403).json({message:
          workspace?.moderationStatus === "Pending" ? "Your restaurant is awaiting approval." :
          workspace?.moderationStatus === "Suspended" ? "This restaurant has been suspended. Contact the platform administrator." :
          "This restaurant workspace is inactive"});
      }
      res.json({
        token: await startSession(user, res),
        user: { name: user.name, role: user.role, station: user.station, mustChangePassword: user.mustChangePassword },
      });
    } catch (e) {
      next(e);
    }
  },
);
app.post("/api/auth/first-password", auth, async (req, res, next) => {
  try {
    const password = z.string().min(8).max(72).parse(req.body.password);
    const staff = await User.findOne({ _id: req.user.id, mustChangePassword: true });
    if (!staff) return res.status(409).json({ message: "Sign in again." });
    if (await bcrypt.compare(password, staff.passwordHash))
      return res.status(400).json({ message: "Choose a different password from the temporary one." });
    const user = await User.findOneAndUpdate(
      { _id: staff._id, mustChangePassword: true, sessionVersion: staff.sessionVersion, active: true },
      { $set: { passwordHash: await bcrypt.hash(password, 12), mustChangePassword: false },
        $unset: { resetHash: 1, resetExpires: 1 }, $inc: { sessionVersion: 1 } },
      { new: true },
    );
    if (!user) return res.status(409).json({ message: "Sign in again." });
    res.json({ token: await startSession(user, res), user: { name: user.name, role: user.role, station: user.station, mustChangePassword: false } });
  } catch (error) { next(error); }
});
app.get(
  "/api/owner/overview",
  auth,
  allow("OWNER", "MANAGER"),
  async (req, res, next) => {
    try {
      const filter = {
        restaurantId: new mongoose.Types.ObjectId(req.user.restaurantId),
      };
      const [orders, sales, pending, popular] = await Promise.all([
        Order.countDocuments(filter),
        Order.aggregate([
          { $match: { ...filter, status: { $in: ["Completed", "Served"] } } },
          { $group: { _id: null, total: { $sum: "$total" } } },
        ]),
        Order.countDocuments({
          ...filter,
          status: { $in: ["Pending", "Accepted", "Preparing"] },
        }),
        Order.aggregate([
          { $match: filter },
          { $unwind: "$items" },
          {
            $group: { _id: "$items.name", count: { $sum: "$items.quantity" } },
          },
          { $sort: { count: -1 } },
          { $limit: 5 },
        ]),
      ]);
      let setup;
      if (req.user.role === "OWNER") {
        const checks = await Promise.all([
          Branch.exists(filter), MenuItem.exists(filter), Table.exists({ ...filter, qrGeneratedAt: { $exists: true } }),
          User.exists({ ...filter, role: { $in: ["MANAGER", "KITCHEN", "WAITER"] }, active: true }),
        ]);
        setup = checks.map(Boolean);
      }
      res.json({ orders, sales: sales[0]?.total || 0, pending, popular, setup });
    } catch (e) {
      next(e);
    }
  },
);
app.get(
  "/api/menu",
  auth,
  allow("OWNER", "MANAGER"),
  async (req, res, next) => {
    try {
      res.json(
        await MenuItem.find({ restaurantId: req.user.restaurantId }).sort(
          "category name",
        ),
      );
    } catch (e) {
      next(e);
    }
  },
);
app.get(
  "/api/tables",
  auth,
  allow("OWNER", "MANAGER", "WAITER"),
  async (req, res, next) => {
    try {
      res.json(await Table.find(scope(req.user)).select("-qrToken"));
    } catch (e) {
      next(e);
    }
  },
);
app.get(
  "/api/orders",
  auth,
  allow("OWNER", "MANAGER", "KITCHEN", "WAITER"),
  async (req, res, next) => {
    try {
      const kitchenQueue = req.query.queue === "kitchen";
      const readyQueue = req.query.queue === "ready";
      const orders = await Order.find({ ...scope(req.user), ...(kitchenQueue ? {status: {$in: ["Pending", "Accepted", "Preparing","Ready"]}} : readyQueue ? {status:"Ready"} : {}) })
        .select("-trackingToken -idempotencyKey -consumption -lineReservations")
        .populate("tableId", "number")
        .sort("-createdAt")
        .limit(kitchenQueue || readyQueue ? 0 : req.query.limit === "1" ? 1 : 200)
        .lean();
      res.json(
        orders
          .map((o) => ({
            ...o,
            tableId: o.tableId?._id,
            tableNumber: o.tableId?.number,
            items: o.items
              .filter(
                (i) => !req.user.station || i.station === req.user.station,
              )
              .map((i) => ({ ...i, stage: i.stage || o.status })),
          }))
          .filter((o) => o.items.length),
      );
    } catch (e) {
      next(e);
    }
  },
);
app.post("/api/public/service/:token", async (req, res, next) => {
  try {
    const table = await Table.findOne({
      qrToken: req.params.token,
      active: true,
    });
    if (!table) return res.status(404).json({ message: "Invalid table QR" });
    const request = await ServiceRequest.create({
      restaurantId: table.restaurantId,
      tableId: table._id,
      branchId: table.branchId,
      type: z.enum(["Waiter", "Water", "Napkins", "Bill"]).parse(req.body.type),
    });
    req.app
      .get("io")
      ?.to(`restaurant:${table.restaurantId}`)
      .emit("service:new", {});
    res.status(201).json(request);
  } catch (e) {
    next(e);
  }
});
app.get(
  "/api/services",
  auth,
  allow("OWNER", "MANAGER", "WAITER"),
  async (req, res, next) => {
    try {
      res.json(
        await ServiceRequest.find(scope(req.user))
          .populate({ path: "tableId", model: Table, select: "number" })
          .sort("-createdAt"),
      );
    } catch (e) {
      next(e);
    }
  },
);
app.patch(
  "/api/services/:id",
  auth,
  allow("OWNER", "MANAGER", "WAITER"),
  async (req, res, next) => {
    try {
      const updated = await ServiceRequest.findOneAndUpdate(
        { _id: req.params.id, ...scope(req.user) },
        {
          status: z.enum(["Accepted", "Done"]).parse(req.body.status || "Done"),
        },
        { new: true },
      );
      if (!updated)
        return res.status(404).json({ message: "Request unavailable" });
      req.app
        .get("io")
        ?.to("restaurant:" + req.user.restaurantId)
        .emit("service:updated", {});
      res.json(updated);
    } catch (e) {
      next(e);
    }
  },
);
app.get(
  "/api/billing/unbilled", auth, allow("OWNER","MANAGER","WAITER"), async (req,res,next) => {
    try {
      res.json(await Order.aggregate([
        {$match:{...scope(req.user), billId:null, status:{$ne:"Cancelled"}}}, {$sort:{createdAt:1,_id:1}},
        {$lookup:{from:Bill.collection.name, localField:"_id", foreignField:"orderId", as:"bill"}},
        {$match:{"bill.0":{$exists:false}}},
        {$group:{_id:{$ifNull:["$sittingId","$_id"]},anchor:{$first:"$_id"},number:{$first:"$number"},count:{$sum:1},
          rounds:{$push:{number:"$number",items:{$map:{input:"$items",as:"item",in:{name:"$$item.name",quantity:"$$item.quantity",portion:"$$item.portion"}}},total:"$total"}},
          tableId:{$first:"$tableId"},total:{$sum:"$total"},status:{$last:"$status"},last:{$max:"$createdAt"}}},
        {$lookup:{from:Table.collection.name,localField:"tableId",foreignField:"_id",as:"table"}},
        {$sort:{last:-1}},{$project:{_id:"$anchor",number:1,count:1,total:1,status:1,rounds:1,tableNumber:{$first:"$table.number"}}}
      ]));
    } catch(e) {next(e);}
  },
);
app.get(
  "/api/bills",
  auth,
  allow("OWNER", "MANAGER", "WAITER"),
  async (req, res, next) => {
    try {
      const filter = scope(req.user);
      const query = z.object({
        page:z.coerce.number().int().min(1).max(1000000).optional(), date:z.string().date().optional(),
        order:z.string().trim().max(80).optional(), table:z.string().trim().max(80).optional(),
        branch:z.string().regex(/^[a-f\d]{24}$/i).optional(), outstanding:z.enum(["1"]).optional(),
      }).parse(req.query);
      if (query.branch) {
        if (filter.branchId && String(filter.branchId) !== query.branch) return res.status(403).json({message:"Branch unavailable"});
        filter.branchId = query.branch;
      }
      if (query.date) {
        const start = new Date(query.date+"T00:00:00+05:30");
        filter.createdAt = {$gte:start,$lt:new Date(+start+86400000)};
      }
      if (query.outstanding) filter.paymentStatus = {$ne:"Paid"};
      if (query.order || query.table) {
        const match = {...scope(req.user)};
        if (query.order) match.number = query.order.toUpperCase();
        if (query.table) match.tableId = {$in:await Table.distinct("_id",{...scope(req.user),number:query.table})};
        const ids = await Order.distinct("_id",match);
        filter.$or = [{orderId:{$in:ids}},{orderIds:{$in:ids}}];
      }
      const size = query.page ? 20 : 200;
      const bills = await Bill.find(filter)
        .populate({ path: "restaurantId", model: Restaurant, select: "name address" })
        .populate({ path:"orderIds", model:Order, select:"number items subtotal", options:{sort:{createdAt:1,_id:1}} })
        .populate({
          path: "branchId",
          model: Branch,
          match: { restaurantId: req.user.restaurantId },
          select: "address",
        })
        .populate({
          path: "orderId",
          model: Order,
          select: "number items subtotal",
        })
        .sort({createdAt:-1,_id:-1})
        .skip(((query.page || 1)-1)*size)
        .limit(size + (query.page ? 1 : 0))
        .lean();
      const rows = bills.slice(0,size).map((b) => ({
          ...b,
          restaurantId: b.restaurantId?._id,
          branchId: b.branchId?._id,
          restaurantName: b.restaurantName ?? b.restaurantId?.name,
          receiptAddress: b.receiptAddress?.trim() || b.branchId?.address?.trim() || b.restaurantId?.address,
          orderNumbers: b.orderIds?.map(o=>o.number),
          orderIds: b.orderIds?.map(o=>o._id),
          order: b.orderIds?.length ? {...b.orderId,subtotal:b.subtotal,items:b.orderIds.flatMap(o=>o.items)} : b.orderId,
          orderId: b.orderId?._id,
        }));
      res.json(query.page ? {rows, hasNext:bills.length > size} : rows);
    } catch (e) {
      next(e);
    }
  },
);
app.post(
  "/api/bills/:orderId",
  auth,
  allow("OWNER", "MANAGER", "WAITER"),
  async (req, res, next) => {
    try {
      const bill = await closeSitting(req.params.orderId, scope(req.user));
      const io = req.app.get("io");
      io?.to("restaurant:" + bill.restaurantId).emit("bill:updated", {});
      for (const id of bill.orderIds?.length ? bill.orderIds : [bill.orderId])
        io?.to("order:" + id).emit("bill:updated", {});
      res.status(201).json(bill);
    } catch (e) {
      next(e);
    }
  },
);
app.delete(
  "/api/menu/:id",
  auth,
  allow("OWNER", "MANAGER"),
  async (req, res, next) => {
    try {
      const item = await MenuItem.findOneAndDelete({
        _id: req.params.id,
        restaurantId: req.user.restaurantId,
      });
      if (!item)
        return res.status(404).json({ message: "Menu item not found" });
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  },
);
app.patch(
  "/api/tables/:id",
  auth,
  allow("OWNER", "MANAGER"),
  async (req, res, next) => {
    try {
      const table = await Table.findOneAndUpdate(
        { _id: req.params.id, restaurantId: req.user.restaurantId },
        { active: z.boolean().parse(req.body.active) },
        { new: true },
      );
      if (!table) return res.status(404).json({ message: "Table not found" });
      res.json(table);
    } catch (e) {
      next(e);
    }
  },
);
app.get(
  "/api/tables/:id/qr",
  auth,
  allow("OWNER", "MANAGER"),
  async (req, res, next) => {
    try {
      const table = await Table.findOne({
        _id: req.params.id,
        restaurantId: req.user.restaurantId,
      });
      if (!table) return res.status(404).json({ message: "Table not found" });
      const base = (process.env.CLIENT_ORIGIN || "http://localhost:5173").split(
        ",",
      )[0];
      const url = `${base}/menu/${table.qrToken}`;
      const image = await QRCode.toDataURL(url, {
          width: 420,
          margin: 2,
          color: { dark: "#171717", light: "#F8F5ED" },
      });
      if (!table.qrGeneratedAt) await Table.updateOne({ _id: table._id }, { $set: { qrGeneratedAt: new Date() } });
      res.json({ table: table.number, url, image });
    } catch (e) {
      next(e);
    }
  },
);
app.get("/api/branches", auth, async (req, res, next) => {
  try {
    res.json(
      await Branch.find({ restaurantId: req.user.restaurantId }).sort("name"),
    );
  } catch (e) {
    next(e);
  }
});
app.post(
  "/api/branches",
  auth,
  allow("OWNER", "MANAGER"),
  async (req, res, next) => {
    try {
      const data = z
        .object({
          name: z.string().min(2),
          address: z.string().optional(),
          phone: z.string().optional(),
        })
        .parse(req.body);
      res
        .status(201)
        .json(
          await Branch.create({ ...data, restaurantId: req.user.restaurantId }),
        );
    } catch (e) {
      next(e);
    }
  },
);
app.get(
  "/api/inventory",
  auth,
  allow("OWNER", "MANAGER"),
  async (req, res, next) => {
    try {
      res.json(
        await InventoryItem.find({ restaurantId: req.user.restaurantId }).sort(
          "name",
        ),
      );
    } catch (e) {
      next(e);
    }
  },
);
app.post(
  "/api/inventory",
  auth,
  allow("OWNER", "MANAGER"),
  async (req, res, next) => {
    try {
      const data = z
        .object({
          name: z.string().min(2),
          quantity: z.number().min(0),
          unit: z.string().min(1),
          reorderLevel: z.number().min(0).default(0),
        })
        .parse(req.body);
      if (
        req.body.branchId &&
        !(await Branch.exists({
          _id: z
            .string()
            .regex(/^[a-f0-9]{24}$/i)
            .parse(req.body.branchId),
          restaurantId: req.user.restaurantId,
        }))
      )
        return res.status(400).json({ message: "Invalid stock location" });
      res.status(201).json(
        await InventoryItem.create({
          ...data,
          branchId: req.body.branchId || null,
          restaurantId: req.user.restaurantId,
          history: [{ delta: data.quantity, note: "Opening stock" }],
        }),
      );
    } catch (e) {
      next(e);
    }
  },
);
app.patch(
  "/api/inventory/:id/adjust",
  auth,
  allow("OWNER", "MANAGER"),
  async (req, res, next) => {
    try {
      const data = z
        .object({
          delta: z.number(),
          note: z.string().max(120).default("Manual adjustment"),
        })
        .parse(req.body);
      const item = await InventoryItem.findOne({
        _id: req.params.id,
        restaurantId: req.user.restaurantId,
      });
      if (!item)
        return res.status(404).json({ message: "Inventory item not found" });
      if (item.quantity + data.delta < 0)
        return res.status(400).json({ message: "Stock cannot be negative" });
      item.quantity += data.delta;
      item.history.push(data);
      await item.save();
      res.json(item);
    } catch (e) {
      next(e);
    }
  },
);
app.get(
  "/api/analytics",
  auth,
  allow("OWNER", "MANAGER"),
  async (req, res, next) => {
    try {
      const match = {
        restaurantId: new mongoose.Types.ObjectId(req.user.restaurantId),
        status: { $in: ["Served", "Completed"] },
      };
      const [daily, category, rating] = await Promise.all([
        Order.aggregate([
          { $match: match },
          {
            $group: {
              _id: {
                $dateToString: { format: "%Y-%m-%d", date: "$createdAt" },
              },
              sales: { $sum: "$total" },
              orders: { $sum: 1 },
            },
          },
          { $sort: { _id: -1 } },
          { $limit: 14 },
        ]),
        Order.aggregate([
          { $match: match },
          { $unwind: "$items" },
          {
            $group: {
              _id: "$items.name",
              quantity: { $sum: "$items.quantity" },
              sales: {
                $sum: { $multiply: ["$items.quantity", "$items.price"] },
              },
            },
          },
          { $sort: { quantity: -1 } },
          { $limit: 8 },
        ]),
        Review.aggregate([
          {
            $match: {
              restaurantId: new mongoose.Types.ObjectId(req.user.restaurantId),
            },
          },
          {
            $group: {
              _id: null,
              average: { $avg: "$rating" },
              count: { $sum: 1 },
            },
          },
        ]),
      ]);
      res.json({
        daily: daily.reverse(),
        popular: category,
        rating: rating[0] || { average: 0, count: 0 },
      });
    } catch (e) {
      next(e);
    }
  },
);
app.get("/api/public/quiz", async (req, res) =>
  res.json([
    {
      id: "spice",
      question: "How adventurous are you with chilli?",
      answers: ["Mild & mellow", "Medium heat", "Bring the fire!"],
    },
    {
      id: "flavour",
      question: "Which profile sounds best?",
      answers: ["Creamy", "Tangy", "Smoky"],
    },
  ]),
);
app.get(
  "/api/employees",
  auth,
  allow("OWNER", "MANAGER"),
  async (req, res, next) => {
    try {
      res.json(
        await User.find({ restaurantId: req.user.restaurantId })
          .select("name email role branchId station active createdAt")
          .sort("role name"),
      );
    } catch (e) {
      next(e);
    }
  },
);
app.post(
  "/api/employees",
  auth,
  allow("OWNER", "MANAGER"),
  async (req, res, next) => {
    try {
      const data = z
        .object({
          name: z.string().min(2),
          email: z.string().email(),
          password: z.string().min(8),
          branchId: z
            .string()
            .regex(/^[a-f0-9]{24}$/i)
            .optional(),
          station: z.string().max(80).optional(),
          role: z.enum(["MANAGER", "KITCHEN", "WAITER"]),
        })
        .parse(req.body);
      if (req.user.role === "MANAGER" && data.role === "MANAGER")
        return res.status(403).json({ message: "Owner access required" });
      if (
        data.branchId &&
        (data.role === "MANAGER" ||
          !(await Branch.exists({
            _id: data.branchId,
            restaurantId: req.user.restaurantId,
          })))
      )
        return res.status(400).json({ message: "Select a valid staff branch" });
      const employee = await User.create({
        name: data.name,
        email: data.email,
        passwordHash: await bcrypt.hash(data.password, 12),
        mustChangePassword: true,
        role: data.role,
        branchId: data.branchId,
        station: data.role === "KITCHEN" ? data.station : undefined,
        restaurantId: req.user.restaurantId,
      });
      res.status(201).json({
        id: employee._id,
        name: employee.name,
        email: employee.email,
        role: employee.role,
      });
    } catch (e) {
      next(e);
    }
  },
);
app.get(
  "/api/admin/overview",
  auth,
  allow("SUPER_ADMIN"),
  async (req, res, next) => {
    try {
      const [restaurants, users, orders, recent] = await Promise.all([
        Restaurant.countDocuments(),
        User.countDocuments(),
        Order.countDocuments(),
        Restaurant.find()
          .select("name address slug active moderationStatus createdAt")
          .sort("-createdAt"),
      ]);
      res.json({ restaurants, users, orders, recent });
    } catch (e) {
      next(e);
    }
  },
);
app.use((err, req, res, next) => {
  const status =
    err.code === 11000
      ? 409
      : ["CastError", "ZodError", "ValidationError"].includes(err.name)
        ? 400
        : err.status || 500;
  res.status(status).json({
    message:
      err.code === 11000
        ? "This record already exists"
        : err.name === "ZodError"
          ? err.issues[0].path.join(".") + " " + err.issues[0].message
          : status < 500
            ? err.message
            : "Request failed",
  });
});
