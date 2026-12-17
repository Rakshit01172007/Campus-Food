"use client";

import { useState, type MouseEvent } from "react";
import { MapPin, Search, X, Zap } from "lucide-react";
import { CAMPUS, DEMO_ADDRESS, HOSTEL_ADDRESS, RADIUS, distance, type Address, type Outlet, type Point } from "../lib/catalog";
import { Modal, readSaved, saveLocal } from "./ui";

const zoom = 15;
const googleEnabled = process.env.NEXT_PUBLIC_GOOGLE_MAPS_ENABLED === "true";
const scale = 256 * 2 ** zoom;
const rad = Math.PI / 180;
const project = (point: Point) => ({
  x: scale * (point.lng + 180) / 360,
  y: scale * (1 - Math.asinh(Math.tan(Math.max(-85, Math.min(85, point.lat)) * rad)) / Math.PI) / 2,
});
const unproject = (x: number, y: number) => ({
  lng: x / scale * 360 - 180, lat: Math.atan(Math.sinh(Math.PI * (1 - y / scale * 2))) / rad,
});

export function CampusMap({ outlets, pin, select, open }: { outlets: Outlet[]; pin: Address | null; select?: (point: Point) => void; open?: (id: string) => void }) {
  const [tilesFailed, setTilesFailed] = useState(false);
  const centerPoint = outlets.length ? {
    lat: (CAMPUS.lat + outlets.reduce((sum, outlet) => sum + outlet.lat, 0)) / (outlets.length + 1),
    lng: (CAMPUS.lng + outlets.reduce((sum, outlet) => sum + outlet.lng, 0)) / (outlets.length + 1),
  } : CAMPUS;
  const center = project(centerPoint);
  const tileX = Math.floor(center.x / 256), tileY = Math.floor(center.y / 256);
  const markers = [{ ...CAMPUS, id: CAMPUS.id, label: "Graphic Era", kind: "campus" },
    ...outlets.map(o => ({ ...o, label: o.name, kind: "outlet" })),
    ...(pin && distance(CAMPUS, pin) < 4 ? [{ ...pin, id: "pin", label: pin.label, kind: "pin" }] : [])];
  function handleClick(event: MouseEvent<HTMLDivElement>) {
    if (!select) return;
    const b = event.currentTarget.getBoundingClientRect();
    select(unproject(center.x + event.clientX - b.left - b.width / 2, center.y + event.clientY - b.top - b.height / 2));
  }
  return <div className={"campus-map" + (select ? " pinnable" : "")} onClick={handleClick}>
    {!tilesFailed && process.env.NEXT_PUBLIC_MAP_PROVIDER !== "schematic" &&
      [-2, -1, 0, 1, 2].flatMap(dx => [-1, 0, 1].map(dy => {
        const x = tileX + dx, y = tileY + dy;
        return <img key={x + ":" + y} alt="" aria-hidden="true" className="map-tile" width={256} height={256}
          src={`https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`}
          style={{ left: `calc(50% + ${x * 256 - center.x}px)`, top: `calc(50% + ${y * 256 - center.y}px)` }}
          onError={() => setTilesFailed(true)} />;
      }))}
    {markers.map(marker => {
      const p = project(marker);
      const style = { left: `calc(50% + ${p.x - center.x}px)`, top: `calc(50% + ${p.y - center.y}px)` };
      const body = <><MapPin size={19} /><span>{marker.kind === "campus" ? "Campus" : marker.kind === "pin" ? "Your pin" : outlets.findIndex(o => o.id === marker.id) + 1}</span></>;
      return marker.kind === "outlet" && open
        ? <button className={`map-marker ${marker.kind}`} style={style} key={marker.id} aria-label={marker.label} onClick={e => { e.stopPropagation(); open(marker.id); }}>{body}</button>
        : <span className={`map-marker ${marker.kind}`} style={style} key={marker.id} title={marker.label}>{body}</span>;
    })}
    <small className="map-credit" onClick={e => e.stopPropagation()}>{tilesFailed || process.env.NEXT_PUBLIC_MAP_PROVIDER === "schematic"
      ? "Campus area diagram · north up" : <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>}</small>
  </div>;
}

