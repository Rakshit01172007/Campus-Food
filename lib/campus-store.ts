import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";

export const hostedStorage = () => !!process.env.SUPABASE_SECRET_KEY;

async function rpc<T>(name: string, body: object): Promise<T> {
  const key = process.env.SUPABASE_SECRET_KEY;
  const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!);
  if (!key || url.protocol !== "https:" || !url.hostname.endsWith(".supabase.co")) throw new Error("Campus storage is unconfigured.");
  const response = await fetch(new URL("/rest/v1/rpc/" + name, url), {
    method: "POST", headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify(body), cache: "no-store", signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error("Campus storage is unavailable.");
  return response.json() as Promise<T>;
}

export async function hostedTransaction<T, Db>(action: (db: Db) => T | Promise<T>): Promise<T> {
  const lease = randomUUID();
  let state: Db | null = null;
  const until = Date.now() + 5000;
  do {
    state = await rpc<Db | null>("campus_store_acquire", { p_lease: lease });
    if (state) break;
    await setTimeout(70 + Math.random() * 75);
  } while (Date.now() < until);
  if (!state) throw new Error("Campus storage is busy.");
  const before = JSON.stringify(state);
  try {
    const result = await action(state);
    const saved = await rpc<boolean>("campus_store_finish", {
      p_lease: lease, p_state: before === JSON.stringify(state) ? null : state,
    });
    if (!saved) throw new Error("Campus storage lease expired.");
    return result;
  } catch (error) {
    await rpc("campus_store_finish", { p_lease: lease, p_state: null }).catch(() => undefined);
    throw error;
  }
}
