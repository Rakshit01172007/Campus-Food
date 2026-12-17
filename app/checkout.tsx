"use client";

import { useRef, useState } from "react";
import { ArrowLeft, Check, Clock3, IndianRupee, MapPin, PackageCheck, TicketCheck } from "lucide-react";
import { canDeliver, dateLabel, MEAL_TIMES, money, OFFER, ORDER_STEPS, today, type Address, type Mode, type Outlet, type Plan } from "../lib/catalog";
import { billFor, type Snapshot } from "../lib/model";
import { BillRows, Empty, Quantity, SectionTitle, type Navigate, type Send } from "./ui";
import type { Cart, Change } from "./market";

type GatewayPayload = { razorpay_payment_id: string; razorpay_signature: string };
type Gateway = new (options: {
  key: string; order_id: string; amount: number; currency: string; name: string; description: string;
  handler: (data: GatewayPayload) => void; modal: { ondismiss: () => void };
}) => { open: () => void; on: (event: string, callback: () => void) => void };
let gatewayScript: Promise<Gateway> | undefined;

function getGateway(): Promise<Gateway> {
  const win = window as Window & { Razorpay?: Gateway };
  if (win.Razorpay) return Promise.resolve(win.Razorpay);
  gatewayScript ??= new Promise<Gateway>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    const timer = window.setTimeout(() => fail(), 12000);
    function fail() {
      window.clearTimeout(timer); script.remove(); gatewayScript = undefined;
      reject(new Error("Razorpay Test Checkout could not load. Retry from the cart."));
    }
    script.onload = () => { window.clearTimeout(timer); if (win.Razorpay) resolve(win.Razorpay); else fail(); };
    script.onerror = fail;
    document.head.append(script);
  });
  return gatewayScript;
}

