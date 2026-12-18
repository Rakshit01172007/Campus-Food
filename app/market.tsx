"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, CalendarDays, Clock3, Dumbbell, MapPin, Star, TicketCheck, Utensils, Vote } from "lucide-react";
import { CATEGORIES, RADIUS, canDeliver, canOrderDish, dateLabel, dishPrice, distance, MEAL_TIMES, money, today, type Address, type Outlet, type Plan } from "../lib/catalog";
import type { Poll, Snapshot } from "../lib/model";
import { CampusMap } from "./location";
import { Empty, FoodImage, Quantity, SearchBox, SectionTitle, type Navigate, type Send } from "./ui";

export type Change = (outlet: string, dish: string, qty: number) => void;
export type Cart = { outlet: string; items: { id: string; qty: number }[] };

const priceFrom = (outlet: Outlet) => Math.min(...outlet.menu.filter(canOrderDish).map(dishPrice));
const norm = (str: string) => str.toLowerCase().trim();
const isMatch = (o: Outlet, query: string) => norm([o.name, o.type, o.area, o.cuisine, ...o.plans.map(p => p.name),
  ...o.menu.map(d => [d.name, d.group, d.ingredients].join(" "))].join(" ")).includes(norm(query));

type NearbyPlace = { id: string; name: string; address?: string; lat: number; lng: number; url?: string; category?: string };

function NearbyPlaces({ address, outlets }: { address: Address; outlets: Outlet[] }) {
  const [places, setPlaces] = useState<NearbyPlace[]>([]);
  const [status, setStatus] = useState("Loading nearby places…");
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ mode: "nearby", lat: String(address.lat), lng: String(address.lng) });
    void fetch("/api/location?" + params, { signal: controller.signal }).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error();
      setPlaces(data.places); setStatus("");
    }).catch(() => { if (!controller.signal.aborted) setStatus("Google nearby search is unavailable right now."); });
    return () => controller.abort();
  }, [address.lat, address.lng]);
  const rows = places.filter(p => !outlets.some(o => norm(o.name) === norm(p.name)));
  return <section className="discovery-section"><SectionTitle title="Nearby restaurants & cafés" description={`Google Maps places within ${RADIUS} km · external listings`} />
    {status && <p role="status" className="muted">{status}</p>}
    {!status && !rows.length && <p className="muted">No additional nearby places found.</p>}
    <div className="outlet-grid">{rows.map(p => <article className="panel" key={p.id}><h3>{p.name}</h3><p>{p.category} · {distance(p, address).toFixed(1)} km</p><p>{p.address}</p>
      {p.url && <a className="text-link" href={p.url} target="_blank" rel="noreferrer">View on Google Maps <ArrowRight size={15} /></a>}</article>)}</div>
  </section>;
}

