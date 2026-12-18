import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { createServer as vite } from "../client/node_modules/vite/dist/node/index.js";

const host = "127.0.0.1";
const origin = "http://127.0.0.1:5174";
const db = await MongoMemoryReplSet.create({ binary: {version:"8.0.19"}, replSet:{count:1} });
let web, apiProcess;
async function close() {
  await web?.close();
  apiProcess?.kill();
  await mongoose.disconnect();
  await db.stop();
}
try {
  process.env.MONGODB_URI = db.getUri("quickdine_demo");
  process.env.CLIENT_ORIGIN = origin;
  process.env.JWT_SECRET = randomBytes(48).toString("hex");
  await import("./src/seed.js");
  apiProcess = spawn(process.execPath,["--watch",fileURLToPath(new URL("./demo-api.mjs",import.meta.url))],
    {stdio:["ignore","pipe","inherit"],windowsHide:true});
  await new Promise((resolve,reject)=>{
    apiProcess.once("error",reject);
    apiProcess.once("exit",code=>reject(new Error("Demo API exited: "+code)));
    apiProcess.stdout.on("data",chunk=>{
      process.stdout.write(chunk);
      if(chunk.toString().includes("QuickDine demo API ready")) resolve();
    });
  });
  web = await vite({root:fileURLToPath(new URL("../client/",import.meta.url)),envFile:false,
    define:{"import.meta.env.VITE_API_URL":JSON.stringify("http://"+host+":5001/api")},
    server:{host,port:5174,strictPort:true}});
  await web.listen();
  console.log("Local demo ready at "+origin+"/login (temporary demo database)");
  for (const signal of ["SIGINT","SIGTERM"]) process.once(signal,async()=>{await close();process.exit(0);});
} catch(error) {
  await close();
  throw error;
}
