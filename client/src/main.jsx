import {PlatformAdmin} from "./PlatformAdmin";
import {RestaurantIdentity,RestaurantProvider} from "./RestaurantIdentity";
import {LiveStatus,useLiveStatus} from "./LiveStatus";
import { GuestHistory, keepOrder } from "./History";

import {
  LiveSummary,
  TeamEdit,
  StockEdit,
  BranchEdit,
} from "./Extras";
import { Floor } from "./Floor";
import { Catalog, Receipt, report } from "./Workspace";
import {
  Kitchen,
  Reports,
  Recovery,
  SpiceQuiz,
} from "./ServiceDesk";
import { Navigate, useLocation } from "react-router-dom";
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Routes,
  Route,
  Link,
  useNavigate,
  useParams,
} from "react-router-dom";
import axios from "axios";
import { io } from "socket.io-client";
import { Toaster, toast } from "react-hot-toast";
import {
  ChefHat,
  ShoppingBag,
  Utensils,
  Check,
  Plus,
  ArrowRight,
  LoaderCircle,
  QrCode,
  Trash2,
  BarChart3,
  Users,
  ReceiptIndianRupee,
  PackagePlus,
  GitBranchPlus,
} from "lucide-react";
import "./styles.css";
import "./workflow.css";
import "./entrance.css";
import {Entrance,Brand,NavIcon} from "./Entrance";
import {NavLink} from "react-router-dom";
const api = axios.create({
  withCredentials: true,
  baseURL:
    (import.meta.env.DEV && location.hostname === "127.0.0.1" && location.port === "5174" ? "http://127.0.0.1:5001/api" : import.meta.env.VITE_API_URL) ||
    location.protocol + "//" + location.hostname + ":5000/api",
});
api.interceptors.request.use((c) => {
  const t = localStorage.getItem("qd_token");
  if (t) c.headers.Authorization = `Bearer ${t}`;
  return c;
});
let renewing;
api.interceptors.response.use(
  (r) => r,
  async (error) => {
    const c = error.config;
    if (
      error.response?.status !== 401 ||
      !c ||
      c.retried ||
      c.url.startsWith("/auth/") ||
      !localStorage.getItem("qd_token")
    )
      throw error;
    c.retried = true;
    renewing ??= api
      .post("/auth/refresh")
      .then(({ data }) => {
        localStorage.setItem("qd_token", data.token);
        localStorage.setItem("qd_user", JSON.stringify(data.user));
      })
      .finally(() => {
        renewing = null;
      });
    try {
      await renewing;
    } catch (e) {
      if (e.response?.status === 401) {
        localStorage.removeItem("qd_token");
        localStorage.removeItem("qd_user");
        location.assign("/login");
      }
      throw e;
    }
    return api.request(c);
  },
);
async function signOut() {
  try {
    await api.post("/auth/logout");
  } finally {
    localStorage.removeItem("qd_token");
    localStorage.removeItem("qd_user");
    location.assign("/login");
  }
}
const origin = new URL(api.defaults.baseURL,location.href).origin,
  cash = (n) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 2,
    }).format(n || 0),
  Stat = ({ label, value }) => (
    <div className="stat">
      <small>{label}</small>
      <strong>{value}</strong>
    </div>
  ),
  Empty = ({ text }) => <div className="empty">{text}</div>,
  Loading = () => (
    <main className="center">
      <LoaderCircle className="spin" />
    </main>
  );
