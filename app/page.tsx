"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronDown, Dumbbell, GraduationCap, Home, MapPin, PackageCheck, ShoppingBag, TicketCheck, UserRound, Utensils, Vote, X } from "lucide-react";
import { CATALOG, dishPrice, money, type Address, type Outlet, type Plan } from "../lib/catalog";
import type { Snapshot } from "../lib/model";
import { LocationPanel } from "./location";
import { HomeMarket, OutletPage, Plans, Polls, type Cart } from "./market";
import { Checkout, Memberships, Orders } from "./checkout";
import { Admin, Partner, Profile, Program } from "./portals";
import { AuthScreen } from "./auth-screen";
import Loading from "./loading";
import { StaffTopbar } from "./ops-dashboard";
import { Empty, Modal, SearchBox, campusRequest, readSaved, saveLocal, type Send } from "./ui";

const initial: Snapshot = { actor: null, outlets: CATALOG, orders: [], memberships: [], polls: [], redemptions: [],
  applications: [], interns: [], expenses: [], menus: [], students: [], partnership: "Proposed university collaboration", payments: "Unavailable" };
const routes = ["home", "directory", "fitmeals", "plans", "cart", "memberships", "profile", "partner", "admin", "program", "orders", "outlet", "offers", "polls"];
const links = [
  ["home", "Order food", Utensils], ["plans", "Mess plans", TicketCheck], ["fitmeals", "FitMeals", Dumbbell],
  ["polls", "Menu votes", Vote], ["program", "Student Program", GraduationCap], ["offers", "Offers", TicketCheck], ["orders", "My orders", PackageCheck],
] as const;

