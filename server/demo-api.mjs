import mongoose from "mongoose";
import {randomBytes} from "node:crypto";
import { createRuntime } from "./src/realtime.js";

// Reattach a newer API to a running local demo without reseeding its temporary database.
const existingPort = process.argv[2];
if (existingPort) {
  if (!/^\d+$/.test(existingPort) || Number(existingPort) > 65535) throw new Error("Invalid local demo database port");
  process.env.MONGODB_URI = "mongodb://127.0.0.1:"+existingPort+"/quickdine_demo?replicaSet=testset";
  process.env.CLIENT_ORIGIN = "http://127.0.0.1:5174";
  process.env.JWT_SECRET = randomBytes(48).toString("hex");
}
await mongoose.connect(process.env.MONGODB_URI, {dbName:"quickdine_demo",serverSelectionTimeoutMS:5000});
const {app} = await import("./src/app.js");
const http = createRuntime(app);
http.listen(5001,"127.0.0.1",()=>console.log("QuickDine demo API ready"));
