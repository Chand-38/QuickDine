import "dotenv/config";
import mongoose from "mongoose";
import { app } from "./app.js";
import { createRuntime } from "./realtime.js";
try {
  await mongoose.connect(process.env.MONGODB_URI);
  createRuntime(app).listen(process.env.PORT || 5000, () =>
    console.log("QuickDine API running"),
  );
} catch (error) {
  console.error("QuickDine startup failed:", error.name);
  process.exitCode = 1;
}
