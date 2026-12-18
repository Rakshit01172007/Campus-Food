import test from "node:test";
import assert from "node:assert/strict";
import { deliveryEstimate, localDeliveryEstimate, canDeliver, CATALOG, DEMO_ADDRESS } from "../lib/catalog.ts";

test("delivery pricing charges each started kilometre after the first", () => {
  for (const [km, fee] of [[0, 15], [0.5, 15], [1, 15], [1.001, 20], [2, 20], [2.001, 25], [3, 25]]) {
    assert.equal(deliveryEstimate(km, "road").fee, fee);
  }
});

test("local estimate follows the outlet and selected address", () => {
  const outlet = CATALOG[0];
  const nearby = localDeliveryEstimate(outlet, DEMO_ADDRESS);
  const farther = localDeliveryEstimate(outlet, { lat: outlet.lat + 0.02, lng: outlet.lng });
  assert.equal(nearby.basis, "straight-line");
  assert.ok(farther.fee > nearby.fee);
  assert.equal(canDeliver(outlet, { ...DEMO_ADDRESS, lat: 12.97, lng: 77.59 }), false);
});
