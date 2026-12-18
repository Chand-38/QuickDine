import { beforeAll, afterAll, it, expect } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import crypto from "node:crypto";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { app } from "../src/app.js";
import { Order, User, Bill } from "../src/models/index.js";
import { billAmounts } from "../src/services/dining.js";
let mongo;
beforeAll(async () => {
  process.env.JWT_SECRET = crypto.randomBytes(48).toString("hex");
  mongo = await MongoMemoryReplSet.create({
    binary: { version: "8.0.19" },
    replSet: { count: 1 },
  });
  await mongoose.connect(mongo.getUri(), { dbName: "quickdine_test" });
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
}, 180000);
afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});
it("handles separate tenants, customized orders, station handoff, inventory, splits and reviews", async () => {
  const call = request(app);
  const register = async (n) =>
    (
      await call
        .post("/api/auth/register")
        .send({
          name: "Test Owner",
          restaurantName: "House " + n,address:"24 Park Road",phone:"9876543210",hours:"Daily",logoUrl:"https://example.test/logo.png",
          email: n + "@example.test",
          password: "Testing123!",
        })
        .expect(201)
    ).body;
  const a = await register("first"),
    b = await register("second");
  const missing = {name:"Test Owner",restaurantName:"Incomplete",email:"incomplete@example.test",password:"Testing123!",phone:"9876543210",hours:"Daily"};
  await call.post("/api/auth/register").send({...missing,address:"24 Park Road"}).expect(201);
  await call.post("/api/auth/register").send(missing).expect(400);
  const staff = (method, path, token = a.token) =>
    call[method]("/api" + path).set("Authorization", "Bearer " + token);
  await call.get("/api/orders").expect(401);
  await call
    .post("/api/auth/login")
    .send({ email: "first@example.test", password: "wrong" })
    .expect(401);
  const branch = (
    await staff("post", "/branches").send({ name: "West" }).expect(201)
  ).body;
  const table = (
    await staff("post", "/tables")
      .send({ number: "T1", branchId: branch._id })
      .expect(201)
  ).body;
  await staff("get", "/tables/" + table._id + "/qr", b.token).expect(404);
  expect(
    (await staff("get", "/tables/" + table._id + "/qr")).body.image,
  ).toContain("data:image/png");
  const stock = (
    await staff("post", "/inventory")
      .send({ name: "Rice", quantity: 5, unit: "kg", branchId: branch._id })
      .expect(201)
  ).body;
  const dish = (
    await staff("post", "/menu")
      .send({
        name: "Pilaf",
        category: "Rice",
        price: 100,
        branchId: branch._id,
        recipe: [{ ingredientId: stock._id, quantity: 1 }],
        extras: [{ name: "Raita", price: 10 }],
        portionOptions: [
          { name: "Half", multiplier: 0.5 },
          { name: "Full", multiplier: 1 },
        ],
      })
      .expect(201)
  ).body;
  const qr = table.qrToken;
  await call.get("/api/public/menu/unknown").expect(404);
  expect((await call.get("/api/public/menu/" + qr)).body.items.length).toBe(1);
  const payload = {
    idempotencyKey: crypto.randomUUID(),
    items: [
      {
        menuItemId: dish._id,
        quantity: 1,
        portion: "Half",
        extraNames: ["Raita"],
      },
      { menuItemId: dish._id, quantity: 1 },
    ],
  };
  const send = () => call.post("/api/public/orders/" + qr).send(payload);
  const [first, retry] = await Promise.all([send(), send()]);
  expect([first.status, retry.status].sort()).toEqual([200, 201]);
  const order = first.body;
  expect(order.total).toBe(168);
  expect(retry.body._id).toBe(order._id);
  expect((await staff("get", "/inventory")).body[0].quantity).toBe(3.5);
  await staff("patch", "/menu/" + dish._id)
    .send({ available: false })
    .expect(200);
  await call
    .post("/api/public/orders/" + qr)
    .send({ ...payload, idempotencyKey: crypto.randomUUID() })
    .expect(400);
  const service = (
    await call
      .post("/api/public/service/" + qr)
      .send({ type: "Water" })
      .expect(201)
  ).body;
  await staff("patch", "/services/" + service._id)
    .send({ status: "Done" })
    .expect(200);
  for (const i of order.items)
    for (const stage of ["Accepted", "Preparing", "Ready"])
      await staff("patch", "/orders/" + order._id + "/items/" + i._id)
        .send({ stage })
        .expect(200);
  await staff("patch", "/orders/" + order._id + "/status")
    .send({ status: "Served" })
    .expect(200);
  expect(
    (
      await call
        .get("/api/public/orders/" + order._id)
        .set("x-tracking-token", order.trackingToken)
    ).body.status,
  ).toBe("Served");
  const bill = (await staff("post", "/bills/" + order._id).expect(201)).body;
  const split = await staff("patch", "/bills/" + bill._id)
    .send({
      splitType: "By items",
      splitCount: 2,
      assignments: [0, 1],
      discount: 0,
      paymentStatus: "Pending",
      paymentMethod: "Cash",
    })
    .expect(200);
  expect(split.body.shares).toEqual([63, 105]);
  expect((await staff("get", "/bills", b.token)).body).toEqual([]);
  const review = () =>
    call
      .post("/api/public/reviews/" + qr)
      .send({
        orderId: order._id,
        rating: 5,
        trackingToken: order.trackingToken,
      });
  await review().expect(201);
  await review().expect(409);
  expect((await staff("get", "/reports")).body.sales[0].sales).toBe(168);
  expect((await staff("get", "/owner/overview")).body.sales).toBe(168);
}, 60000);
it("allocates rounding remainders once", () =>
  expect(
    billAmounts({ subtotal: 10, tax: 0 }, 0, "Equal", 3, []).shares,
  ).toEqual([3.33, 3.34, 3.33]));