function staffHome(role) {
  return { SUPER_ADMIN: "/admin", KITCHEN: "/kitchen", WAITER: "/waiter" }[role] || "/dashboard";
}
function FirstPassword() {
  const nav = useNavigate();
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function save(e) {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    if (fields.get("password") !== fields.get("confirm")) return setError("The passwords must match.");
    setBusy(true);
    try {
      const { data } = await api.post("/auth/first-password", { password: fields.get("password") });
      localStorage.setItem("qd_token", data.token);
      localStorage.setItem("qd_user", JSON.stringify(data.user));
      nav(staffHome(data.user.role), { replace: true });
    } catch (err) { setError(err.response?.data?.message || "Could not save password."); }
    finally { setBusy(false); }
  }
  return <main className="center"><section className="panel"><h1>Set your own password</h1>
    <p>Replace your temporary password to open your staff workspace.</p>
    <form className="compact-form" onSubmit={save}>
      <label>New password<input name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={72}/></label>
      <label>Confirm password<input name="confirm" type="password" autoComplete="new-password" required minLength={8} maxLength={72}/></label>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>Save password</button>
      <button type="button" onClick={signOut}>Sign out</button>
    </form></section></main>;
}
function Auth() {
  const nav = useNavigate(),
    [login, setLogin] = useState(true),
    [d, setD] = useState({
      name: "",
      restaurantName: "", address:"",phone:"",hours:"",logoUrl:"",
      email: "",
      password: "",
    });
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const submit = async (e) => {
    e.preventDefault();
    if(busy)return;setBusy(true);setError("");
    try {
      const r = await api.post(`/auth/${login ? "login" : "register"}`, login?{email:d.email,password:d.password}:d);
      if (r.data.pending) {
        setLogin(true);
        toast.success(
          "Registration received. Your restaurant awaits approval.",
        );
        return;
      }
      localStorage.setItem("qd_token", r.data.token);
      localStorage.setItem("qd_user", JSON.stringify(r.data.user));
      const target = r.data.user.mustChangePassword ? "/first-password" : staffHome(r.data.user.role);
      nav(target);
    } catch (e) {
      setError(e.response?.data?.message || "Could not reach QuickDine. Please try again.");
    } finally { setBusy(false);
    }
  };
  return <Entrance login={login} setLogin={value=>{setLogin(value);setError("")}} values={d} setValues={setD} submit={submit} busy={busy} error={error}/>;
}
function Shell({ children }) {
  const [expanded,setExpanded]=useState(false);
  const u = JSON.parse(localStorage.getItem("qd_user") || "{}");
  return (
    <div className="shell">
      <aside className={expanded?"nav-open":""}>
        <div className="workspace-brand"><Brand/><RestaurantIdentity/></div><button className="mobile-menu" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?"Close menu":"Menu"}</button>
        <p className="muted">
          {u.name || "Operations"} · {u.role || "Guest"}
        </p>
        <nav>
          {Object.entries(pages)
            .filter(([k, v]) => v.roles.includes(u.role) && k !== "/admin")
            .map(([path, v]) => (
              <NavLink key={path} to={path} onClick={()=>setExpanded(false)}><NavIcon path={path}/>
                {v.label}
              </NavLink>
            ))}
        </nav>
        <button className="text-btn" onClick={signOut}>
          Sign out
        </button>
      </aside>
      <main className="dashboard" onFocusCapture={e=>{
        const input=e.target;
        if (input instanceof HTMLInputElement && input.type==="number" && input.valueAsNumber===0) input.select();
      }}>{children}</main>
    </div>
  );
}
function Dashboard() {
  const [d, setD] = useState();
  useEffect(() => {
    api
      .get("/owner/overview")
      .then((r) => setD(r.data))
      .catch(report);
  }, []);
  if (!d) return <Loading />;
  return (
    <Shell>
      <div className="title">
        <div>
          <p className="eyebrow">TODAY'S PULSE</p>
          <h1>Restaurant overview</h1>
        </div>
        <Link className="primary" to="/kitchen">
          Open kitchen <ChefHat size={17} />
        </Link>
      </div>
      <LiveSummary api={api} />
      <div className="stats">
        <Stat label="Total orders" value={d.orders} />
        <Stat label="Sales served" value={cash(d.sales)} />
        <Stat label="Orders in progress" value={d.pending} />
      </div>
      {d.setup?.includes(false) && <details className="panel"><summary>Set up your restaurant</summary>
        <ol>{[["Create a branch", "/operations#branches"], ["Add a menu item", "/manage"],
          ["Create a table and open its QR", "/manage?tab=tables"], ["Add staff", "/operations#staff"]].map(([label, url], i) =>
          <li key={url}><Link to={url}>{label}</Link>{d.setup[i] && " ✓"}</li>)}</ol>
      </details>}

      <section className="panel">
        <h2>Most ordered items</h2>
        {d.popular.length ? (
          d.popular.map((x) => (
            <div className="line" key={x._id}>
              <span>{x._id}</span>
              <b>{x.count} orders</b>
            </div>
          ))
        ) : (
          <Empty text="Orders will appear after guests start ordering." />
        )}
      </section>
    </Shell>
  );
}

