import React, {useEffect,useState} from "react";
import toast from "react-hot-toast";
import {RestaurantDetail} from "./Extras";

const statusOf = r => r.moderationStatus || (r.active ? "Active" : "Needs review");
const date = value => new Date(value).toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"});

export function PlatformAdmin({api,signOut,brand}) {
  const [overview,setOverview]=useState(null), [settings,setSettings]=useState(null);
  const [query,setQuery]=useState(""), [filter,setFilter]=useState("All"), [review,setReview]=useState(null);
  const [busy,setBusy]=useState(false), [error,setError]=useState("");
  async function load() {
    setError("");
    try {
      const [a,b]=await Promise.all([api.get("/admin/overview"),api.get("/admin/settings")]);
      setOverview(a.data); setSettings(b.data);
    } catch(e){setError(e.response?.data?.message || "Could not load platform data.");}
  }
  useEffect(()=>{load();},[]);
  useEffect(()=>{
    if (busy || review) return;
    const refresh=()=>{if(!document.hidden)load();};
    const timer=setInterval(refresh,30000);
    window.addEventListener("focus",refresh);
    return ()=>{clearInterval(timer);window.removeEventListener("focus",refresh);};
  },[busy,review]);
  async function moderate(event,r) {
    event.preventDefault();
    if(busy)return;
    const fields=Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    try {
      await api.patch("/admin/restaurants/"+r._id,{active:!r.active,expectedStatus:statusOf(r),...fields});
      setReview(null);await load();toast.success("Restaurant status updated");
    } catch(e){toast.error(e.response?.data?.message || "Could not update restaurant.");if(e.response?.status===409){setReview(null);await load();}}
    finally{setBusy(false);}
  }
  const restaurants=overview?.recent || [];
  const pending=restaurants.filter(r=>statusOf(r)==="Pending").reverse();
  const visible=restaurants.filter(r=>(filter==="All" || statusOf(r)===filter) &&
    [r.name,r.address].some(value=>value?.toLowerCase().includes(query.trim().toLowerCase())));
  function row(r,area) {
    const status=statusOf(r), key=area+r._id, expanded=review===key;
    const action=r.active?"Suspend":status==="Pending"?"Approve":"Activate";
    return <article key={key} className="restaurant-entry">
      <div className="restaurant-line"><div><h3>{r.name}</h3><small>Registered {date(r.createdAt)}{r.address && " · "+r.address}</small></div>
        <span className="restaurant-status" data-status={status}>{status}</span>
        <button disabled={busy} className="moderate-btn" aria-expanded={expanded} onClick={()=>setReview(expanded?null:key)}>{expanded?"Close review":status==="Pending"?"Review":action}</button></div>
      {(area==="directory" || expanded) && <RestaurantDetail api={api} id={r._id}/>}
      {expanded && <form className="moderation-form" onSubmit={e=>moderate(e,r)}>
        <strong>{action} {r.name}?</strong>
        {r.active ? <><p>Suspension blocks staff access and guest ordering for this restaurant.</p>
          <label>Confirm restaurant name<input required name="confirmedName" autoComplete="off"/></label>
          <label>Suspension reason<textarea required name="reason" maxLength={300}/></label></> :
          <p>Staff will be able to sign in and guests can use the table menus.</p>}
        <div><button className="primary" disabled={busy}>{busy?"Saving…":action+" restaurant"}</button>
          <button type="button" disabled={busy} onClick={()=>setReview(null)}>Cancel</button></div>
      </form>}
    </article>;
  }
  return <main className="platform-admin">
    <header>{brand}<button onClick={signOut}>Sign out</button></header>
    <div className="platform-content"><h1>Platform overview</h1>
    {error && <p role="alert">{error} <button onClick={load}>Retry</button></p>}
    {!overview ? !error && <p>Loading restaurants…</p> : <>
      <section className="panel approval-queue"><h2>Pending approvals <span>{pending.length}</span></h2>
        {pending.length?pending.map(r=>row(r,"queue")):<p>No restaurants awaiting approval.</p>}</section>
      <div className="platform-stats">{[["Restaurants",overview.restaurants],["Registered users",overview.users],["Total orders",overview.orders]].map(([label,n])=>
        <div key={label}><small>{label}</small><strong>{n}</strong></div>)}</div>
      <section className="panel"><h2>Restaurant directory</h2>
        <div className="directory-controls"><label>Search restaurants<input type="search" value={query} placeholder="Name or address" onChange={e=>setQuery(e.target.value)}/></label>
          <label>Status<select aria-label="Status" value={filter} onChange={e=>setFilter(e.target.value)}>{["All","Pending","Active","Suspended",...(restaurants.some(r=>statusOf(r)==="Needs review")?["Needs review"]:[])].map(v=><option key={v}>{v}</option>)}</select></label></div>
        {visible.map(r=>row(r,"directory"))}{!visible.length && <p>No matching restaurants.</p>}</section>
      <details className="panel"><summary>Platform settings</summary><label className="approval-toggle"><input type="checkbox" checked={settings.approvalRequired} disabled={busy} onChange={async e=>{
        const approvalRequired=e.target.checked;setBusy(true);setSettings({...settings,approvalRequired});
        try{await api.patch("/admin/settings",{approvalRequired});await load();}catch(err){setSettings(settings);toast.error(err.response?.data?.message || "Could not save settings.");}finally{setBusy(false);}
      }}/>Require approval for new restaurants</label></details>
      <details className="panel"><summary>Recent platform activity</summary>{settings.events.length ? settings.events.map(ev=><div className="audit-row" key={ev._id}>
        <strong>{ev.action}{ev.restaurantName && " · "+ev.restaurantName}</strong>
        <small>{ev.actor} · {new Date(ev.createdAt).toLocaleString("en-IN")}</small>{ev.reason && <p>{ev.reason}</p>}
      </div>):<p>No recent activity.</p>}</details>
    </>}</div>
  </main>;
}