it("enforces branch and station assignments and restores cancelled stock once", async () => {
  const call = request(app),
    login = await call
      .post("/api/auth/login")
      .send({ email: "first@example.test", password: "Testing123!" })
      .expect(200);
  const owner = login.body.token,
    as = (method, path, token = owner) =>
      call[method]("/api" + path).set("Authorization", "Bearer " + token);
  const west = (await as("get", "/branches")).body[0],
    east = (await as("post", "/branches").send({ name: "East" })).body;
  const table = (
    await as("post", "/tables").send({ branchId: west._id, number: "Test 2" })
  ).body;
  const dish = (await as("get", "/menu")).body[0];
  await as("patch", "/menu/" + dish._id).send({ available: true });
  const payload = {
    idempotencyKey: crypto.randomUUID(),
    items: [{ menuItemId: dish._id, quantity: 1 }],
  };
  const order = (
    await call
      .post("/api/public/orders/" + table.qrToken)
      .send(payload)
      .expect(201)
  ).body;
  const employee = async (email, branch, station) => {
    await as("post", "/employees")
      .send({
        email,
        name: "Chef",
        password: "Testing123!",
        role: "KITCHEN",
        branchId: branch,
        station,
      })
      .expect(201);
    const login = await call
        .post("/api/auth/login")
        .send({ email, password: "Testing123!" }).expect(200);
    expect(login.body.user.mustChangePassword).toBe(true);
    await as("get", "/orders", login.body.token).expect(403);
    await as("post", "/auth/first-password", login.body.token).send({password:"Testing123!"}).expect(400);
    const changed = await as("post", "/auth/first-password", login.body.token).send({password:"DifferentTesting123!"}).expect(200);
    await as("get", "/orders", login.body.token).expect(401);
    await call.post("/api/auth/login").send({email,password:"Testing123!"}).expect(401);
    return changed.body.token;
  };
  const eastChef = await employee(
      "east@example.test",
      east._id,
      "General Kitchen",
    ),
    westChef = await employee("west@example.test", west._id, "Drinks");
  for (const token of [eastChef, westChef]) {
    expect((await as("get", "/orders", token)).body).toHaveLength(0);
    await as("get", "/inventory", token).expect(403);
    expect(
      (
        await as(
          "patch",
          "/orders/" + order._id + "/items/" + order.items[0]._id,
          token,
        ).send({ stage: "Accepted" })
      ).status,
    ).toBeOneOf([403, 404]);
  }
  await as("patch", "/orders/" + order._id + "/status")
    .send({ status: "Cancelled" }).expect(400);
  await as("patch", "/orders/" + order._id + "/status")
    .send({ status: "Cancelled", reason: "Guest left" })
    .expect(200);
  await as("patch", "/orders/" + order._id + "/status")
    .send({ status: "Cancelled", reason: "Guest left" })
    .expect(409);
  expect((await as("get", "/inventory")).body[0].quantity).toBe(3.5);
  const big = await call
    .post("/api/public/orders/" + table.qrToken)
    .send({
      ...payload,
      idempotencyKey: crypto.randomUUID(),
      items: [{ menuItemId: dish._id, quantity: 20 }],
    });
  expect(big.status).toBe(409);
  expect((await as("get", "/inventory")).body[0].quantity).toBe(3.5);
  const mixed = (await call.post("/api/public/orders/" + table.qrToken).send({
    ...payload, idempotencyKey: crypto.randomUUID(),
    items: [{menuItemId:dish._id, quantity:3},{menuItemId:dish._id, quantity:1, portion:"Half"}],
  }).expect(201)).body;
  const shortageList = await as("get","/kitchen/shortages").expect(200);
  expect(shortageList.body).toEqual(expect.arrayContaining([expect.objectContaining({dish:dish.name,portion:"Full",missing:["Rice"]})]));
  expect((await as("get","/kitchen/shortages",eastChef)).body).toEqual([]);
  for (const stage of ["Accepted","Preparing","Ready"]) {
    await as("patch", "/orders/"+mixed._id+"/items/"+mixed.items[0]._id).send({stage}).expect(200);
  }
  const cancelled = await as("patch","/orders/"+mixed._id+"/status").send({status:"Cancelled",reason:"Guest changed plans"}).expect(200);
  expect(cancelled.body.cancellation.lines.map(line => line.stage)).toEqual(["Ready","Pending"]);
  expect((await as("get","/inventory")).body[0].quantity).toBe(0.5);
  expect((await as("get","/kitchen/shortages")).body.map(row=>row.portion)).toEqual(["Full"]);
}, 20000);
it("changes a password with a single-use token and invalidates old sessions", async () => {
  const call = request(app),
    email = "second@example.test";
  const old = (
    await call.post("/api/auth/login").send({ email, password: "Testing123!" })
  ).body.token;
  const token = crypto.randomBytes(32).toString("hex");
  await User.updateOne(
    { email },
    {
      resetHash: crypto.createHash("sha256").update(token).digest("hex"),
      resetExpires: new Date(Date.now() + 60000),
    },
  );
  const reset = () =>
    call.post("/api/auth/reset").send({ token, password: "NextTesting123!" });
  await reset().expect(200);
  await reset().expect(400);
  await call
    .get("/api/orders")
    .set("Authorization", "Bearer " + old)
    .expect(401);
  await call
    .post("/api/auth/login")
    .send({ email, password: "NextTesting123!" })
    .expect(200);
});

