import { NextRequest, NextResponse } from "next/server";
import { canDeliver, distance, CATALOG, RADIUS, type Address, type Point } from "../../../lib/catalog";
import { getSession, registeredAccount, transact } from "../../../lib/demo-server";
import { demoMode, sessionUser } from "../../../lib/supabase-auth";

export const runtime = "nodejs";
const recentRequests = new Map<string, { until: number; used: number }>();

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function point(lat: string | null, lng: string | null): Point | undefined {
  if (!lat || !lng) return;
  const result = { lat: Number(lat), lng: Number(lng) };
  if (Number.isFinite(result.lat) && Math.abs(result.lat) <= 90 && Number.isFinite(result.lng) && Math.abs(result.lng) <= 180) return result;
}

export async function GET(request: NextRequest) {
  const input = request.nextUrl.searchParams;
  const mode = input.get("mode");
  const routing = mode === "route";
  const key = routing ? process.env.GOOGLE_MAPS_ROUTES_API_KEY : process.env.GOOGLE_MAPS_SERVER_API_KEY;
  if (process.env.CAMPUS_GOOGLE_MAPS_ENABLED !== "true" || !key) return reply({ message: "Google location services are unavailable. Choose a map pin or saved address." }, 503);
  const token = request.cookies.get("campus_demo_session")?.value;
  const providerToken = !demoMode() ? request.cookies.get("campus_auth_session")?.value : undefined;
  const user = providerToken ? await sessionUser(providerToken) : null;
  const actorId = await transact(db => user ? registeredAccount(db, user).actor.id : getSession(db, token)?.actor?.id);
  if (!actorId) return reply({ message: "Sign in to use Google address search or route estimates." }, 401);
  const query = input.get("query")?.trim() || "";
  const coordinates = point(input.get("lat"), input.get("lng"));
  if (mode === "search" ? query.length < 3 || query.length > 160 : !coordinates || !["reverse", "route", "nearby"].includes(mode || "")) {
    return reply({ message: "Enter a valid address or map pin." }, 400);
  }
  const now = Date.now();
  for (const [id, entry] of recentRequests) if (entry.until <= now) recentRequests.delete(id);
  const rate = recentRequests.get(actorId) ?? { until: now + 60_000, used: 0 };
  if (rate.used >= 12) return reply({ message: "Too many map requests. Try again in a minute." }, 429);
  rate.used++;
  recentRequests.set(actorId, rate);

  try {
    if (mode === "nearby" && coordinates) {
      const response = await fetch("https://places.googleapis.com/v1/places:searchNearby", {
        method: "POST", headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key,
          "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.location,places.googleMapsUri,places.primaryTypeDisplayName" },
        body: JSON.stringify({ includedTypes: ["restaurant", "cafe"], maxResultCount: 20, rankPreference: "DISTANCE",
          locationRestriction: { circle: { center: { latitude: coordinates.lat, longitude: coordinates.lng }, radius: RADIUS * 1000 } } }),
        signal: AbortSignal.timeout(6000), cache: "no-store",
      });
      if (!response.ok) return reply({ message: "Nearby place search is temporarily unavailable." }, 502);
      const data = await response.json();
      const places = (data.places ?? []).flatMap((p: { id?: string; displayName?: { text?: string }; formattedAddress?: string;
        location?: { latitude: number; longitude: number }; googleMapsUri?: string; primaryTypeDisplayName?: { text?: string } }) => {
        if (!p.id || !p.displayName?.text || !p.location) return [];
        const location = { lat: p.location.latitude, lng: p.location.longitude };
        return distance(coordinates, location) <= RADIUS ? [{ id: p.id, name: p.displayName.text, address: p.formattedAddress,
          ...location, url: p.googleMapsUri, category: p.primaryTypeDisplayName?.text }] : [];
      });
      return reply({ places });
    }
    if (routing && coordinates) {
      const outlet = CATALOG.find(row => row.id === input.get("outlet"));
      const address: Address = { ...coordinates, label: "Delivery address", source: "pin" };
      if (!outlet || !canDeliver(outlet, address)) return reply({ message: "No delivery route for this address." }, 400);
      const waypoint = ({ lat, lng }: Point) => ({ location: { latLng: { latitude: lat, longitude: lng } } });
      const response = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
        method: "POST", headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": "routes.distanceMeters,routes.duration" },
        body: JSON.stringify({ origin: waypoint(outlet), destination: waypoint(coordinates), travelMode: "DRIVE" }),
        signal: AbortSignal.timeout(6000), cache: "no-store",
      });
      const route = response.ok ? (await response.json()).routes?.[0] : undefined;
      const seconds = typeof route?.duration === "string" && /^\d+(?:\.\d+)?s$/.test(route.duration) ? Number(route.duration.slice(0, -1)) : NaN;
      if (typeof route?.distanceMeters !== "number" || !Number.isFinite(seconds)) return reply({ message: "Google road estimates are unavailable." }, 502);
      return reply({ meters: route.distanceMeters, minutes: Math.ceil(seconds / 60) });
    }
    const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
    url.searchParams.set("key", key);
    url.searchParams.set("region", "in");
    if (mode === "search") {
      url.searchParams.set("address", query);
    } else if (coordinates) {
      url.searchParams.set("latlng", coordinates.lat + "," + coordinates.lng);
    }
    const response = await fetch(url, { signal: AbortSignal.timeout(6000), cache: "no-store" });
    const payload = response.ok ? await response.json() : {};
    if (!["OK", "ZERO_RESULTS"].includes(payload.status)) return reply({ message: "Google address search is temporarily unavailable. You can still drop a pin." }, 502);
    const results = (payload.results as { formatted_address: string; geometry: { location: Point } }[]).slice(0, 8)
      .map(result => ({ label: result.formatted_address, ...result.geometry.location, source: "google" as const }))
      .slice(0, 5);
    return reply({ results });
  } catch {
    return reply({ message: "Google location services are temporarily unavailable. You can still drop a pin." }, 502);
  }
}
