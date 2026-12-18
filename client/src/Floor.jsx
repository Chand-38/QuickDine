import {LiveStatus,useLiveStatus} from "./LiveStatus";
import React, { useState, useEffect } from "react";
import { staffSocket } from "./staffSocket";
import toast from "react-hot-toast";
import { report, cash } from "./Workspace";
export function Floor({ api, origin, manager }) {
  const feed=useLiveStatus();
  const [saving,setSaving]=useState(""), [readyOnly,setReadyOnly]=useState(location.search.includes("filter=ready"));
  const [data, set] = useState(),
    [error, setError] = useState(""),
    [filter, select] = useState("");
  const load = async () => {
    try {
      const [t, o, s, ready] = await Promise.all(
        ["/tables", "/orders", "/services", "/orders?queue=ready"].map((p) => api.get(p)),
      );
      feed.received();set({ tables: t.data, orders: o.data, requests: s.data, ready:ready.data });
      setError("");
    } catch (e) {
      setError(e.message);
    }
  };
  useEffect(() => {
    load();
    const socket = staffSocket(api, origin);
    feed.listen(socket);
    socket.on("connect", load);
    socket.on("order:new", load);
    socket.on("order:updated", load);
    socket.on("floor:ready", ({table,items})=>toast("Table "+table+" ready · "+items.join(", ")));
    socket.on("service:updated", load);
    socket.on("service:new", () => {
      toast("A table needs service");
      load();
    });
    return () => socket.disconnect();
  }, []);
  if (!data && error) return <button onClick={load}>Retry · {error}</button>;
  if (!data) return <p>Loading tables…</p>;
  const orders = data.orders.filter((o) => !filter || o.tableId === filter);
  const ready = data.ready.filter(o => o.status === "Ready" && (!filter || o.tableId === filter));
  const change = async (path, status, reason) => {
    if(saving)return;setSaving(path);
    try {
      await api.patch(path, { status, reason });
      toast.success("Updated · "+status);
      await load();
    } catch (e) {
      report(e);
    } finally {setSaving("");}
  };
  return (
    <>
      <h1>Dining room</h1><LiveStatus feed={feed} error={error}/>
      {error && <button onClick={load}>Retry updates</button>}
      {saving && <p role="status">Saving…</p>}
      {readyOnly && <button onClick={()=>setReadyOnly(false)}>Show all dining room activity</button>}
      <section className="panel"><h2>Ready to serve</h2>
        {ready.map(o => <div className="line" key={o._id}>
          <span><b>Table {o.tableNumber} · {o.number}</b><small>{o.items.map(i => i.quantity+" × "+i.name).join(", ")}</small></span>
          <button className="primary" disabled={!!saving} onClick={()=>change("/orders/"+o._id+"/status","Served")}>Mark served</button>
        </div>)}
        {!ready.length && <p>No orders ready for pickup.</p>}
      </section>
      {!readyOnly && <><section className="panel">
        <h2>Table requests</h2>
        {!data.requests.some(r => r.status !== "Done" && (!filter || r.tableId?._id === filter)) && <p>No open requests.</p>}
        {data.requests
          .filter((r) => r.status !== "Done" && (!filter || r.tableId?._id === filter))
          .map((r) => (
            <div className="line" key={r._id}>
              <span>
                Table {r.tableId?.number} · {r.type}
                <small>{new Date(r.createdAt).toLocaleTimeString()}</small>
              </span>
              {r.status === "Done" ? (
                "Done"
              ) : (
                <button disabled={!!saving}
                  onClick={() =>
                    change(
                      "/services/" + r._id,
                      r.status === "Open" ? "Accepted" : "Done",
                    )
                  }
                >
                  {r.status === "Open" ? "Accept" : "Complete"}
                </button>
              )}
            </div>
          ))}
      </section>
      <div className="table-grid">
        <button
          className={!filter ? "selected" : ""}
          onClick={() => select("")}
        >
          All tables
        </button>
        {data.tables.map((t) => {
          const busy = data.orders.some(
            (o) =>
              o.tableId === t._id &&
              !["Completed", "Cancelled"].includes(o.status),
          );
          return (
            <button
              className={filter === t._id ? "selected" : ""}
              key={t._id}
              onClick={() => select(t._id)}
            >
              Table {t.number}
              <small>
                {!t.active ? "Inactive" : busy ? "In service" : "Available"}
              </small>
            </button>
          );
        })}
      </div>
      <section className="panel">
        <h2>Orders</h2>
        {orders.length ? (
          orders.map((o) => (
            <div className="line" key={o._id}>
              <span>
                <b>
                  Table {o.tableNumber} · {o.number}
                </b>
                <small>
                  {o.items.map((i) => i.quantity + " × " + i.name).join(", ")} ·{" "}
                  {cash(o.total)}
                </small>
              </span>
              <span>
                {o.status}{" "}
                {manager && o.status === "Served" && (
                  <button
                    onClick={() =>
                      change("/orders/" + o._id + "/status", "Completed")
                    }
                  >
                    Close order
                  </button>
                )}
                {o.cancellation?.reason && <small>Cancelled by {o.cancellation.actor} · {o.cancellation.previousStatus} · {o.cancellation.reason}
                  {o.cancellation.lines?.map((line,i) => <span key={i}> · {line.quantity} × {line.name} ({line.stage})</span>)}</small>}
                {manager && ["Pending","Accepted","Preparing","Ready"].includes(o.status) && (
                  <button
                    onClick={() => {
                      const reason = prompt("Reason for cancelling " + o.number + " (up to 300 characters). Ingredients already in preparation stay consumed.");
                      if (reason === null) return;
                      if (!reason.trim() || reason.trim().length > 300) return toast.error("Enter a reason of 1–300 characters.");
                      change("/orders/" + o._id + "/status", "Cancelled", reason.trim());
                    }}
                  >
                    Cancel
                  </button>
                )}
              </span>
            </div>
          ))
        ) : (
          <p>No orders for this selection.</p>
        )}
      </section>
      <details className="panel"><summary>Completed request history</summary>
        {data.requests.filter(r => r.status === "Done" && (!filter || r.tableId?._id === filter)).map(r =>
          <p key={r._id}>Table {r.tableId?.number} · {r.type} · {new Date(r.createdAt).toLocaleString()}</p>)}
      </details></>}
    </>
  );
}