export function HomeMarket({ outlets, address, chooseLocation, go, query, setQuery, variant }: {
  outlets: Outlet[]; address: Address | null; chooseLocation: () => void; go: Navigate; query: string; setQuery: (q: string) => void; variant: string;
}) {
  const [filters, setFilters] = useState<string[]>([]);
  const [sort, setSort] = useState("Featured");
  const [map, setMap] = useState(false);
  const [offer, setOffer] = useState(false);
  const fit = variant === "fitmeals";
  const directory = variant === "directory" || !!query || fit;
  const pool = outlets.filter(o => address && distance(o, address) <= RADIUS && (!fit || o.type === "FitMeals"));
  const results = pool.filter(o => isMatch(o, query) && filters.every(f => {
    switch (f) {
      case "Delivery": return canDeliver(o, address);
      case "Pure veg": return o.menu.every(d => d.veg);
      case "4.5+": return o.rating >= 4.5;
      case "Under ₹80": return priceFrom(o) < 80;
      case "Within 1 km": return !!address && distance(o, address) <= 1;
      case "Memberships": return !!o.plans.length;
      case "Cafes": return o.type === "Cafe";
      case "FitMeals": return o.type === "FitMeals";
      default: return true;
    }
  }));
  if (sort === "Nearest" && address) results.sort((a, b) => distance(a, address) - distance(b, address));
  if (sort === "Top rated") results.sort((a, b) => b.rating - a.rating);
  if (sort === "Lowest price") results.sort((a, b) => priceFrom(a) - priceFrom(b));
  const cafe = outlets.find(o => o.id === "campus-brew-cafe");
  return <main className="page-shell discovery">
    {!directory && <section className="campaign">
      <div className="campaign-copy"><span className="campaign-locator"><MapPin size={14} /> {address?.label ?? "Choose your location"}</span>
        <h1>Good food.<br />Near campus.</h1>
        <p>Homestyle thalis, café bites and monthly meal plans.</p>
        <button className="cream-button" onClick={() => address ? go("directory") : chooseLocation()}>Explore nearby food <ArrowRight size={16} /></button>
      </div>
      <div className="campaign-photo"><FoodImage food="brew" alt="Grilled sandwich, iced coffee, fries and steamed momos" eager /></div>
      <button className="campaign-offer" onClick={() => setOffer(!offer)} aria-expanded={offer}><TicketCheck size={17} /><span><strong>₹30 off</strong><small>on orders ₹149+</small></span></button>
    </section>}
    {offer && <div className="notice"><strong>CAMPUS30</strong> · Save ₹30 on food orders of ₹149 or more in demo checkout. <button className="text-link" onClick={() => cafe && go("outlet/" + cafe.id)}>Shop Campus Brew <ArrowRight size={15} /></button></div>}
    {!directory && <section className="discovery-section">
      <SectionTitle title="What are you craving?" link="All outlets" action={() => go("directory")} />
      <div className="food-rail">{CATEGORIES.slice(1).map(([label, image, keyword]) =>
        <button key={label} onClick={() => { setQuery(keyword); go("directory"); }}><span><FoodImage eager food={image} alt="" /></span><strong>{label}</strong></button>)}</div>
    </section>}
    {directory && <header className="page-title">
      <h1>{fit ? "FitMeals" : query ? `Results for “${query}”` : "Campus food outlets"}</h1>
      <p>{fit ? "Protein bowls and meal plans near your location." : "Browse food near your selected location."}</p>
    </header>}
    {fit && pool[0] && <div className="fit-feature panel"><FoodImage food="paneer-bowl" alt="Paneer rice bowl" /><div><h2>FitClub Kitchen</h2><p>Order à la carte or compare Fit Basic and Fit Plus.</p><button className="primary" onClick={() => go("outlet/fitclub-kitchen")}>Browse FitMeals <ArrowRight size={16} /></button></div></div>}
    <section className="discovery-section" id="outlets">
      <SectionTitle title={directory ? `${results.length} ${results.length === 1 ? "outlet" : "outlets"}` : "CampusFood outlets nearby"}
        description={address ? `Distances from ${address.label} · straight-line` : "Choose a location to see nearby outlets."}
        link={map ? "Hide map" : "Show map"} action={() => setMap(!map)} />
      <div className="filters">
        <select aria-label="Sort outlets" value={sort} onChange={e => setSort(e.target.value)}>
          {["Featured", "Nearest", "Top rated", "Lowest price"].map(s => <option key={s}>{s}</option>)}
        </select>
        {["Delivery", "Pure veg", "4.5+", "Under ₹80", "Within 1 km", "Memberships", "Cafes", "FitMeals"].map(f =>
          <button key={f} className={"chip" + (filters.includes(f) ? " selected" : "")} aria-pressed={filters.includes(f)} onClick={() => setFilters(filters.includes(f) ? filters.filter(x => x !== f) : [...filters, f])}>{f}</button>)}
      </div>
      {map && <CampusMap outlets={results} pin={address} open={id => go("outlet/" + id)} />}
      {!address ? <Empty title="Choose your location"><button className="primary" onClick={chooseLocation}>Set location</button></Empty> : !results.length && <Empty title="No CampusFood outlets match" text="Try a different location or clear the filters."><button className="outline" onClick={() => { setFilters([]); setQuery(""); }}>Clear filters</button></Empty>}
      <div className="outlet-grid">{results.map((o, index) =>
        <a key={o.id} className="outlet-card" href={"#outlet/" + o.id}>
          <div className="outlet-photo"><FoodImage food={o.image} alt={o.cuisine} eager={index < 4} />
            <span className="photo-tag">{o.type === "Cafe" ? "Café" : o.type}</span>
            <strong>{o.plans.length ? "Plans from " + money(Math.min(...o.plans.map(p => p.price))) :
              Number.isFinite(priceFrom(o)) ? "Bites from " + money(priceFrom(o)) : "Menu unavailable"}</strong></div>
          <div className="outlet-info"><h3>{o.name}</h3><span className="rating"><Star size={12} fill="currentColor" />{o.rating.toFixed(1)}</span>
          <p>{o.cuisine}</p><p><strong>{address ? distance(o, address).toFixed(1) : "—"} km</strong> · {o.area}</p>
          <small>{address && !canDeliver(o, address) ? "Pickup / dine-in only here" : `${o.minutes}–${o.minutes + 10} min · demo estimate`}</small></div>
        </a>)}</div>
    </section>
    {address && !fit && !query && !filters.length && <NearbyPlaces key={`${address.lat},${address.lng}`} address={address} outlets={results} />}
    {!directory && <section className="quick-links">
      <a href="#plans"><Utensils size={22} /><span><strong>Mess memberships</strong><small>From ₹1,800 a month</small></span><ArrowRight size={18} /></a>
      <a href="#fitmeals"><Dumbbell size={22} /><span><strong>FitMeals</strong><small>Bowls and monthly plans</small></span><ArrowRight size={18} /></a>
      <a href="#program"><CalendarDays size={22} /><span><strong>Student Program</strong><small>Campus cafe and internships</small></span><ArrowRight size={18} /></a>
    </section>}
  </main>;
}

