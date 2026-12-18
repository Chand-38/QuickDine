import { createServer } from "node:http";
import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import { User, Restaurant, Order } from "./models/index.js";
export function createRuntime(app) {
  const http = createServer(app);
  const io = new Server(http, {
    cors: {
      origin: (process.env.CLIENT_ORIGIN || "http://localhost:5173").split(","),
    },
  });
  app.set("io", io);
  io.use(async (socket, next) => {
    try {
      const { token, orderId, trackingToken } = socket.handshake.auth;
      if (typeof token === "string" && token) {
        const claims = jwt.verify(token, process.env.JWT_SECRET);
        const user = await User.findById(claims.id);
        if (
          !user ||
          user.active === false ||
          user.mustChangePassword ||
          !user.restaurantId ||
          (claims.version || 0) !== (user.sessionVersion || 0) ||
          !(await Restaurant.exists({ _id: user.restaurantId, active: true }))
        )
          throw Error();
        socket.data.room = "restaurant:" + user.restaurantId;
        socket.data.alertRoom = ["staff-alert",user.restaurantId,user.branchId || "*",user.station || "*"].join(":");
        socket.data.expires = claims.exp * 1000;
      } else {
        if (
          typeof trackingToken !== "string" ||
          trackingToken.length < 24 ||
          typeof orderId !== "string"
        )
          throw Error();
        const order = await Order.findOne({
          _id: orderId,
          trackingToken,
        }).select("restaurantId");
        if (
          !order ||
          !(await Restaurant.exists({ _id: order.restaurantId, active: true }))
        )
          throw Error();
        socket.data.room = "order:" + order.id;
      }
      next();
    } catch {
      next(new Error("Unauthorized"));
    }
  });
  io.on("connection", (socket) => {
    socket.join(socket.data.room);
    if (socket.data.alertRoom) socket.join(socket.data.alertRoom);
    if (socket.data.expires) {
      const timer = setTimeout(
        () => socket.disconnect(true),
        Math.max(0, socket.data.expires - Date.now()),
      );
      socket.once("disconnect", () => clearTimeout(timer));
    }
  });
  return http;
}
