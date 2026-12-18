import { NextRequest, NextResponse } from "next/server";
import { act, getSession, initSession, Problem, registeredAccount, revokeSession, snapshot, transact } from "../../../lib/demo-server";
import { accountAction, AuthError, demoMode, endProviderSession, sessionUser } from "../../../lib/supabase-auth";

export const runtime = "nodejs";
const cookie = "campus_demo_session";
const providerCookie = "campus_auth_session";

function reply(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function failure(error: unknown) {
  if (error instanceof Problem || error instanceof AuthError) return reply({ message: error.message }, error.status);
  console.error("Campus request failed", error instanceof Error ? error.name : "Unknown error");
  return reply({ message: "Campus is temporarily unavailable. Try again." }, 503);
}

const accountActions = new Set(["authLogin", "authSignup", "authForgot", "authResend", "authVerify", "authReset"]);

function setSession(response: NextResponse, request: NextRequest, token: string, maxAge: number, name = cookie) {
  response.cookies.set(name, token, {
    httpOnly: true, sameSite: "strict", secure: request.nextUrl.protocol === "https:" || process.env.NODE_ENV === "production",
    path: "/", maxAge,
  });
  return response;
}

function clearSession(response: NextResponse, request: NextRequest) {
  setSession(response, request, "", 0, providerCookie);
  return setSession(response, request, "", 0);
}

export async function GET(request: NextRequest) {
  try {
    const providerToken = demoMode() ? undefined : request.cookies.get(providerCookie)?.value;
    const user = providerToken ? await sessionUser(providerToken) : null;
    const data = await transact(db => {
      if (user) {
        const ctx = registeredAccount(db, user);
        return { state: snapshot(ctx.work, ctx.actor), token: undefined };
      }
      const ctx = initSession(db, providerToken ? undefined : request.cookies.get(cookie)?.value);
      return { state: snapshot(ctx.work, ctx.actor), token: ctx.token };
    });
    const response = reply({ state: data.state });
    if (providerToken && !user) return clearSession(response, request);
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
    const providerToken = demoMode() ? undefined : request.cookies.get(providerCookie)?.value;
    if (accountActions.has(body.action)) {
      if (demoMode()) return reply({ message: "Disable demo mode to use registered accounts." }, 409);
      const result = await accountAction(body.action, body);
      if (result.session) {
        const data = await transact(db => {
          const ctx = registeredAccount(db, result.session.user);
          revokeSession(db, token);
          return snapshot(ctx.work, ctx.actor);
        });
        const response = setSession(reply({ state: data, message: result.message }), request, "", 0);
        return setSession(response, request, result.session.access_token, result.session.expires_in, providerCookie);
      }
      const state = await transact(db => {
        if (result.revoke) revokeSession(db, token, result.revoke);
        const ctx = initSession(db, result.revoke ? undefined : token);
        return snapshot(ctx.work, ctx.actor);
      });
      const response = reply({ state, message: result.message, resendAfter: result.resendAfter });
      return result.revoke ? clearSession(response, request) : response;
    }
    if (body.action === "signOut" && !demoMode()) {
      if (providerToken) await endProviderSession(providerToken);
      const state = await transact(db => {
        revokeSession(db, token);
        const ctx = initSession(db);
        return snapshot(ctx.work, null);
      });
      return clearSession(reply({ state }), request);
    }
    const user = providerToken ? await sessionUser(providerToken) : null;
    return await transact(async db => {
      const ctx = user ? registeredAccount(db, user) :
        providerToken ? null : getSession(db, token);
      if (!ctx) return reply({ message: "Your session expired. Sign in again to continue." }, 401);
      const result = await act(ctx, body);
      const next = user ? registeredAccount(db, user) : getSession(db, token)!;
      return reply({ ...result, state: snapshot(next.work, next.actor) });
    });
  } catch (error) { return failure(error); }
}