export default function Page() {
  const [route, setRoute] = useState("home");
  const [query, setQuery] = useState("");
  const [state, setState] = useState(initial);
  const [loaded, setLoaded] = useState(false);
  const [address, setAddress] = useState<Address | null>(null);
  const [cart, setCart] = useState<Cart | null>(null);
  const [planChoice, setPlanChoice] = useState<{ outlet: string; id: string } | null>(null);
  const [pendingCart, setPendingCart] = useState<Cart | null>(null);
  const [locationOpen, setLocationOpen] = useState(false);
  const [notice, setNotice] = useState<{ error?: boolean; text: string } | null>(null);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const boot = useRef<ReturnType<typeof campusRequest> | null>(null);
  const actionLock = useRef(false);
  const revision = useRef(0);
  const canLocate = loaded && (!!state.actor || !!state.demo);

  useEffect(() => {
    if (!canLocate || address || !navigator.geolocation) return;
    let cancelled = false;
    navigator.geolocation.getCurrentPosition(position => {
      if (cancelled) return;
      const next: Address = { label: "Current location", source: "gps", lat: position.coords.latitude,
        lng: position.coords.longitude, accuracy: position.coords.accuracy };
      setAddress(next); saveLocal("campus03-location", next);
    }, () => {}, { timeout: 8000, maximumAge: 60000 });
    return () => { cancelled = true; };
  }, [canLocate, address]);

  useEffect(() => {
    if (address?.source !== "gps" || address.label !== "Current location") return;
    const controller = new AbortController();
    const params = new URLSearchParams({ mode: "reverse", lat: String(address.lat), lng: String(address.lng) });
    void fetch("/api/location?" + params, { signal: controller.signal }).then(async response => {
      if (!response.ok) return;
      const data = await response.json();
      if (!controller.signal.aborted && data.results?.[0]?.label) {
        const next = { ...address, label: data.results[0].label as string };
        setAddress(next); saveLocal("campus03-location", next);
      }
    }).catch(() => undefined);
    return () => controller.abort();
  }, [address]);

  useEffect(() => {
    function fromHash() { setRoute(location.hash.slice(1) || "home"); }
    fromHash();
    window.addEventListener("hashchange", fromHash);
    setAddress(readSaved("campus03-location", null));
    setCart(readSaved("campus03-cart", null));
    setPlanChoice(readSaved("campus03-plan", null));
    boot.current ??= campusRequest();
    void boot.current.then(data => { setState(data.state); setLoaded(true); }, err => setLoadError(err.message));
    const refresh = () => {
      if (document.visibilityState !== "visible" || actionLock.current) return;
      const requestedAt = revision.current;
      void campusRequest().then(r => {
        if (requestedAt === revision.current && !actionLock.current) setState(r.state);
      }).catch(() => undefined);
    };
    document.addEventListener("visibilitychange", refresh);
    const syncTimer = window.setInterval(refresh, 15000);
    return () => { window.removeEventListener("hashchange", fromHash); document.removeEventListener("visibilitychange", refresh); window.clearInterval(syncTimer); };
  }, []);
  useEffect(() => { if (notice && state.actor) { const timer = window.setTimeout(() => setNotice(null), 6500); return () => clearTimeout(timer); } }, [notice, state.actor]);

  function go(next: string) {
    const hash = next === "home" ? "" : "#" + next;
    if (location.hash !== hash) history.pushState(null, "", location.pathname + location.search + hash);
    setRoute(next);
    window.scrollTo(0, 0);
  }
  function setLocation(next: Address) {
    setAddress(next); saveLocal("campus03-location", next); setLocationOpen(false);
  }
  function setFoodCart(next: Cart | null) {
    setCart(next); saveLocal("campus03-cart", next);
  }
  function change(outlet: string, id: string, qty: number) {
    const next = { outlet, items: [{ id, qty }] };
    if (cart && cart.outlet !== outlet) { if (qty > 0) setPendingCart(next); return; }
    const items = (cart?.items ?? []).filter(i => i.id !== id);
    if (qty > 0) items.push({ id, qty });
    setFoodCart(items.length ? { outlet, items } : null);
  }
  function foodCart() {
    setPlanChoice(null); saveLocal("campus03-plan", null); go("cart");
  }
  function buy(outlet: Outlet, plan: Plan) {
    const next = { outlet: outlet.id, id: plan.id };
    setPlanChoice(next); saveLocal("campus03-plan", next); go("cart");
  }
  const send: Send = async (action, data = {}) => {
    if (actionLock.current) return null;
    revision.current++;
    actionLock.current = true; setBusy(true); setNotice(null);
    try {
      if (boot.current) await boot.current;
      const result = await campusRequest({ action, ...data });
      setState(result.state);
      if (action === "signOut" && !result.state.actor) go("home");
      if (typeof result.message === "string") setNotice({ text: result.message });
      else if (action === "verifyPin") setNotice({ text: "Meal PIN verified. One entitlement was deducted." });
      else if (!["prepare", "complete", "scenario", "signOut", "redeem"].includes(action)) setNotice({ text: "Changes saved." });
      return result;
    } catch (err) {
      setNotice({ error: true, text: err instanceof Error ? err.message : "Request failed. Try again." });
      return null;
    } finally { actionLock.current = false; setBusy(false); }
  };
  function done(id: string, isPlan: boolean) {
    if (isPlan) { setPlanChoice(null); saveLocal("campus03-plan", null); }
    else setFoodCart(null);
    go(isPlan ? "memberships" : "orders/" + id);
    setNotice({ text: isPlan ? "Membership activated." : "Your order has been placed." });
  }
  const [view, id] = route.split("/");
  const dashboard = (actor: Snapshot["actor"]) => {
    if (actor?.role === "admin") return "admin";
    if (actor?.role === "owner" || actor?.role === "intern") return "partner";
    return "home";
  };
  const outlet = state.outlets.find(o => o.id === id && o.active);
  const selected = state.outlets.find(o => o.id === (planChoice?.outlet ?? cart?.outlet));
  const plan = selected?.plans.find(p => p.id === planChoice?.id);
  const count = cart?.items.reduce((n, i) => n + i.qty, 0) ?? 0;
  const foodOutlet = state.outlets.find(o => o.id === cart?.outlet);
  const total = cart?.items.reduce((n, i) => {
    const dish = foodOutlet?.menu.find(d => d.id === i.id);
    return n + (dish ? dishPrice(dish) : 0) * i.qty;
  }, 0) ?? 0;
  const initials = state.actor?.name.split(" ").slice(0, 2).map(word => word[0]).join("") ?? "";
  const props = { state, send, go, busy };
  const searching = view === "home" || view === "directory" || view === "fitmeals";
  const shownRoute = view === "directory" ? "home" : view;
  const search = (value: string) => { setQuery(value); if (!searching) go("directory"); };
  const mobileLinks = [["home", "Food", Home], ["fitmeals", "FitMeals", Dumbbell], ["memberships", "Plans", TicketCheck], ["orders", "Orders", PackageCheck], ["profile", "Profile", UserRound]] as const;

  if (!loaded) return loadError ? <main className="page-shell narrow">
    <p className="notice" role="alert">{loadError}</p>
    <button className="outline" onClick={() => {
      setLoadError("");
      boot.current = campusRequest();
      void boot.current.then(r => { setState(r.state); setLoaded(true); }, e => setLoadError(e.message));
    }}>Retry</button>
  </main> : <Loading />;

  const [accountAction, parameters] = (view === "profile" ? id ?? "" : "").split("?");
  const resetToken = accountAction === "reset" && !state.demo ? new URLSearchParams(parameters).get("token_hash") ?? "" : null;
  const message = notice && <div role={notice.error ? "alert" : "status"} className={"toast " + (notice.error ? "error" : "")}>{notice.text}
    <button className="icon" aria-label="Dismiss message" onClick={() => setNotice(null)}><X size={16} /></button></div>;
  if (state.staffSetup && resetToken === null) return <>
    <StaffTopbar busy={busy} signOut={() => void send("signOut")} />
    <main className="page-shell narrow"><section className="panel portal-auth">
      <h1>Set up your staff account</h1><p>Replace your temporary password before opening the dashboard.</p>
      <form className="app-form" onSubmit={async event => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        if (data.get("password") !== data.get("repeat")) {
          setNotice({ error: true, text: "The passwords must match." });
          return;
        }
        if (await send("authRotate", { password: data.get("password") })) form.reset();
      }}>
        <label className="field">New password<input name="password" required minLength={20} maxLength={72} type="password" autoComplete="new-password" /></label>
        <label className="field">Confirm password<input name="repeat" required minLength={20} maxLength={72} type="password" autoComplete="new-password" /></label>
        <button className="primary" disabled={busy}>Set password</button>
      </form>
    </section></main>{message}
  </>;
  if ((!state.actor && !state.demo) || resetToken !== null) return <AuthScreen ready={!!state.authReady}
    resetToken={resetToken} busy={busy} send={send} goHome={next => go(dashboard(next.actor))} finishReset={() => go("home")}
    notice={notice} clearNotice={() => setNotice(null)} />;

  const staffRoute = dashboard(state.actor);
  if (!state.demo && staffRoute !== "home") return <>
    <StaffTopbar busy={busy} signOut={() => void send("signOut")} />
    {view === "profile" ? <Profile key={state.actor?.id} {...props} /> : staffRoute === "admin" ? <Admin {...props} /> : <Partner {...props} />}
    {message}
  </>;
  return <>
    <header className="site-header"><div className="header-inner">
      <a className="wordmark" href="#home" aria-label="Campus Food home" onClick={() => setQuery("")}><span className="mark"><Utensils size={19} /></span><strong>campus<span>food</span><i>.</i></strong></a>
      <button className="location-btn" onClick={() => setLocationOpen(true)}><MapPin size={21} /><span><strong>{address?.label ?? "Choose location"}<ChevronDown size={14} /></strong><small>{address ? "Change location" : "Search or use GPS"}</small></span></button>
      <div className="header-search"><SearchBox id="market-search" value={query} set={search} placeholder="Search dishes, outlets or meal plans" /></div>
      <div className="header-actions"><a className="profile-icon" aria-label={state.actor ? "Profile for " + state.actor.name : "Demo accounts"} href="#profile">{initials || <UserRound size={19} />}</a>
        <button className="cart-icon" onClick={foodCart} aria-label={`Cart, ${count} items`}><ShoppingBag size={20} /><span>Cart</span>{count > 0 && <b>{count}</b>}</button></div>
    </div>
    <nav className="service-strip" aria-label="Food services"><div>{links.map(([key, label, Icon]) => <a key={key} className={shownRoute === key ? "active" : ""}
      href={"#" + key} onClick={() => setQuery("")}><Icon size={17} />{label}</a>)}</div></nav></header>
    <div className="mobile-search"><SearchBox value={query} set={search} placeholder="Search dishes or outlets" /></div>
    {searching && <HomeMarket key={view} outlets={state.outlets.filter(o => o.active)} address={address} chooseLocation={() => setLocationOpen(true)} go={go} query={query} setQuery={setQuery} variant={view} />}
    {view === "outlet" && (outlet ? <OutletPage key={outlet.id} outlet={outlet} state={state} address={address} cart={cart} change={change} go={go} send={send} buy={buy} busy={busy} /> :
      <main className="page-shell"><Empty title="Outlet unavailable"><a className="outline" href="#directory">Browse food outlets</a></Empty></main>)}
    {view === "cart" && <Checkout key={(plan?.id ?? selected?.id) || "empty"} outlet={selected} plan={plan} cart={planChoice ? null : cart} address={address} change={change} locate={() => setLocationOpen(true)} send={send} go={go} done={done} state={state} />}
    {view === "plans" && <main className="page-shell"><header className="page-title"><h1>Campus meal plans</h1><p>Compare regular mess memberships and FitMeals by outlet.</p></header><Plans outlets={state.outlets.filter(o => o.active)} buy={buy} /></main>}
    {view === "orders" && <Orders state={state} id={id} go={go} busy={busy} send={send} />}
    {view === "memberships" && <Memberships state={state} send={send} busy={busy} go={go} />}
    {view === "polls" && <Polls state={state} send={send} busy={busy} go={go} />}
    {view === "program" && <Program {...props} apply={id === "apply"} />}
    {view === "admin" && <Admin {...props} />}
    {view === "partner" && <Partner key={state.actor?.id} {...props} />}
    {view === "profile" && <Profile key={state.actor?.id} {...props} />}
    {view === "offers" && <main className="page-shell narrow"><header className="page-title"><h1>Campus offers</h1></header>
      <section className="panel"><h2>Save ₹30 on food orders</h2><p>Apply CAMPUS30 at checkout when your food subtotal reaches ₹149.</p><button className="primary" onClick={() => go("directory")}>Browse participating outlets <ArrowRight size={16} /></button></section>
    </main>}
    {!routes.includes(view) && <main className="page-shell"><Empty title="This page is unavailable"><a className="primary" href="#home">Campus home</a></Empty></main>}
    <footer className="footer"><div><strong>Campus Food</strong><p>Independent Food for Thought competition prototype.</p></div></footer>
    {count > 0 && view === "outlet" && <button className="floating-cart" onClick={foodCart}><ShoppingBag size={19} /><span>{count} {count === 1 ? "item" : "items"} · {money(total)}</span><strong>View cart <ArrowRight size={16} /></strong></button>}
    <nav className="bottom-nav" aria-label="Mobile navigation">{mobileLinks.map(([key, label, Icon]) => <a key={key}
      className={shownRoute === key || shownRoute === "plans" && key === "memberships" ? "active" : ""} href={"#" + key} onClick={() => setQuery("")}><Icon size={20} /><span>{label}</span></a>)}</nav>
    {locationOpen && <LocationPanel current={address} outlets={state.outlets.filter(o => o.active)} confirm={setLocation} close={() => setLocationOpen(false)} />}
    {pendingCart && <Modal title="Start a new cart?" close={() => setPendingCart(null)}><p>Your cart contains food from {foodOutlet?.name ?? "another outlet"}.</p><div className="form-buttons">
      <button className="outline" onClick={() => setPendingCart(null)}>Keep current cart</button><button className="primary" onClick={() => { setFoodCart(pendingCart); setPendingCart(null); }}>Replace cart</button></div></Modal>}
    {message}
  </>;
}
