import { io } from "socket.io-client";
export function staffSocket(api, origin) {
  const socket = io(origin, {
    auth: (callback) => callback({ token: localStorage.getItem("qd_token") }),
  });
  const reconnect = async () => {
    try {
      await api.get("/orders", { params: { limit: 1 } });
      if (!socket.connected) socket.connect();
    } catch {
      /* The API handles expired sessions. */
    }
  };
  socket.on("disconnect", (reason) => {
    if (reason === "io server disconnect") reconnect();
  });
  socket.on("connect_error", (error) => {
    if (error.message === "Unauthorized") reconnect();
  });
  return socket;
}
