import mongoose from "mongoose";
import {Order,Table,Bill,Restaurant,Branch} from "../models/index.js";
import {check,money} from "./dining.js";

export async function closeSitting(orderId, scope) {
  return mongoose.connection.transaction(async session => {
    const anchor = await Order.findOne({_id:orderId,...scope}).session(session);
    check(anchor,"Order not found",404);
    const existing = await Bill.findOne({...scope,$or:[{orderId},{orderIds:orderId}]}).session(session);
    if (existing) return existing;
    check(anchor.status !== "Cancelled","Cancelled orders cannot be billed.",409);
    const table = await Table.findById(anchor.tableId).session(session);
    if (anchor.sittingId) {
      const closed = await Table.updateOne({_id:anchor.tableId,sittingId:anchor.sittingId},
        {$unset:{sittingId:1}},{session});
      check(closed.modifiedCount,"Refresh the list. This sitting has already closed.",409);
    }
    const rounds = anchor.sittingId ? await Order.find({...scope,sittingId:anchor.sittingId,status:{$ne:"Cancelled"}})
      .sort({createdAt:1,_id:1}).session(session) : [anchor];
    const restaurant = await Restaurant.findById(anchor.restaurantId).session(session);
    const branch = anchor.branchId && await Branch.findById(anchor.branchId).session(session);
    const sum = field => money(rounds.reduce((value,o)=>value+(o[field] || 0),0));
    const orderIds = rounds.map(o=>o._id);
    const [bill] = await Bill.create([{
      orderId:rounds[0]._id, orderIds, restaurantId:anchor.restaurantId, branchId:anchor.branchId,
      restaurantName:restaurant.name, receiptAddress:branch?.address?.trim() || restaurant.address || "", tableNumber:table?.number,
      subtotal:sum("subtotal"), discount:sum("discount"), tax:sum("tax"),total:sum("total"), shares:[sum("total")],
      couponCode:rounds.length===1 ? anchor.couponCode : undefined,
    }],{session});
    await Order.updateMany({_id:{$in:orderIds}},{$set:{billId:bill._id}},{session});
    return bill;
  });
}
