"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, Clock3, IndianRupee, MapPin, PackageCheck, TicketCheck } from "lucide-react";
import { canDeliver, canOrderDish, dateLabel, dishPrice, localDeliveryEstimate, MEAL_TIMES, money, OFFER, ORDER_STEPS, today, type Address, type DeliveryEstimate, type Mode, type Outlet, type Plan } from "../lib/catalog";
import { billFor, type Bill, type Snapshot } from "../lib/model";
import { BillRows, campusRequest, Empty, Quantity, SectionTitle, type Navigate, type Send } from "./ui";
import type { Cart, Change } from "./market";

type GatewayPayload = { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string };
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
  const [rewardId, setRewardId] = useState("");
  const [pickupTime, setPickupTime] = useState("As soon as ready");
  const [draftId, setDraftId] = useState<string>();
  const [serverQuote, setServerQuote] = useState<{ cart: string; bill: Bill }>();
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState("");
  const [roadEstimate, setRoadEstimate] = useState<{ address: Address; label: string }>();
  const [estimating, setEstimating] = useState(false);
  const [paidProof, setPaidProof] = useState<{ id: string; payload: GatewayPayload }>();
  const [deliveryQuote, setDeliveryQuote] = useState<{ key: string; estimate: DeliveryEstimate }>();
  const deliveryKey = outlet && address && mode === "Delivery" && canDeliver(outlet, address)
    ? `${outlet.id}:${address.lat},${address.lng}` : "";
  const outletId = outlet?.id, outletLat = outlet?.lat, outletLng = outlet?.lng;
  const addressLat = address?.lat, addressLng = address?.lng, addressLabel = address?.label, addressSource = address?.source;
  useEffect(() => {
    if (!deliveryKey || !outletId || outletLat === undefined || outletLng === undefined || addressLat === undefined || addressLng === undefined || !addressSource) return;
    let cancelled = false;
    const point = { lat: addressLat, lng: addressLng, label: addressLabel ?? "Delivery address", source: addressSource };
    const fallback = localDeliveryEstimate({ lat: outletLat, lng: outletLng }, point);
    void campusRequest({ action: "deliveryQuote", outlet: outletId, address: point }).then(result => {
      if (!cancelled) setDeliveryQuote({ key: deliveryKey, estimate: result.delivery as DeliveryEstimate ?? fallback });
    }).catch(() => { if (!cancelled) setDeliveryQuote({ key: deliveryKey, estimate: fallback }); });
    return () => { cancelled = true; };
  }, [deliveryKey, outletId, outletLat, outletLng, addressLat, addressLng, addressLabel, addressSource]);
  const guard = useRef(false);
  const dedupe = useRef({ key: "", payload: "" });
  const lines = (cart?.items ?? []).flatMap(l => {
    const item = outlet?.menu.find(d => d.id === l.id);
    return item ? [{ ...item, qty: l.qty }] : [];
  });
  const subtotal = plan?.price ?? lines.reduce((sum, l) => sum + dishPrice(l) * l.qty, 0);
  const rewards = (state.rewards ?? []).filter(reward => !reward.redeemed && (!reward.outlet || reward.outlet === outlet?.id));
  const reward = !plan ? rewards.find(option => option.id === rewardId && subtotal >= option.minimum) : undefined;
  const rewardDiscount = reward?.offer === "Discount" ? Math.max(0, Math.min(reward.amount, subtotal - 1)) : undefined;
  const estimate = deliveryQuote?.key === deliveryKey ? deliveryQuote?.estimate : undefined;
  const bill = billFor(subtotal, mode, coupon && !reward ? OFFER : undefined, !!plan, rewardDiscount, estimate,
    plan ? plan.days * plan.slots.length : 1);
  if (!outlet || (!plan && !lines.length)) return <main className="page-shell"><Empty title="Your cart is empty" text="Add a dish from any campus outlet to start."><button className="primary" onClick={() => go("directory")}>Browse food</button></Empty></main>;
  const available = !!state.actor && state.payments !== "Unavailable" && (mode !== "Delivery" || !!estimate && canDeliver(outlet, address)) &&
    (!!plan || lines.every(l => canOrderDish(l) && l.stock >= l.qty));
  const checkoutHint = !state.actor ? "Sign in to continue."
    : state.payments === "Unavailable" ? "Payments are temporarily unavailable. Please try again later."
    : mode === "Delivery" && !canDeliver(outlet, address) ? "Choose Pickup or Dine-in, or change your delivery address."
    : mode === "Delivery" && !estimate ? "Calculating delivery charge…"
    : !plan && lines.some(l => !canOrderDish(l) || l.stock < l.qty) ? "An item is unavailable in the requested quantity. Update your cart."
    : "";
  const purchase = { outlet: outlet.id, items: plan ? [] : cart?.items ?? [], planId: plan?.id, mode,
    address: address ?? undefined, pickupTime, coupon: coupon && !reward ? OFFER : undefined, reward: reward?.id };
  const cartKey = JSON.stringify(purchase);
  const displayedBill = serverQuote?.cart === cartKey ? serverQuote.bill : bill;

  async function estimateRoadTrip() {
    if (!address || !outlet) return;
    setEstimating(true);
    try {
      const params = new URLSearchParams({ mode: "route", lat: String(address.lat), lng: String(address.lng), outlet: outlet.id });
      const response = await fetch("/api/location?" + params, { signal: AbortSignal.timeout(10_000) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message);
      setRoadEstimate({ address, label: `${(data.meters / 1000).toFixed(1)} km · about ${data.minutes} min by road · Google Maps` });
    } catch {
      setRoadEstimate({ address, label: "Road estimate unavailable. The delivery charge uses the displayed estimate." });
    } finally { setEstimating(false); }
  }

  async function finalize(id: string, payload?: GatewayPayload) {
    const result = await send("complete", { id, paymentId: payload?.razorpay_payment_id, orderId: payload?.razorpay_order_id,
      signature: payload?.razorpay_signature });
    if (typeof result?.message === "string") setMessage(result.message);
    if (typeof result?.id === "string") done(result.id, !!plan);
    return typeof result?.id === "string";
  }
  async function pay() {
    if (guard.current || !available && !paidProof) return;
    guard.current = true; setWorking(true); setMessage("");
    let opened = false;
    const release = () => { guard.current = false; setWorking(false); };
    try {
      if (paidProof) { await finalize(paidProof.id, paidProof.payload); return; }
      if (draftId) { if (!await finalize(draftId)) { setDraftId(undefined); dedupe.current = { key: "", payload: "" }; } return; }
      const payload = cartKey;
      if (dedupe.current.payload !== payload) dedupe.current = { key: crypto.randomUUID(), payload };
      const result = await send("prepare", { key: dedupe.current.key, purchase });
      const draft = result?.draft as { id: string; gateway?: string; completed?: string; key?: string; payment: Snapshot["payments"]; bill: Bill } | undefined;
      if (!draft) return;
      if (draft.completed) { done(draft.completed, !!plan); return; }
      if (draft.payment === "Simulated") { setDraftId(draft.id); return; }
      if (!draft.gateway || !draft.key?.startsWith("rzp_test_")) throw new Error("Razorpay Test Checkout could not start.");
      setServerQuote({ cart: cartKey, bill: draft.bill });
      if (displayedBill.total !== draft.bill.total) {
        setMessage("The payable total changed. Review the updated bill before continuing.");
        return;
      }
      const Razorpay = await getGateway();
      const checkout = new Razorpay({
        key: draft.key, order_id: draft.gateway, amount: Math.round(draft.bill.total * 100),
        currency: "INR", name: "Campus Food", description: outlet?.name ?? "Campus checkout",
        handler: async proof => {
          setPaidProof({ id: draft.id, payload: proof });
          await finalize(draft.id, proof);
          release();
        },
        modal: { ondismiss: () => { setMessage("Checkout was closed. Retry from the cart or check the payment status under My orders."); release(); } },
      });
      checkout.on("payment.failed", () => { setMessage("Test payment failed. Retry or close the payment window."); });
      checkout.open(); opened = true;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Payment could not be prepared.");
    } finally { if (!opened) release(); }
  }
  return <main className="page-shell checkout-page">
    <button className="text-link back" onClick={() => go("outlet/" + outlet.id)}><ArrowLeft size={17} /> {outlet.name}</button>
    <header className="page-title"><h1>{plan ? "Membership checkout" : "Your cart"}</h1><p>{outlet.name} · {state.payments === "Simulated" ? "Simulated payment" : state.payments === "Unavailable" ? "Payments unavailable" : "Razorpay Test Mode"}</p></header>
    <div className="checkout-grid">
      <div className="checkout-content">
        <section className="panel"><h2>{plan ? plan.name : "Your items"}</h2>
          {plan ? <p>{plan.slots.join(" · ")} · {plan.days} service days · {plan.days * plan.slots.length} meals · 30-day validity</p> :
            lines.map(l => <div className="cart-item" key={l.id}><span className={l.veg ? "veg-mark" : "nonveg-mark"} /><strong>{l.name}</strong><Quantity name={l.name} qty={l.qty} set={qty => {
              if (!working && !paidProof) { change(outlet.id, l.id, qty); setDraftId(undefined); }
            }} disabled={working || !!paidProof || !canOrderDish(l) || l.qty >= l.stock} /><span>{money(dishPrice(l) * l.qty)}</span></div>)}
        </section>
        <section className="panel"><h2>How would you like it?</h2>
          <div className="form-buttons">{outlet.modes.map(m => <button key={m} className={"chip " + (mode === m ? "selected" : "")} aria-pressed={mode === m} onClick={() => { setMode(m); setDraftId(undefined); }}>{m}</button>)}</div>
          {mode === "Delivery" ? <div className="delivery-choice"><MapPin size={20} /><div><strong>{address?.label ?? "Choose your delivery address"}</strong><p>{address && !canDeliver(outlet, address) ? "Outside this outlet’s delivery area. Choose pickup, dine-in, or another address." : estimate ? `${estimate.distanceKm.toFixed(2)} km · ${estimate.basis} estimate · ${money(estimate.fee)}${plan ? " per meal, included in checkout total" : " delivery"}` : "Choose an address to calculate delivery."}</p></div>
            <button className="text-link" onClick={() => { locate(); setDraftId(undefined); }}>{address ? "Change" : "Select"}</button></div>
            : <div className="delivery-choice"><MapPin size={20} /><div><strong>{outlet.area} · simulated outlet</strong><p>{mode === "Dine-in" ? "Meal service at the outlet" : "Collect at the outlet counter"}</p></div></div>}
          {!plan && mode === "Pickup" && <label className="field">Pickup time<select value={pickupTime} onChange={e => { setPickupTime(e.target.value); setDraftId(undefined); }}><option>As soon as ready</option><option>In 30–45 minutes</option><option>In 45–60 minutes</option></select></label>}
          {process.env.NEXT_PUBLIC_GOOGLE_MAPS_ENABLED === "true" && mode === "Delivery" && address && canDeliver(outlet, address) && <div>
            <button className="text-link" disabled={estimating} onClick={estimateRoadTrip}>{estimating ? "Checking route…" : "Estimate road distance and time"}</button>
            {roadEstimate?.address === address && <p role="status" className="small muted">{roadEstimate.label}</p>}
          </div>}
          {mode === "Delivery" && <p className="small muted">Delivery starts at ₹15 for up to 1 km, plus ₹5 per additional started kilometre. Pickup and dine-in are free.</p>}
        </section>
        <section className="panel"><h2>Payment method</h2><div className="payment-choice"><IndianRupee size={21} /><div><strong>{state.payments === "Simulated" ? "Campus demo payment" : "Razorpay Test Checkout"}</strong>
          <p>{state.payments === "Simulated" ? "No money is charged. Confirming records a demo order." : state.payments === "Unavailable" ? "Ask the campus team to configure Razorpay Test Mode." : "Test transactions only."}</p></div></div></section>
        {!plan && <section className="panel"><h2>Offers</h2><div className="row offer-row"><TicketCheck size={20} /><div><strong>{OFFER}</strong><p>₹30 off food orders of ₹149 or more.</p></div><button className="text-link" disabled={subtotal < 149 || working || !!paidProof} onClick={() => { setCoupon(!coupon); setRewardId(""); setDraftId(undefined); }}>{coupon && subtotal >= 149 ? "Remove" : "Apply"}</button></div>
          {!!rewards.length && <label className="field">Student reward<select value={rewardId} disabled={working || !!paidProof} onChange={event => { setRewardId(event.target.value); setCoupon(false); setDraftId(undefined); }}>
            <option value="">Choose a reward</option>
            {rewards.map(option => <option key={option.id} value={option.id} disabled={subtotal < option.minimum}>{option.name} · {option.offer === "Discount" ? money(option.amount) + " off" : option.dishName} · min {money(option.minimum)}</option>)}
          </select></label>}
          {reward?.offer === "Add-on" && <p>Complimentary item: {reward.dishName}</p>}
        </section>}
      </div>
      <aside className="panel receipt">
        <h2>Bill details</h2><BillRows bill={displayedBill} />
        {message && <p role="status" className="notice checkout-status">{message}</p>}
        {checkoutHint && !message && !paidProof && <p role="status" className="notice checkout-hint">{checkoutHint}</p>}
        {!state.actor && <button className="outline full" onClick={() => go("profile")}>Sign in to check out</button>}
        {draftId && <p className="notice">Review your total, then confirm the simulated payment.</p>}
        <div className="pay-bar"><span><strong>{money(displayedBill.total)}</strong><small>{state.payments === "Simulated" ? "Demo total" : "Test total"}</small></span>
          <button className="pay" onClick={pay} disabled={(!available && !paidProof) || working}>
            {working ? "Please wait…" : paidProof ? "Retry verification" : draftId ? "Confirm demo payment" : "Proceed to pay"}
          </button></div>
      </aside>
    </div>
  </main>;
}

