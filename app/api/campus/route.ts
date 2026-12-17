import { NextRequest, NextResponse } from "next/server";
import { act, getSession, initSession, Problem, snapshot, transact } from "../../../lib/demo-server";

export const runtime = "nodejs";
const cookie = "campus_demo_session";

function reply(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function failure(error: unknown) {
  if (error instanceof Problem) return reply({ message: error.message }, error.status);
  console.error("Campus demo request failed", error instanceof Error ? error.message : "Unknown error");
  return reply({ message: "The demo service is temporarily unavailable. Try again." }, 503);
}

function enabled() {
  return process.env.CAMPUS_DEMO_ENABLED !== "false" && (!process.env.VERCEL || process.env.CAMPUS_DEMO_ENABLED === "true");
}

export async function GET(request: NextRequest) {
  if (!enabled()) return reply({ message: "Campus demo is disabled." }, 503);
  try {
    const data = await transact(db => {
      const ctx = initSession(db, request.cookies.get(cookie)?.value);
      return { token: ctx.token, state: snapshot(ctx.work, ctx.actor) };
    });
    const response = reply({ state: data.state });
    response.cookies.set(cookie, data.token, { httpOnly: true, sameSite: "strict", secure: request.nextUrl.protocol === "https:", path: "/", maxAge: 604800 });
    return response;
  } catch (error) { return failure(error); }
}

export async function POST(request: NextRequest) {
  if (!enabled()) return reply({ message: "Campus demo is disabled." }, 503);
  const origin = request.headers.get("origin");
  let originHost: string | undefined;
  try { originHost = origin ? new URL(origin).host : undefined; }
  catch { return reply({ message: "Invalid request origin." }, 403); }
  if (request.headers.get("sec-fetch-site") === "cross-site" || (originHost && originHost !== request.headers.get("host"))) {
    return reply({ message: "This action must come from Campus." }, 403);
  }
  if (!request.headers.get("content-type")?.includes("application/json")) return reply({ message: "Expected JSON." }, 415);
  try {
    const raw = await request.text();
    if (raw.length > 32_768) return reply({ message: "This request is too large." }, 413);
    let body;
    try { body = JSON.parse(raw); } catch { return reply({ message: "Invalid request." }, 400); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return reply({ message: "Invalid request." }, 400);
    const token = request.cookies.get(cookie)?.value;
    return await transact(async db => {
      const ctx = getSession(db, token);
      if (!ctx) return reply({ message: "Your demo session expired. Refresh to continue." }, 401);
      const result = await act(ctx, body);
      const next = getSession(db, token)!;
      return reply({ ...result, state: snapshot(next.work, next.actor) });
    });
  } catch (error) { return failure(error); }
}