export function LocationPanel({ current, outlets, confirm, close }: { current: Address | null; outlets: Outlet[]; confirm: (value: Address) => void; close: () => void }) {
  const [pin, setPin] = useState<Address | null>(current);
  const [manual, setManual] = useState(current?.label ?? "");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<Address[]>([]);
  const [showGoogle, setShowGoogle] = useState(false);
  const [saved, setSaved] = useState(() => readSaved<Address[]>("campus03-addresses", []));
  const points = [DEMO_ADDRESS, HOSTEL_ADDRESS];
  const choose = (next: Address) => { setPin(next); setManual(next.label); setMessage(""); setResults([]); };
  async function googleLookup(mode: "search" | "reverse") {
    if (searching || (mode === "reverse" && !pin)) return;
    const params = new URLSearchParams({ mode, ...(mode === "search" ? { query: manual } : { lat: String(pin?.lat), lng: String(pin?.lng) }) });
    setSearching(true); setMessage(""); setResults([]);
    try {
      const response = await fetch("/api/location?" + params, { signal: AbortSignal.timeout(10_000) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message);
      if (data.results.length === 0) setMessage("No matching campus address. Enter a label and choose a map pin.");
      else setResults(data.results);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Address lookup is unavailable.");
    } finally { setSearching(false); }
  }
  function locate() {
    if (!navigator.geolocation) { setMessage("Current location is unavailable. Enter an address and choose a map pin."); return; }
    setPending(true); setMessage("");
    navigator.geolocation.getCurrentPosition(position => {
      choose({ label: "Current location", source: "gps", lat: position.coords.latitude, lng: position.coords.longitude, accuracy: position.coords.accuracy });
      setPending(false);
    }, error => {
      setPending(false);
      setMessage(error.code === 1 ? "Location permission was denied. Enter an address or choose a demo pickup point."
        : error.code === 3 ? "Location detection timed out. Try again or choose a pin." : "Current location is unavailable. Choose a pin or a saved address.");
    }, { timeout: 8000, maximumAge: 0 });
  }
  return <Modal title="Choose delivery location" close={close}>
    <p className="muted">{CAMPUS.name} · {CAMPUS.area}</p>
    <button className="outline full locate" disabled={pending} onClick={locate}><Zap size={17} />{pending ? "Detecting location…" : "Use current location"}</button>
    {message && <p role="status" className="notice">{message}</p>}
    <label className="search-box"><Search size={17} /><input aria-label="Address search or label" placeholder="Find a campus pickup point or enter your address" value={manual} onChange={e => setManual(e.target.value)} /></label>
    {googleEnabled && <div className="form-buttons">
      <button className="outline" disabled={searching || manual.trim().length < 3} onClick={() => googleLookup("search")}>Search Google addresses</button>
      {pin && <button className="outline" disabled={searching} onClick={() => googleLookup("reverse")}>Look up pin address</button>}
      {process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY && <button className="outline" aria-expanded={showGoogle} onClick={() => setShowGoogle(!showGoogle)}>{showGoogle ? "Hide Google Map" : "Show Google Map"}</button>}
    </div>}
    {searching && <p role="status">Looking up addresses…</p>}
    {!!results.length && <div className="address-options">{results.map(result => <button className="outline" onClick={() => choose(result)} key={result.label}>{result.label}</button>)}<small>Google Maps address results</small></div>}
    <div className="address-options">{points.map(p => <button key={p.label} className="outline" onClick={() => choose(p)}><MapPin size={15} />{p.label}</button>)}</div>
    {manual && !pin && <p className="muted">Tap the map to attach a pin to your address.</p>}
    <CampusMap outlets={outlets} pin={pin} select={p => setPin({ ...p, source: "pin", label: manual.trim() || "Dropped map pin" })} />
    {googleEnabled && showGoogle && process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY && <iframe
      title="Google Map of your campus location" width="100%" height="260" loading="lazy" referrerPolicy="strict-origin-when-cross-origin"
      src={`https://www.google.com/maps/embed/v1/place?key=${encodeURIComponent(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY)}&q=${encodeURIComponent(pin ? pin.lat + "," + pin.lng : CAMPUS.name + ", Dehradun")}&zoom=15`} />}
    {pin && <p className="small muted">{pin.source === "gps" && pin.accuracy !== undefined ? `GPS accuracy ±${Math.round(pin.accuracy)} m · ` : ""}{distance(CAMPUS, pin) > RADIUS ? "Outside campus delivery area. Pickup and dine-in are available." : "Inside the campus area. Individual outlet limits still apply."}</p>}
    {saved.length > 0 && <div className="saved-addresses"><strong>Saved locations</strong>{saved.map(p => <div className="row" key={p.label}><button className="text-link" onClick={() => choose(p)}>{p.label}</button><button className="icon" aria-label={"Remove " + p.label} onClick={() => { const remaining = saved.filter(s => s.label !== p.label); setSaved(remaining); saveLocal("campus03-addresses", remaining); }}><X size={15} /></button></div>)}</div>}
    <button className="primary full" disabled={!pin} onClick={() => {
      if (!pin) return;
      const next = { ...pin, label: manual.trim() || pin.label };
      saveLocal("campus03-addresses", [next, ...saved.filter(p => p.label !== next.label)].slice(0, 5));
      confirm(next);
    }}>Confirm delivery location</button>
  </Modal>;
}
