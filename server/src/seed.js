import "dotenv/config";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { Restaurant, User, MenuItem, Table } from "./models/index.js";

const restaurants = [
  {
    name: "Saffron Table",
    slug: "saffron-table-demo",
    address: "Koramangala, Bengaluru",
    menu: [
      ["Butter Paneer", "North Indian", 320, true, "Curry"],
      ["Tandoori Mushroom", "Starters", 260, true, "Tandoor"],
      ["Masala Lemonade", "Drinks", 110, true, "Drinks"],
      ["Gulab Jamun", "Desserts", 120, true, "Desserts"],
    ],
  },
  {
    name: "Coastal Spice",
    slug: "coastal-spice-demo",
    address: "Indiranagar, Bengaluru",
    menu: [
      ["Prawn Ghee Roast", "Seafood", 420, false, "General Kitchen"],
      ["Neer Dosa", "Breads", 90, true, "General Kitchen"],
      ["Filter Coffee", "Drinks", 80, true, "Drinks"],
    ],
  },
];
const foodImages = {
  "Butter Paneer":
    "https://images.unsplash.com/photo-1631452180519-c014fe946bc7?auto=format&fit=crop&w=700&q=80",
  "Tandoori Mushroom":
    "https://images.unsplash.com/photo-1599487488170-d11ec9c172f0?auto=format&fit=crop&w=700&q=80",
  "Masala Lemonade":
    "https://images.unsplash.com/photo-1621263764928-df1444c5e859?auto=format&fit=crop&w=700&q=80",
  "Gulab Jamun":
    "https://images.unsplash.com/photo-1666190092159-3171cf0f56ba?auto=format&fit=crop&w=700&q=80",
  "Prawn Ghee Roast":
    "https://images.unsplash.com/photo-1562565652-a0d8f0c59eb4?auto=format&fit=crop&w=700&q=80",
  "Neer Dosa":
    "https://images.unsplash.com/photo-1630383249896-424e482df921?auto=format&fit=crop&w=700&q=80",
  "Filter Coffee":
    "https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=700&q=80",
};
try {
  await mongoose.connect(process.env.MONGODB_URI);
  const staffOnly = process.argv.includes("--staff-only");
  if (!staffOnly && !(await User.findOne({ email: "admin@quickdine.demo" })))
    await User.create({
      name: "QuickDine Administrator",
      email: "admin@quickdine.demo",
      passwordHash: await bcrypt.hash("QuickDine@123", 12),
      role: "SUPER_ADMIN",
    });
  for (const r of restaurants) {
    let restaurant = await Restaurant.findOne({ slug: r.slug });
    if (staffOnly && !restaurant) continue;
    if (!restaurant)
      restaurant = await Restaurant.create({
        name: r.name,
        slug: r.slug,
        address: r.address,
      });
    const email = `owner@${r.slug.replace(/-/g, "")}.demo`;
    if (!staffOnly && !(await User.findOne({ email })))
      await User.create({
        name: `${r.name} Owner`,
        email,
        passwordHash: await bcrypt.hash("QuickDine@123", 12),
        role: "OWNER",
        restaurantId: restaurant._id,
      });
    for (const role of ["WAITER","KITCHEN"]) {
      const staffEmail = role.toLowerCase()+"@"+r.slug.replace(/-/g,"")+".demo";
      await User.updateOne({email:staffEmail}, {$setOnInsert:{
        email:staffEmail, name:r.name+" "+role.toLowerCase(), role, restaurantId:restaurant._id,
        passwordHash:await bcrypt.hash("QuickDine@123",12),
      }}, {upsert:true});
    }
    if (staffOnly) continue;
    for (const [name, category, price, vegetarian, station] of r.menu) {
      await MenuItem.updateOne(
        { restaurantId: restaurant._id, name },
        {
          $set: {
            image: foodImages[name],
            portionOptions: [
              { name: "Half", multiplier: 0.6 },
              { name: "Full", multiplier: 1 },
            ],
            spiceLevels: ["Mild", "Medium", "Hot"],
          },
          $setOnInsert: {
            restaurantId: restaurant._id,
            name,
            category,
            price,
            vegetarian,
            station,
            description: `A freshly prepared ${name.toLowerCase()}.`,
            extras: [{ name: "Extra portion", price: 60 }],
          },
        },
        { upsert: true },
      );
    }
    for (const number of ["A1", "A2", "B1"]) {
      if (!(await Table.findOne({ restaurantId: restaurant._id, number })))
        await Table.create({
          restaurantId: restaurant._id,
          number,
          qrToken: crypto.randomBytes(18).toString("base64url"),
        });
    }
  }
  console.log(
    "Demo seed complete. Use admin@quickdine.demo, owner@saffrontabledemo.demo, or owner@coastalspicedemo.demo with password QuickDine@123",
  );
} finally {
  await mongoose.disconnect();
}
