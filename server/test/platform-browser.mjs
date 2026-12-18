import {expect} from "@playwright/test";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import {randomBytes} from "node:crypto";
export async function verifyPlatform(browser,base,api){
  const platform = await browser.newPage({viewport:{width:390,height:844}});
  const password = randomBytes(12).toString("hex");
  await mongoose.model("User").create({email:"platform@example.test",name:"Platform Test",role:"SUPER_ADMIN",passwordHash:await bcrypt.hash(password,10)});
  await platform.goto(base+"/login");
  await platform.getByPlaceholder("Email address").fill("platform@example.test");
  await platform.getByPlaceholder("Password (8+ characters)").fill(password);
  await platform.getByRole("button",{name:"Sign in",exact:true}).click();
  await platform.getByText("Platform settings",{exact:true}).click();
  await platform.getByLabel("Require approval for new restaurants").check();
  await expect(platform.getByLabel("Require approval for new restaurants")).toBeEnabled();
  const registration=await platform.request.post(api+"/auth/register",{data:{name:"Test owner",email:"pending@example.test",password,restaurantName:"Approval House",address:"24 Park Road",phone:"9876543210",hours:"Daily"}});
  expect(registration.status()).toBe(201);
  expect((await registration.json()).pending).toBe(true);
  await platform.reload();
  const queue=platform.locator(".approval-queue");
  await queue.getByRole("button",{name:"Review",exact:true}).click();
  await queue.getByRole("button",{name:"Approve restaurant"}).click();
  await expect(queue.getByText("No restaurants awaiting approval.")).toBeVisible();
  await platform.getByLabel("Search restaurants").fill("Approval House");
  await platform.getByRole("button",{name:"Suspend",exact:true}).click();
  const moderationId=(await mongoose.model("Restaurant").findOne({name:"Approval House"})).id;
  const platformToken=await platform.evaluate(()=>localStorage.getItem("qd_token"));
  for(const fields of [{confirmedName:"Wrong restaurant",reason:"Test"},{confirmedName:"Approval House",reason:"  "}]){
    const invalid=await platform.request.patch(api+"/admin/restaurants/"+moderationId,{headers:{Authorization:"Bearer "+platformToken},data:{active:false,...fields}});
    expect(invalid.status()).toBe(400);
  }
  await platform.getByLabel("Confirm restaurant name").fill("Approval House");
  await platform.getByLabel("Suspension reason").fill("Owner requested a temporary closure");
  await platform.getByRole("button",{name:"Suspend restaurant"}).click();
  await expect(platform.locator(".restaurant-status")).toHaveText("Suspended");
  await platform.getByText("Recent platform activity",{exact:true}).click();
  await expect(platform.locator(".audit-row").filter({hasText:"Suspended · Approval House"})).toContainText("Owner requested a temporary closure");
  expect(await platform.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);

  const ownerLogin = () => platform.request.post(api+"/auth/login",{data:{email:"pending@example.test",password}});
  expect((await ownerLogin()).status()).toBe(403);
  await platform.getByLabel("Status",{exact:true}).selectOption("Active");
  await expect(platform.getByText("No matching restaurants.")).toBeVisible();
  await platform.getByLabel("Status",{exact:true}).selectOption("Suspended");
  await platform.getByRole("button",{name:"Activate",exact:true}).click();
  await platform.getByRole("button",{name:"Activate restaurant"}).click();
  await expect(platform.getByText("No matching restaurants.")).toBeVisible();
  expect((await ownerLogin()).status()).toBe(200);
  console.log("Super Admin mobile approval, filtering, suspension safeguards, audit history and reactivation passed.");
}
