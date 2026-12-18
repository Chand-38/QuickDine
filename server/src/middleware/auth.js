import jwt from "jsonwebtoken";
import { Restaurant, User } from "../models/index.js";
export async function auth(req, res, next) {
  const value = req.headers.authorization?.replace("Bearer ", "");
  try {
    req.user = jwt.verify(value, process.env.JWT_SECRET);
    const user = await User.findById(req.user.id);
    if (
      !user ||
      user.active === false ||
      (user.sessionVersion || 0) !== (req.user.version || 0)
    )
      return res.status(401).json({ message: "Sign in again" });
    req.user.restaurantId = user.restaurantId;
    req.user.name = user.name;
    req.user.branchId = user.branchId;
    req.user.station = user.station;
    req.user.role = user.role;
    if (
      req.user.role !== "SUPER_ADMIN" &&
      !(await Restaurant.exists({ _id: req.user.restaurantId, active: true }))
    )
      return res
        .status(403)
        .json({ message: "This restaurant workspace is inactive" });
    if (user.mustChangePassword && !(req.method === "POST" && req.originalUrl.split("?")[0] === "/api/auth/first-password"))
      return res.status(403).json({ message: "Set your own password to open your workspace." });
    next();
  } catch {
    res.status(401).json({ message: "Authentication required" });
  }
}
export const allow =
  (...roles) =>
  (req, res, next) =>
    roles.includes(req.user.role)
      ? next()
      : res.status(403).json({ message: "Insufficient permissions" });