export function OutletPage({ outlet, state, address, cart, change, go, send, buy, busy }: {
  outlet: Outlet; state: Snapshot; address: Address | null; cart: Cart | null; change: Change; go: Navigate; send: Send;
  buy: (outlet: Outlet, plan: Plan) => void; busy: boolean;
}) {
  const [tab, setTab] = useState("Menu");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const menus = state.menus.filter(m => m.outlet === outlet.id && m.date >= today());
  const polls = state.polls.filter(p => p.outlet === outlet.id && p.date >= today());
  const dishes = outlet.menu.filter(d => norm(d.name + " " + d.group + " " + (d.ingredients ?? "")).includes(norm(query)) &&
    (filter === "All" || filter === "Veg" && d.veg || filter === "Non-veg" && !d.veg ||
      filter === "25g+ protein" && (d.protein ?? 0) >= 25 || filter === "Under 450 kcal" && d.calories !== undefined && d.calories < 450 ||
      filter === "Under ₹130" && dishPrice(d) < 130));
  const groups = [...new Set(dishes.map(d => d.group))];
  return <main className="page-shell outlet-page">
    <button className="text-link back" onClick={() => go("directory")}><ArrowLeft size={17} /> All outlets</button>
    <section className="outlet-summary">
      <div className="outlet-summary-image"><FoodImage food={outlet.image} alt={outlet.cuisine} eager /></div>
      <div className="summary-text"><h1>{outlet.name}</h1><p>{outlet.cuisine}</p>
        <div className="summary-meta"><span className="rating"><Star size={13} fill="currentColor" />{outlet.rating} demo rating</span><span><Clock3 size={16} />{outlet.hours}</span></div>
        <p><MapPin size={15} /> {outlet.area}{address ? ` · ${distance(outlet, address).toFixed(1)} km straight-line from your pin` : ""}</p>
        <p>{outlet.modes.join(" · ")}{address && !canDeliver(outlet, address) ? " · Outside delivery area" : ""}</p>
        {outlet.id === "campus-culinary-cafe" && <p className="small">Proposed university cafe · competition demo</p>}
      </div>
    </section>
    {outlet.plans.length > 0 && <nav className="tabs" aria-label="Outlet sections">
      {["Menu", "Memberships", "Weekly menu", "Student voting"].map(t => <button key={t} aria-pressed={tab === t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>{t}</button>)}
    </nav>}
    {tab === "Menu" && <section className="menu-section">
      <SectionTitle title="Order from the menu" description={outlet.type === "FitMeals" ? "Nutrition values are illustrative demo estimates per serving." : undefined} />
      <SearchBox value={query} set={setQuery} placeholder="Search this menu" />
      <div className="filters">{["All", "Veg", "Non-veg", ...(outlet.type === "FitMeals" ? ["25g+ protein", "Under 450 kcal", "Under ₹130"] : [])].map(f =>
        <button className={"chip" + (f === filter ? " selected" : "")} key={f} aria-pressed={f === filter} onClick={() => setFilter(f)}>{f}</button>)}</div>
      {!groups.length && <Empty title="No matching dishes" text="Try a different search or diet filter." />}
      {groups.map(group => <div className="menu-group" key={group}><h2>{group}</h2>
        {dishes.filter(d => d.group === group).map(d => <div className="menu-row" key={d.id}>
          <div><span className={d.veg ? "veg-mark" : "nonveg-mark"} aria-label={d.veg ? "Vegetarian" : "Non-vegetarian"} role="img" />
            <h3>{d.name}</h3><strong>{money(dishPrice(d))}</strong>{d.discountedPrice !== undefined && <del className="dish-list-price">{money(d.price)}</del>}
            {d.ingredients && <p>{d.ingredients}</p>}
            {d.protein !== undefined && d.calories !== undefined && <small className="positive">{d.protein}g protein · {d.calories} kcal · demo estimate</small>}</div>
          <div className="menu-add"><div className="menu-photo"><FoodImage food={d.image} photo={d.photo} alt={d.name} /></div>
            <Quantity name={d.name} disabled={!canOrderDish(d) || d.stock <= (cart?.outlet === outlet.id ? cart.items.find(i => i.id === d.id)?.qty ?? 0 : 0)}
              qty={cart?.outlet === outlet.id ? cart.items.find(i => i.id === d.id)?.qty ?? 0 : 0} set={qty => change(outlet.id, d.id, qty)} /></div>
        </div>)}</div>)}
    </section>}
    {tab === "Memberships" && <Plans outlets={[outlet]} buy={buy} />}
    {tab === "Weekly menu" && <section className="menu-section"><SectionTitle title="Published weekly menu" description="Meal times in IST. Daily menus are managed by the outlet." />
      {!menus.length && <Empty title="No menu published yet" />}
      {[...new Set(menus.map(m => m.date))].sort().slice(0, 7).map(date => <div key={date} className="panel schedule">
        <h3>{date === today() ? "Today" : date === today(1) ? "Tomorrow" : dateLabel(date)}</h3>
        {menus.filter(m => m.date === date).sort((a, b) => Object.keys(MEAL_TIMES).indexOf(a.slot) - Object.keys(MEAL_TIMES).indexOf(b.slot))
          .map(m => <div className="row" key={m.slot}><span>{m.slot} <small>{MEAL_TIMES[m.slot]}</small></span><strong>{outlet.menu.find(d => d.id === m.dish)?.name}</strong></div>)}
      </div>)}
    </section>}
    {tab === "Student voting" && <section className="menu-section"><SectionTitle title="Vote for tomorrow’s mains" description="Active subscribers can vote on the meals in their plan." />
      {!polls.length && <Empty title="No polls published yet" />}
      {polls.map(p => <PollView key={p.id} poll={p} outlet={outlet} state={state} send={send} busy={busy} />)}
    </section>}
  </main>;
}

export function Plans({ outlets, buy }: { outlets: Outlet[]; buy: (o: Outlet, p: Plan) => void }) {
  return <div className="plan-list">{outlets.filter(o => o.plans.length).map(o => <section key={o.id}>
    <SectionTitle title={o.name} description={o.type === "FitMeals" ? "Fitness memberships" : "Regular mess memberships"} />
    <div className="plan-grid">{o.plans.map(p => <article className="panel plan" key={p.id}>
      <h3>{p.name}</h3><p className="plan-amount">{money(p.price)} <small>/ 30 days</small></p>
      <p>{p.days} service days · {p.slots.length * p.days} meals</p><p>{p.slots.join(" · ")}</p>
      <small>{o.modes.join(" · ")}{o.modes.includes("Delivery") && ` · ${money(p.fee)} per delivered meal`}</small>
      <button className="primary" onClick={() => buy(o, p)}>Select plan <ArrowRight size={16} /></button>
    </article>)}</div>
  </section>)}</div>;
}

export function PollView({ poll, outlet, state, send, busy, manage = false }: {
  poll: Poll; outlet: Outlet; state: Snapshot; send: Send; busy: boolean; manage?: boolean;
}) {
  const [option, setOption] = useState<number>();
  const closed = poll.closed || Date.parse(poll.close) <= Date.now() || poll.confirmed !== undefined;
  const verifiedStudent = state.actor?.role === "student" && state.actor.verified;
  const activeMember = state.memberships.some(m => m.user === state.actor?.id && m.outlet === outlet.id && m.status === "Active" && m.expiry > today() && m.slots.includes(poll.slot));
  const eligible = !!verifiedStudent && (outlet.type === "Cafe" || activeMember);
  const total = poll.counts.reduce((a, b) => a + b, 0);
  const top = Math.max(...poll.counts);
  const tied = poll.counts.filter(n => n === top).length > 1;
  const time = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }).format(new Date(poll.close));
  return <article className="panel poll">
    <header className="row"><div><h3>{poll.slot} main · {dateLabel(poll.date)}</h3><p className="muted">{closed ? "Voting closed" : "Closes " + time + " IST"} · {total} votes</p></div><Vote size={22} /></header>
    <div className="poll-options">{poll.options.map((id, index) => {
      const dish = outlet.menu.find(d => d.id === id);
      const count = poll.counts[index];
      const chosen = index === (poll.myVote ?? option);
      return <button key={id} className={"poll-choice" + (chosen ? " selected" : "")} onClick={() => setOption(index)}
        disabled={manage ? !closed || poll.confirmed !== undefined || count !== top : !eligible || !!closed || poll.myVote !== undefined} aria-pressed={chosen}>
        <span className="poll-img"><FoodImage food={dish?.image} photo={dish?.photo} alt={dish?.name ?? id} /></span><span><strong>{dish?.name ?? id}</strong>
          <small>{total ? Math.round(100 * count / total) : 0}% · {count} votes{poll.confirmed === index ? " · confirmed" : ""}</small></span></button>;
    })}</div>
    {poll.confirmed === undefined && (manage ? <div className="form-buttons">
      {closed ? <><p className="muted">{!total ? "No votes. Select any option." : tied ? "Tied result. Select one of the leaders." : "Select the winning dish."}</p>
        <button className="primary" disabled={busy || option === undefined || poll.counts[option] !== top} onClick={() => send("confirmPoll", { id: poll.id, option })}>Confirm and publish</button></>
        : <button className="outline" disabled={busy} onClick={() => send("closePoll", { id: poll.id })}>Close voting</button>}
    </div> : <div className="form-buttons">{poll.myVote !== undefined ? <strong className="positive">Vote recorded</strong>
      : !eligible ? <p className="muted">{outlet.type === "Cafe" ? "Verified campus student account required" : `Active ${poll.slot.toLowerCase()} membership required`}</p> : !closed &&
      <button className="primary" disabled={busy || option === undefined} onClick={() => send("vote", { id: poll.id, option })}>Submit vote</button>}</div>)}
  </article>;
}