function Manage() {
  return (
    <Shell>
      <Catalog api={api} />
    </Shell>
  );
}
function Operations() {
  const { hash,search } = useLocation();
  const lowOnly = new URLSearchParams(search).get("stock")==="low";
  useEffect(() => { if (hash) document.getElementById(hash.slice(1))?.scrollIntoView(); }, [hash]);
  const loginUrl = new URL("/login", location.origin).href;
  const [branches, setB] = useState([]),
    [stock, setS] = useState([]),
    [staff, setStaff] = useState([]),
    [branch, setBranch] = useState({ name: "", address: "", phone: "" }),
    [item, setItem] = useState({
      name: "",
      quantity: "",
      unit: "kg",
      reorderLevel: "",
    }),
    [emp, setEmp] = useState({
      name: "",
      email: "",
      password: "",
      role: "WAITER",
    });
  const load = () =>
    Promise.all([
      api.get("/branches"),
      api.get("/inventory"),
      api.get("/employees"),
    ]).then(([b, i, e]) => {
      setB(b.data);
      setS(i.data);
      setStaff(e.data);
    });
  useEffect(() => {
    load();
  }, []);
  const post = (url, data, reset) => async (e) => {
    e.preventDefault();
    try {
      await api.post(url, data());
      reset();
      load();
      toast.success("Saved");
    } catch (e) {
      toast.error(e.response?.data?.message || "Could not save");
    }
  };
  return (
    <Shell>
      <div className="title">
        <div>
          <p className="eyebrow">RESTAURANT OPERATIONS</p>
          <h1>Branches, stock & team</h1>
        </div>
      </div>
      <div className="triple-grid">
        <section className="panel">
          <h2>
            <span id="branches"><GitBranchPlus size={17} /> Branches</span>
          </h2>
          <form
            className="compact-form"
            onSubmit={post(
              "/branches",
              () => branch,
              () => setBranch({ name: "", address: "", phone: "" }),
            )}
          >
            {["name", "address", "phone"].map((k) => (
              <input
                key={k}
                placeholder={k}
                value={branch[k]}
                onChange={(e) => setBranch({ ...branch, [k]: e.target.value })}
                required={k === "name"}
              />
            ))}
            <button className="primary">Add branch</button>
          </form>
          {branches.map((x) => (
            <div className="line" key={x._id}>
              <span>
                <b>{x.name}</b>
                <small>{x.address}</small>
                <BranchEdit api={api} branch={x} load={load} />
              </span>
            </div>
          ))}
        </section>
        <section className="panel">
          <h2>
            <span id="inventory"><PackagePlus size={17} /> Inventory</span>
          </h2>
          {!lowOnly && <form
            className="compact-form"
            onSubmit={post(
              "/inventory",
              () => ({
                ...item,
                quantity: Number(item.quantity),
                reorderLevel: Number(item.reorderLevel || 0),
              }),
              () =>
                setItem({
                  name: "",
                  quantity: "",
                  unit: "kg",
                  reorderLevel: "",
                }),
            )}
          >
            <input
              placeholder="Ingredient"
              value={item.name}
              onChange={(e) => setItem({ ...item, name: e.target.value })}
              required
            />
            <input
              type="number"
              placeholder="Opening stock"
              value={item.quantity}
              onChange={(e) => setItem({ ...item, quantity: e.target.value })}
              required
            />
            <input
              placeholder="Unit"
              value={item.unit}
              onChange={(e) => setItem({ ...item, unit: e.target.value })}
            />
            <input
              type="number"
              placeholder="Low stock at"
              value={item.reorderLevel}
              onChange={(e) =>
                setItem({ ...item, reorderLevel: e.target.value })
              }
            />
            <label>
              Branch
              <select
                value={item.branchId || ""}
                onChange={(e) => setItem({ ...item, branchId: e.target.value })}
              >
                <option value="">Shared stock</option>
                {branches.map((b) => (
                  <option key={b._id} value={b._id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
            <button className="primary">Add stock item</button>
          </form>}
          {lowOnly && <p>Low stock only · <Link to="/operations#inventory">View all stock</Link></p>}
          {lowOnly && !stock.some(x=>x.quantity<=x.reorderLevel) && <p>No ingredients below the reorder threshold.</p>}
          {stock.filter(x=>!lowOnly || x.quantity<=x.reorderLevel).map((x) => (
            <div className="line" key={x._id}>
              <span>
                <b>{x.name}</b>
                <small className={x.quantity <= x.reorderLevel ? "low" : ""}>
                  {x.quantity} {x.unit}
                </small>
                <StockEdit api={api} item={x} load={load} />
                <details>
                  <summary>Stock history</summary>
                  {x.history
                    .slice(-10)
                    .reverse()
                    .map((h) => (
                      <p key={h._id}>
                        {h.delta} {x.unit} · {h.note}
                      </p>
                    ))}
                </details>
              </span>
              <span>
                <button
                  onClick={async () => {
                    await api.patch(`/inventory/${x._id}/adjust`, {
                      delta: -1,
                      note: "Owner adjustment",
                    });
                    load();
                  }}
                >
                  -
                </button>
                <button
                  onClick={async () => {
                    await api.patch(`/inventory/${x._id}/adjust`, {
                      delta: 1,
                      note: "Owner adjustment",
                    });
                    load();
                  }}
                >
                  +
                </button>
              </span>
            </div>
          ))}
        </section>
        <section className="panel">
          <h2>
            <span id="staff"><Users size={17} /> Staff</span>
          </h2>
          <form
            className="compact-form"
            onSubmit={post(
              "/employees",
              () => emp,
              () =>
                setEmp({ name: "", email: "", password: "", role: "WAITER" }),
            )}
          >
            <input
              placeholder="Employee name"
              value={emp.name}
              onChange={(e) => setEmp({ ...emp, name: e.target.value })}
              required
            />
            <input
              type="email"
              placeholder="Email"
              value={emp.email}
              onChange={(e) => setEmp({ ...emp, email: e.target.value })}
              required
            />
            <input
              type="password"
              placeholder="Temporary password"
              value={emp.password}
              onChange={(e) => setEmp({ ...emp, password: e.target.value })}
              required
            />
            <select
              value={emp.role}
              onChange={(e) =>
                setEmp({
                  ...emp,
                  role: e.target.value,
                  branchId: undefined,
                  station: undefined,
                })
              }
            >
              <option>WAITER</option>
              <option>KITCHEN</option>
              <option>MANAGER</option>
            </select>
            {emp.role !== "MANAGER" && (
              <label>
                Assigned branch
                <select
                  value={emp.branchId || ""}
                  onChange={(e) =>
                    setEmp({ ...emp, branchId: e.target.value || undefined })
                  }
                >
                  <option value="">All branches</option>
                  {branches.map((b) => (
                    <option key={b._id} value={b._id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {emp.role === "KITCHEN" && (
              <label>
                Station
                <input
                  value={emp.station || ""}
                  onChange={(e) => setEmp({ ...emp, station: e.target.value })}
                />
              </label>
            )}
            <button className="primary">Add employee</button>
          </form>
          {staff.map((x) => (
            <div className="line" key={x._id || x.id}>
              <span>
                <b>{x.name}</b>
                <small>
                  {x.role} · {x.email}
                </small>
                {x.role !== "OWNER" && <div>
                  <small>Branch: {branches.find(b => b._id === x.branchId)?.name || "All branches"}</small>
                  <small>Login: <a href={loginUrl}>{loginUrl}</a></small>
                  <button onClick={async () => {
                    const branchName = branches.find(b => b._id === x.branchId)?.name || "All branches";
                    try {
                      await navigator.clipboard.writeText([
                        "QuickDine staff login", loginUrl, "Email: " + x.email, "Role: " + x.role,
                        "Branch: " + branchName, "For a new account, use the temporary password from your manager and choose your own password.",
                      ].join("\n"));
                      toast.success("Login instructions copied");
                    } catch { toast.error("Copy unavailable. Select the login details above."); }
                  }}>Copy login instructions</button>
                </div>}
                <TeamEdit api={api} staff={x} branches={branches} load={load} />
              </span>
            </div>
          ))}
        </section>
      </div>
    </Shell>
  );
}
function Billing() {
  const [orders, setO] = useState([]),
    [bills, setB] = useState([]);
  const [page,setPage] = useState(1), [next,setNext] = useState(false), [branches,setBranches] = useState([]);
  const [filters,setFilters] = useState(() => location.search.includes("outstanding=1") ? {outstanding:"1"} : {});
  const [view,setView] = useState(location.search.includes("outstanding=1") ? "history" : "tables");
  const [selected,select] = useState(null), [saving,setSaving] = useState(false);
  const [loading,setLoading] = useState(true), [failure,setFailure]=useState("");
  const [revision,refresh] = useState(0);
  const load = () => refresh(v => v+1);
  useEffect(() => { api.get("/branches").then(r=>setBranches(r.data)).catch(report); }, []);
  useEffect(() => {
    let current = true; setLoading(true); setFailure("");
    Promise.all([api.get("/billing/unbilled"),api.get("/bills",{params:{...filters,page}})])
      .then(([o,b])=>{ if(current){setO(o.data); setB(b.data.rows); setNext(b.data.hasNext);} }).catch(e=>{if(current)setFailure(e.response?.data?.message || "Could not load bills.");}).finally(()=>{if(current)setLoading(false);});
    return () => { current = false; };
  }, [filters,page,revision]);
  return (
    <Shell>
      <div className="title">
        <div>
          <p className="eyebrow">DEMO BILLING ONLY</p>
          <h1>Bills & splits</h1>
        </div>
        <ReceiptIndianRupee />
      </div>
      <div className="work-tabs">{[["tables","Open tables"],["history","Receipt history"]].map(([key,label])=>
        <button key={key} aria-pressed={view===key} onClick={()=>{setView(key);select(null);}}>{label}</button>)}</div>
      {failure && <p role="alert">{failure} <button onClick={load}>Retry</button></p>}
      {view==="tables" ? <section className="panel"><h2>Open table bills</h2>
        {!orders.length && <p>{loading?"Loading tables…":"No open table bills."}</p>}
        {orders.map(o=><div className="bill-summary" key={o._id}>
          <button className="receipt-row" aria-expanded={selected===o._id} onClick={()=>select(selected===o._id?null:o._id)}>
            <span><strong>Table {o.tableNumber || "—"}</strong><small>{o.count || 1} orders · {o.status}</small></span>
            <span><b>{cash(o.total)}</b><small>Outstanding</small></span></button>
          {selected===o._id && <div className="bill-detail">
            {o.rounds?.map(round=><section key={round.number}><b>{round.number}</b>
              {round.items.map((i,index)=><p key={index}>{i.quantity} × {i.name} · {i.portion || "Full"}</p>)}<strong>{cash(round.total)}</strong></section>)}
            <button className="primary" disabled={saving} onClick={async()=>{
              setSaving(true);
              try {const receipt=await api.post(`/bills/${o._id}`);setPage(1);setFilters({});setView("history");select(receipt.data._id);load();}
              catch(error){report(error);}finally{setSaving(false);}
            }}>{saving?"Saving…":"Close table & generate bill"}</button>
          </div>}
        </div>)}</section> : <section className="panel"><h2>Receipt history</h2>
        <details className="search-filters"><summary>Search and filters</summary>
        <form className="compact-form" onSubmit={e=>{
          e.preventDefault(); setPage(1);
          setFilters(Object.fromEntries([...new FormData(e.currentTarget)].filter(([,v])=>v)));
        }}>
          <label>Receipt date (IST)<input type="date" name="date"/></label>
          <label>Order number<input name="order" placeholder="QD-…"/></label>
          <label>Table number<input name="table"/></label>
          <label>Branch<select name="branch"><option value="">All assigned branches</option>
            {branches.map(b=><option key={b._id} value={b._id}>{b.name}</option>)}</select></label>
          <label><input name="outstanding" type="checkbox" value="1" defaultChecked={!!filters.outstanding}/> Outstanding bills only</label>
          <button>Search bills</button><button type="reset" onClick={e=>{e.preventDefault();const form=e.currentTarget.form;form.reset();form.elements.outstanding.checked=false;setFilters({});setPage(1);}}>Clear filters</button>
        </form></details>
        {bills.map((b) => {
          const order = b.order || orders.find((o) => o._id === b.orderId);
          return (
            order && (
              <div className="bill-summary" key={b._id}>
              <button className="receipt-row" aria-expanded={selected===b._id} onClick={()=>select(selected===b._id?null:b._id)}>
                <span><strong>{b.tableNumber ? "Table "+b.tableNumber : order.number}</strong><small>{order.number} · {new Date(b.createdAt).toLocaleDateString()}</small></span>
                <span><b>{cash(b.total)}</b><small>{b.paymentStatus}</small></span>
              </button>
              {selected===b._id && <Receipt
                key={b._id}
                api={api}
                reload={load}
                bill={b}
                order={order}
              />}</div>
            )
          );
        })}
        {!bills.length && (
          <Empty text="No receipts match this search." />
        )}
        <nav aria-label="Bill history pages"><button disabled={page===1} onClick={()=>setPage(page-1)}>Previous</button>
          <span> Page {page} </span><button disabled={!next} onClick={()=>setPage(page+1)}>Next</button></nav>
      </section>}
    </Shell>
  );
}
function Analytics() {
  return (
    <Shell>
      <Reports api={api} />
    </Shell>
  );
}
function Admin() { return <PlatformAdmin api={api} signOut={signOut} brand={<Brand/>}/>; }
function Customizer({ item, done, close }) {
  const options = item.portionOptions?.length ? item.portionOptions : [{name:"Full"}];
  const available = options.filter(p=>!item.soldOutPortions?.includes(p.name));
  const [portion, setP] = useState(
      available[1]?.name || available[0]?.name || "",
    ),
    [spice, setS] = useState(
      item.spiceLevels?.[1] || item.spiceLevels?.[0] || "Standard",
    ),
    [extras, setE] = useState([]);
  const price =
    roundMoney(
      item.price *
        (item.portionOptions?.find((x) => x.name === portion)?.multiplier || 1),
    ) +
    extras.reduce(
      (n, x) => n + (item.extras.find((e) => e.name === x)?.price || 0),
      0,
    );
  return (
    <div className="modal-backdrop">
      <section className="modal">
        <button className="close" onClick={close}>
          ×
        </button>
        <p className="eyebrow">CUSTOMIZE YOUR DISH</p>
        <h2>{item.name}</h2>
        <p>{item.description}</p>
        {item.allergens?.length > 0 && (
          <small>Allergens: {item.allergens.join(", ")}</small>
        )}
        <h3>Portion</h3>
        <div className="chips">
          {(item.portionOptions?.length
            ? item.portionOptions
            : [{ name: "Full" }]
          ).map((x) => (
            <button
              className={portion === x.name ? "active" : ""}
              onClick={() => setP(x.name)}
              key={x.name}
              disabled={item.soldOutPortions?.includes(x.name)}
            >
              {x.name}{item.soldOutPortions?.includes(x.name) && " · Sold out"}
            </button>
          ))}
        </div>
        <h3>Spice level</h3>
        <div className="chips">
          {(item.spiceLevels?.length ? item.spiceLevels : ["Standard"]).map(
            (x) => (
              <button
                className={spice === x ? "active" : ""}
                onClick={() => setS(x)}
                key={x}
              >
                {x}
              </button>
            ),
          )}
        </div>
        {item.extras?.length > 0 && (
          <>
            <h3>Extras</h3>
            {item.extras.map((x) => (
              <label className="checkline" key={x.name}>
                <input
                  type="checkbox"
                  checked={extras.includes(x.name)}
                  onChange={() =>
                    setE(
                      extras.includes(x.name)
                        ? extras.filter((e) => e !== x.name)
                        : [...extras, x.name],
                    )
                  }
                />
                {x.name} <b>+{cash(x.price)}</b>
              </label>
            ))}
          </>
        )}
        <button
          className="primary"
          disabled={!portion}
          onClick={() =>
            done({
              portion,
              spiceLevel: spice,
              extraNames: extras,
              displayPrice: price,
            })
          }
        >
          Add · {cash(price)}
        </button>
      </section>
    </div>
  );
}
const roundMoney = (value) => Math.round((value + Number.EPSILON) * 100) / 100;
function Customer() {
  const { token } = useParams();
  return <TableMenu key={token} token={token}/>;
}
function TableMenu({token}) {
  const feed=useLiveStatus();
  const [syncError,setSyncError]=useState(false), [requesting,setRequesting]=useState("");
  const [draft] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem("qd_cart_"+token)) || {}; } catch { return {}; }
  }),
    [data, setD] = useState(),
    [menuError, setMenuError] = useState(""),
    [cart, setC] = useState(draft.cart || []),
    [cat, setCat] = useState("All"),
    [search, setSearch] = useState(""),
    [selected, setSelected] = useState(),
    [order, setOrder] = useState(() =>
      JSON.parse(sessionStorage.getItem("qd_order_" + token) || "null"),
    ),
    [drawer, setDrawer] = useState(false),
    [guest, setGuest] = useState(""),
    [couponCode, setCouponCode] = useState(draft.couponCode || ""),
    [coupon, setCoupon] = useState(draft.coupon || null),
    [couponError, setCouponError] = useState(""),
    [checkingCoupon, setCheckingCoupon] = useState(false),
    [sending, setSending] = useState(false),
    [retryKey, setRetryKey] = useState(draft.retryKey || crypto.randomUUID()),
    [quiz, setQuiz] = useState(),
    [review, setReview] = useState({ rating: 5, comment: "" });
  useEffect(() => {
    try {
      if (cart.length) sessionStorage.setItem("qd_cart_"+token, JSON.stringify({cart:cart.map(({image,...item})=>item),coupon,couponCode,retryKey}));
      else sessionStorage.removeItem("qd_cart_"+token);
    } catch { /* Storage can be unavailable in private browsing. */ }
  }, [cart,coupon,couponCode,retryKey,token]);
  useEffect(() => {
    api
      .get(`/public/menu/${token}`)
      .then((r) => setD(r.data))
      .catch((e) =>
        setMenuError(e.response?.data?.message || "Could not open menu"),
      );
  }, [token]);
  useEffect(() => {
    if (!order?._id || !order.trackingToken) return;
    const s = io(origin, {
      auth: { orderId: order._id, trackingToken: order.trackingToken },
    });
    feed.listen(s);
    let active=true;
    const sync = () =>
      api
        .get("/public/orders/" + order._id, {
          headers: { "x-tracking-token": order.trackingToken },
        })
        .then((r) => {if(active){feed.received();setSyncError(false);setOrder(o=>o?._id===order._id?{...o,...r.data}:o);}})
        .catch(()=>{if(active)setSyncError(true);});
    s.on("connect", sync);
    s.on("bill:updated", sync);
    s.on("order:updated", (change) => setOrder((o) => ({ ...o, ...change })));
    const refresh = setInterval(sync, 20000);
    return () => {active=false;clearInterval(refresh); s.disconnect();};
  }, [order?._id]);
  const add = (item, choice) => {
    setC((c) => [
      ...c,
      { ...item, ...choice, quantity: 1, key: crypto.randomUUID() },
    ]);
    setSelected(null);
  };
  const applyCoupon = async (code = couponCode) => {
    setCheckingCoupon(true);
    setCouponError("");
    try {
      const result = await api.post(`/public/coupon/${token}`, { code: code.trim() });
      setCoupon(result.data);
      setCouponCode(result.data.code);
    } catch (e) {
      setCouponError(e.response?.data?.message || "Could not check this code. Try again.");
    } finally {
      setCheckingCoupon(false);
    }
  };
  const place = async () => {
    if (sending) return;
    setSending(true);
    try {
      const r = await api.post(`/public/orders/${token}`, {
        items: cart.map((x) => ({
          menuItemId: x._id,
          quantity: x.quantity,
          extraNames: x.extraNames,
          portion: x.portion,
          spiceLevel: x.spiceLevel,
        })),
        guestName: guest,
        couponCode: coupon?.code,
        idempotencyKey: retryKey,
      });
      keepOrder(token, r.data);
      sessionStorage.setItem("qd_order_" + token, JSON.stringify(r.data));
      setOrder(r.data);
      setC([]);
      setCoupon(null);
      setCouponCode("");
      setCouponError("");
      setDrawer(false);
      setRetryKey(crypto.randomUUID());
    } catch (e) {
      toast.error(e.response?.data?.message || "Could not place order");
    } finally {
      setSending(false);
    }
  };
  const service = async type => {
    if(requesting)return;
    setRequesting(type);
    try {await api.post(`/public/service/${token}`,{type});toast.success(type+" request sent");}
    catch(e){report(e);}finally{setRequesting("");}
  };
  if (!data)
    return menuError ? (
      <main className="center">
        <section>
          <h2>Menu unavailable</h2>
          <p>{menuError}</p>
          <button onClick={() => location.reload()}>Retry</button>
        </section>
      </main>
    ) : (
      <Loading />
    );
  const categories = ["All", ...new Set(data.items.map((x) => x.category))],
    visible = data.items.filter(
      (i) =>
        (cat === "All" || i.category === cat) &&
        i.name.toLowerCase().includes(search.toLowerCase()),
    ),
    total = roundMoney(cart.reduce((n, x) => n + roundMoney(x.displayPrice * x.quantity), 0)),
    shortfall = roundMoney(Math.max(0, (coupon?.minimumSubtotal || 0) - total)),
    discount = shortfall ? 0 : roundMoney(total * (coupon?.percentage || 0) / 100),
    baseTax = roundMoney(total * data.restaurant.taxRate / 100),
    tax = total ? roundMoney(baseTax * (total - discount) / total) : 0,
    states = ["Pending", "Accepted", "Preparing", "Ready", "Served"];
  return (
    <main className="menu">
      <header>
        <div className="brand">
          <img src={data.restaurant.logoUrl || "/quickdine-emblem.png"} />
          <span>{data.restaurant.name}</span>
        </div>
        <button className="service-call" disabled={!!requesting} onClick={()=>service("Waiter")}>{requesting==="Waiter"?"Sending…":"Call waiter"}</button>
        <small>Table {data.table.number}</small>
      </header>
      {order ? (
        <section className="confirmation">
          <Check size={42} />
          <h1>{{Pending:"Order received",Accepted:"Your order is accepted",Preparing:"Your food is cooking",Ready:"Your food is ready",Served:"Your meal has been served",Completed:"Your visit is complete",Cancelled:"Order cancelled"}[order.status]}</h1>
          <p>{order.number} · Table {data.table.number}</p><LiveStatus feed={feed} error={syncError}/>
          <div className="tracker">
            {states.map((s) => (
              <span
                className={
                  states.indexOf(s) <= states.indexOf(order.status)
                    ? "done"
                    : ""
                }
                key={s}
              >
                {s}
              </span>
            ))}
          </div>
          {["Pending","Accepted","Preparing"].includes(order.status) && <p>
            Estimated kitchen time ·{" "}
            {Math.max(
              1,
              ...(order.items || []).map((i) => i.prepMinutes || 15),
            )}{" "}
            min
          </p>}
          {order.bill && (
            <p>
              Bill {cash(order.bill.total)} · {order.bill.paymentStatus}
            </p>
          )}
          {!order.bill && order.sittingTotal != null && <p>Running table total · {cash(order.sittingTotal)}</p>}
          <div className="tracking-actions">          <button
            className="primary"
            onClick={() => {
              sessionStorage.removeItem("qd_order_" + token);
              setOrder(null);
            }}
          >
            {["Served","Completed"].includes(order.status) ? "Order more" : "Back to menu"}
          </button>
            {["Ready","Served","Completed"].includes(order.status) && !order.bill && <button disabled={!!requesting} onClick={()=>service("Bill")}>{requesting==="Bill"?"Sending…":"Request bill"}</button>}
          </div>
          {["Served", "Completed"].includes(order.status) && (
            <div className="review">
              <h3>How was your meal?</h3>
              <select
                value={review.rating}
                onChange={(e) =>
                  setReview({ ...review, rating: Number(e.target.value) })
                }
              >
                {[5, 4, 3, 2, 1].map((x) => (
                  <option key={x} value={x}>
                    {x} stars
                  </option>
                ))}
              </select>
              <textarea
                placeholder="Share feedback"
                value={review.comment}
                onChange={(e) =>
                  setReview({ ...review, comment: e.target.value })
                }
              />
              <button
                onClick={async () => {
                  try {
                    await api.post(`/public/reviews/${token}`, {
                      orderId: order._id,
                      trackingToken: order.trackingToken,
                      ...review,
                    });
                    toast.success("Thank you for your feedback");
                  } catch (e) {
                    toast.error(
                      e.response?.data?.message || "Review unavailable",
                    );
                  }
                }}
              >
                Submit review
              </button>
            </div>
          )}

        </section>
      ) : (
        <>
          <section className="menu-hero">
            <small>
              {[data.restaurant.address, data.restaurant.hours]
                .filter(Boolean)
                .join(" · ")}
            </small>
            <p className="eyebrow">SMART DINING</p>
            <h1>What are you craving?</h1>
            <input
              placeholder="Search the menu"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div className="chips">
              {categories.map((c) => (
                <button
                  key={c}
                  className={cat === c ? "active" : ""}
                  onClick={() => setCat(c)}
                >
                  {c}
                </button>
              ))}
            </div>
          </section>
          <div className="food-grid">
            {visible.map((i) => (
              <article className="food" key={i._id}>
                <div className="food-photo">
                  {i.image ? <img src={i.image} /> : <Utensils />}
                </div>
                <div>
                  <div className="food-name">
                    <h3>{i.name}</h3>
                    {i.vegetarian && <span className="veg">VEG</span>}
                  </div>
                  <p>{i.description || "Freshly prepared with care."}</p>
                  <small>
                    {i.allergens?.length
                      ? `Allergens: ${i.allergens.join(", ")}`
                      : ""}
                  </small>
                  <div className="food-bottom">
                    <b>{cash(i.price)}</b>
                    <button aria-label={"Choose "+i.name} disabled={!!i.soldOutPortions?.length && i.soldOutPortions.length === (i.portionOptions?.length || 1)} onClick={() => setSelected(i)}>
                      {i.soldOutPortions?.length === (i.portionOptions?.length || 1) ? "Sold out" : <Plus size={17} />}
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
          <GuestHistory
            token={token}
            onSelect={(o) => {
              setOrder(o);
              sessionStorage.setItem("qd_order_" + token, JSON.stringify(o));
            }}
          />
          <section className="service">
            <span>Need something?</span>
            {["Waiter", "Water", "Napkins", "Bill"].map((x) => (
              <button key={x} onClick={() => service(x)}>
                {x}
              </button>
            ))}
            <button
              onClick={async () =>
                setQuiz((await api.get("/public/quiz")).data)
              }
            >
              Spice quiz
            </button>
          </section>
          {cart.length > 0 && (
            <div className="cartbar">
              <span>
                <ShoppingBag size={18} />
                {cart.reduce((s, x) => s + x.quantity, 0)} items · {cash(total)}
              </span>
              <button onClick={() => setDrawer(true)}>Review cart</button>
            </div>
          )}
          {drawer && (
            <div className="modal-backdrop">
              <section className="modal" role="dialog" aria-label="Cart">
                <h2>Your cart</h2>
                {cart.map((x) => (
                  <div className="line" key={x.key}>
                    <span>
                      {x.name}
                      <small>
                        {x.portion} · {x.spiceLevel} · {x.extraNames.join(", ")}
                      </small>
                      {cash(x.displayPrice * x.quantity)}
                    </span>
                    <span>
                      {[-1, 1].map((v) => (
                        <button
                          disabled={sending || (v === 1 && x.quantity >= 20)}
                          key={v}
                          onClick={() => {
                            setRetryKey(crypto.randomUUID());
                            setC((c) =>
                              c
                                .map((i) =>
                                  i.key === x.key
                                    ? { ...i, quantity: i.quantity + v }
                                    : i,
                                )
                                .filter((i) => i.quantity),
                            );
                          }}
                        >
                          {v === 1 ? "+" : "−"}
                        </button>
                      ))}{" "}
                      × {x.quantity}
                    </span>
                  </div>
                ))}
                <label>
                  Guest name (optional)
                  <input
                    value={guest}
                    onChange={(e) => setGuest(e.target.value)}
                  />
                </label>
                <label htmlFor="cart-coupon">Offer coupon (optional)</label>
                {!!data.offers?.length && <section><h3>Available offers</h3>
                  {data.offers.map(offer => <div key={offer.code} className="line">
                    <span><b>{offer.code} · {offer.percentage}% off</b>
                      <small>Minimum {cash(offer.minimumSubtotal || 0)} before tax
                        {total < offer.minimumSubtotal && ` · Add ${cash(offer.minimumSubtotal-total)} more`}</small></span>
                    <button disabled={sending || checkingCoupon || coupon?.code === offer.code}
                      onClick={() => applyCoupon(offer.code)}>{coupon?.code === offer.code ? "Applied" : "Use offer"}</button>
                  </div>)}</section>}
                <div className="line">
                  <input id="cart-coupon" placeholder="Enter coupon code" maxLength={24}
                    disabled={sending || checkingCoupon || !!coupon} value={couponCode}
                    onChange={(e) => { setCouponCode(e.target.value); setCouponError(""); }} />
                  {coupon ? <button disabled={sending} onClick={() => {
                    setCoupon(null); setCouponCode(""); setRetryKey(crypto.randomUUID());
                  }}>Remove</button> : <button disabled={checkingCoupon || sending || !couponCode.trim()} onClick={() => applyCoupon()}>
                    {checkingCoupon ? "Checking…" : "Apply"}
                  </button>}
                </div>
                {couponError && <p role="alert">{couponError}</p>}
                <p>Subtotal {cash(total)}</p>
                {coupon && <p role="status">{shortfall
                  ? `Add ${cash(shortfall)} more for ${coupon.code} (minimum ${cash(coupon.minimumSubtotal)} before tax), or remove the coupon.`
                  : `${coupon.code} · ${coupon.percentage}% off · −${cash(discount)}`}</p>}
                <p>Tax {cash(tax)} · <strong>Total {cash(total - discount + tax)}</strong></p>
                <button
                  disabled={sending || checkingCoupon || shortfall > 0 || (!coupon && !!couponCode.trim()) || !cart.length}
                  className="primary"
                  onClick={place}
                >
                  {sending ? "Placing order…" : "Place order"}
                </button>
                <button disabled={sending} onClick={() => setDrawer(false)}>
                  Continue browsing
                </button>
              </section>
            </div>
          )}
          {selected && (
            <Customizer
              item={selected}
              close={() => setSelected(null)}
              done={(choice) => add(selected, choice)}
            />
          )}{" "}
          {quiz && (
            <SpiceQuiz
              questions={quiz}
              token={token}
              api={api}
              close={() => setQuiz(null)}
            />
          )}
        </>
      )}
    </main>
  );
}
const management = ["OWNER", "MANAGER"];
const pages = {
  "/dashboard": { roles: management, label: "Overview" },
  "/manage": { roles: management, label: "Menu & tables" },
  "/operations": { roles: management, label: "Operations" },
  "/analytics": { roles: management, label: "Reports" },
  "/kitchen": { roles: [...management, "KITCHEN"], label: "Kitchen" },
  "/waiter": { roles: [...management, "WAITER"], label: "Waiter desk" },
  "/billing": { roles: [...management, "WAITER"], label: "Billing" },
  "/admin": { roles: ["SUPER_ADMIN"], label: "Platform" },
};
function App() {
  const { pathname } = useLocation();
  const { role, mustChangePassword } = JSON.parse(localStorage.getItem("qd_user") || "{}");
  if (pages[pathname] && mustChangePassword) return <Navigate to="/first-password" replace />;
  if (
    pages[pathname] &&
    (!localStorage.getItem("qd_token") || !pages[pathname].roles.includes(role))
  )
    return <Navigate to="/login" replace />;
  const routes = <Routes>
        <Route path="/first-password" element={mustChangePassword && localStorage.getItem("qd_token") ? <FirstPassword /> : <Navigate to="/login" replace />} />
        <Route path="/forgot" element={<Recovery api={api} />} />
        <Route path="/reset" element={<Recovery api={api} reset />} />
        <Route path="/" element={<Auth />} />
        <Route path="/login" element={<Auth />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/manage" element={<Manage />} />
        <Route path="/operations" element={<Operations />} />
        <Route path="/billing" element={<Billing />} />
        <Route path="/analytics" element={<Analytics />} />
        <Route
          path="/kitchen"
          element={
            <Shell>
              <Kitchen api={api} origin={origin} />
            </Shell>
          }
        />
        <Route
          path="/waiter"
          element={
            <Shell>
              <Floor
                api={api}
                origin={origin}
                manager={["OWNER", "MANAGER"].includes(role)}
              />
            </Shell>
          }
        />
        <Route path="/admin" element={<Admin />} />
        <Route path="/menu/:token" element={<Customer />} />
      </Routes>;
  return <><Toaster position="top-right"/>{pages[pathname] && role !== "SUPER_ADMIN"
    ? <RestaurantProvider api={api}>{routes}</RestaurantProvider> : routes}</>;
}
createRoot(document.getElementById("root")).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);