it('applies coupons to receipts and rotates the refresh session',async()=>{
 const call=request.agent(app);
 const login=await call.post('/api/auth/login').send({email:'first@example.test',password:'Testing123!'}).expect(200);
 const oldCookie=login.headers['set-cookie'][0].split(';')[0];
 const refresh=await call.post('/api/auth/refresh').expect(200);
 await request(app).post('/api/auth/refresh').set('Cookie',oldCookie).expect(401);
 const auth='Bearer '+refresh.body.token;
 const bill=(await call.get('/api/bills').set('Authorization',auth)).body[0];
 await call.post('/api/coupons').set('Authorization',auth).send({code:'LUNCH10',percentage:10}).expect(201);
 const result=await call.patch('/api/bills/'+bill._id).set('Authorization',auth).send({couponCode:'LUNCH10'}).expect(200);
 expect(result.body.discount).toBe(16);expect(result.body.total).toBe(151.2);
 expect(result.body.shares).toEqual([56.7,94.5]);
 await call.patch('/api/bills/'+bill._id).set('Authorization',auth).send({paymentStatus:"Paid",paymentMethod:"Cash"}).expect(200);
 await call.patch('/api/bills/'+bill._id).set('Authorization',auth).send({discount:0}).expect(409);
 const correct = (changes={}) => call.post('/api/bills/'+bill._id+'/payment-corrections').set('Authorization',auth)
   .send({method:'UPI',reason:'Verified UPI reference with the cashier',revision:0,...changes});
 await correct({reason:'   '}).expect(400);
 await correct({method:'Cash'}).expect(400);
 const simultaneous = await Promise.all([correct(),correct()]);
 expect(simultaneous.map(r=>r.status).sort()).toEqual([201,409]);
 const preserved = await Bill.findById(bill._id).lean();
 expect(preserved).toMatchObject({paymentStatus:'Paid',paymentMethod:'Cash',total:151.2});
 expect(preserved.history.at(-1).method).toBe('Cash');
 expect(preserved.paymentCorrections).toHaveLength(1);
 expect(preserved.paymentCorrections[0]).toMatchObject({from:'Cash',to:'UPI',role:'OWNER'});
 const table = (await call.post('/api/tables').set('Authorization',auth).send({number:'Coupon test'}).expect(201)).body;
 const dish = (await call.post('/api/menu').set('Authorization',auth).send({name:'Tea',category:'Drinks',price:50}).expect(201)).body;
 const preview = await call.post('/api/public/coupon/'+table.qrToken).send({code:' lunch10 '}).expect(200);
 expect(preview.body).toEqual({code:'LUNCH10',percentage:10,minimumSubtotal:0});
 const couponId = (await call.get('/api/coupons').set('Authorization',auth)).body.find(c => c.code === 'LUNCH10')._id;
 const setMinimum = minimumSubtotal => call.patch('/api/coupons/'+couponId).set('Authorization',auth).send({minimumSubtotal});
 await setMinimum(-1).expect(400);
 await setMinimum(50.01).expect(200);
 const payload = {items:[{menuItemId:dish._id,quantity:1}],idempotencyKey:crypto.randomUUID()};
 const checkout = '/api/public/orders/'+table.qrToken;
 await call.post(checkout).send({...payload,couponCode:'UNKNOWN'}).expect(400);
 await call.post(checkout).send({...payload,couponCode:'LUNCH10'}).expect(400);
 await setMinimum(50).expect(200);
 const placed = await call.post(checkout).send({...payload,couponCode:'lunch10'}).expect(201);
 const amounts = {couponCode:'LUNCH10',subtotal:50,discount:5,tax:2.25,total:47.25};
 expect(placed.body).toMatchObject(amounts);
 const receipt = await call.post('/api/bills/'+placed.body._id).set('Authorization',auth).expect(201);
 expect(receipt.body).toMatchObject(amounts);
 const updated = await call.patch('/api/bills/'+receipt.body._id).set('Authorization',auth).send({couponCode:'LUNCH10',splitType:'Equal',splitCount:2}).expect(200);
 expect(updated.body).toMatchObject(amounts);
 const couponUrl = '/api/coupons/'+couponId;
 const schedule = (startsOn, endsOn) => call.patch(couponUrl).set('Authorization',auth).send({schedule:{startsOn,endsOn,branchId:null}});
 await schedule('2099-01-02','2099-01-01').expect(400);
 await schedule(null,'2000-01-01').expect(200);
 await call.post('/api/public/coupon/'+table.qrToken).send({code:'LUNCH10'}).expect(400);
 await schedule('2099-01-01',null).expect(200);
 expect((await call.get('/api/public/menu/'+table.qrToken)).body.offers).toHaveLength(0);
 const archive = Array.from({length:201},()=>({restaurantId:receipt.body.restaurantId,orderId:new mongoose.Types.ObjectId(),createdAt:new Date("2020-01-01T12:00:00Z")}));
 await Bill.insertMany(archive);
 const archivePage = await call.get('/api/bills').set('Authorization',auth).query({date:'2020-01-01',page:11}).expect(200);
 expect(archivePage.body.rows).toHaveLength(1);
 expect(archivePage.body.hasNext).toBe(false);
 const exact = await call.get('/api/bills').set('Authorization',auth).query({order:placed.body.number,table:'Coupon test',page:1}).expect(200);
 expect(exact.body.rows.map(row=>row._id)).toEqual([receipt.body._id]);
 await call.post('/api/auth/logout').expect(204);await call.post('/api/auth/refresh').expect(401);
});

