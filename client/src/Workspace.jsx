import {Photo} from "./Photo";
import {RestaurantIdentity,useRestaurant} from "./RestaurantIdentity";
import { Coupons } from "./Coupons";
import { Categories } from "./Extras";
import React, { useEffect, useState } from "react";
import toast from "react-hot-toast";
export const cash = (n) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
    n || 0,
  );
export const report = (e) =>
  toast.error(e.response?.data?.message || e.message);
const fresh = {
  name: "",
  category: "Main course",
  price: 100,
  description: "",
  image: "",
  available: true,
  vegetarian: true,
  station: "Curry",
  prepMinutes: 15,
  allergens: [],
  spiceLevels: ["Mild", "Medium", "Hot"],
  portionOptions: [{ name: "Full", multiplier: 1 }],
  extras: [],
  recipe: [],
  branchId: "",
};
function Pairs({ rows, onChange, field, numberKey, options }) {
  const update = (i, k, v) =>
    onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <div>
      {rows.map((r, i) => (
        <div className="pair" key={i}>
          {options ? (
            <select
              aria-label="Ingredient"
              value={r[field]}
              onChange={(e) => update(i, field, e.target.value)}
            >
              {options.map((o) => (
                <option key={o._id} value={o._id}>
                  {o.name} ({o.unit})
                </option>
              ))}
            </select>
          ) : (
            <input
              aria-label="Name"
              required
              value={r[field]}
              onChange={(e) => update(i, field, e.target.value)}
            />
          )}
          <input
            aria-label={numberKey}
            type="number"
            step="any"
            min="0"
            required
            value={r[numberKey]}
            onChange={(e) => update(i, numberKey, e.target.value)}
          />
          <button
            type="button"
            onClick={() => onChange(rows.filter((_, j) => i !== j))}
          >
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        disabled={options && !options.length}
        onClick={() =>
          onChange([
            ...rows,
            { [field]: options ? options[0]._id : "", [numberKey]: 1 },
          ])
        }
      >
        Add row
      </button>
    </div>
  );
}
export function Catalog({ api }) {
  const {setRestaurant}=useRestaurant();
  const [db, setDb] = useState(),
    [error, setError] = useState(""),
    [f, set] = useState(fresh),
    [profile, setProfile] = useState(),
    [tab, setTab] = useState(() => new URLSearchParams(location.search).get("tab") === "tables" ? "Tables" : "Dishes"),
    [qr, setQr] = useState();
  const load = async () => {
    try {
      const entries = await Promise.all(
        ["menu", "inventory", "tables", "branches", "profile"].map(
          async (k) => [k, (await api.get("/" + k)).data],
        ),
      );
      const d = Object.fromEntries(entries);
      setDb(d);
      setProfile(d.profile);
      setError("");
    } catch (e) {
      setError(e.message);
    }
  };
  useEffect(() => {
    load();
  }, []);
  const field = (k, v) => set({ ...f, [k]: v });
  if (!db)
    return (
      <p>
        {error || "Loading menu…"}{" "}
        {error && <button onClick={load}>Retry</button>}
      </p>
    );
  const branchOptions = (
    <>
      <option value="">Shared / main location</option>
      {db.branches.map((b) => (
        <option key={b._id} value={b._id}>
          {b.name}
        </option>
      ))}
    </>
  );
  return (
    <>
      <h1>Menu & restaurant</h1>
      <div className="chips">
        {["Dishes", "Categories", "Tables", "Profile", "Coupons"].map((t) => (
          <button
            key={t}
            className={tab === t ? "active" : ""}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === "Dishes" && (
        <div className="manage-grid">
          <section className="panel">
            <h2>Menu</h2>
            <button onClick={() => set(fresh)}>New dish</button>
            {db.menu.map((i) => (
              <div className="line" key={i._id}>
                <span>
                  {i.name}
                  <small>
                    {cash(i.price)} · {i.available ? "Available" : "Sold out"}
                  </small>
                </span>
                <button onClick={() => set({ ...fresh, ...i })}>Edit</button>
              </div>
            ))}
          </section>
          <form
            className="panel"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const d = {
                  ...f,
                  price: Number(f.price),
                  prepMinutes: Number(f.prepMinutes),
                  portionOptions: f.portionOptions.map(p => ({...p, multiplier:Number(p.multiplier)})),
                  extras: f.extras.map(x => ({...x, price:Number(x.price)})),
                  recipe: f.recipe.map(r => ({...r, quantity:Number(r.quantity)})),
                  allergens: f.allergens.map((x) => x.trim()).filter(Boolean),
                  spiceLevels: f.spiceLevels
                    .map((x) => x.trim())
                    .filter(Boolean),
                  branchId: f.branchId || null,
                };
                await (f._id
                  ? api.patch("/menu/" + f._id, d)
                  : api.post("/menu", d));
                set(fresh);
                await load();
                toast.success("Dish saved");
              } catch (err) {
                report(err);
              }
            }}
          >
            <h2>{f._id ? "Edit dish" : "New dish"}</h2>
            {[
              "name",
              "category",
              "description",
              "price",
              "station",
              "prepMinutes",
            ].map((k) => (
              <label key={k}>
                {k === "prepMinutes" ? "Preparation time (minutes)" : k}
                <input
                  required={k !== "description"}
                  type={
                    ["price", "prepMinutes"].includes(k) ? "number" : "text"
                  }
                  step="any"
                  value={f[k] ?? ""}
                  onChange={(e) => field(k,e.target.value)}
                />
              </label>
            ))}
            <label>
              Location
              <select
                value={f.branchId || ""}
                onChange={(e) => field("branchId", e.target.value)}
              >
                {branchOptions}
              </select>
            </label>
            {["available", "vegetarian"].map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={!!f[k]}
                  onChange={(e) => field(k, e.target.checked)}
                />{" "}
                {k}
              </label>
            ))}
            {["allergens", "spiceLevels"].map((k) => (
              <label key={k}>
                {k} (comma separated)
                <input
                  value={f[k].join(",")}
                  onChange={(e) =>
                    field(
                      k,
                      e.target.value.split(",").map((x) => x.trimStart()),
                    )
                  }
                />
              </label>
            ))}
            <Photo
              label="Dish photo"
              value={f.image}
              onChange={(v) => field("image", v)}
            />
            {[
              [
                "Portions and price multipliers",
                "portionOptions",
                "name",
                "multiplier",
              ],
              ["Extras and prices", "extras", "name", "price"],
              [
                "Ingredients per full portion",
                "recipe",
                "ingredientId",
                "quantity",
              ],
            ].map(([title, k, key, n]) => (
              <fieldset key={k}>
                <legend>{title}</legend>
                <Pairs
                  rows={f[k]}
                  onChange={(v) => field(k, v)}
                  field={key}
                  numberKey={n}
                  options={k === "recipe" ? db.inventory : undefined}
                />
              </fieldset>
            ))}
            <button className="primary">Save dish</button>
            {f._id && (
              <button
                type="button"
                onClick={async () => {
                  if (window.confirm("Remove " + f.name + " from the menu?"))
                    try {
                      await api.delete("/menu/" + f._id);
                      set(fresh);
                      await load();
                    } catch (e) {
                      report(e);
                    }
                }}
              >
                Delete dish
              </button>
            )}
          </form>
        </div>
      )}
      {tab === "Coupons" && <Coupons api={api} />}
      {tab === "Categories" && <Categories api={api} />}
      {tab === "Tables" && (
        <section className="panel">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget,
                d = Object.fromEntries(new FormData(form));
              try {
                await api.post("/tables", {
                  ...d,
                  branchId: d.branchId || null,
                });
                form.reset();
                await load();
              } catch (err) {
                report(err);
              }
            }}
          >
            <label>
              Table number
              <input name="number" required />
            </label>
            <label>
              Branch<select name="branchId">{branchOptions}</select>
            </label>
            <button className="primary">Create table</button>
          </form>
          {db.tables.map((t) => (
            <div className="line" key={t._id}>
              <b>Table {t.number}</b>
              <span>
                {db.branches.find((b) => b._id === t.branchId)?.name ||
                  "Main location"}
              </span>
              <button
                onClick={async () => {
                  try {
                    await api.patch("/tables/" + t._id, { active: !t.active });
                    await load();
                  } catch (e) {
                    report(e);
                  }
                }}
              >
                {t.active ? "Deactivate" : "Activate"}
              </button>
              <button
                onClick={async () => {
                  try {
                    setQr((await api.get("/tables/" + t._id + "/qr")).data);
                  } catch (e) {
                    report(e);
                  }
                }}
              >
                QR code
              </button>
            </div>
          ))}
          {qr && (
            <div className="qr receipt">
              <h2>Table {qr.table}</h2>
              <img src={qr.image} alt="Table menu QR code" />
              <a href={qr.url}>Open menu</a>
              <a download={"Table-" + qr.table + ".png"} href={qr.image}>
                Download
              </a>
              <button onClick={() => window.print()}>Print QR</button>
            </div>
          )}
        </section>
      )}
      {tab === "Profile" && (
        <form
          className="panel"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const {data}=await api.patch("/profile", {...profile,taxRate:Number(profile.taxRate || 0)});
              setRestaurant({name:data.name,image:data.logoUrl || ""});
              toast.success("Restaurant updated");
            } catch (err) {
              report(err);
            }
          }}
        >
          <header className="restaurant-profile">
            <RestaurantIdentity/>
          </header>
          {["name", "phone", "address", "hours", "taxRate"].map((k) => (
            <label key={k}>
              {k}
              <input
                value={profile[k] ?? ""}
                type={k === "taxRate" ? "number" : "text"}
                step="any"
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    [k]: e.target.value,
                  })
                }
              />
            </label>
          ))}
          <Photo label="Restaurant logo" value={profile.logoUrl} onChange={logoUrl=>setProfile(p=>({...p,logoUrl}))}/>
          {profile.logoUrl && <button type="button" onClick={()=>setProfile(p=>({...p,logoUrl:""}))}>Remove logo</button>}
          <button className="primary">Save settings</button>
        </form>
      )}
    </>
  );
}
function PaymentCorrection({ bill, method, api, reload }) {
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    try {
      await api.post("/bills/"+bill._id+"/payment-corrections", {
        method: fields.get("method"), reason: fields.get("reason").trim(),
        revision: bill.paymentCorrections?.length || 0,
      });
      form.reset();
      reload();
      toast.success("Payment correction recorded");
    } catch (error) {
      if (error.response?.status === 409) reload();
      report(error);
    } finally { setBusy(false); }
  }
  return <details><summary>Correct payment method</summary>
    <form onSubmit={submit}>
      <p>Currently recorded as {method}.</p>
      <label>Correct method<select aria-label="Correct method" name="method" defaultValue="" required><option value="" disabled>Select method</option>
        {["Cash","UPI","Card","Other"].filter(value=>value!==method).map(value=><option key={value}>{value}</option>)}</select></label>
      <label>Reason for correction<input name="reason" required pattern=".*\S.*" maxLength={300} /></label>
      <button disabled={busy}>Record correction</button>
    </form></details>;
}
export function Receipt({ bill, order, api, reload }) {
  const corrections = bill.paymentCorrections || [];
  const currentMethod = corrections.at(-1)?.to || bill.paymentMethod;
  const role = JSON.parse(localStorage.getItem("qd_user") || "{}").role;
  const [f, set] = useState(() => ({
    splitType: bill.splitType || "None",
    splitCount: Math.max(bill.splitCount || 2, 2),
    assignments: order.items.map((_, i) => bill.assignments?.[i] ?? 0),
    discount: bill.discount || 0,
    couponCode: bill.couponCode || "",
    paymentStatus: bill.paymentStatus,
    paymentMethod: bill.paymentMethod || "",
  }));
  const update = (k, v) => set({ ...f, [k]: v });
  return (
    <section className="panel">
      <article className="receipt">
        <header className="receipt-heading"><RestaurantIdentity imageOnly/>
          {bill.restaurantName && <h2>{bill.restaurantName}</h2>}
          {bill.receiptAddress && <address>{bill.receiptAddress}</address>}
          <strong>Receipt · {order.number}</strong>
          {bill.tableNumber && <p>Table {bill.tableNumber} · {new Date(bill.createdAt).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})} IST</p>}
          {bill.orderNumbers?.length > 1 && <small>Orders: {bill.orderNumbers.join(", ")}</small>}
        </header>
        <small>Demo payment record</small>
        {order.items.map((i) => (
          <div className="line" key={i._id}>
            {i.quantity} × {i.name} ({i.portion || "Full"})
            <b>
              {cash(
                i.quantity *
                  (i.price + i.extras.reduce((s, e) => s + e.price, 0)),
              )}
            </b>
          </div>
        ))}
        <p>
          Subtotal {cash(bill.subtotal)} · Discount {cash(bill.discount)} · Tax{" "}
          {cash(bill.tax)}
        </p>
        <b>
          Total {cash(bill.total)} · {bill.paymentStatus}
        </b>
        {bill.paymentStatus === "Paid" && <p>Payment method: {currentMethod}
          {corrections.length > 0 && <small>Originally recorded as {bill.paymentMethod}</small>}</p>}
        {bill.shares?.map((v, i) => (
          <p key={i}>
            Guest {i + 1} · {cash(v)}
          </p>
        ))}
        <button
          className="print-btn"
          onClick={(e) => {
            const receipt = e.currentTarget.closest("article");
            receipt.classList.add("printing");
            window.print();
            receipt.classList.remove("printing");
          }}
        >
          Print receipt
        </button>
      </article>
      {bill.paymentStatus !== "Paid" && <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api.patch("/bills/" + bill._id, {
              ...f,
              discount: Number(f.discount || 0),
              paymentMethod: f.paymentMethod || undefined,
              splitCount: f.splitType === "None" ? 1 : Number(f.splitCount),
            });
            await reload();
            toast.success("Demo record saved");
          } catch (err) {
            report(err);
          }
        }}
      >
        <label>
          Discount ₹
          <input
            type="number"
            min="0"
            max={order.subtotal}
            step=".01"
            value={f.discount}
            onChange={(e) => update("discount", e.target.value)}
          />
        </label>
        <label>
          Split
          <select
            value={f.splitType}
            onChange={(e) => update("splitType", e.target.value)}
          >
            {["None", "Equal", "By items"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        {f.splitType !== "None" && (
          <label>
            Guests
            <input
              type="number"
              min="2"
              max="20"
              required
              value={f.splitCount}
              onChange={(e) => update("splitCount", e.target.value)}
            />
          </label>
        )}
        {f.splitType === "By items" &&
          order.items.map((line, i) => (
            <label key={line._id}>
              {line.name}
              <select
                value={f.assignments[i]}
                onChange={(e) =>
                  update(
                    "assignments",
                    f.assignments.map((n, j) =>
                      i === j ? Number(e.target.value) : n,
                    ),
                  )
                }
              >
                {Array.from(
                  { length: Math.min(20, Math.max(0, f.splitCount)) },
                  (_, n) => (
                    <option value={n} key={n}>
                      Guest {n + 1}
                    </option>
                  ),
                )}
              </select>
            </label>
          ))}
        {[
          ["paymentStatus", ["Unpaid", "Pending", "Paid"]],
          ["paymentMethod", ["", "Cash", "UPI", "Card", "Other"]],
        ].map(([k, values]) => (
          <label key={k}>
            {k}
            <select aria-label={k === "paymentStatus" ? "Payment status" : "Payment method"} value={f[k]} onChange={(e) => update(k, e.target.value)}>
              {values.map((x) => (
                <option value={x} key={x}>
                  {x || "Select method"}
                </option>
              ))}
            </select>
          </label>
        ))}
        <label>
          Coupon code (optional)
          <input
            value={f.couponCode}
            onChange={(e) => update("couponCode", e.target.value)}
          />
        </label>
        <button className="primary">Save demo bill</button>
      </form>}
      {bill.paymentStatus === "Paid" && ["OWNER","MANAGER"].includes(role) &&
        <PaymentCorrection key={bill._id+"-"+corrections.length} bill={bill} method={currentMethod} api={api} reload={reload}/>}
      <details>
        <summary>Payment history</summary>
        {bill.history?.map((h, i) => (
          <p key={i}>
            {new Date(h.date).toLocaleString()} · {h.actor} · {h.status}{" "}
            {h.method}
          </p>
        ))}
        {corrections.map(entry=><p key={entry._id}>
          {new Date(entry.date).toLocaleString()} · {entry.actor} ({entry.role}) · {entry.from} → {entry.to}<br/>{entry.reason}
        </p>)}
      </details>
    </section>
  );
}
