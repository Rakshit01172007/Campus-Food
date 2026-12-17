"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, CalendarDays, GraduationCap, LayoutDashboard, LogOut, ShieldCheck, Store } from "lucide-react";
import { ASSETS, CAMPUS, dateLabel, DEPARTMENTS, EXPENSE_CATEGORIES, money, ORDER_STEPS, today, type Slot } from "../lib/catalog";
import type { Intern, Snapshot } from "../lib/model";
import { Empty, FoodImage, SectionTitle, type Navigate, type Send } from "./ui";
import { PollView } from "./market";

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

export function Profile({ state, send, go, busy, accountLink }: Props & { accountLink?: string }) {
  const actor = state.actor;
  const [accountForm, setAccountForm] = useState("Sign in");
  const [birthdayConsent, setBirthdayConsent] = useState(!!actor?.birthday);
  const [linkAction, linkQuery] = (accountLink || "").split("?");
  const tokenHash = new URLSearchParams(linkQuery).get("token_hash");
  const showLink = !state.demo && (linkAction === "verify" || linkAction === "reset");
  async function enter(id: string, route: string) {
    if (await send("scenario", { id })) go(route);
  }
  return <main className="page-shell narrow"><header className="page-title"><h1>{actor ? "Your account" : "Welcome to Campus"}</h1>
    {state.demo && <p>Competition demo accounts · use fictional details.</p>}</header>
    {showLink && <section className="panel"><h2>{linkAction === "reset" ? "Choose a new password" : "Verify your email"}</h2>
      <Form busy={busy} label={linkAction === "reset" ? "Update password" : "Verify email"} action={async data => {
        if (await send(linkAction === "reset" ? "authReset" : "authVerify", { ...data, tokenHash })) go("profile");
      }}>
        {linkAction === "reset" && <label className="field">New password<input name="password" required type="password" autoComplete="new-password" minLength={10} maxLength={72} /></label>}
      </Form></section>}
    {!state.demo && !actor && !showLink && <section className="panel">
      {!state.authReady ? <p>Campus sign-in needs the Supabase project URL and publishable key.</p> : <>
        <div className="form-buttons">{["Sign in", "Register", "Forgot password", "Resend verification"].map(label =>
          <button key={label} className="outline" aria-pressed={accountForm === label} onClick={() => setAccountForm(label)}>{label}</button>)}</div>
        <Form key={accountForm} busy={busy} label={accountForm} action={async data => {
          const action = accountForm === "Register" ? "authSignup" : accountForm === "Forgot password" ? "authForgot" : accountForm === "Resend verification" ? "authResend" : "authLogin";
          await send(action, data);
        }}>
          {accountForm === "Register" && <Field name="name" label="Full name" />}
          <label className="field">Email<input name="email" type="email" required autoComplete="username" maxLength={254} /></label>
          {["Register", "Sign in"].includes(accountForm) && <label className="field">Password<input name="password" type="password" required autoComplete={accountForm === "Register" ? "new-password" : "current-password"} minLength={accountForm === "Register" ? 10 : undefined} maxLength={72} /></label>}
        </Form>
        <p className="small muted">Outlet partners register here and request partner access after signing in.</p>
      </>}
    </section>}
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
  const [menuSlot, setMenuSlot] = useState<Slot>("Breakfast");
  const [pollSlot, setPollSlot] = useState<Slot>("Breakfast");
  const actor = state.actor;
  const intern = state.interns.find(i => i.user === actor?.id);
  const outlet = state.outlets.find(o => o.id === actor?.outletId);
  if (actor?.role === "intern" && intern) return <InternHome intern={intern} notifications={state.notifications} send={send} busy={busy} />;
  if (actor?.role !== "owner" || !outlet) return <main className="page-shell"><Empty title="Partner access required" text="Sign in as an outlet owner or approved intern." ><button className="outline" onClick={() => go("profile")}>Your account</button></Empty></main>;
  const revenue = state.orders.reduce((s, o) => s + o.bill.total - o.bill.delivery, 0) + state.memberships.reduce((s, m) => s + m.paid, 0);
  const expenses = state.expenses.reduce((s, e) => s + e.amount, 0);
  const ownSend = (action: string, data: Record<string, unknown>) => send(action, { ...data, outlet: outlet.id });
  const pollable = (slot: Slot) => outlet.menu.filter(d => d.slots.includes(slot) && !["Extras", "Drinks", "Sides"].includes(d.group));
  return <main className="page-shell ops"><header className="page-title"><h1>{outlet.name}</h1><p>Partner portal · outlet owner demo</p></header>
    <div className="ops-layout"><nav className="ops-nav" aria-label="Owner tools">{["Overview", "Orders", "Menu & stock", ...(outlet.plans.length ? ["Memberships"] : []), "Voting & menus", ...(outlet.plans.length ? ["Redemption"] : []), "Expenses", ...(outlet.id === "campus-culinary-cafe" ? ["Internships"] : [])].map(t =>
      <button className={tab === t ? "active" : ""} key={t} onClick={() => setTab(t)}>{t}</button>)}</nav>
      <div className="ops-body">
        {tab === "Internships" && <InternRoster interns={state.interns} send={send} busy={busy} />}
        {tab === "Overview" && <><div className="ops-metrics">
          {[["Today’s orders", state.orders.filter(o => dateLabel(o.at) === dateLabel(today())).length], ["Membership revenue & order sales", money(revenue)], ["Operating expenses", money(expenses)], ["Operating surplus", money(revenue - expenses)]].map(([label, value]) => <div className="panel" key={label}><small>{label}</small><strong>{value}</strong></div>)}
        </div><section className="panel"><SectionTitle title="Outlet capacity" description="Maximum concurrent memberships for this outlet." /><Form busy={busy} action={d => ownSend("capacity", d)}>
          <Field type="number" name="capacity" label="Membership capacity" value={outlet.capacity} /></Form></section>
          {outlet.plans.length > 0 && <section className="panel"><h2>Today’s published menu</h2>{state.menus.filter(m => m.outlet === outlet.id && m.date === today()).map(m => <p key={m.slot}>{m.slot} · {outlet.menu.find(d => d.id === m.dish)?.name}</p>)}</section>}
        </>}
        {tab === "Orders" && <section className="panel"><SectionTitle title="Order fulfilment" description="Advance the order one step at a time." />
          {state.orders.length === 0 && <p>No food orders for this outlet yet.</p>}
          {[...state.orders].reverse().map(o => <article className="row ops-row" key={o.id}><div><h3>#{o.id.slice(0, 8)} · {o.mode}</h3><p>{o.lines.map(l => l.qty + " × " + l.name).join(", ")}</p><span className="badge">{ORDER_STEPS[o.mode][o.step]}</span>
            {o.address && <p>{o.address.label}</p>}{o.rider && <p>{o.rider}</p>}</div>
            {ORDER_STEPS[o.mode][o.step + 1] && <button className="outline" disabled={busy} onClick={() => send("orderAdvance", { id: o.id, step: o.step })}>Mark {ORDER_STEPS[o.mode][o.step + 1].toLowerCase()}</button>}</article>)}
        </section>}
        {tab === "Menu & stock" && <section className="panel"><SectionTitle title="Menu prices and inventory" />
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
          {outlet.menu.map(d => <Form className="inline-form ops-row" key={d.id} busy={busy} action={data => ownSend("dish", { ...data, id: d.id })}>
            <strong>{d.name}</strong><Field name="price" type="number" label="Price ₹" value={d.price} /><Field name="stock" type="number" label="Stock" value={d.stock} /></Form>)}
        </section>}
        {tab === "Memberships" && <section className="panel"><SectionTitle title="Membership plans" description={state.memberships.length + " recorded subscriptions"} />
          {outlet.plans.map(p => <Form className="inline-form ops-row" key={p.id} busy={busy} action={d => ownSend("plan", { ...d, id: p.id })}>
            <strong>{p.name}</strong><Field name="price" type="number" label="Monthly price ₹" value={p.price} /></Form>)}</section>}
        {tab === "Voting & menus" && <>
          <section className="panel"><SectionTitle title="Publish a daily menu" />
            <Form action={d => ownSend("menu", { ...d, tomorrow: d.date === "Tomorrow" })} label="Publish menu" busy={busy}>
              <Select name="date" label="Meal date" choices={["Today", "Tomorrow"]} />
              <label className="field"><span>Meal</span><select name="slot" value={menuSlot} onChange={event => setMenuSlot(event.target.value as Slot)}>{["Breakfast", "Lunch", "Dinner"].map(slot => <option key={slot}>{slot}</option>)}</select></label>
              <label className="field">Dish<select name="dish" key={menuSlot}>{outlet.menu.filter(d => d.slots.includes(menuSlot)).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
            </Form></section>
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
            <Field name="amount" label="Amount ₹" type="number" /><Field name="note" label="Description" /></Form>
          {[...state.expenses].reverse().map(e => <div className="row ops-row" key={e.id}><span>{e.category} · {e.note} · {dateLabel(e.date)}</span><strong>{money(e.amount)}</strong></div>)}
        </section>}
      </div></div>
  </main>;
}

function InternHome({ intern, notifications, send, busy }: { intern: Intern; notifications: Snapshot["notifications"]; send: Send; busy: boolean }) {
  return <main className="page-shell narrow"><header className="page-title"><h1>My internship</h1><p>Partner portal · Campus Culinary Cafe</p></header>
    <section className="panel"><div className="row"><div><h2>Kitchen placement</h2><p>Supervisor · {intern.supervisor}</p></div><span className="badge">Approved</span></div>
      <p>{intern.shift} · {intern.attendance}</p><p>{intern.hours} training hours · {intern.tasks.filter(t => t.done).length} of {intern.tasks.length} tasks complete</p>
      <h3>{money(intern.stipend)} monthly stipend</h3><p>{money(intern.paid)} paid · {money(intern.stipend - intern.paid)} pending this month</p><p>{intern.feedback}</p></section>
    <section className="panel"><h2>Assigned tasks</h2>{intern.tasks.map(t => <div className="row ops-row" key={t.id}><span>{t.title}</span>{t.done ? <span className="badge">Complete</span> :
      <button className="outline" disabled={busy} onClick={() => send("internTask", { id: t.id })}>Mark complete</button>}</div>)}</section>
    <section className="panel"><h2>Daily reports</h2><Form busy={busy} action={d => send("internReport", d)} label="Submit report"><label className="field">What did you work on today?<textarea name="note" required maxLength={800} /></label></Form>
      {intern.reports.map((r, i) => <p key={i}>{dateLabel(r.at)} · {r.text}</p>)}</section>
    <section className="panel"><h2>Expense reimbursement</h2><Form busy={busy} action={d => send("internClaim", d)} label="Submit claim"><Field name="note" label="Expense description" /><Field name="amount" label="Amount ₹" type="number" /></Form>
      {intern.claims.map(c => <div className="row ops-row" key={c.id}><span>{c.note} · {money(c.amount)}</span><span className="badge">{c.status}</span></div>)}</section>
    <section className="panel"><h2>Notifications</h2>{notifications?.length ? notifications.map(notice => <article className="ops-row" key={notice.id}><h3>{notice.title}</h3><p>{notice.message}</p></article>) : <p>No internship notifications yet.</p>}</section>
  </main>;
}

function InternRoster({ interns, send, busy }: { interns: Intern[]; send: Send; busy: boolean }) {
  return <section className="panel"><SectionTitle title="Internship oversight" />
    {!interns.length && <p>No approved interns yet.</p>}
    {interns.map(i => <article className="ops-row" key={i.user}><h3>{i.name ?? "Intern"}</h3>
      <Form busy={busy} action={d => send("internOversight", { ...d, id: i.user })}><Field name="shift" label="Shift" value={i.shift} /><Field name="attendance" label="Attendance" value={i.attendance} />
        <Field name="hours" label="Training hours" value={i.hours} type="number" /><Field name="stipend" label="Monthly stipend ₹" value={i.stipend} type="number" />
        <Field name="paid" label="Stipend paid ₹" value={i.paid} type="number" /><Field name="feedback" label="Feedback" value={i.feedback} /></Form>
      <Form busy={busy} label="Assign task" action={d => send("internTaskAssign", { ...d, id: i.user })}><Field name="title" label="Task description" /></Form>
      {i.tasks.map(task => <p key={task.id}>{task.title} · {task.done ? "Complete" : "Assigned"}</p>)}
      {i.reports.map((r, index) => <p key={index}>{dateLabel(r.at)} · {r.text}</p>)}
      {i.claims.map(c => <div className="ops-row" key={c.id}>{c.note} · {money(c.amount)} · {c.status}
        {c.status === "Pending" && <div className="form-buttons"><button className="outline" disabled={busy} onClick={() => send("internOversight", { id: i.user, claim: c.id, approved: true })}>Approve claim</button>
          <button className="outline" disabled={busy} onClick={() => send("internOversight", { id: i.user, claim: c.id, approved: false })}>Reject claim</button></div>}</div>)}</article>)}
  </section>;
}

export function Admin({ state, send, busy }: Props) {
  const [campaignOutlet, setCampaignOutlet] = useState("");
  const [campaignOffer, setCampaignOffer] = useState("Discount");
  if (state.actor?.role !== "admin") return <main className="page-shell"><Empty title="Admin access required"><a className="outline" href="#profile">Your account</a></Empty></main>;
  return <main className="page-shell ops"><header className="page-title"><h1>Campus administration</h1><p>Admin portal · prototype records</p></header>
    <div className="admin-grid">
      <section className="panel"><h2>Campus campaigns</h2>
        <Form busy={busy} label="Create campaign" action={data => send("campaign", data)}>
          <Field name="name" label="Campaign name" />
          <Select name="audience" label="Audience" choices={["Birthday", "Campus"]} />
          <label className="field">Offer<select name="offer" value={campaignOffer} onChange={e => setCampaignOffer(e.target.value)}><option>Discount</option><option>Add-on</option></select></label>
          <label className="field">Outlet<select name="outlet" value={campaignOutlet} required={campaignOffer === "Add-on"} onChange={e => setCampaignOutlet(e.target.value)}>
            <option value="">All outlets</option>{state.outlets.filter(o => o.active).map(outlet => <option key={outlet.id} value={outlet.id}>{outlet.name}</option>)}
          </select></label>
          {campaignOffer === "Discount" ? <Field name="amount" type="number" label="Discount ₹" /> : <label className="field">Complimentary dish<select name="dish" required>
            <option value="">Choose a dish</option>{state.outlets.find(o => o.id === campaignOutlet)?.menu.map(dish => <option key={dish.id} value={dish.id}>{dish.name}</option>)}
          </select></label>}
          <Field name="budget" type="number" label="Campaign budget ₹" />
          <Field name="minimum" type="number" label="Minimum subtotal ₹" value={0} />
          <Field name="starts" type="date" label="Starts (IST)" value={today()} />
          <Field name="ends" type="date" label="Ends (IST)" value={today(7)} />
        </Form>
        {state.campaigns?.map(c => <article className="ops-row" key={c.id}>
          <h3>{c.name}</h3><p>{c.redemptions} redemptions · {money(c.spent)} of {money(c.budget)} spent</p>
          <button className="outline" disabled={busy} onClick={() => send("campaignStatus", { id: c.id, enabled: !c.enabled })}>{c.enabled ? "Pause campaign" : "Resume campaign"}</button>
        </article>)}
      </section>
      {!!state.partnerRequests?.length && <section className="panel"><h2>Partner requests</h2>
        {state.partnerRequests.map(request => <article className="ops-row" key={request.id}>
          <h3>{request.name}</h3><p>{request.email}</p><p>{request.partnerRequest}</p>
          <Form busy={busy} label="Approve and assign outlet" action={data => send("partnerApprove", { id: request.id, outlet: data.outlet })}>
            <label className="field">Outlet<select name="outlet" required>{state.outlets.map(outlet => <option key={outlet.id} value={outlet.id}>{outlet.name}</option>)}</select></label>
          </Form>
        </article>)}
      </section>}
      <section className="panel"><SectionTitle title="Internship applications" description={state.applications.length + " applications"} />
        {!state.applications.length && <p>Applications appear after an eligible student submits one.</p>}
        {[...state.applications].reverse().map(a => <article className="ops-row" key={a.id}><div className="row"><h3>{a.name}</h3><span className="badge">{a.status}</span></div>
          <p>{a.course} · {a.year} · {a.enrollment}</p><p>{a.email} · {a.department} · {a.availability}</p><p>{a.motivation}</p>
          <div className="form-buttons">{(a.status === "Submitted" || a.status === "Under review") && <>
            {a.status === "Submitted" && <button className="outline" disabled={busy} onClick={() => send("applicationReview", { id: a.id, status: "Under review" })}>Review</button>}
            <button className="primary" disabled={busy} onClick={() => send("applicationReview", { id: a.id, status: "Approved" })}>Approve internship</button>
            <button className="outline" disabled={busy} onClick={() => send("applicationReview", { id: a.id, status: "Rejected" })}>Reject</button></>}
          {a.status === "Approved" && <button className="outline" disabled={busy} onClick={() => send("applicationReview", { id: a.id, status: "Enrolled" })}>Record enrollment</button>}</div>
        </article>)}</section>
      <section className="panel"><SectionTitle title="Student verification" />
        {state.students.map(s => <article className="ops-row" key={s.id}><div className="row"><strong>{s.name}</strong><span className="badge">{s.enrollment ?? "Not submitted"}</span></div>
          {s.enrollment === "Pending" && <div className="form-buttons"><button className="primary" disabled={busy} onClick={() => send("studentReview", { id: s.id, approved: true })}>Verify student</button>
            <button className="outline" disabled={busy} onClick={() => send("studentReview", { id: s.id, approved: false })}>Reject</button></div>}</article>)}</section>
      <section className="panel"><SectionTitle title="Outlet approval" description={state.outlets.filter(o => o.active).length + " listed pilot outlets"} />
        {state.outlets.map(o => <div className="row ops-row" key={o.id}><strong>{o.name}</strong><button className="outline" disabled={busy} onClick={() => send("outletReview", { id: o.id, active: !o.active })}>{o.active ? "Hide listing" : "Approve listing"}</button></div>)}</section>
      <section className="panel"><SectionTitle title="University partnership" description={CAMPUS.address} /><Form busy={busy} action={d => send("partnership", d)}>
        <Field name="note" label="Demo partnership status" value={state.partnership} /></Form><p className="muted"><LayoutDashboard size={16} /> {state.payments} payments · local demo storage</p></section>
      <InternRoster interns={state.interns} send={send} busy={busy} />
    </div>
  </main>;
}
