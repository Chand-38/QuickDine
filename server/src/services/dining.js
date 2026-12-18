export function check(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status });
}

export const money = (value) =>
  Math.round((value + Number.EPSILON) * 100) / 100;
export function priceLine(dish, line) {
  check(dish && dish.available, "A selected dish is unavailable");
  const portions = dish.portionOptions.length
    ? dish.portionOptions
    : [{ name: "Full", multiplier: 1 }];
  const portion = portions.find((p) => p.name === (line.portion || "Full"));
  check(portion, "Choose an available portion");
  const spice = line.spiceLevel || dish.spiceLevels[0] || "Standard";
  check(
    (dish.spiceLevels.length ? dish.spiceLevels : ["Standard"]).includes(spice),
    "Choose an available spice level",
  );
  const extras = dish.extras.filter((e) => line.extraNames.includes(e.name));
  check(extras.length === line.extraNames.length, "Choose available extras");
  return {
    menuItemId: dish._id,
    name: dish.name,
    price: money(dish.price * portion.multiplier),
    quantity: line.quantity,
    portion: portion.name,
    spiceLevel: spice,
    extras,
    category: dish.category,
    station: dish.station,
    prepMinutes: dish.prepMinutes,
    stage: "Pending",
  };
}
export function lineTotal(line) {
  return money(
    line.quantity *
      (line.price + line.extras.reduce((sum, e) => sum + e.price, 0)),
  );
}
export function billAmounts(order, discount, mode, guests, assignments) {
  check(
    discount >= 0 && discount <= order.subtotal,
    "Discount exceeds subtotal",
  );
  const tax = discount === order.discount && order.tax != null ? order.tax : money(
    order.subtotal
      ? ((order.baseTax ?? order.tax) * (order.subtotal - discount)) / order.subtotal
      : 0,
  );
  const total = money(order.subtotal - discount + tax);
  const count = mode === "None" ? 1 : guests;
  check(
    Number.isInteger(count) &&
      count >= (mode === "None" ? 1 : 2) &&
      count <= 20,
    "Choose a valid guest count",
  );
  const weights = Array(count).fill(1);
  if (mode === "By items") {
    check(assignments.length === order.items.length, "Assign every item");
    weights.fill(0);
    order.items.forEach((line, i) => {
      const guest = assignments[i];
      check(
        Number.isInteger(guest) && guest >= 0 && guest < count,
        "Invalid guest assignment",
      );
      weights[guest] += lineTotal(line);
    });
    check(
      weights.every((n) => n > 0),
      "Assign at least one item to each guest",
    );
  }
  const sum = weights.reduce((a, b) => a + b, 0),
    cents = Math.round(total * 100);
  let cumulative = 0,
    previous = 0;
  const shares = weights.map((w) => {
    cumulative += w;
    const rounded = Math.round((cents * cumulative) / sum),
      value = (rounded - previous) / 100;
    previous = rounded;
    return value;
  });
  return {
    subtotal: order.subtotal,
    discount,
    tax,
    total,
    shares,
    splitCount: count,
    splitType: mode,
    assignments: mode === "By items" ? assignments : [],
  };
}
export function ticketStage(items) {
  if (items.every((x) => x.stage === "Ready")) return "Ready";
  if (items.some((x) => ["Preparing", "Ready"].includes(x.stage)))
    return "Preparing";
  return items.some((x) => x.stage === "Accepted") ? "Accepted" : "Pending";
}
