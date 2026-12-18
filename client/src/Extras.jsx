import { staffSocket } from "./staffSocket";
import React, { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { report, cash } from "./Workspace";
import { Link } from "react-router-dom";
export function Categories({ api }) {
  const [categories, set] = useState([]),
    [old, choose] = useState(""),
    [value, edit] = useState("");
  const load = () =>
    api
      .get("/categories")
      .then((r) => set(r.data))
      .catch(report);
  useEffect(() => {
    load();
  }, []);
  return (
    <section className="panel">
      <h2>Categories</h2>
      <label>
        Category
        <select
          value={old}
          onChange={(e) => {
            choose(e.target.value);
            edit(e.target.value);
          }}
        >
          <option value="">New category</option>
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            if (old)
              await api.patch("/categories", { oldName: old, newName: value });
            else await api.post("/categories", { name: value });
            choose("");
            edit("");
            await load();
            toast.success("Category saved");
          } catch (err) {
            report(err);
          }
        }}
      >
        <label>
          Name
          <input
            required
            value={value}
            onChange={(e) => edit(e.target.value)}
          />
        </label>
        <button className="primary">Save category</button>
      </form>
      {old && (
        <button
          onClick={async () => {
            try {
              await api.delete("/categories", { params: { name: old } });
              choose("");
              edit("");
              await load();
            } catch (e) {
              report(e);
            }
          }}
        >
          Remove empty category
        </button>
      )}
    </section>
  );
}
export function LiveSummary({ api }) {
  const [data, set] = useState();
  useEffect(() => {
    let live = true;
    const load = () =>
      api
        .get("/shift")
        .then((r) => {
          if (live) set(r.data);
        })
        .catch(report);
    load();
    const socket = staffSocket(
      api,
      new URL(api.defaults.baseURL, location.href).origin,
    );
    socket.on("stock:low", () => {
      toast("Ingredients reached the low-stock threshold");
      load();
    });
    socket.on("order:new", load);
    socket.on("order:updated", load);
    socket.on("bill:updated", load);
    const timer = setInterval(load, 30000);
    return () => {
      live = false;
      clearInterval(timer);
      socket.disconnect();
    };
  }, []);
  return (
    data && (
      <>
        <section className="panel priorities"><h2>Needs attention</h2><div className="shift-actions">
          <Link to="/kitchen?filter=delayed">Delayed orders <b>{data.delayed}</b></Link>
          <Link to="/waiter?filter=ready">Ready for pickup <b>{data.ready}</b></Link>
          <Link to="/billing?outstanding=1">Outstanding bills <b>{data.pendingBills}</b></Link>
          <Link to="/operations?stock=low#inventory">Low-stock ingredients <b>{data.low.length}</b></Link>
        </div></section>
        <div className="stats">
          {[
            ["Orders today", data.today],
            ["Sales today", cash(data.sales)],
            ["Completed orders", data.completed],
          ].map(([k, v]) => (
            <div key={k} className="stat">
              <small>{k}</small>
              <strong>{v}</strong>
            </div>
          ))}
        </div>
        {data.closing && <section className="panel"><h2>Receipts issued today</h2>
          <div className="stats">{["billed","discount","collected","outstanding"].map(key=><div className="stat" key={key}><small>{key}</small><strong>{cash(data.closing[key])}</strong></div>)}</div>
        </section>}

        <section className="panel">
          <h2>Service timeline</h2>
          {data.recent.map((o) => (
            <div key={o._id} className="line">
              {o.number}
              <small>{o.status}</small>
              {cash(o.total)}
            </div>
          ))}
          <Link to="/waiter">Open dining room</Link>
        </section>
        <section className="panel">
          <h2>Low stock</h2>
          {data.low.length ? (
            data.low.map((i) => (
              <p key={i._id}>
                {i.name} · {i.quantity} {i.unit}
              </p>
            ))
          ) : (
            <p>All ingredients above threshold.</p>
          )}
          <Link to="/operations">Manage inventory</Link>
        </section>
      </>
    )
  );
}
export function StockEdit({ api, item, load }) {
  return (
    <details>
      <summary>Edit ingredient</summary>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const d = Object.fromEntries(new FormData(e.currentTarget));
          try {
            await api.patch("/inventory/" + item._id, {
              ...d,
              reorderLevel: Number(d.reorderLevel),
            });
            await load();
            toast.success("Stock settings updated");
          } catch (err) {
            report(err);
          }
        }}
      >
        {["name", "unit", "reorderLevel"].map((k) => (
          <label key={k}>
            {k}
            <input
              required
              name={k}
              defaultValue={item[k]}
              type={k === "reorderLevel" ? "number" : "text"}
              min="0"
              step="any"
            />
          </label>
        ))}
        <button>Save ingredient</button>
      </form>
    </details>
  );
}
export function TeamEdit({ api, staff, branches, load }) {
  const [role, setRole] = useState(staff.role);
  if (staff.role === "OWNER") return null;
  return (
    <details>
      <summary>Edit staff assignment</summary>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const data = Object.fromEntries(new FormData(e.currentTarget));
          try {
            await api.patch("/employees/" + staff._id, {
              ...data,
              active: data.active === "on",
              branchId: data.branchId || null,
            });
            await load();
            toast.success("Staff assignment saved");
          } catch (err) {
            report(err);
          }
        }}
      >
        <label>
          Name
          <input required name="name" defaultValue={staff.name} />
        </label>
        <label>
          Role
          <select
            name="role"
            value={role}
            onChange={(e) => setRole(e.target.value)}
          >
            {["KITCHEN", "WAITER", "MANAGER"].map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
        {role !== "MANAGER" && (
          <label>
            Location
            <select name="branchId" defaultValue={staff.branchId || ""}>
              <option value="">All locations</option>
              {branches.map((b) => (
                <option value={b._id} key={b._id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {role === "KITCHEN" && (
          <label>
            Station
            <input name="station" defaultValue={staff.station} />
          </label>
        )}
        <label>
          <input
            type="checkbox"
            defaultChecked={staff.active !== false}
            name="active"
          />{" "}
          Active account
        </label>
        <button>Save staff</button>
      </form>
    </details>
  );
}

export function BranchEdit({ api, branch, load }) {
  return (
    <details>
      <summary>Edit branch</summary>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api.patch(
              "/branches/" + branch._id,
              Object.fromEntries(new FormData(e.currentTarget)),
            );
            await load();
            toast.success("Branch saved");
          } catch (err) {
            report(err);
          }
        }}
      >
        {["name", "address", "phone"].map((k) => (
          <label key={k}>
            {k}
            <input name={k} defaultValue={branch[k]} required={k === "name"} />
          </label>
        ))}
        <button>Save branch</button>
      </form>
    </details>
  );
}
export function RestaurantDetail({ api, id }) {
  const [d, set] = useState();
  const [error,setError]=useState("");
  const load=()=>api.get("/admin/restaurants/"+id).then(r=>{set(r.data);setError("");})
    .catch(err=>setError(err.response?.data?.message || "Could not load restaurant details."));
  return (
    <details
      onToggle={async (e) => {
        if (e.currentTarget.open) await load();
      }}
    >
      <summary>View restaurant</summary>
      {error && <p role="alert">{error} <button onClick={load}>Retry</button></p>}
      {d && (
        <>
          <p>
            {d.orders} orders · {d.branches.length} branches
          </p>
          {d.branches.length>0 && <p>Branches · {d.branches.map(b=>b.name).join(", ")}</p>}
          {d.staff.map((u) => (
            <p key={u._id}>
              {u.name} · {u.role} · {u.email}
            </p>
          ))}
          {d.events.map((v) => (
            <small key={v._id}>
              {new Date(v.createdAt).toLocaleString()} · {v.actor} · {v.action}{v.reason && " · "+v.reason}
            </small>
          ))}
        </>
      )}
    </details>
  );
}
