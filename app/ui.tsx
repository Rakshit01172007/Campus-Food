"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, MapPin, Minus, Plus, Search, Utensils, X } from "lucide-react";
import { ASSETS, menuImageURL, money } from "../lib/catalog";
import type { Snapshot } from "../lib/model";

export type Send = (action: string, data?: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
export type Navigate = (route: string) => void;

export function FoodImage({ food, photo, alt, eager = false }: { food?: string; photo?: string; alt: string; eager?: boolean }) {
  const [broken, setBroken] = useState<string>();
  const uploaded = menuImageURL(photo);
  const src = uploaded && uploaded !== broken ? uploaded : food && ASSETS[food];
  return src && src !== broken
    ? <img className="food-photo" src={src} alt={alt} loading={eager ? "eager" : "lazy"} onError={() => setBroken(src)} />
    : <span className="food-fallback" aria-label="Photo unavailable" role="img"><Utensils size={20} /></span>;
}

export function SearchBox({ value, set, placeholder, id }: { value: string; set: (value: string) => void; placeholder: string; id?: string }) {
  return <label className="search-box"><Search size={19} /><input id={id} type="search" aria-label={placeholder} placeholder={placeholder} value={value} onChange={e => set(e.target.value)} /></label>;
}

export function SectionTitle({ title, description, link, action }: { title: string; description?: string; link?: string; action?: () => void }) {
  return <header className="section-title"><div><h2>{title}</h2>{description && <p>{description}</p>}</div>
    {link && action && <button className="text-link" onClick={action}>{link}<ArrowRight size={16} /></button>}
  </header>;
}

export function Empty({ title, text, children }: { title: string; text?: string; children?: ReactNode }) {
  return <section className="empty"><h2>{title}</h2>{text && <p>{text}</p>}{children}</section>;
}

export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  return <dialog className="dialog" ref={dialog} onCancel={event => { event.preventDefault(); close(); }} onClick={e => { if (e.target === dialog.current) close(); }}>
    <div className="dialog-content"><header><h2>{title}</h2><button className="icon" aria-label="Close" onClick={close}><X size={22} /></button></header>{children}</div>
  </dialog>;
}

export function Quantity({ name, qty, set, disabled }: { name: string; qty: number; set: (qty: number) => void; disabled?: boolean }) {
  return qty > 0 ? <div className="quantity">
    <button aria-label={"Remove one " + name} onClick={() => set(qty - 1)}><Minus size={15} /></button><span>{qty}</span>
    <button aria-label={"Add one " + name} disabled={disabled || qty >= 12} onClick={() => set(qty + 1)}><Plus size={15} /></button>
  </div> : <button className="add" aria-label={"Add " + name} disabled={disabled} onClick={() => set(1)}>{disabled ? "Sold out" : "ADD"}{!disabled && <Plus size={15} />}</button>;
}

export function BillRows({ bill }: { bill: { subtotal: number; discount: number; delivery: number; total: number; deliveryMeals?: number;
  deliveryEstimate?: { distanceKm: number; fee: number; basis: string } } }) {
  return <dl className="bill-rows">
    <div><dt>Item subtotal</dt><dd>{money(bill.subtotal)}</dd></div>
    {bill.discount > 0 && <div className="positive"><dt>Campus offer</dt><dd>−{money(bill.discount)}</dd></div>}
    <div><dt>Delivery fee{bill.deliveryMeals ? ` (${bill.deliveryMeals} meals × ${money(bill.deliveryEstimate?.fee ?? 0)})` : ""}</dt><dd>{money(bill.delivery)}</dd></div>
    {bill.deliveryEstimate && <div><dt>Distance · {bill.deliveryEstimate.basis}</dt><dd>{bill.deliveryEstimate.distanceKm.toFixed(2)} km</dd></div>}
    <div><dt>Total payable</dt><dd>{money(bill.total)}</dd></div>
  </dl>;
}

export async function campusRequest(body?: object) {
  let form: FormData | undefined;
  if (body && "photoUpload" in body && body.photoUpload instanceof File && body.photoUpload.size) {
    form = new FormData();
    for (const [name, value] of Object.entries(body)) if (value !== undefined) {
      form.set(name, value instanceof File ? value : String(value));
    }
  }
  const res = await fetch("/api/campus", body ? {
    method: "POST", headers: form ? undefined : { "Content-Type": "application/json" }, body: form ?? JSON.stringify(body), signal: AbortSignal.timeout(32000),
  } : { cache: "no-store", signal: AbortSignal.timeout(12000) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || "Campus could not complete the request.");
  return data as Record<string, unknown> & { state: Snapshot };
}

export const readSaved = <T,>(key: string, initial: T): T => {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) as T : initial; } catch { return initial; }
};
export function saveLocal(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Browser storage may be disabled. */ }
}

export function PlaceLabel({ children }: { children: ReactNode }) {
  return <span className="place-label"><MapPin size={16} />{children}</span>;
}