it("combines three rounds once and starts the next sitting with a fresh balance",async()=>{
  const api = request(app);
  const login = await api.post("/api/auth/login").send({email:"first@example.test",password:"Testing123!"});
  const auth = "Bearer "+login.body.token;
  const table = (await api.post("/api/tables").set("Authorization",auth).send({number:"Dining-7"}).expect(201)).body;
  const dish = (await api.post("/api/menu").set("Authorization",auth).send({name:"Soup",category:"Starter",price:100}).expect(201)).body;
  const round = () => api.post("/api/public/orders/"+table.qrToken).send({idempotencyKey:crypto.randomUUID(),items:[{menuItemId:dish._id,quantity:1}]}).expect(201);
  const rounds = (await Promise.all([round(),round(),round()])).map(r=>r.body);
  expect(new Set(rounds.map(o=>o.number)).size).toBe(3);
  const track = o=>api.get("/api/public/orders/"+o._id).set("x-tracking-token",o.trackingToken).expect(200);
  expect((await track(rounds[0])).body.sittingTotal).toBe(315);
  const close = o=>api.post("/api/bills/"+o._id).set("Authorization",auth).expect(201);
  const [a,b]=await Promise.all([close(rounds[0]),close(rounds[1])]);
  expect(a.body._id).toBe(b.body._id);
  expect(a.body).toMatchObject({total:315,tableNumber:"Dining-7",receiptAddress:"24 Park Road"});
  expect((await track(rounds[2])).body.bill.total).toBe(315);
  const receipt=(await api.get("/api/bills").set("Authorization",auth).query({page:1,order:rounds[2].number})).body.rows[0];
  expect(receipt.order.items).toHaveLength(3);
  const fresh=(await round()).body;
  expect(fresh.sittingId).not.toBe(rounds[0].sittingId);
  expect((await track(fresh)).body.sittingTotal).toBe(105);
});