function PendingPayments({ state, send, busy, go, plan }: { state: Snapshot; send: Send; busy: boolean; go: Navigate; plan: boolean }) {
  const pending = state.pendingPayments?.filter(row => row.plan === plan);
  if (!pending?.length) return null;
  return <section className="panel"><SectionTitle title="Payments to check" />
    {pending.map(row => <div className="row ops-row" key={row.id}>
      <span>{state.outlets.find(outlet => outlet.id === row.outlet)?.name ?? "Campus outlet"} · {money(row.total)} · {dateLabel(row.at)}</span>
      <button className="outline" disabled={busy} onClick={async () => {
        const result = await send("paymentStatus", { id: row.id });
        if (typeof result?.id === "string" && !plan) go("orders/" + result.id);
      }}>Check payment status</button></div>)}
  </section>;
}

export function Orders({ state, id, go, send, busy }: { state: Snapshot; id?: string; go: Navigate; send: Send; busy: boolean }) {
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
      <div className="panel"><h2>Receipt</h2>{order.lines.map(l => <p key={l.id + l.name}>{l.qty} × {l.name}</p>)}<BillRows bill={order.bill} /><p>{order.payment} payment · {order.reference}</p>
        <button className="outline" onClick={() => window.print()}>Print receipt</button></div>
    </main>;
  }
  return <main className="page-shell narrow"><header className="page-title"><h1>My orders</h1><p>Receipts and tracking for your food orders.</p></header>
    <PendingPayments state={state} send={send} busy={busy} go={go} plan={false} />
    {!orders.length && <Empty title="No food orders yet"><button className="primary" onClick={() => go("directory")}>Find food</button></Empty>}
    {orders.map(o => <button className="panel order-card" key={o.id} onClick={() => go("orders/" + o.id)}><PackageCheck size={22} /><span><strong>{state.outlets.find(outlet => outlet.id === o.outlet)?.name ?? "Campus outlet"}</strong><small>{o.mode} · {ORDER_STEPS[o.mode][o.step]} · {dateLabel(o.at)}</small></span><strong>{money(o.bill.total)}</strong></button>)}
  </main>;
}

export function Memberships({ state, go, send, busy }: { state: Snapshot; go: Navigate; send: Send; busy: boolean }) {
  const [chosen, setChosen] = useState<Record<string, string>>({});
  return <main className="page-shell narrow"><header className="page-title"><h1>My memberships</h1><p>Meal balances, validity and redemption history.</p></header>
    <PendingPayments state={state} send={send} busy={busy} go={go} plan />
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
        {m.deliveryPaid !== undefined && m.mode === "Delivery" && <p className="small muted">Delivery prepaid · {money(m.deliveryPaid)} total · {money(m.fee)} per meal</p>}
        {m.address && <p className="small muted">Delivery address · {m.address.label}</p>}
        <details className="ops-row"><summary>Payment receipt</summary><p>{m.reference} · {m.slots.join(", ")}</p>
          <p>{money(m.paid)} paid · {dateLabel(m.at)}</p><button className="outline" onClick={() => window.print()}>Print receipt</button></details>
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
