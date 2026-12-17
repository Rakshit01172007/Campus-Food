import { NextRequest, NextResponse } from "next/server";
import { act, getSession, initSession, Problem, revokeSession, snapshot, startAccountSession, transact } from "../../../lib/demo-server";
import { accountAction, AuthError, demoMode } from "../../../lib/supabase-auth";

export const runtime = "nodejs";
const cookie = "campus_demo_session";

function reply(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function failure(error: unknown) {
  if (error instanceof Problem || error instanceof AuthError) return reply({ message: error.message }, error.status);
  console.error("Campus request failed", error instanceof Error ? error.name : "Unknown error");
  return reply({ message: "Campus is temporarily unavailable. Try again." }, 503);
}

const accountActions = new Set(["authLogin", "authSignup", "authForgot", "authResend", "authVerify", "authReset"]);

function setSession(response: NextResponse, request: NextRequest, token: string, maxAge: number) {
  response.cookies.set(cookie, token, {
    httpOnly: true, sameSite: "strict", secure: request.nextUrl.protocol === "https:" || process.env.NODE_ENV === "production",
    path: "/", maxAge,
  });
  return response;
}

export async function GET(request: NextRequest) {
  try {
    const data = await transact(db => {
      const ctx = initSession(db, request.cookies.get(cookie)?.value);
      return { token: ctx.token, state: snapshot(ctx.work, ctx.actor) };
    });
    const response = reply({ state: data.state });
    return demoMode() && data.token ? setSession(response, request, data.token, 604800) : response;
  } catch (error) { return failure(error); }
}

export async function POST(request: NextRequest) {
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
    if (accountActions.has(body.action)) {
      if (demoMode()) return reply({ message: "Disable demo mode to use registered accounts." }, 409);
      const result = await accountAction(body.action, body);
      if (result.session) {
        const data = await transact(db => {
          const ctx = startAccountSession(db, result.session.user, result.session.expires_in, token);
          return { ...ctx, state: snapshot(ctx.work, ctx.actor) };
        });
        return setSession(reply({ state: data.state, message: result.message }), request, data.token, data.maxAge);
      }
      const state = await transact(db => {
        if (result.revoke) revokeSession(db, token, result.revoke);
        const ctx = initSession(db, result.revoke ? undefined : token);
        return snapshot(ctx.work, ctx.actor);
      });
      const response = reply({ state, message: result.message });
      return result.revoke ? setSession(response, request, "", 0) : response;
    }
    if (body.action === "signOut" && !demoMode()) {
      const state = await transact(db => {
        revokeSession(db, token);
        const ctx = initSession(db);
        return snapshot(ctx.work, null);
      });
      return setSession(reply({ state }), request, "", 0);
    }
    return await transact(async db => {
      const ctx = getSession(db, token);
      if (!ctx) return reply({ message: "Your session expired. Sign in again to continue." }, 401);
      const result = await act(ctx, body);
      const next = getSession(db, token)!;
      return reply({ ...result, state: snapshot(next.work, next.actor) });
    });
  } catch (error) { return failure(error); }
}