export function Checkout({ outlet, plan, cart, address, change, locate, send, go, done, state }: {
  outlet?: Outlet; plan?: Plan; cart: Cart | null; address: Address | null; change: Change; locate: () => void; send: Send;
  go: Navigate; done: (id: string, isPlan: boolean) => void; state: Snapshot;
}) {
  const [mode, setMode] = useState<Mode>(() => outlet?.modes.includes("Delivery") && address ? "Delivery" : outlet?.modes[0] === "Delivery" ? "Pickup" : outlet?.modes[0] ?? "Pickup");
  const [coupon, setCoupon] = useState(false);
  const [pickupTime, setPickupTime] = useState("As soon as ready");
  const [draftId, setDraftId] = useState<string>();
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState("");
  const [paidProof, setPaidProof] = useState<{ id: string; payload: GatewayPayload }>();
  const guard = useRef(false);
  const dedupe = useRef({ key: "", payload: "" });
  const lines = (cart?.items ?? []).flatMap(l => {
    const item = outlet?.menu.find(d => d.id === l.id);
    return item ? [{ ...item, qty: l.qty }] : [];
  });
  const subtotal = plan?.price ?? lines.reduce((sum, l) => sum + l.price * l.qty, 0);
  const bill = billFor(subtotal, mode, coupon ? OFFER : undefined, !!plan);
  if (!outlet || (!plan && !lines.length)) return <main className="page-shell"><Empty title="Your cart is empty" text="Add a dish from any campus outlet to start."><button className="primary" onClick={() => go("directory")}>Browse food</button></Empty></main>;
  const available = !!state.actor && (mode !== "Delivery" || canDeliver(outlet, address));
  const purchase = { outlet: outlet.id, items: plan ? [] : cart?.items ?? [], planId: plan?.id, mode, address: address ?? undefined, pickupTime, coupon: coupon ? OFFER : undefined };

  async function finalize(id: string, payload?: GatewayPayload) {
    const result = await send("complete", { id, paymentId: payload?.razorpay_payment_id, signature: payload?.razorpay_signature });
    if (typeof result?.id === "string") done(result.id, !!plan);
    return !!result;
  }
  async function pay() {
    if (guard.current || !available) return;
    guard.current = true; setWorking(true); setMessage("");
    let opened = false;
    const release = () => { guard.current = false; setWorking(false); };
    try {
      if (paidProof) { await finalize(paidProof.id, paidProof.payload); return; }
      if (draftId) { if (!await finalize(draftId)) { setDraftId(undefined); dedupe.current = { key: "", payload: "" }; } return; }
      const payload = JSON.stringify(purchase);
      if (dedupe.current.payload !== payload) dedupe.current = { key: crypto.randomUUID(), payload };
      const result = await send("prepare", { key: dedupe.current.key, purchase });
      const draft = result?.draft as { id: string; gateway?: string; bill: { total: number } } | undefined;
      if (!draft) return;
      if (!draft.gateway) { setDraftId(draft.id); return; }
      const Razorpay = await getGateway();
      const checkout = new Razorpay({
        key: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID!, order_id: draft.gateway, amount: draft.bill.total * 100,
        currency: "INR", name: "Campus Food", description: outlet?.name ?? "Campus checkout",
        handler: async proof => {
          setPaidProof({ id: draft.id, payload: proof });
          await finalize(draft.id, proof);
          release();
        },
        modal: { ondismiss: () => { setMessage("Test checkout was closed. You can try again."); release(); } },
      });
      checkout.on("payment.failed", () => { setMessage("Test payment failed. Retry or close the payment window."); });
      checkout.open(); opened = true;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Payment could not be prepared.");
    } finally { if (!opened) release(); }
  }
  return <main className="page-shell checkout-page">
    <button className="text-link back" onClick={() => go("outlet/" + outlet.id)}><ArrowLeft size={17} /> {outlet.name}</button>
    <header className="page-title"><h1>{plan ? "Membership checkout" : "Your cart"}</h1><p>{outlet.name} · {state.payments === "Simulated" ? "Simulated payment" : "Razorpay Test Mode"}</p></header>
    <div className="checkout-grid">
      <div className="checkout-content">
        <section className="panel"><h2>{plan ? plan.name : "Your items"}</h2>
          {plan ? <p>{plan.slots.join(" · ")} · {plan.days} service days · {plan.days * plan.slots.length} meals · 30-day validity</p> :
            lines.map(l => <div className="cart-item" key={l.id}><span className={l.veg ? "veg-mark" : "nonveg-mark"} /><strong>{l.name}</strong><Quantity name={l.name} qty={l.qty} set={qty => { change(outlet.id, l.id, qty); setDraftId(undefined); }} disabled={l.qty >= l.stock} /><span>{money(l.price * l.qty)}</span></div>)}
        </section>
        <section className="panel"><h2>How would you like it?</h2>
          <div className="form-buttons">{outlet.modes.map(m => <button key={m} className={"chip " + (mode === m ? "selected" : "")} aria-pressed={mode === m} onClick={() => { setMode(m); setDraftId(undefined); }}>{m}</button>)}</div>
          {mode === "Delivery" ? <div className="delivery-choice"><MapPin size={20} /><div><strong>{address?.label ?? "Choose your delivery address"}</strong><p>{address && !canDeliver(outlet, address) ? "Outside this outlet’s delivery area. Choose pickup, dine-in, or another address." : plan ? `${money(plan.fee)} per delivered meal, payable to the outlet during the demo.` : "Pilot campus delivery"}</p></div>
            <button className="text-link" onClick={() => { locate(); setDraftId(undefined); }}>{address ? "Change" : "Select"}</button></div>
            : <div className="delivery-choice"><MapPin size={20} /><div><strong>{outlet.area} · simulated outlet</strong><p>{mode === "Dine-in" ? "Meal service at the outlet" : "Collect at the outlet counter"}</p></div></div>}
          {!plan && mode === "Pickup" && <label className="field">Pickup time<select value={pickupTime} onChange={e => { setPickupTime(e.target.value); setDraftId(undefined); }}><option>As soon as ready</option><option>In 30–45 minutes</option><option>In 45–60 minutes</option></select></label>}
        </section>
        <section className="panel"><h2>Payment method</h2><div className="payment-choice"><IndianRupee size={21} /><div><strong>{state.payments === "Simulated" ? "Campus demo payment" : "Razorpay Test Checkout"}</strong>
          <p>{state.payments === "Simulated" ? "No money is charged. Confirming records a clearly labelled demo order." : "Razorpay test credentials are configured. Test transactions only."}</p></div><span className="badge">Selected</span></div></section>
        {!plan && <section className="panel"><h2>Offers</h2><div className="row offer-row"><TicketCheck size={20} /><div><strong>{OFFER}</strong><p>₹30 off food orders of ₹149 or more.</p></div><button className="text-link" disabled={subtotal < 149} onClick={() => { setCoupon(!coupon); setDraftId(undefined); }}>{coupon && subtotal >= 149 ? "Remove" : "Apply"}</button></div></section>}
      </div>
      <aside className="panel receipt">
        <h2>Bill details</h2><BillRows bill={bill} />
        {message && <p role="status" className="notice">{message}</p>}
        {!state.actor && <button className="outline full" onClick={() => go("profile")}>Choose a student demo account</button>}
        {draftId && <p className="notice">Review your total, then confirm the simulated payment.</p>}
        <div className="pay-bar"><span><strong>{money(bill.total)}</strong><small>{state.payments === "Simulated" ? "Demo total" : "Test total"}</small></span>
          <button className="pay" onClick={pay} disabled={!available || working}>
            {working ? "Please wait…" : paidProof ? "Retry verification" : draftId ? "Confirm demo payment" : "Proceed to pay"}
          </button></div>
      </aside>
    </div>
  </main>;
}

