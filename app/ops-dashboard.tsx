"use client";

import { useState, type ReactNode } from "react";
import { BarChart3, ShieldCheck, Store, GraduationCap, Utensils } from "lucide-react";
import { dateLabel, money, ORDER_STEPS, today } from "../lib/catalog";
import type { Snapshot } from "../lib/model";

type Range = { from: string; to: string };
export const recordDay = (at: string) => at.length > 10 ? today(0, Date.parse(at)) : at;
export const completed = (order: Snapshot["orders"][number]) => order.step >= ORDER_STEPS[order.mode].length - 1;
const inRange = (date: string, range: Range) => date >= range.from && date <= range.to;

export function findRecords(state: Snapshot, range: Range, outlet = "") {
  const filter = (row: { outlet: string; at: string }) => (!outlet || row.outlet === outlet) && inRange(recordDay(row.at), range);
  return { orders: state.orders.filter(filter), subscriptions: state.memberships.filter(filter),
    expenses: state.expenses.filter(row => (!outlet || row.outlet === outlet) && inRange(row.date, range)) };
}

export function PortalFrame({ title, description, variant, tabs, active, onChange, children }: {
  title: string; description: string; variant: "admin" | "owner" | "intern"; tabs: string[]; active: string;
  onChange: (tab: string) => void; children: ReactNode;
}) {
  const Icon = variant === "admin" ? ShieldCheck : variant === "owner" ? Store : GraduationCap;
  return <main className={"page-shell portal-shell portal-" + variant}>
    <div className="portal-heading"><span className="portal-emblem"><Icon size={25} /></span>
      <div><h1>{title}</h1><p>{description}</p></div>
    </div>
    <div className="ops-layout portal-layout"><aside className="portal-sidebar">
      <nav className="ops-nav" aria-label={variant === "owner" ? "Owner tools" : variant === "admin" ? "Admin tools" : "Intern tools"}>
        {tabs.map(tab => <button key={tab} className={active === tab ? "active" : ""} aria-current={active === tab ? "page" : undefined}
          onClick={() => onChange(tab)}>{tab}</button>)}
      </nav>
    </aside><div className="ops-body portal-content">{children}</div></div>
  </main>;
}

export function StaffTopbar({ signOut, busy }: { signOut: () => void; busy: boolean }) {
  return <header className="staff-topbar"><a className="wordmark" href="#profile"><span className="mark"><Utensils size={18} /></span>
    <strong>CampusFood<i>.</i></strong></a><div className="form-buttons"><a className="outline" href="#profile">Your account</a>
    <button className="outline" disabled={busy} onClick={signOut}>Sign out</button></div></header>;
}

export function usePortalRange() {
  const [range, setRange] = useState<Range>({ from: today(-6), to: today() });
  return { range, setRange };
}

export function RangePicker({ range, setRange }: { range: Range; setRange: (range: Range) => void }) {
  return <div className="portal-filters panel" aria-label="Reporting period">
    <div className="portal-presets">{[["Today", 0], ["7 days", -6], ["This month", null]].map(([label, offset]) => {
      const from = typeof offset === "number" ? today(offset) : today().slice(0, 8) + "01";
      return <button className="outline" key={label} aria-pressed={range.from === from && range.to === today()}
        onClick={() => setRange({ from, to: today() })}>{label}</button>;
    })}</div>
    <label className="field">From (IST)<input type="date" max={range.to} value={range.from}
      onChange={event => { if (event.target.value) setRange({ ...range, from: event.target.value }); }} /></label>
    <label className="field">Through (IST)<input type="date" min={range.from} max={today()} value={range.to}
      onChange={event => { if (event.target.value) setRange({ ...range, to: event.target.value }); }} /></label>
  </div>;
}

export function StatCards({ items }: { items: { label: string; value: ReactNode; detail?: string }[] }) {
  return <div className="portal-stats">{items.map(stat => <article className="panel portal-stat" key={stat.label}>
    <p>{stat.label}</p><strong>{stat.value}</strong>{stat.detail && <small>{stat.detail}</small>}
  </article>)}</div>;
}

export function BarReport({ title, entries, format = money }: { title: string; entries: { label: string; value: number }[]; format?: (value: number) => string }) {
  const max = Math.max(...entries.map(row => row.value), 1);
  return <section className="panel portal-chart"><h2><BarChart3 size={18} /> {title}</h2>
    {!entries.some(entry => entry.value > 0) && <p className="muted">No recorded activity in this period.</p>}
    {entries.map(entry => <div key={entry.label} className="portal-bar-row"><span>{entry.label}</span>
      <span className="portal-bar-track" aria-hidden="true"><span style={{ width: Math.max(0, entry.value / max * 100) + "%" }} /></span>
      <strong>{format(entry.value)}</strong></div>)}
  </section>;
}

export function RevenueReport({ orders, subscriptions }: Pick<ReturnType<typeof findRecords>, "orders" | "subscriptions">) {
  const totals = new Map<string, number>();
  for (const [date, amount] of [...orders.map(row => [recordDay(row.at), row.bill.total - row.bill.delivery] as const),
    ...subscriptions.map(row => [recordDay(row.at), row.paid] as const)]) {
    totals.set(date, (totals.get(date) ?? 0) + amount);
  }
  const days = [...totals].sort(([a], [b]) => a.localeCompare(b));
  const entries = days.length <= 16 ? days.map(([date, value]) => ({ label: dateLabel(date), value })) :
    [...days.reduce((months, [date, value]) => {
      const period = date.slice(0, 7);
      return months.set(period, (months.get(period) ?? 0) + value);
    }, new Map<string, number>())].map(([label, value]) => ({ label, value }));
  return <BarReport title={days.length <= 16 ? "Sales by day" : "Sales by month"} entries={entries} />;
}

export function RecordTable({ headers, rows, empty }: { headers: string[]; rows: { id: string; cells: ReactNode[] }[]; empty: string }) {
  if (!rows.length) return <p className="portal-empty">{empty}</p>;
  return <div className="portal-table-wrap"><table className="portal-table"><thead><tr>{headers.map(title => <th key={title} scope="col">{title}</th>)}</tr></thead>
    <tbody>{rows.map(row => <tr key={row.id}>{row.cells.map((cell, index) => <td key={headers[index]}>{cell}</td>)}</tr>)}</tbody>
  </table></div>;
}
