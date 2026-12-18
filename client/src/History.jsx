import React from "react";
export function readHistory(tableToken) {
  try {
    return JSON.parse(
      sessionStorage.getItem("qd_history_" + tableToken) || "[]",
    );
  } catch {
    return [];
  }
}
export function keepOrder(tableToken, order) {
  const record = {
    _id: order._id,
    trackingToken: order.trackingToken,
    number: order.number,
    createdAt: order.createdAt,
  };
  const history = readHistory(tableToken).filter((x) => x._id !== order._id);
  sessionStorage.setItem(
    "qd_history_" + tableToken,
    JSON.stringify([record, ...history].slice(0, 20)),
  );
}
export function GuestHistory({ token, onSelect }) {
  const orders = readHistory(token);
  return (
    orders.length > 0 && (
      <details className="panel">
        <summary>Your orders at this table ({orders.length})</summary>
        {orders.map((o) => (
          <button className="line" key={o._id} onClick={() => onSelect(o)}>
            {o.number} · {new Date(o.createdAt).toLocaleTimeString()}
          </button>
        ))}
      </details>
    )
  );
}
