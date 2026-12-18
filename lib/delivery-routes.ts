import { localDeliveryEstimate, type Point, type DeliveryEstimate, deliveryEstimate } from "./catalog";

export async function quoteDelivery(outlet: Point, address: Point): Promise<DeliveryEstimate> {
  const key = process.env.GOOGLE_MAPS_ROUTES_API_KEY;
  if (process.env.CAMPUS_GOOGLE_MAPS_ENABLED === "true" && key) {
    const waypoint = ({ lat, lng }: Point) => ({ location: { latLng: { latitude: lat, longitude: lng } } });
    try {
      const response = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
        method: "POST", headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": "routes.distanceMeters" },
        body: JSON.stringify({ origin: waypoint(outlet), destination: waypoint(address), travelMode: "DRIVE" }),
        signal: AbortSignal.timeout(6000), cache: "no-store",
      });
      if (response.ok) {
        const meters = (await response.json()).routes?.[0]?.distanceMeters;
        if (typeof meters === "number" && Number.isFinite(meters) && meters >= 0) return deliveryEstimate(meters / 1000, "road");
      }
    } catch { /* Use the clearly labelled straight-line estimate when routing is unavailable. */ }
  }
  return localDeliveryEstimate(outlet, address);
}