export function Orders({ state, id, go }: { state: Snapshot; id?: string; go: Navigate }) {
  const orders = [...state.orders].reverse();
  const order = orders.find(o => o.id === id);
  if (id && !order) return <main className="page-shell"><Empty title="Order unavailable" text="This order isn’t available in your demo account."><button className="outline" onClick={() => go("orders")}>My orders</button></Empty></main>;
  if (order) {
    const outlet = state.outlets.find(o => o.id === order.outlet);
    return <main className="page-shell narrow"><button className="text-link back" onClick={() => go("orders")}><ArrowLeft size={17} /> My orders</button>
      <header className="page-title"><h1>{ORDER_STEPS[order.mode][order.step]}</h1><p>{outlet?.name ?? "Campus outlet"} · {order.mode} · Order #{order.id.slice(0, 8).toUpperCase()}</p></header>
      <div className="panel"><SectionTitle title="Order timeline" description="Demo tracking updates when the outlet owner advances the order." />
        <ol className="timeline">{ORDER_STEPS[order.mode].map((step, i) => <li key={step} className={i <= order.step ? "reached" : ""}>
          <span>{i <= order.step ? <Check size={15} /> : <Clock3 size={15} />}</span>{step}</li>)}</ol>
        {order.rider && <p><strong>{order.rider}</strong></p>}
        {order.address && <p>{order.address.label}</p>}{order.pickupTime && order.mode === "Pickup" && <p>{order.pickupTime}</p>}
      </div>
      <div className="panel"><h2>Receipt</h2>{order.lines.map(l => <p key={l.id}>{l.qty} × {l.name}</p>)}<BillRows bill={order.bill} /><p>{order.payment} payment · {order.reference}</p></div>
    </main>;
  }
  return <main className="page-shell narrow"><header className="page-title"><h1>My orders</h1><p>Receipts and tracking for your food orders.</p></header>
    {!orders.length && <Empty title="No food orders yet"><button className="primary" onClick={() => go("directory")}>Find food</button></Empty>}
    {orders.map(o => <button className="panel order-card" key={o.id} onClick={() => go("orders/" + o.id)}><PackageCheck size={22} /><span><strong>{state.outlets.find(outlet => outlet.id === o.outlet)?.name ?? "Campus outlet"}</strong><small>{o.mode} · {ORDER_STEPS[o.mode][o.step]} · {dateLabel(o.at)}</small></span><strong>{money(o.bill.total)}</strong></button>)}
  </main>;
}

export function Memberships({ state, go, send, busy }: { state: Snapshot; go: Navigate; send: Send; busy: boolean }) {
  const [chosen, setChosen] = useState<Record<string, string>>({});
  return <main className="page-shell narrow"><header className="page-title"><h1>My memberships</h1><p>Meal balances, validity and redemption history.</p></header>
    {!state.memberships.length && <Empty title="No memberships yet"><button className="primary" onClick={() => go("plans")}>Compare meal plans</button></Empty>}
    {[...state.memberships].reverse().map(m => {
      const outlet = state.outlets.find(o => o.id === m.outlet);
      const slot = chosen[m.id] ?? m.slots[0];
      const issued = state.redemptions.find(r => r.membership === m.id && r.slot === slot && r.date === today());
      const usable = m.status === "Active" && m.expiry > today();
      return <article className="panel member" key={m.id}><div className="row"><div><h2>{m.name}</h2><p>{outlet?.name ?? "Campus outlet"}</p></div><span className="badge">{m.expiry <= today() ? "Expired" : m.status}</span></div>
        <div className="member-balance"><strong>{m.remaining}</strong><span>of {m.total} meals left</span></div>
        <progress max={m.total} value={m.remaining} aria-label="Remaining meals" />
        <p>{m.mode} · {dateLabel(m.start)} – {dateLabel(m.expiry)} · {money(m.paid)} paid</p>
        <p className="small muted">Payment {m.reference} · {m.slots.join(", ")}</p>
        {usable && <div className="form-buttons"><label className="field">Meal to redeem<select value={slot} onChange={e => setChosen({ ...chosen, [m.id]: e.target.value })}>{m.slots.map(s => <option key={s}>{s}</option>)}</select></label>
          <button className="primary" disabled={busy || issued?.used || m.remaining === 0} onClick={() => send("redeem", { id: m.id, slot })}>{issued?.used ? "Already redeemed" : "Generate meal PIN"}</button></div>}
        {usable && <p className="small muted">{MEAL_TIMES[slot as keyof typeof MEAL_TIMES]} IST</p>}
        {issued && <div className="pin-box"><strong>{issued.used ? "Redeemed" : issued.code}</strong><span>{issued.used ? "Your balance was updated." : "Ask your outlet to validate this PIN within 15 minutes."}</span></div>}
        {m.expiry > today() && m.status !== "Cancelled" && <div className="form-buttons"><button className="outline" disabled={busy} onClick={() => send("membershipStatus", { id: m.id, status: usable ? "Paused" : "Active" })}>{usable ? "Pause plan" : "Resume plan"}</button>
          <button className="text-link" disabled={busy} onClick={() => { if (window.confirm("Cancel this demo membership?")) void send("membershipStatus", { id: m.id, status: "Cancelled" }); }}>Cancel plan</button></div>}
      </article>;
    })}
    {state.redemptions.length > 0 && <section className="panel"><h2>Redemption history</h2>{[...state.redemptions].reverse().map(r => <div className="row history" key={r.id}><span>{dateLabel(r.date)} · {r.slot}</span><strong>{r.used ? "Redeemed" : "PIN issued"}</strong></div>)}</section>}
  </main>;
}
