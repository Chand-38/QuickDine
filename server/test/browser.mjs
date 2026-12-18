import {verifyPlatform} from "./platform-browser.mjs";
import { chromium, expect } from "@playwright/test";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import { randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer as vite } from "../../client/node_modules/vite/dist/node/index.js";
import { createRuntime } from "../src/realtime.js";
process.env.CLIENT_ORIGIN = "http://127.0.0.1:5198";
process.env.JWT_SECRET = randomBytes(32).toString("hex");
const { app } = await import("../src/app.js");
// The local browser runner represents independent customer devices behind a loopback test proxy.
app.set("trust proxy","loopback");
const mongo = await MongoMemoryReplSet.create({
  binary: { version: "8.0.19" },
  replSet: { count: 1 },
});
let browser, web, http;
try {
  await mongoose.connect(mongo.getUri(), { dbName: "browser_test" });
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  http = createRuntime(app);
  await new Promise((r) => http.listen(0, "127.0.0.1", r));
  const api = "http://127.0.0.1:" + http.address().port + "/api",
    base = process.env.CLIENT_ORIGIN;
  web = await vite({
    root: fileURLToPath(new URL("../../client/", import.meta.url)),
    envFile: false,
    define: { "import.meta.env.VITE_API_URL": JSON.stringify(api) },
    server: { host: "127.0.0.1", port: 5198, strictPort: true },
  });
  await web.listen();
  browser = await chromium.launch({
    channel: process.env.TEST_BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  if (process.argv.includes("--platform")) {
    await verifyPlatform(browser,base,api);
  } else {
  const owner = await browser.newPage(),
    guest = await browser.newPage({ viewport: { width: 390, height: 844 },extraHTTPHeaders:{"X-Forwarded-For":"192.0.2.11"} });
  const errors = [];
  for (const pg of [owner, guest])
    pg.on("pageerror", (err) => errors.push(err.message));
  const password = randomBytes(12).toString("hex"),
    email = "owner@example.test";
  await owner.goto(base+"/login");
  await owner.getByRole("button",{name:"Register your restaurant"}).click();
  await owner.getByLabel("Your name",{exact:true}).fill("Demo Owner");
  await owner.getByLabel("Restaurant name",{exact:true}).fill("Demo Kitchen");
  await owner.getByLabel("Full restaurant address").fill("24 Registry Road, Bengaluru");
  await owner.getByLabel("Restaurant phone").fill("9876543210");
  await owner.getByLabel("Opening hours").fill("Daily 9 am to 9 pm");
  const image = {name:"brand.png",mimeType:"image/png",buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1gAAAABJRU5ErkJggg==","base64")};
  await owner.getByLabel("Restaurant logo",{exact:true}).setInputFiles(image);
  await expect(owner.getByLabel("Restaurant banner",{exact:true})).toHaveCount(0);
  await owner.getByPlaceholder("Email address").fill(email);
  await owner.locator("#qd-password").fill(password);
  await owner.getByRole("button",{name:"Create workspace"}).click();
  await expect(owner.locator(".workspace-brand img[alt='Demo Kitchen branding']")).toBeVisible();
  const token=await owner.evaluate(()=>localStorage.getItem("qd_token"));
  const headers={Authorization:"Bearer "+token};
  const profile=await (await owner.request.get(api+"/profile",{headers})).json();
  expect(profile).toMatchObject({address:"24 Registry Road, Bengaluru",phone:"9876543210",hours:"Daily 9 am to 9 pm"});
  expect(profile.logoUrl).toContain("data:image/png;base64,");
  expect(profile.coverUrl).toBeUndefined();
  async function create(path, data) {
    const response = await owner.request.post(api+path, {headers,data});
    expect(response.ok()).toBeTruthy();
    return response.json();
  }
  const west = await create("/branches",{name:"West",address:"12 Market Road"});
  const east = await create("/branches",{name:"East",address:"45 Station Road"});
  const otherTable = await create("/tables",{number:"E1",branchId:east._id});
  await create("/coupons",{code:"WEST10",percentage:10,minimumSubtotal:200,schedule:{branchId:west._id,startsOn:null,endsOn:null}});
  await create("/employees",{email:"chef@example.test",name:"West Chef",role:"KITCHEN",branchId:west._id,password});
  const t = await owner.request.post(api + "/tables", {
    headers,
    data: { number: "07",branchId:west._id },
  });
  const { qrToken } = await t.json();
  const dishResponse = await owner.request.post(api + "/menu", {
    headers,
    data: {
      name: "Paneer tikka",
      category: "Starters",
      price: 120,
      station: "Tandoor",
      prepMinutes: 12,
      vegetarian: true,
    },
  });
  await owner.goto(base);
  await owner.getByPlaceholder("Email address").fill(email);
  await owner.getByPlaceholder("Password (8+ characters)").fill(password);
  await owner.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(owner.getByText("Restaurant overview")).toBeVisible();
  await owner.getByText("Set up your restaurant",{exact:true}).click();
  await owner.getByRole("link", { name: "Add staff", exact: true }).click();
  await owner.getByPlaceholder("Employee name").fill("Floor Test");
  const staffForm = owner.locator("form").filter({ has: owner.getByPlaceholder("Employee name") });
  await staffForm.locator('input[type="email"]').fill("floor@example.test");
  await staffForm.getByPlaceholder("Temporary password").fill(password);
  await staffForm.getByRole("button", {name:"Add employee"}).click();
  const copy = owner.locator(".line").filter({hasText:"floor@example.test"}).getByRole("button", {name:"Copy login instructions"});
  await expect(copy).toBeVisible();
  await owner.context().grantPermissions(["clipboard-read", "clipboard-write"], {origin:base});
  await copy.click();
  expect(await owner.evaluate(() => navigator.clipboard.readText())).toContain("floor@example.test");
  const worker = await browser.newPage();
  await worker.goto(base + "/login");
  await worker.getByPlaceholder("Email address").fill("floor@example.test");
  await worker.getByPlaceholder("Password (8+ characters)").fill(password);
  await worker.getByRole("button", {name:"Sign in",exact:true}).click();
  await expect(worker.getByText("Set your own password")).toBeVisible();
  await worker.goto(base + "/waiter");
  await worker.getByLabel("New password", {exact:true}).fill(password+"new");
  await worker.getByLabel("Confirm password").fill(password+"new");
  await worker.getByRole("button", {name:"Save password"}).click();
  await expect(worker.getByRole("heading", {name:"Dining room"})).toBeVisible();
  const chef = await browser.newPage();
  await chef.goto(base+"/login");
  await chef.getByPlaceholder("Email address").fill("chef@example.test");
  await chef.getByPlaceholder("Password (8+ characters)").fill(password);
  await chef.getByRole("button",{name:"Sign in",exact:true}).click();
  await chef.getByLabel("New password",{exact:true}).fill(password+"new");
  await chef.getByLabel("Confirm password").fill(password+"new");
  await chef.getByRole("button",{name:"Save password"}).click();
  await expect(chef.getByRole("heading",{name:"Kitchen display"})).toBeVisible();
  await expect(chef.getByAltText("Demo Kitchen branding")).toBeVisible();
  await guest.goto(base + "/menu/" + qrToken);
  await guest.locator(".food-bottom button").click();
  await guest.getByRole("button", { name: /Add ·/ }).click();
  await guest.getByRole("button", { name: "Review cart" }).click();
  await guest.getByRole("button",{name:"Use offer"}).click();
  await expect(guest.getByRole("button",{name:"Place order"})).toBeDisabled();
  await expect(guest.getByRole("status")).toContainText("80");
  await guest.getByRole("button",{name:"+",exact:true}).click();
  const dish = await dishResponse.json();
  const [other] = await Promise.all([
    guest.request.post(api+"/public/orders/"+otherTable.qrToken,{data:{items:[{menuItemId:dish._id,quantity:1}],idempotencyKey:"east-order-simultaneous"}}),
    guest.getByRole("button", { name: "Place order" }).click(),
  ]);
  expect(other.status()).toBe(201);
  expect((await (await guest.request.get(api+"/public/menu/"+otherTable.qrToken)).json()).offers).toHaveLength(0);
  await expect(guest.getByText("Order received", { exact: true })).toBeVisible();
  await guest.reload();
  await expect(guest.getByText("Order received", { exact: true })).toBeVisible();
  await owner.getByRole("link", { name: "Kitchen", exact: true }).click();
  const screenshots = fileURLToPath(
    new URL("../../docs/screenshots/", import.meta.url),
  );
  await mkdir(screenshots, { recursive: true });
  await expect(
    owner.getByText("Paneer tikka", { exact: false }).first(),
  ).toBeVisible();
  await owner.screenshot({ path: screenshots + "/kitchen.png" });
  for (const action of ["Accept item", "Start cooking", "Mark item ready"])
    await chef.getByRole("button", { name: action, exact: true }).click();
  await expect(chef.getByText((await other.json()).number)).toHaveCount(0);
  await expect(guest.getByText("Your food is ready", { exact: true })).toBeVisible();
  await owner.getByRole("link", { name: "Waiter desk" }).click();
  await worker.getByRole("button", { name: "Mark served" }).click();
  await expect(guest.getByText("Your meal has been served", { exact: true })).toBeVisible();
  await guest.screenshot({ path: screenshots + "/mobile-tracking.png" });
  expect(
    await guest.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await guest.getByRole("button", { name: "Submit review" }).click();
  await expect(guest.getByText("Thank you for your feedback")).toBeVisible();
  await owner.getByRole("link", { name: "Billing" }).click();
  await owner.locator(".receipt-row").filter({hasText:"Served"}).click();
  await owner.getByRole("button",{name:"Close table & generate bill"}).click();
  await expect(
    owner.getByRole("button", { name: "Print receipt" }),
  ).toBeVisible();
  await owner.getByText("Search and filters",{exact:true}).click();
  await owner.getByLabel("Table number",{exact:true}).fill("E1");
  await owner.getByRole("button",{name:"Search bills"}).click();
  await expect(owner.getByText("No receipts match this search.")).toBeVisible();
  await owner.getByRole("button",{name:"Clear filters"}).click();
  await expect(owner.locator(".receipt-heading img")).toBeVisible();
  await owner.emulateMedia({media:"print"});
  await owner.evaluate(()=>{window.print=()=>{
    const receipt=document.querySelector(".printing");
    window.printCheck={name:receipt.querySelector("h2").textContent,address:receipt.querySelector("address").textContent,
      button:getComputedStyle(receipt.querySelector("button")).display, width:receipt.getBoundingClientRect().width,
      visibility:getComputedStyle(receipt).visibility};
  };});
  await owner.getByRole("button",{name:"Print receipt",includeHidden:true}).evaluate(el=>el.click());
  const printed = await owner.evaluate(()=>window.printCheck);
  expect(printed).toMatchObject({name:"Demo Kitchen",address:"12 Market Road",button:"none",visibility:"visible"});
  expect(printed.width).toBeGreaterThan(100);
  await owner.emulateMedia({media:"screen"});
  await owner.getByLabel("Payment status",{exact:true}).selectOption("Paid");
  await owner.getByLabel("Payment method",{exact:true}).selectOption("Cash");
  await owner.getByRole("button",{name:"Save demo bill"}).click();
  await owner.getByText("Correct payment method",{exact:true}).click();
  await owner.getByLabel("Correct method",{exact:true}).selectOption("UPI");
  await owner.getByLabel("Reason for correction").fill("Cashier confirmed UPI receipt");
  await owner.getByRole("button",{name:"Record correction"}).click();
  await expect(owner.getByText("Originally recorded as Cash")).toBeVisible();
  await owner.getByText("Payment history",{exact:true}).click();
  await expect(owner.getByText(/Cashier confirmed UPI receipt/)).toBeVisible();
  await worker.getByRole("link",{name:"Billing",exact:true}).click();
  await worker.getByRole("button",{name:"Receipt history",exact:true}).click();
  await worker.locator(".receipt-row").first().click();
  await expect(worker.getByText("Originally recorded as Cash")).toBeVisible();
  await expect(worker.getByText("Correct payment method",{exact:true})).toHaveCount(0);
  await owner.getByRole("link", { name: "Reports" }).click();
  await expect(owner.getByText("Sales by day")).toBeVisible();
  await owner.screenshot({ path: screenshots + "/reports.png" });
  for (const nav of ["Menu & tables", "Operations", "Overview"])
    await owner.getByRole("link", { name: nav, exact: true }).click();
  const sampleTicket = (number, minutes) => ({
    _id: number, number, status: "Pending", createdAt: new Date(Date.now()-minutes*60000).toISOString(),
    items: [{_id:number, name:"Tea", quantity:1, station:"Drinks", prepMinutes:5, stage:"Pending", extras:[]}],
  });
  await owner.route("**/orders?queue=kitchen", route => route.fulfill({json:[
    sampleTicket("ON-TIME", 1), sampleTicket("LATE", 10), sampleTicket("MOST-LATE", 20),
  ]}));
  await owner.getByRole("link", {name:"Kitchen", exact:true}).click();
  await expect(owner.locator(".ticket-ref")).toHaveText(["MOST-LATE","LATE","ON-TIME"]);
  const sitting = await create("/tables",{number:"Family-7",branchId:west._id});
  const secondPhone = await browser.newPage({viewport:{width:390,height:844},extraHTTPHeaders:{"X-Forwarded-For":"192.0.2.12"}});
  async function orderRound(phone, checkRefresh=false) {
    await phone.goto(base+"/menu/"+sitting.qrToken);
    const back = phone.getByRole("button",{name:"Back to menu"});
    if (await back.isVisible()) await back.click();
    await phone.locator(".food-bottom button").first().click();
    await phone.getByRole("button",{name:/Add ·/}).click();
    if (checkRefresh) await phone.reload();
    await phone.getByRole("button",{name:"Review cart"}).click();
    await phone.getByRole("button",{name:"Place order"}).click();
    await expect(phone.getByText("Order received",{exact:true})).toBeVisible();
  }
  await Promise.all([orderRound(guest,true),orderRound(secondPhone)]);
  await guest.getByRole("button",{name:"Back to menu"}).click();
  await orderRound(guest);
  await owner.getByRole("link",{name:"Billing",exact:true}).click();
  await owner.getByRole("button",{name:"Open tables",exact:true}).click();
  const family = owner.locator(".bill-summary").filter({hasText:"Table Family-7"});
  await expect(family).toContainText("3 orders");
  await family.locator(".receipt-row").click();
  await family.getByRole("button",{name:"Close table & generate bill"}).click();
  await expect(owner.locator(".receipt").filter({hasText:"Family-7"}).locator(".line")).toHaveCount(3);
  await expect(secondPhone.getByText(/Bill .*Unpaid/)).toBeVisible();
  await secondPhone.close();
  // Verify real keystrokes: deleting the final digit must leave the price empty.
  await owner.getByRole("link",{name:"Menu & tables",exact:true}).click();
  const dishForm=owner.locator("form").filter({has:owner.getByRole("button",{name:"Save dish"})});
  await dishForm.locator("label").filter({hasText:/^name$/}).locator("input").fill("Price edit check");
  const price=dishForm.getByLabel("price",{exact:true});
  await price.fill("0");
  await price.press("Backspace");
  await expect(price).toHaveValue("");
  await price.pressSequentially("125.50");
  const savedPrice=owner.waitForResponse(r=>r.url()===api+"/menu" && r.request().method()==="POST");
  await dishForm.getByRole("button",{name:"Save dish"}).click();
  const savedDish=await savedPrice;
  expect(savedDish.status()).toBe(201);
  expect((await savedDish.json()).price).toBe(125.5);
  expect(errors).toEqual([]);
  console.log(
    "Desktop owner, mobile guest, socket reconnect, station handoff, review, bill and reporting passed.",
  );
  }
} finally {
  await browser?.close();
  await web?.close();
  app.get("io")?.close();
  http?.close();
  await mongoose.disconnect();
  await mongo.stop();
}
