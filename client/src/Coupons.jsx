import React, { useState, useEffect } from "react";
import { report } from "./Workspace";
function OfferTerms({ branches, coupon = {} }) {
  return <>
    <label>Start date (IST)<input type="date" name="startsOn" defaultValue={coupon.startsOn || ""}/></label>
    <label>End date (IST)<input type="date" name="endsOn" defaultValue={coupon.endsOn || ""}/></label>
    <label>Applicable branch<select name="branchId" defaultValue={coupon.branchId || ""}>
      <option value="">All branches</option>{branches.map(b => <option key={b._id} value={b._id}>{b.name}</option>)}
    </select></label>
  </>;
}
function schedule(form) {
  return Object.fromEntries(["startsOn","endsOn","branchId"].map(k => [k, form.get(k) || null]));
}
export function Coupons({ api }) {
  const [list, set] = useState([]);
  const [branches, setBranches] = useState([]);
  const load = () =>
    api
      .get("/coupons")
      .then((r) => set(r.data))
      .catch(report);
  useEffect(() => {
    load();
    api.get("/branches").then(r => setBranches(r.data)).catch(report);
  }, []);
  return (
    <section className="panel">
      <h2>Bill coupons</h2>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget,
            data = Object.fromEntries(new FormData(form));
          try {
            await api.post("/coupons", {
              code: data.code,
              percentage: Number(data.percentage),
              minimumSubtotal: Number(data.minimumSubtotal),
              schedule: schedule(new FormData(form)),
            });
            form.reset();
            await load();
          } catch (err) {
            report(err);
          }
        }}
      >
        <label>
          Coupon code
          <input required name="code" pattern="[a-zA-Z0-9-]{2,24}" />
        </label>
        <label>
          Discount (%)
          <input required name="percentage" type="number" min="1" max="100" />
        </label>
        <label>
          Minimum order before tax (₹)
          <input name="minimumSubtotal" type="number" min="0" step="0.01" defaultValue="0" required />
        </label>
        <OfferTerms branches={branches}/><button>Create coupon</button>
      </form>
      {list.map((c) => (
        <div className="line" key={c._id}>
          {c.code} · {c.percentage}%
          <form onSubmit={async (e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const minimumSubtotal = Number(form.get("minimumSubtotal"));
            try {
              await api.patch("/coupons/" + c._id, { minimumSubtotal, schedule:schedule(form) });
              await load();
            } catch (err) { report(err); }
          }}>
            <label>Minimum order before tax (₹)
              <input name="minimumSubtotal" type="number" min="0" step="0.01" required defaultValue={c.minimumSubtotal || 0} />
            </label>
            <OfferTerms key={branches.length} branches={branches} coupon={c}/><button>Save offer</button>
          </form>
          <button
            onClick={async () => {
              try {
                await api.patch("/coupons/" + c._id, { active: !c.active });
                await load();
              } catch (e) {
                report(e);
              }
            }}
          >
            {c.active ? "Disable" : "Enable"}
          </button>
        </div>
      ))}
    </section>
  );
}
