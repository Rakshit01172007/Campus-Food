"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, CalendarDays, GraduationCap, LogOut, ShieldCheck, Store } from "lucide-react";
import { ASSETS, CAMPUS, dateLabel, DEPARTMENTS, EXPENSE_CATEGORIES, money, ORDER_STEPS, today, type Slot } from "../lib/catalog";
import type { Intern, Snapshot } from "../lib/model";
import { Empty, FoodImage, Modal, SectionTitle, type Navigate, type Send } from "./ui";
import { PollView } from "./market";
import { BarReport, PortalFrame, RangePicker, RecordTable, RevenueReport, StatCards, completed, findRecords, recordDay, usePortalRange } from "./ops-dashboard";

type Props = { state: Snapshot; send: Send; go: Navigate; busy: boolean };
type Data = Record<string, FormDataEntryValue>;

function Form({ action, children, label = "Save", busy, className = "" }: {
  action: (data: Data) => unknown; children: ReactNode; label?: string; busy: boolean; className?: string;
}) {
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void action(Object.fromEntries(new FormData(e.currentTarget)));
  }
  return <form onSubmit={submit} className={"app-form " + className}>{children}<button type="submit" className="primary" disabled={busy}>{label}</button></form>;
}

function Field({ name, label, type = "text", required = true, value }: { name: string; label: string; type?: string; required?: boolean; value?: string | number }) {
  return <label className="field"><span>{label}</span><input type={type} name={name} required={required} maxLength={240} min={type === "number" ? 0 : undefined} defaultValue={value} /></label>;
}

function Select({ name, label, choices }: { name: string; label: string; choices: string[] }) {
  return <label className="field"><span>{label}</span><select name={name} required>{choices.map(c => <option key={c}>{c}</option>)}</select></label>;
}