export function Polls({ state, send, busy, go }: { state: Snapshot; send: Send; busy: boolean; go: Navigate }) {
  const active = state.polls.filter(p => !p.closed && p.confirmed === undefined && p.date >= today() && Date.parse(p.close) > Date.now())
    .sort((a, b) => a.date.localeCompare(b.date) || ["Breakfast", "Lunch", "Dinner"].indexOf(a.slot) - ["Breakfast", "Lunch", "Dinner"].indexOf(b.slot));
  return <main className="page-shell narrow">
    <header className="page-title"><h1>Vote on tomorrow’s menu</h1><p>Choose a dish from a campus outlet. Mess and FitMeals votes follow your active meal plan. Verified students can vote on cafe menus.</p></header>
    {!state.actor && <section className="panel"><p>Choose a student demo account to check voting eligibility.</p><button className="primary" onClick={() => go("profile")}>Choose demo account <ArrowRight size={16} /></button></section>}
    {active.map(poll => {
      const outlet = state.outlets.find(o => o.id === poll.outlet);
      if (!outlet) return null;
      return <section className="poll-listing" key={poll.id}><SectionTitle title={outlet.name} description="Tomorrow · votes update the outlet’s planned menu" />
        <PollView poll={poll} outlet={outlet} state={state} send={send} busy={busy} />
        {outlet.type !== "Cafe" && !state.memberships.some(m => m.user === state.actor?.id && m.outlet === outlet.id && m.status === "Active" && m.expiry > today() && m.slots.includes(poll.slot)) &&
          <button className="text-link poll-plan-link" onClick={() => go("outlet/" + outlet.id)}>View eligible {poll.slot.toLowerCase()} plans <ArrowRight size={15} /></button>}
      </section>;
    })}
    {!!active.length && <p className="small muted">Menu polls are demo data. Only active memberships for that outlet and meal can vote; each student can vote once per poll.</p>}
    {!active.length && <section className="panel"><h2>No open polls right now</h2><p>Check the outlet menu later or browse the campus plans.</p><button className="outline" onClick={() => go("plans")}>Browse meal plans</button></section>}
  </main>;
}
