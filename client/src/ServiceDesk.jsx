import {RestaurantIdentity} from "./RestaurantIdentity";
import {LiveStatus,useLiveStatus} from "./LiveStatus";
import React, { useState, useEffect, useRef } from "react";
import { staffSocket } from "./staffSocket";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import { cash, report } from "./Workspace";

export function Kitchen({ api, origin }) {
  const [orders, setOrders] = useState([]),
    [shortages, setShortages] = useState([]),
    [station, setStation] = useState("All"),
    [now, setNow] = useState(Date.now()),
    [error, setError] = useState("");
  const feed=useLiveStatus(), board=useRef(null);
  const [lane,setLane]=useState("All tickets"), [lateOnly,setLateOnly]=useState(location.search.includes("filter=delayed"));
  const [saving,setSaving]=useState(""), [fullscreen,setFullscreen]=useState(false);
  useEffect(()=>{const changed=()=>setFullscreen(document.fullscreenElement===board.current);
    document.addEventListener("fullscreenchange",changed);return ()=>document.removeEventListener("fullscreenchange",changed);},[]);
  const speaker = useRef(null);
  const [sound, setSound] = useState(false);
  const assigned = JSON.parse(localStorage.getItem("qd_user") || "{}").station;
  const load = () =>
    Promise.all([api.get("/orders?queue=kitchen"), api.get("/kitchen/shortages")])
      .then(([tickets, stock]) => {
        feed.received();setOrders(tickets.data);
        setShortages(stock.data);
        setError("");
      })
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
    const s = staffSocket(api, origin);
    feed.listen(s);
    s.on("connect", load);
    s.on("kitchen:ticket", ({table}) => {
      load();
      toast("New kitchen ticket · Table "+table);
      if (speaker.current?.state === "running") {
        const osc = speaker.current.createOscillator(),
          gain = speaker.current.createGain();
        osc.connect(gain);
        gain.connect(speaker.current.destination);
        gain.gain.value = 0.05;
        osc.frequency.value = 660;
        osc.start();
        osc.stop(speaker.current.currentTime + 0.15);
      }
    });
    s.on("order:updated", load);
    const timer = setInterval(() => setNow(Date.now()), 15000);
    const refresh = setInterval(load, 30000);
    return () => {
      clearInterval(timer);
      clearInterval(refresh);
      speaker.current?.close();
      speaker.current = null;
      s.disconnect();
    };
  }, []);
  const live = orders.filter((o) =>
    ["Pending", "Accepted", "Preparing","Ready"].includes(o.status),
  );
  const stations = Array.from(
    new Set([
      "All",
      "Tandoor",
      "Curry",
      "Drinks",
      "Desserts",
      "General Kitchen",
      ...live.flatMap((o) => o.items.map((i) => i.station)),
    ]),
  );
  const current = assigned || station;
  const queue = live.map(order => {
    const lines = order.items.filter(i => (current === "All" || i.station === current) &&
      (lane==="All tickets" || (lane==="New" ? ["Pending","Accepted"].includes(i.stage || "Pending") : i.stage===lane)));
    const elapsed = Math.max(0, Math.floor((now - new Date(order.createdAt)) / 60000));
    const overdue = Math.max(0, ...lines.filter(i => i.stage !== "Ready").map(i => elapsed - (i.prepMinutes || 15)));
    return { order, lines, elapsed, overdue };
  }).filter(ticket => ticket.lines.length && (!lateOnly || ticket.overdue>0)).sort((a,b) =>
    b.overdue - a.overdue || new Date(a.order.createdAt) - new Date(b.order.createdAt));
  const unavailable = shortages.filter(row => current === "All" || row.station === current);
  return (
    <section className="kitchen-board" ref={board}>
      {fullscreen && <RestaurantIdentity/>}<div className="kitchen-toolbar"><div><h1>Kitchen display</h1><LiveStatus feed={feed} error={error}/></div>
      <button onClick={async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await board.current.requestFullscreen();}catch(e){report(e);}}}>{fullscreen?"Exit full screen":"Full screen"}</button>
      <button
        aria-pressed={sound}
        onClick={async () => {
          try {
            speaker.current ??= new AudioContext();
            if (sound) await speaker.current.suspend();
            else await speaker.current.resume();
            setSound(!sound);
          } catch (e) {
            report(e);
          }
        }}
      >
        {sound ? "Mute tickets" : "Enable ticket sound"}
      </button>
      </div>
      {error && <button onClick={load}>Retry · {error}</button>}
      <div className="chips">
        {(assigned ? [assigned] : stations).map((s) => (
          <button
            className={current === s ? "active" : ""}
            key={s}
            onClick={() => setStation(s)}
          >
            {s}
          </button>
        ))}
      </div>
      {unavailable.length > 0 && <section className="panel"><h2>Insufficient stock for new orders</h2>
        {unavailable.map(row => <p key={row.id + row.portion}><strong>{row.dish} · {row.portion}</strong> — {row.missing.join(", ")} · {row.branch}</p>)}
      </section>}
      <div className="work-tabs" aria-label="Kitchen stage">{["All tickets","New","Preparing","Ready"].map(stage=>
        <button key={stage} aria-pressed={lane===stage} onClick={()=>setLane(stage)}>{stage}</button>)}
        <button aria-pressed={lateOnly} onClick={()=>setLateOnly(!lateOnly)}>Delayed only</button></div>
      <div className="tickets">
        {queue.map(({order: o, lines, elapsed, overdue}) => {
          return (
            <article className="ticket" key={o._id}>
              <div className="ticket-top">
                <b>Table {o.tableNumber || "—"}</b>
                <span>{overdue ? `Overdue by ${overdue} min` : `${elapsed} min`}</span>
              </div>
              <small className="ticket-ref">{o.number}</small>
              {lines.map((i) => {
                const stage = i.stage || "Pending",
                  next = {
                    Pending: "Accepted",
                    Accepted: "Preparing",
                    Preparing: "Ready",
                  }[stage];
                return (
                  <div className="item" key={i._id}>
                    <b>
                      {i.quantity} × {i.name}
                    </b>
                    <small>
                      {i.station} · {i.portion || "Full"}
                    </small>
                    <div className="modifiers">{i.spiceLevel && i.spiceLevel!=="Standard" && <em>{i.spiceLevel}</em>}{i.extras.map(x=><em key={x.name}>+ {x.name}</em>)}</div>
                    <small>
                      {elapsed > (i.prepMinutes || 15) && stage !== "Ready"
                        ? "Overdue · "
                        : ""}
                      {stage}
                    </small>
                    {next && (
                      <button
                        disabled={!!saving}
                        onClick={async () => {
                          setSaving(i._id);
                          try {
                            await api.patch(
                              "/orders/" + o._id + "/items/" + i._id,
                              { stage: next },
                            );
                            toast.success(i.name+" · "+next);
                            await load();
                          } catch (e) {
                            report(e);
                          } finally {setSaving("");}
                        }}
                      >
                        {
                          saving===i._id ? "Saving…" : {
                            Accepted: "Accept item",
                            Preparing: "Start cooking",
                            Ready: "Mark item ready",
                          }[next]
                        }
                      </button>
                    )}
                  </div>
                );
              })}
            </article>
          );
        })}
      </div>
      {!queue.length && <p>No tickets match this view.</p>}
    </section>
  );
}
export function Reports({ api }) {
  const [period, setPeriod] = useState("day"),
    [branch, setBranch] = useState(""),
    [branches, setBranches] = useState([]),
    [d, setD] = useState(),
    [reviews, setReviews] = useState([]),
    [error, setError] = useState("");
  useEffect(() => {
    api
      .get("/branches")
      .then((r) => setBranches(r.data))
      .catch(report);
    api
      .get("/reviews")
      .then((r) => setReviews(r.data))
      .catch(report);
  }, []);
  useEffect(() => {
    let active = true;
    api
      .get("/reports", { params: { period, branch } })
      .then((r) => {
        if (active) {
          setD(r.data);
          setError("");
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [period, branch]);
  const sales = d?.sales.reduce((s, x) => s + x.sales, 0) || 0,
    count = d?.sales.reduce((s, x) => s + x.orders, 0) || 0,
    total = d?.statuses.reduce((s, x) => s + x.count, 0) || 0;
  return (
    <>
      <h1>Sales reports</h1>
      <div className="pair">
        <label>
          Period
          <select value={period} onChange={(e) => setPeriod(e.target.value)}>
            <option value="day">Daily · last 14 days</option>
            <option value="week">Weekly · last 12 weeks</option>
            <option value="month">Monthly · last year</option>
          </select>
        </label>
        <label>
          Location
          <select value={branch} onChange={(e) => setBranch(e.target.value)}>
            <option value="">All branches</option>
            {branches.map((b) => (
              <option value={b._id} key={b._id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        d && (
          <>
            <div className="stats">
              {[
                ["Served sales", cash(sales)],
                ["Average order", cash(count ? sales / count : 0)],
                [
                  "Cancellation rate",
                  (
                    ((d.statuses.find((x) => x._id === "Cancelled")?.count ||
                      0) *
                      100) /
                    (total || 1)
                  ).toFixed(1) + "%",
                ],
              ].map(([k, v]) => (
                <div className="stat" key={k}>
                  <small>{k}</small>
                  <strong>{v}</strong>
                </div>
              ))}
            </div>
            <section className="panel">
              <h2>Sales by {period}</h2>
              {count ? (
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart
                    data={d.sales.map((x) => ({
                      ...x,
                      date: new Date(x._id).toLocaleDateString("en-IN", {
                        day: "numeric",
                        month: "short",
                        timeZone: "Asia/Kolkata",
                      }),
                    }))}
                  >
                    <XAxis dataKey="date" />
                    <YAxis />
                    <Tooltip />
                    <Bar dataKey="sales" fill="#f15a36" />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <p>No served sales in this period.</p>
              )}
            </section>
            <section className="panel">
              <h2>Order activity</h2>
              <p>
                Peak ordering hour ·{" "}
                {d.hours.length ? d.hours[0]._id + ":00 IST" : "—"}
              </p>
              {d.statuses.map((x) => (
                <span key={x._id}>
                  {x._id} ({x.count})　
                </span>
              ))}
              <h3>Category performance</h3>
              {d.categories.map((x) => (
                <p key={x._id}>
                  {x._id} · {x.units} sold
                </p>
              ))}
            </section>
            <section className="panel">
              <h2>Low stock</h2>
              {d.lowStock.length ? (
                d.lowStock.map((i) => (
                  <p key={i._id}>
                    {i.name} · {i.quantity} {i.unit} remaining
                  </p>
                ))
              ) : (
                <p>Stock is above the alert thresholds.</p>
              )}
            </section>
            <section className="panel">
              <h2>Restaurant feedback</h2>
              {reviews.map((r) => (
                <p key={r._id}>
                  {r.rating}/5 · {r.comment || "Rating only"}
                </p>
              ))}
            </section>
          </>
        )
      )}
    </>
  );
}
export function Recovery({ api, reset }) {
  const [value, set] = useState(""),
    [message, setMessage] = useState("");
  return (
    <main className="auth">
      <section className="auth-card">
        <h1>{reset ? "Set a new password" : "Reset password"}</h1>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const r = await api.post(
                "/auth/" + (reset ? "reset" : "forgot"),
                reset
                  ? { token: location.hash.slice(1), password: value }
                  : { email: value },
              );
              setMessage(r.data.message);
            } catch (err) {
              report(err);
            }
          }}
        >
          <label>
            {reset ? "New password" : "Account email"}
            <input
              required
              type={reset ? "password" : "email"}
              minLength={reset ? 8 : undefined}
              value={value}
              onChange={(e) => set(e.target.value)}
            />
          </label>
          <button className="primary">
            {reset ? "Save password" : "Send reset link"}
          </button>
        </form>
        <p role="status">{message}</p>
        <Link to="/login">Return to sign in</Link>
      </section>
    </main>
  );
}
export function SpiceQuiz({ api, questions, token, close }) {
  const [answers, set] = useState({}),
    [result, setResult] = useState("");
  return (
    <div className="modal-backdrop">
      <section className="modal" role="dialog" aria-label="Spice quiz">
        <button className="close" onClick={close} aria-label="Close">
          ×
        </button>
        <h2>Spice quiz</h2>
        {result ? (
          <p>
            Your suggested heat level is <b>{result}</b>.
          </p>
        ) : (
          <>
            {questions.map((q) => (
              <fieldset key={q.id}>
                <legend>{q.question}</legend>
                {q.answers.map((a) => (
                  <label key={a}>
                    <input
                      type="radio"
                      name={q.id}
                      checked={answers[q.id] === a}
                      onChange={() => set({ ...answers, [q.id]: a })}
                    />{" "}
                    {a}
                  </label>
                ))}
              </fieldset>
            ))}
            <button
              className="primary"
              disabled={!answers.spice || !answers.flavour}
              onClick={async () => {
                try {
                  const r = await api.post("/public/quiz-result/" + token, {
                    heat: answers.spice,
                    flavour: answers.flavour,
                  });
                  setResult(r.data.recommendation);
                } catch (e) {
                  report(e);
                }
              }}
            >
              See my result
            </button>
          </>
        )}
      </section>
    </div>
  );
}