export function Profile({ state, send, go, busy }: Props) {
  const actor = state.actor;
  const [birthdayConsent, setBirthdayConsent] = useState(!!actor?.birthday);
  async function enter(id: string, route: string) {
    if (await send("scenario", { id })) go(route);
  }
  return <main className="page-shell narrow"><header className="page-title"><h1>{actor ? "Your account" : "Welcome to Campus"}</h1>
    {state.demo && <p>Competition demo accounts · use fictional details.</p>}</header>
    {actor && <section className="panel"><div className="row"><div><h2>{actor.name}</h2><p>{actor.role === "student" && actor.verified ? "Verified campus student" : actor.role}</p>
      {actor.email && <p>{actor.email}</p>}<small>{actor.course}</small></div>
      <button className="outline" disabled={busy} onClick={() => send("signOut")}><LogOut size={16} /> Sign out</button></div>
      <div className="form-buttons"><a className="outline" href="#orders">My orders</a><a className="outline" href="#memberships">My memberships</a>
        {(actor.role === "owner" || actor.role === "intern") && <a className="outline" href="#partner">Partner portal</a>}
        {actor.role === "admin" && <a className="outline" href="#admin">Admin portal</a>}</div>
    </section>}
    {actor?.role === "student" && !actor.verified && <section className="panel"><h2>Student enrollment</h2><p>{CAMPUS.name} · {actor.enrollment ?? "Not submitted"}</p>
      {actor.enrollment !== "Pending" && <Form label="Submit enrollment" busy={busy} action={d => send("enroll", d)}><Field name="name" label="Full name" value={actor.name} />
        <Field name="course" label="Course" value={actor.course} /><Field name="enrollment" label="Enrollment number" /></Form>}</section>}
    {!state.demo && actor?.role === "student" && <section className="panel"><h2>Outlet partner registration</h2>
      {actor.partnerRequest ? <p>Request pending campus review.</p> : <Form busy={busy} label="Request partner access" action={data => send("partnerApply", data)}>
        <Field name="note" label="Outlet name and operating details" />
      </Form>}</section>}
    {actor?.role === "student" && <section className="panel"><h2>Campus rewards</h2>
      <Form busy={busy} label="Save birthday preference" action={data => send("birthday", { ...data, consent: birthdayConsent })}>
        <label className="check-grid"><span><input type="checkbox" checked={birthdayConsent} onChange={event => setBirthdayConsent(event.target.checked)} /> Use my birthday to check reward eligibility</span></label>
        {birthdayConsent && <Field name="birthday" label="Birthday" type="date" value={actor.birthday} />}
      </Form>
      {!state.rewards?.length && <p>No rewards available yet.</p>}
      {state.rewards?.map(reward => <article className="ops-row" key={reward.id}>
        <h3>{reward.name}</h3><p>{reward.offer === "Discount" ? money(reward.amount) + " off" : "Complimentary " + reward.dishName} · {state.outlets.find(outlet => outlet.id === reward.outlet)?.name ?? "Campus outlets"}</p>
        <p>{reward.redeemed ? "Redeemed on " + dateLabel(reward.redeemed.date) : "Available through " + dateLabel(reward.ends)}</p>
      </article>)}
    </section>}
    {actor && <section className="panel"><h2>Notifications</h2>
      {!state.notifications?.length && <p>No account notifications yet.</p>}
      {state.notifications?.map(notice => <article className="ops-row" key={notice.id}>
        <h3>{notice.title}</h3><p>{notice.message}</p><small>{dateLabel(notice.at)}</small>
      </article>)}
    </section>}
    {actor?.role === "student" && <details className="panel"><summary>Campus support and feedback</summary>
      <Form busy={busy} label="Send to campus support" action={data => send("supportSubmit", data)}>
        <Field name="subject" label="Subject" />
        <label className="field">Related order<select name="order"><option value="">No order</option>{state.orders.map(order =>
          <option key={order.id} value={order.id}>#{order.id.slice(0, 8)} · {dateLabel(order.at)}</option>)}</select></label>
        <label className="field">Rating for a completed order (your comment is shared with the outlet)<select name="rating"><option value="">No rating</option>
          {[1, 2, 3, 4, 5].map(rating => <option key={rating} value={rating}>{rating} / 5</option>)}</select></label>
        <label className="field">Message<textarea name="message" maxLength={1200} required /></label>
      </Form>
      {state.support?.map(ticket => <article className="ops-row" key={ticket.id}><strong>{ticket.subject}</strong>
        <p>{ticket.status}</p>{ticket.reply && <p>{ticket.reply}</p>}</article>)}
    </details>}
    {state.demo && <section className="panel scenario-panel"><SectionTitle title="Demo access" description="Each scenario uses the same isolated demo workspace in this browser." />
      <div className="scenario-grid">
        <button disabled={busy} onClick={() => enter("student", "home")}><GraduationCap size={20} />Verified HM student<ArrowRight size={15} /></button>
        <button disabled={busy} onClick={() => enter("guest-student", "profile")}><GraduationCap size={20} />New student<ArrowRight size={15} /></button>
        <button disabled={busy} onClick={() => enter("admin", "admin")}><ShieldCheck size={20} />Campus admin<ArrowRight size={15} /></button>
        <button disabled={busy} onClick={() => enter("intern", "partner")}><CalendarDays size={20} />Approved HM intern<ArrowRight size={15} /></button>
      </div>
      <label className="field">Outlet owner scenario<select disabled={busy} value="" onChange={e => e.target.value && void enter("owner:" + e.target.value, "partner")}>
        <option value="" disabled>Choose an outlet owner</option>{state.outlets.map(o => <option value={o.id} key={o.id}>{o.name}</option>)}
      </select></label>
    </section>}
  </main>;
}

export function Program({ state, send, go, busy, apply }: Props & { apply: boolean }) {
  const myApplication = state.applications.find(a => a.user === state.actor?.id);
  const eligible = state.actor?.verified && /hotel management|bhm/i.test(state.actor.course ?? "");
  return <main className="page-shell narrow">
    <header className="page-title"><h1>{apply ? "Hotel Management internship" : "Graphic Era Student Program"}</h1><p>{CAMPUS.name} · {CAMPUS.area}</p></header>
    {!apply && <><div className="program-cover"><FoodImage food="brew" alt="Campus cafe favourites" /></div>
      <section className="panel"><h2>Campus Culinary Cafe</h2><p>{state.partnership} · competition demo. Order affordable café food around Graphic Era or apply for supervised Hotel Management training.</p>
        <div className="form-buttons"><button className="primary" onClick={() => go("outlet/campus-culinary-cafe")}><Store size={17} /> Explore the cafe</button>
          <button className="outline" onClick={() => go("program/apply")}><GraduationCap size={18} /> Apply as an HM intern</button></div></section></>}
    {(apply || myApplication) && <section className="panel application"><h2>{myApplication && myApplication.status !== "Rejected" ? "Your application" : "Apply for the cafe internship"}</h2>
      {myApplication && <p className="notice" role="status">{myApplication.department} · {myApplication.status}</p>}
      {state.actor?.role === "intern" && <a className="primary" href="#partner">Open intern workspace <ArrowRight size={16} /></a>}
      {apply && (eligible && (!myApplication || myApplication.status === "Rejected") && state.actor?.role !== "intern" ?
        <Form action={d => send("apply", d)} busy={busy} label="Submit application">
          <Field name="name" label="Full name" value={state.actor?.name} />
          <label className="field">University<input value={CAMPUS.name} readOnly /></label>
          <label className="field">Course<input value={state.actor?.course} readOnly /></label>
          <Field name="enrollment" label="University enrollment number" /><Field name="email" label="University email" type="email" />
          <Select name="year" label="Academic year" choices={["1st year", "2nd year", "3rd year", "4th year"]} />
          <Field name="contact" label="Contact (optional)" required={false} />
          <Select name="department" label="Preferred department" choices={DEPARTMENTS} /><Field name="availability" label="Availability" />
          <label className="field">Motivation for joining<textarea name="motivation" rows={3} required maxLength={800} /></label>
        </Form> : !eligible && <p>Verified Hotel Management students can apply. <a className="text-link" href="#profile">Check demo account</a></p>)}
    </section>}
  </main>;
}

export function Partner({ state, send, go, busy }: Props) {
  const [tab, setTab] = useState("Overview");
  const [query, setQuery] = useState("");
  const [orderStatus, setOrderStatus] = useState("All orders");
  const [menuSlot, setMenuSlot] = useState<Slot>("Breakfast");
  const [pollSlot, setPollSlot] = useState<Slot>("Breakfast");
  const [rotationSlot, setRotationSlot] = useState<Slot>("Breakfast");
  const { range, setRange } = usePortalRange();
  const actor = state.actor;
  const intern = state.interns.find(i => i.user === actor?.id);
  const outlet = state.outlets.find(o => o.id === actor?.outletId);
  if (actor?.role === "intern" && intern) return <InternHome intern={intern} notifications={state.notifications} send={send} busy={busy} />;
  if (actor?.role !== "owner" || !outlet) return <main className="page-shell"><Empty title="Partner access required" text="Sign in as an outlet owner or approved intern." ><button className="outline" onClick={() => go("profile")}>Your account</button></Empty></main>;
  const selected = findRecords(state, range, outlet.id);
  const monthly = findRecords(state, { from: today().slice(0, 8) + "01", to: today() }, outlet.id);
  const revenue = (records: typeof selected) => records.orders.reduce((sum, row) => sum + row.bill.total - row.bill.delivery, 0) +
    records.subscriptions.reduce((sum, row) => sum + row.paid, 0);
  const expenses = selected.expenses.reduce((sum, row) => sum + row.amount, 0);
  const active = state.memberships.filter(row => row.status === "Active" && row.expiry > today());
  const mess = outlet.type !== "Cafe";
  const ownSend = (action: string, data: Record<string, unknown>) => send(action, { ...data, outlet: outlet.id });
  const pollable = (slot: Slot) => outlet.menu.filter(d => d.slots.includes(slot) && !["Extras", "Drinks", "Sides"].includes(d.group));
  const tabs = ["Overview", "Orders", "Menu & stock", ...(mess ? ["Memberships"] : []), "Voting & menus", ...(mess ? ["Redemption"] : []),
    "Transactions", "Expenses", "Feedback", ...(outlet.id === "campus-culinary-cafe" ? ["Internships"] : [])];
  const search = (name: string) => <label className="field">{name}<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>;
  const match = (...values: string[]) => values.some(value => value.toLowerCase().includes(query.trim().toLowerCase()));
  return <PortalFrame title={outlet.name} description="Outlet operations and sales" variant="owner" tabs={tabs} active={tab}
    onChange={next => { setTab(next); setQuery(""); }}>
        {tab === "Internships" && <InternRoster interns={state.interns} send={send} busy={busy} />}
        {["Overview", "Transactions", "Expenses"].includes(tab) && <RangePicker range={range} setRange={setRange} />}
        {tab === "Overview" && <>
          <StatCards items={[
            { label: "Today’s orders", value: state.orders.filter(row => recordDay(row.at) === today()).length },
            { label: "Total sales", value: money(revenue(selected)), detail: "Selected period, excluding delivery" },
            { label: "Monthly revenue", value: money(revenue(monthly)), detail: "Month to date" },
            { label: "Today’s expenditures", value: money(state.expenses.filter(row => row.date === today()).reduce((sum, row) => sum + row.amount, 0)) },
            { label: "Estimated operating profit", value: money(revenue(selected) - expenses), detail: "Recorded sales less recorded expenses" },
            { label: "Pending orders", value: selected.orders.filter(row => !completed(row)).length },
            { label: "Completed orders", value: selected.orders.filter(completed).length },
            ...(mess ? [{ label: "Active memberships", value: active.length }] : []),
          ]} />
          <RevenueReport orders={selected.orders} subscriptions={selected.subscriptions} />
          <section className="panel"><SectionTitle title="Operating hours" /><Form busy={busy} label="Save operating hours" action={data => ownSend("outletHours", data)}>
            <Field name="hours" label="Public operating hours" value={outlet.hours} /></Form></section>
          {mess && <section className="panel"><SectionTitle title="Membership capacity" /><Form busy={busy} action={data => ownSend("capacity", data)}>
            <Field type="number" name="capacity" label="Maximum active memberships" value={outlet.capacity} /></Form></section>}
        </>}
        {tab === "Orders" && <section className="panel"><SectionTitle title="Order fulfilment" />
          <div className="portal-form-grid">{search("Search order or dish")}<label className="field">Order status<select value={orderStatus} onChange={event => setOrderStatus(event.target.value)}>
            {["All orders", "Pending", "Completed"].map(status => <option key={status}>{status}</option>)}</select></label></div>
          <RecordTable headers={["Order", "Details", "Status", "Total", "Next step"]} empty="No orders match your filters."
            rows={state.orders.filter(row => match(row.id, row.mode, row.lines.map(line => line.name).join(" ")) &&
              (orderStatus === "All orders" || completed(row) === (orderStatus === "Completed"))).slice().reverse().map(row => ({
              id: row.id, cells: [row.id.slice(0, 8), <details key="order"><summary>{row.mode} · {dateLabel(row.at)}</summary>
                {row.lines.map(line => <p key={line.id}>{line.qty} × {line.name}</p>)}{row.address && <p>{row.address.label}</p>}{row.rider && <p>{row.rider}</p>}</details>,
                ORDER_STEPS[row.mode][row.step], money(row.bill.total),
                completed(row) ? "Complete" : <button key="next" className="outline" disabled={busy} onClick={() => send("orderAdvance", { id: row.id, step: row.step })}>
                  {row.step === 0 ? "Accept order" : "Mark " + ORDER_STEPS[row.mode][row.step + 1].toLowerCase()}</button>],
            }))} />
        </section>}
        {tab === "Menu & stock" && <section className="panel"><SectionTitle title="Menu prices and inventory" />
          {search("Search dishes")}
          <details className="ops-row"><summary>Add a dish</summary>
            <Form busy={busy} label="Add dish" action={data => ownSend("addDish", data)}>
              <Field name="name" label="Dish name" /><Select name="slot" label="Meal period" choices={["Breakfast", "Lunch", "Dinner"]} />
              <Select name="diet" label="Diet" choices={["Vegetarian", "Non-vegetarian"]} />
              <Field name="price" type="number" label="Price ₹" /><Field name="stock" type="number" label="Initial stock" />
              <Field name="ingredients" label="Ingredients" required={false} />
              {outlet.type === "FitMeals" && <><Field name="protein" type="number" label="Protein (g)" /><Field name="calories" type="number" label="Calories per serving" /></>}
              <label className="field">Matching photo<select name="image"><option value="">No photo</option>
                {Object.keys(ASSETS).sort().map(key => <option key={key} value={key}>{key.replaceAll("-", " ")}</option>)}
              </select></label>
            </Form>
          </details>
          <RecordTable headers={["Dish", "Price", "Stock", "Availability", "Edit"]} empty="No dishes match your search."
            rows={outlet.menu.filter(dish => match(dish.name, dish.group)).map(dish => ({ id: dish.id, cells: [
              dish.name, money(dish.price), dish.stock, dish.stock > 0 ? "Available" : "Sold out",
              <details key="edit"><summary>Edit dish</summary><Form busy={busy} label="Save dish" action={data => ownSend("dish", { ...data, id: dish.id })}>
                <Field name="name" label="Dish name" value={dish.name} /><Field name="price" type="number" label="Price ₹" value={dish.price} />
                <Field name="stock" type="number" label="Available stock (0 for sold out)" value={dish.stock} />
                <label className="field">Diet<select name="diet" defaultValue={dish.veg ? "Vegetarian" : "Non-vegetarian"}><option>Vegetarian</option><option>Non-vegetarian</option></select></label>
                <Field name="ingredients" label="Ingredients" value={dish.ingredients} required={false} />
                <label className="field">Dish image<select name="image" defaultValue={dish.image ?? ""}><option value="">No photo</option>
                  {Object.keys(ASSETS).sort().map(key => <option key={key} value={key}>{key.replaceAll("-", " ")}</option>)}</select></label>
              </Form></details>,
            ] }))} />
        </section>}
        {tab === "Memberships" && mess && <section className="panel"><SectionTitle title="Membership plans" description={active.length + " active memberships"} />
          {[null, ...outlet.plans].map(plan => <details className="ops-row" key={plan?.id ?? "new"}><summary>{plan?.name ?? "Create membership plan"}</summary>
            <Form busy={busy} label={plan ? "Save plan" : "Create plan"} action={data => ownSend("plan", { ...data, id: plan?.id,
              slots: ["Breakfast", "Lunch", "Dinner"].filter(slot => data["plan-" + slot]) })}>
              <Field name="name" label="Plan name" value={plan?.name} /><Field name="price" type="number" label="Monthly price ₹" value={plan?.price} />
              <Field name="days" type="number" label="Meal days per month" value={plan?.days ?? 26} />
              {outlet.modes.includes("Delivery") && <Field name="fee" type="number" label="Per-meal delivery fee ₹" value={plan?.fee ?? 0} />}
              <div className="check-grid">{(["Breakfast", "Lunch", "Dinner"] as const).map(slot => <label key={slot}>
                <input type="checkbox" name={"plan-" + slot} defaultChecked={plan?.slots.includes(slot)} />{slot}</label>)}</div>
            </Form></details>)}
          <RecordTable headers={["Plan", "Status", "Meals left", "Expires"]} rows={state.memberships.map(row => ({ id: row.id,
            cells: [row.name, row.expiry <= today() ? "Expired" : row.status, row.remaining, dateLabel(row.expiry)],
          }))} empty="No recorded subscriptions yet." /></section>}
        {tab === "Voting & menus" && <>
          <section className="panel"><SectionTitle title="Publish a daily menu" />
            <Form action={d => ownSend("menu", { ...d, tomorrow: d.date === "Tomorrow" })} label="Publish menu" busy={busy}>
              <Select name="date" label="Meal date" choices={["Today", "Tomorrow"]} />
              <label className="field"><span>Meal</span><select name="slot" value={menuSlot} onChange={event => setMenuSlot(event.target.value as Slot)}>{["Breakfast", "Lunch", "Dinner"].map(slot => <option key={slot}>{slot}</option>)}</select></label>
              <label className="field">Dish<select name="dish" key={menuSlot}>{outlet.menu.filter(d => d.slots.includes(menuSlot)).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
            </Form></section>
          {mess && <section className="panel"><SectionTitle title="Seven-day rotating meals" description="Set the default menu for each day. Published menus and confirmed polls take priority." />
            <label className="field">Rotation meal period<select value={rotationSlot} onChange={event => setRotationSlot(event.target.value as Slot)}>
              {["Breakfast", "Lunch", "Dinner"].map(slot => <option key={slot}>{slot}</option>)}</select></label>
            <Form key={rotationSlot} action={data => ownSend("rotation", { slot: rotationSlot, dishes: Array.from({ length: 7 }, (_, day) => data["day-" + day]) })}
              label="Save seven-day rotation" busy={busy}>
              <div className="portal-form-grid">{Array.from({ length: 7 }, (_, day) => <label className="field" key={day}>{dateLabel(today(day))}
                <select name={"day-" + day} defaultValue={state.menus.find(row => row.outlet === outlet.id && row.slot === rotationSlot && row.date === today(day))?.dish}>
                  {pollable(rotationSlot).map(dish => <option key={dish.id} value={dish.id}>{dish.name}</option>)}</select></label>)}</div>
            </Form>
          </section>}
          <section className="panel"><SectionTitle title="Create tomorrow’s poll" description="Choose meal-specific dishes. Voting closes at the selected time in IST." />
            <Form action={d => ownSend("publishPoll", { slot: pollSlot, close: d.close, options: pollable(pollSlot).filter(x => d["dish-" + x.id]).map(x => x.id) })} label="Publish poll" busy={busy}>
              <label className="field"><span>Meal to vote on</span><select name="slot" value={pollSlot} onChange={event => setPollSlot(event.target.value as Slot)}>{["Breakfast", "Lunch", "Dinner"].map(slot => <option key={slot}>{slot}</option>)}</select></label>
              <Field name="close" label="Close today (IST)" type="time" value="23:59" />
              <div className="check-grid">{pollable(pollSlot).map(d => <label key={d.id}><input type="checkbox" name={"dish-" + d.id} />{d.name}</label>)}</div>
            </Form></section>
          {state.polls.filter(p => p.outlet === outlet.id).map(p => <PollView outlet={outlet} state={state} send={send} busy={busy} key={p.id} poll={p} manage />)}
        </>}
        {tab === "Redemption" && <section className="panel"><SectionTitle title="Validate meal PIN" description="Check the student’s one-time code for this outlet." />
          <Form busy={busy} label="Verify PIN" action={d => ownSend("verifyPin", d)}><Field name="code" label="Student’s one-time PIN" /></Form></section>}
        {tab === "Expenses" && <section className="panel"><SectionTitle title="Operating expenses" description={`Today ${money(state.expenses.filter(e => e.date === today()).reduce((s, e) => s + e.amount, 0))} · This month ${money(state.expenses.filter(e => e.date.startsWith(today().slice(0, 7))).reduce((s, e) => s + e.amount, 0))}`} />
          <Form busy={busy} label="Record expense" action={d => ownSend("expense", d)}><Select name="category" label="Category" choices={EXPENSE_CATEGORIES} />
            <Field name="amount" label="Amount ₹" type="number" /><Field name="note" label="Description" /><Field name="date" label="Expense date (IST)" type="date" value={today()} /></Form>
          <RecordTable headers={["Date", "Category", "Description", "Amount"]} empty="No expenses for this period."
            rows={selected.expenses.slice().reverse().map(row => ({ id: row.id, cells: [dateLabel(row.date), row.category, row.note, money(row.amount)] }))} />
        </section>}
        {tab === "Transactions" && <section className="panel"><SectionTitle title="Transaction history" />{search("Search references")}
          <RecordTable headers={["Reference", "Type", "Date", "Amount"]} empty="No transactions match your filters." rows={[
            ...selected.orders.map(row => ({ id: row.id, reference: row.reference, type: "Order", amount: row.bill.total, at: row.at })),
            ...selected.subscriptions.map(row => ({ id: row.id, reference: row.reference, type: "Membership", amount: row.paid, at: row.at })),
          ].sort((a, b) => b.at.localeCompare(a.at)).filter(row => match(row.reference, row.type)).map(row => ({
            id: row.id, cells: [row.reference, row.type, dateLabel(row.at), money(row.amount)],
          }))} /></section>}
        {tab === "Feedback" && <section className="panel"><SectionTitle title="Customer feedback" />
          <RecordTable headers={["Date", "Rating", "Comment"]} empty="No feedback for this outlet yet."
            rows={(state.feedback ?? []).slice().reverse().map(row => ({ id: row.id, cells: [dateLabel(row.at), row.rating + " / 5", row.message] }))} />
        </section>}
  </PortalFrame>;
}

function InternHome({ intern, notifications, send, busy }: { intern: Intern; notifications: Snapshot["notifications"]; send: Send; busy: boolean }) {
  const [tab, setTab] = useState("Today");
  const tabs = ["Today", "Shifts & attendance", "Stipend & claims", "Notifications"];
  const taskCount = intern.tasks.filter(row => row.done).length;
  return <PortalFrame title="My internship" description="Campus Culinary Cafe · Hotel Management" variant="intern" tabs={tabs} active={tab} onChange={setTab}>
    {tab === "Today" && <>
      <StatCards items={[{ label: "Scheduled shift", value: intern.shift }, { label: "Attendance", value: intern.attendance },
        { label: "Training hours", value: intern.hours }, { label: "Completed assignments", value: taskCount + " / " + intern.tasks.length }]} />
      <section className="panel"><SectionTitle title="Kitchen placement" description={"Supervisor · " + intern.supervisor} />
        <p>{money(intern.stipend)} monthly stipend</p>{intern.feedback && <p>{intern.feedback}</p>}
        <progress value={taskCount} max={Math.max(1, intern.tasks.length)} aria-label="Assignment progress" />
      </section>
      <section className="panel"><SectionTitle title="Assigned tasks" />
        <RecordTable headers={["Task", "Due", "Status"]} empty="Your supervisor hasn’t assigned any tasks."
          rows={intern.tasks.map(row => ({ id: row.id, cells: [row.title, row.due ? dateLabel(row.due) : "—", row.done ? "Complete" :
            <button key="complete" className="outline" disabled={busy} onClick={() => send("internTask", { id: row.id })}>Mark complete</button>] }))} />
      </section>
      <section className="panel"><SectionTitle title="Daily reports" />
        <Form busy={busy} action={data => send("internReport", data)} label="Submit report">
          <label className="field">What did you work on today?<textarea name="note" required maxLength={800} /></label></Form>
        {intern.reports.slice().reverse().map((row, index) => <p key={row.at + index}>{dateLabel(row.at)} · {row.text}</p>)}
      </section>
      <button className="outline" onClick={() => setTab("Stipend & claims")}>Open expense reimbursements</button>
    </>}
    {tab === "Shifts & attendance" && <section className="panel"><SectionTitle title="Shifts and attendance" description={intern.shift} />
      <RecordTable headers={["Date", "Shift", "Attendance", "Training hours to date"]} empty="No dated attendance records yet."
        rows={(intern.attendanceLog ?? []).slice().sort((a, b) => b.date.localeCompare(a.date)).map(row => ({
          id: row.date, cells: [dateLabel(row.date), row.shift, row.status, row.hours],
        }))} />
    </section>}
    {tab === "Stipend & claims" && <>
      <StatCards items={[{ label: "Monthly stipend", value: money(intern.stipend) }, { label: "Recorded payment", value: money(intern.paid) },
        { label: "Pending balance", value: money(intern.stipend - intern.paid) }]} />
      <section className="panel"><SectionTitle title="Stipend records" />
        <RecordTable headers={["Month", "Stipend", "Paid", "Balance"]} empty="No monthly stipend records yet."
          rows={(intern.stipendLog ?? []).slice().sort((a, b) => b.month.localeCompare(a.month)).map(row => ({
            id: row.month, cells: [row.month, money(row.stipend), money(row.paid), money(row.stipend - row.paid)],
          }))} />
      </section>
      <section className="panel"><SectionTitle title="Expense reimbursement" />
        <Form busy={busy} action={data => send("internClaim", data)} label="Submit claim">
          <Field name="note" label="Expense description" /><Field name="amount" label="Amount ₹" type="number" /></Form>
        {intern.claims.map(row => <div className="row ops-row" key={row.id}><span>{row.note} · {money(row.amount)}</span><span className="badge">{row.status}</span></div>)}
      </section>
    </>}
    {tab === "Notifications" && <section className="panel"><SectionTitle title="Internship notifications" />
      {notifications?.length ? notifications.map(row => <article className="ops-row" key={row.id}><h3>{row.title}</h3><p>{row.message}</p></article>) :
        <p className="portal-empty">No internship notifications yet.</p>}</section>}
  </PortalFrame>;
}

function InternRoster({ interns, send, busy }: { interns: Intern[]; send: Send; busy: boolean }) {
  return <section className="panel"><SectionTitle title="Internship oversight" />
    {!interns.length && <p>No approved interns yet.</p>}
    {interns.map(i => <article className="ops-row" key={i.user}><h3>{i.name ?? "Intern"}</h3>
      <Form busy={busy} action={d => send("internOversight", { ...d, id: i.user })}><Field name="shift" label="Shift" value={i.shift} /><Field name="attendance" label="Attendance" value={i.attendance} />
        <Field name="hours" label="Training hours" value={i.hours} type="number" /><Field name="stipend" label="Monthly stipend ₹" value={i.stipend} type="number" />
        <Field name="paid" label="Stipend paid ₹" value={i.paid} type="number" /><Field name="feedback" label="Feedback" value={i.feedback} required={false} />
        <Field name="date" label="Attendance record date" type="date" value={today()} /></Form>
      <Form busy={busy} label="Assign task" action={d => send("internTaskAssign", { ...d, id: i.user })}><Field name="title" label="Task description" />
        <Field name="due" label="Due date" type="date" value={today()} /></Form>
      {i.tasks.map(task => <p key={task.id}>{task.title} · {task.done ? "Complete" : "Assigned"}</p>)}
      {i.reports.map((r, index) => <p key={index}>{dateLabel(r.at)} · {r.text}</p>)}
      {i.claims.map(c => <div className="ops-row" key={c.id}>{c.note} · {money(c.amount)} · {c.status}
        {c.status === "Pending" && <div className="form-buttons"><button className="outline" disabled={busy} onClick={() => send("internOversight", { id: i.user, claim: c.id, approved: true })}>Approve claim</button>
          <button className="outline" disabled={busy} onClick={() => send("internOversight", { id: i.user, claim: c.id, approved: false })}>Reject claim</button></div>}</div>)}</article>)}
  </section>;
}

export function Admin({ state, send, busy, go }: Props) {
  const [tab, setTab] = useState("Overview");
  const [query, setQuery] = useState("");
  const [outletFilter, setOutletFilter] = useState("");
  const [accountRole, setAccountRole] = useState("");
  const [campaignOutlet, setCampaignOutlet] = useState("");
  const [campaignOffer, setCampaignOffer] = useState("Discount");
  const [confirm, setConfirm] = useState<{ title: string; action: string; data: Record<string, unknown> } | null>(null);
  const { range, setRange } = usePortalRange();
  if (state.actor?.role !== "admin") return <main className="page-shell"><Empty title="Admin access required"><a className="outline" href="#profile">Your account</a></Empty></main>;
  const { orders, subscriptions, expenses } = findRecords(state, range, outletFilter);
  const outletName = (id: string) => state.outlets.find(outlet => outlet.id === id)?.name ?? id;
  const contains = (...values: (string | undefined)[]) => values.some(value => value?.toLowerCase().includes(query.trim().toLowerCase()));
  const activeMemberships = state.memberships.filter(row => row.status === "Active" && row.expiry > today() && (!outletFilter || row.outlet === outletFilter));
  const pendingApps = state.applications.filter(row => row.status === "Submitted" || row.status === "Under review");
  const tickets = state.support ?? [];
  const pendingOutlets = state.outlets.filter(row => !row.active).length + (state.partnerRequests?.length ?? 0);
  const activeCampaigns = state.campaigns?.filter(row => row.enabled && row.starts <= today() && row.ends >= today()).length ?? 0;
  const gross = orders.reduce((sum, row) => sum + row.bill.total, 0) + subscriptions.reduce((sum, row) => sum + row.paid, 0);
  const totalSales = gross - orders.reduce((sum, row) => sum + row.bill.delivery, 0);
  const expensesTotal = expenses.reduce((sum, row) => sum + row.amount, 0);
  const ask = (title: string, action: string, data: Record<string, unknown>) => setConfirm({ title, action, data });
  const tabs = ["Overview", "Outlets", "Accounts", "Orders & memberships", "Payments", "Internships", "Campaigns", "Support", "Partnership", "Audit"];
  const tabsWithFilters = ["Overview", "Orders & memberships", "Payments"];
  const dashboardQuery = <label className="field">Search records<input value={query} onChange={event => setQuery(event.target.value)} type="search" /></label>;
  const outletChoices = (selected?: string) => state.outlets.map(row => <option key={row.id} value={row.id} disabled={row.id === selected}>{row.name}</option>);
  const applications = (showAll = false) => <section className="panel"><SectionTitle title="Internship applications" description={pendingApps.length + " awaiting a decision"} />
    {!(showAll ? state.applications : pendingApps).length && <p className="portal-empty">No internship applications to review.</p>}
    {(showAll ? state.applications : pendingApps).slice().reverse().map(application => <article className="ops-row" key={application.id}>
      <div className="row"><h3>{application.name}</h3><span className="badge">{application.status}</span></div>
      <p>{application.course} · {application.year} · {application.enrollment}</p>
      <details><summary>Application details</summary><p>{application.email} · {application.department} · {application.availability}</p><p>{application.motivation}</p></details>
      <div className="form-buttons">
        {application.status === "Submitted" && <button className="outline" disabled={busy} onClick={() => send("applicationReview", { id: application.id, status: "Under review" })}>Review</button>}
        {pendingApps.includes(application) && <>
          <button className="primary" disabled={busy} onClick={() => ask("Approve internship for " + application.name + "?", "applicationReview", { id: application.id, status: "Approved" })}>Approve internship</button>
          <button className="outline" disabled={busy} onClick={() => ask("Reject this internship application?", "applicationReview", { id: application.id, status: "Rejected" })}>Reject</button>
        </>}
        {application.status === "Approved" && <button className="outline" disabled={busy} onClick={() => send("applicationReview", { id: application.id, status: "Enrolled" })}>Record enrollment</button>}
      </div>
    </article>)}
    {!showAll && <button className="text-link" onClick={() => setTab("Internships")}>Open internship roster</button>}
  </section>;
  const orderRows = orders.filter(row => contains(row.id, row.reference, outletName(row.outlet), row.lines.map(line => line.name).join(" "), completed(row) ? "Completed" : "Pending"));
  const membershipRows = subscriptions.filter(row => contains(row.id, row.reference, row.name, row.status, outletName(row.outlet)));
  const paymentRows = [
    ...orderRows.map(row => ({ id: row.id, outlet: row.outlet, at: row.at, reference: row.reference, amount: row.bill.total })),
    ...membershipRows.map(row => ({ id: row.id, outlet: row.outlet, at: row.at, reference: row.reference, amount: row.paid })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const recent = [...(state.audit ?? []).map(row => ({ id: row.id, at: row.at, title: auditLabel(row.action), name: row.name })),
    ...state.orders.map(row => ({ id: row.id, at: row.at, title: "Order placed", name: outletName(row.outlet) })),
    ...state.memberships.map(row => ({ id: row.id, at: row.at, title: "Membership purchased", name: outletName(row.outlet) })),
    ...tickets.map(row => ({ id: row.id, at: row.at, title: row.rating ? "Customer feedback" : "Support request", name: row.subject }))].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
  return <PortalFrame title="Campus administration" description="Marketplace performance and campus operations" variant="admin" tabs={tabs} active={tab}
    onChange={next => { setTab(next); setQuery(""); }}>
    {tabsWithFilters.includes(tab) && <><RangePicker range={range} setRange={setRange} />
      <div className="panel portal-filters"><label className="field">Outlet filter<select value={outletFilter} onChange={event => setOutletFilter(event.target.value)}>
        <option value="">All outlets</option>{outletChoices()}</select></label>{tab !== "Overview" && dashboardQuery}</div></>}
    {tab === "Overview" && <>
      <StatCards items={[
        { label: "Registered students", value: state.students.length, detail: "All dates" },
        { label: "Active memberships", value: activeMemberships.length, detail: "Current status" },
        { label: "Total orders", value: orders.length, detail: "Selected period" },
        { label: "Transaction value", value: money(gross), detail: "Orders and memberships" },
        { label: "Recorded sales", value: money(totalSales), detail: "Excluding delivery charges" },
        { label: "Recorded expenses", value: money(expensesTotal), detail: "Selected period" },
        { label: "Outlet approvals", value: pendingOutlets },
        { label: "Internship applications", value: pendingApps.length, detail: "Awaiting review" },
        { label: "Active campaigns", value: activeCampaigns },
      ]} />
      <div className="portal-report-grid"><RevenueReport orders={orders} subscriptions={subscriptions} />
        <BarReport title="Outlet sales comparison" entries={state.outlets.filter(row => !outletFilter || row.id === outletFilter).map(row => ({
          label: row.name, value: orders.filter(order => order.outlet === row.id).reduce((sum, order) => sum + order.bill.total - order.bill.delivery, 0) +
            subscriptions.filter(item => item.outlet === row.id).reduce((sum, item) => sum + item.paid, 0),
        }))} /></div>
      <section className="panel"><SectionTitle title="Recent platform activity" />
        <RecordTable headers={["Activity", "Source", "Date"]} rows={recent.map(row => ({ id: row.id, cells: [row.title, row.name, dateLabel(row.at)] }))}
          empty="No recorded platform activity." /></section>
      {applications()}
    </>}
    {tab === "Outlets" && <><section className="panel"><SectionTitle title="Outlet listings" />
      <RecordTable headers={["Outlet", "Type", "Status", "Listing"]} rows={state.outlets.map(row => ({ id: row.id, cells: [
        <strong key="name">{row.name}</strong>, row.type, row.active ? "Listed" : "Hidden",
        <button key="action" className="outline" disabled={busy} onClick={() => ask((row.active ? "Hide " : "Approve ") + row.name + "?", "outletReview", { id: row.id, active: !row.active })}>{row.active ? "Hide listing" : "Approve listing"}</button>,
      ] }))} empty="No outlets recorded." /></section>
      <section className="panel"><SectionTitle title="Partner requests" />
        {!state.partnerRequests?.length && <p className="portal-empty">No partner requests awaiting a decision.</p>}
        {state.partnerRequests?.map(row => <article className="ops-row" key={row.id}><h3>{row.name}</h3><p>{row.email}</p><p>{row.partnerRequest}</p>
          <Form busy={busy} label="Approve and assign outlet" action={data => ask("Assign this outlet to " + row.name + "?", "partnerApprove", { id: row.id, outlet: data.outlet })}>
            <label className="field">Outlet<select name="outlet" required>{outletChoices()}</select></label></Form>
          <button className="outline" disabled={busy} onClick={() => ask("Reject this partner request?", "partnerReject", { id: row.id })}>Reject request</button>
        </article>)}
      </section></>}
    {tab === "Accounts" && <section className="panel"><SectionTitle title="Campus accounts" />
      {!state.demo && <button className="outline" disabled={busy} onClick={() => send("syncAccounts")}>Refresh verified accounts</button>}
      <div className="portal-form-grid">{dashboardQuery}<label className="field">Role filter<select value={accountRole} onChange={event => setAccountRole(event.target.value)}>
        <option value="">All roles</option>{["student", "owner", "intern", "admin", "suspended"].map(role => <option key={role}>{role}</option>)}</select></label></div>
      <RecordTable headers={["Account", "Role & status", "Permissions"]} rows={(state.accounts ?? state.students).filter(row =>
        contains(row.name, row.email, row.id) && (!accountRole || (accountRole === "suspended" ? row.suspended : row.role === accountRole))).map(row => ({
        id: row.id, cells: [<div key="name"><strong>{row.name}</strong><p>{row.email}</p><small>{row.registeredAt ? dateLabel(row.registeredAt) : ""}</small></div>,
          <div key="status">{row.role}{row.outletId && <p>{outletName(row.outletId)}</p>}<p>{row.suspended ? "Suspended" : row.enrollment ?? "Active"}</p></div>,
          row.role === "admin" ? "Administrator" : <details key="controls"><summary>Manage account</summary>
            <button className="outline" disabled={busy} onClick={() => ask((row.suspended ? "Reactivate " : "Suspend ") + row.name + "?", "accountStatus", { id: row.id, suspended: !row.suspended })}>{row.suspended ? "Reactivate" : "Suspend"}</button>
            {row.enrollment === "Pending" && <div className="form-buttons">
              <button className="outline" disabled={busy} onClick={() => ask("Verify this student?", "studentReview", { id: row.id, approved: true })}>Verify student</button>
              <button className="outline" disabled={busy} onClick={() => ask("Reject student verification?", "studentReview", { id: row.id, approved: false })}>Reject verification</button></div>}
            {row.role !== "intern" && <Form busy={busy} label="Update outlet assignment" action={data => ask("Change permissions for " + row.name + "?", "accountAccess", {
              id: row.id, role: data.outlet ? "owner" : "student", outlet: data.outlet,
            })}><label className="field">Account assignment<select name="outlet" defaultValue={row.outletId ?? ""}>
              <option value="">Student access</option>{outletChoices()}</select></label></Form>}
          </details>],
      }))} empty="No accounts match your filters." />
    </section>}
    {tab === "Orders & memberships" && <>
      <section className="panel"><SectionTitle title="Orders" />
        <RecordTable headers={["Order", "Outlet", "Date", "Status", "Total", "Details"]} rows={orderRows.slice().reverse().map(row => ({ id: row.id, cells: [
          row.id.slice(0, 8), outletName(row.outlet), dateLabel(row.at), ORDER_STEPS[row.mode][row.step], money(row.bill.total),
          <details key="details"><summary>Order details</summary><p>{row.mode} · {row.reference}</p>{row.lines.map(line => <p key={line.id}>{line.qty} × {line.name}</p>)}</details>,
        ] }))} empty="No orders match your filters." /></section>
      <section className="panel"><SectionTitle title="Memberships" />
        <RecordTable headers={["Plan", "Outlet", "Status", "Meals left", "Expires", "Paid"]} rows={membershipRows.slice().reverse().map(row => ({ id: row.id,
          cells: [row.name, outletName(row.outlet), row.expiry <= today() ? "Expired" : row.status, row.remaining, dateLabel(row.expiry), money(row.paid)],
        }))} empty="No memberships match your filters." /></section>
    </>}
    {tab === "Payments" && <section className="panel"><SectionTitle title="Payment and refund status" description={state.payments} />
      <RecordTable headers={["Reference", "Outlet", "Date", "Paid", "Gateway status", "Refunded", "Action"]} rows={paymentRows.map(row => {
        const review = state.paymentReviews?.find(item => item.reference === row.reference);
        const isGateway = row.reference.startsWith("pay_");
        return { id: row.id, cells: [row.reference, outletName(row.outlet), dateLabel(row.at), money(row.amount),
          review?.status ?? (isGateway ? "Captured at checkout" : "Simulated"), review ? money(review.refunded) : "—",
          isGateway ? <button key="review" className="outline" disabled={busy} title={review ? "Checked " + dateLabel(review.checkedAt) : undefined}
            onClick={() => send("paymentReview", { id: row.reference })}>Check status</button> : "—"] };
      })} empty="No payments match your filters." />
    </section>}
    {tab === "Internships" && <>{applications(true)}<InternRoster interns={state.interns} send={send} busy={busy} /></>}
    {tab === "Campaigns" && <section className="panel"><SectionTitle title="Campaigns and birthday rewards" />
      <Form busy={busy} label="Create campaign" action={data => send("campaign", data)}>
        <div className="portal-form-grid">
          <Field name="name" label="Campaign name" /><Select name="audience" label="Audience" choices={["Birthday", "Campus"]} />
          <label className="field">Offer<select name="offer" value={campaignOffer} onChange={event => setCampaignOffer(event.target.value)}><option>Discount</option><option>Add-on</option></select></label>
          <label className="field">Outlet<select name="outlet" value={campaignOutlet} required={campaignOffer === "Add-on"} onChange={event => setCampaignOutlet(event.target.value)}>
            <option value="">All outlets</option>{state.outlets.filter(row => row.active).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
          {campaignOffer === "Discount" ? <Field name="amount" type="number" label="Discount ₹" /> : <label className="field">Complimentary dish<select name="dish" required>
            <option value="">Choose a dish</option>{state.outlets.find(row => row.id === campaignOutlet)?.menu.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>}
          <Field name="budget" type="number" label="Campaign budget ₹" /><Field name="minimum" type="number" label="Minimum subtotal ₹" value={0} />
          <Field name="starts" type="date" label="Starts (IST)" value={today()} /><Field name="ends" type="date" label="Ends (IST)" value={today(7)} />
        </div>
      </Form>
      <RecordTable headers={["Campaign", "Audience", "Spend", "Redemptions", "Status"]} rows={(state.campaigns ?? []).map(row => ({ id: row.id,
        cells: [row.name, row.audience, money(row.spent) + " / " + money(row.budget), row.redemptions,
          <button key="status" className="outline" disabled={busy} onClick={() => ask((row.enabled ? "Pause " : "Resume ") + row.name + "?", "campaignStatus",
            { id: row.id, enabled: !row.enabled })}>{row.enabled ? "Pause campaign" : "Resume campaign"}</button>],
      }))} empty="No campaigns yet." />
    </section>}
    {tab === "Support" && <section className="panel"><SectionTitle title="Support and complaints" description={tickets.filter(row => row.status !== "Resolved").length + " unresolved"} />
      {dashboardQuery}<RecordTable headers={["Ticket", "Outlet", "Status", "Manage"]} rows={tickets.filter(row => contains(row.id, row.subject, row.status, row.message)).slice().reverse().map(row => ({
        id: row.id, cells: [<div key="ticket"><strong>{row.subject}</strong><p>{dateLabel(row.at)}</p></div>, row.outlet ? outletName(row.outlet) : "Campus", row.status,
          <details key="detail"><summary>Open ticket</summary><p>{row.message}</p>{row.rating && <p>Rating {row.rating}/5</p>}
            <Form busy={busy} label="Update ticket" action={data => data.status === "Resolved" ? ask("Resolve this ticket?", "supportReview", { ...data, id: row.id }) : send("supportReview", { ...data, id: row.id })}>
              <label className="field">Ticket status<select name="status" defaultValue={row.status}>{["Open", "In review", "Resolved"].map(status => <option key={status}>{status}</option>)}</select></label>
              <label className="field">Reply to student<textarea name="reply" defaultValue={row.reply} maxLength={1200} /></label>
            </Form></details>],
      }))} empty="No tickets match your search." />
    </section>}
    {tab === "Partnership" && <section className="panel"><SectionTitle title="University partnership" description={CAMPUS.address} />
      <Form busy={busy} label="Save partnership record" action={data => send("partnership", data)}><Field name="note" label="Partnership status" value={state.partnership} />
        <Field name="contact" label="University contact" value={state.partnershipRecord?.contact} required={false} />
        <Field name="reviewDate" type="date" label="Next review" value={state.partnershipRecord?.reviewDate} required={false} />
      </Form></section>}
    {tab === "Audit" && <section className="panel"><SectionTitle title="Operations audit" />{dashboardQuery}
      <RecordTable headers={["Action", "Operator", "Record", "Date"]} rows={(state.audit ?? []).filter(row => contains(auditLabel(row.action), row.name, row.record))
        .map(row => ({ id: row.id, cells: [auditLabel(row.action), row.name, row.record?.slice(0, 18) ?? "—", dateLabel(row.at)] }))} empty="No audit records match your search." />
    </section>}
    {confirm && <Modal title={confirm.title} close={() => setConfirm(null)}><div className="form-buttons">
      <button className="outline" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button>
      <button className="primary" disabled={busy} onClick={async () => {
        if (await send(confirm.action, { ...confirm.data, confirmed: true })) {
          if (confirm.action === "accountStatus" && confirm.data.id === state.actor?.id) go("profile");
          setConfirm(null);
          if (confirm.action === "applicationReview") setTab("Internships");
        }
      }}>Confirm change</button></div></Modal>}
  </PortalFrame>;
}

function auditLabel(action: string) {
  const words = action.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
