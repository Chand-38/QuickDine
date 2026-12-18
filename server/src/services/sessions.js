import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import mongoose from "mongoose";
import { User, Restaurant } from "../models/index.js";
const Session = mongoose.model(
  "LoginSession",
  new mongoose.Schema({
    hash: { type: String, unique: true },
    userId: mongoose.Schema.Types.ObjectId,
    version: Number,
    expires: { type: Date, expires: 0 },
  }),
);
const life = 7 * 86400000,
  cookie = "qd_session",
  digest = (s) => crypto.createHash("sha256").update(s).digest("hex");
const cookieOptions = () => ({
  httpOnly: true,
  sameSite: "strict",
  secure: process.env.NODE_ENV === "production",
  path: "/api/auth",
});
function rawCookie(req) {
  return (
    (req.headers.cookie || "")
      .split(";")
      .map((x) => x.trim())
      .find((x) => x.startsWith(cookie + "="))
      ?.slice(cookie.length + 1) || ""
  );
}
export async function startSession(user, res) {
  const raw = crypto.randomBytes(40).toString("hex");
  await Session.create({
    hash: digest(raw),
    userId: user._id,
    version: user.sessionVersion || 0,
    expires: new Date(Date.now() + life),
  });
  res.cookie(cookie, raw, { ...cookieOptions(), maxAge: life });
  return accessToken(user);
}
function accessToken(user) {
  return jwt.sign(
    {
      id: user.id,
      restaurantId: user.restaurantId,
      role: user.role,
      name: user.name,
      version: user.sessionVersion || 0,
      branchId: user.branchId,
      station: user.station,
    },
    process.env.JWT_SECRET,
    { expiresIn: "30m" },
  );
}
export function sessionRoutes(app) {
  app.post("/api/auth/refresh", async (req, res, next) => {
    try {
      const old = rawCookie(req);
      if (!old) return res.sendStatus(401);
      const session = await Session.findOne({
        hash: digest(old),
        expires: { $gt: new Date() },
      });
      const user = session && (await User.findById(session.userId));
      if (
        !user ||
        user.active === false ||
        session.version !== (user.sessionVersion || 0) ||
        (user.role !== "SUPER_ADMIN" &&
          !(await Restaurant.exists({ _id: user.restaurantId, active: true })))
      )
        return res.sendStatus(401);
      const replacement = crypto.randomBytes(40).toString("hex");
      if (
        !(
          await Session.updateOne(
            { _id: session._id, hash: digest(old) },
            { $set: { hash: digest(replacement) } },
          )
        ).modifiedCount
      )
        return res.sendStatus(409);
      res.cookie(cookie, replacement, {
        ...cookieOptions(),
        expires: session.expires,
      });
      res.json({
        token: accessToken(user),
        user: { name: user.name, role: user.role, station: user.station, mustChangePassword: user.mustChangePassword },
      });
    } catch (e) {
      next(e);
    }
  });
  app.post("/api/auth/logout", async (req, res, next) => {
    try {
      await Session.deleteOne({ hash: digest(rawCookie(req)) });
      res.clearCookie(cookie, cookieOptions());
      res.sendStatus(204);
    } catch (e) {
      next(e);
    }
  });
}
