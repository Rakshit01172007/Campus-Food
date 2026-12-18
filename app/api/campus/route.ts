import { NextRequest, NextResponse } from "next/server";
import { accountSnapshot, act, finishStaffSetup, getSession, initSession, Problem, registeredAccount, revokeSession, snapshot, transact } from "../../../lib/demo-server";
import { accountAction, AuthError, demoMode, endProviderSession, rotateStaffPassword, sessionUser } from "../../../lib/supabase-auth";
import { maximumMenuImageBytes, MenuImageError } from "../../../lib/menu-images";

export const runtime = "nodejs";
const cookie = "campus_demo_session";
const providerCookie = "campus_auth_session";

function reply(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function failure(error: unknown) {
  if (error instanceof Problem || error instanceof AuthError || error instanceof MenuImageError) return reply({ message: error.message }, error.status);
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
        if (ctx.actor.suspended) {
          return { state: snapshot(ctx.work, null), token: undefined, suspended: true };
        }
        return { state: accountSnapshot(ctx), token: undefined };
      }
      const ctx = initSession(db, providerToken ? undefined : request.cookies.get(cookie)?.value);
      return { state: snapshot(ctx.work, ctx.actor), token: ctx.token };
    });
    const response = reply({ state: data.state });
    if (providerToken && (!user || data.suspended)) return clearSession(response, request);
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
  const contentType = request.headers.get("content-type") ?? "";
  const multipart = contentType.startsWith("multipart/form-data;");
  if (!multipart && !contentType.includes("application/json")) return reply({ message: "Unsupported request format." }, 415);
  try {
    let body;
    let image: File | undefined;
    if (multipart) {
      const length = Number(request.headers.get("content-length"));
      if (!Number.isFinite(length) || length < 1 || length > maximumMenuImageBytes + 32_768) {
        return reply({ message: "Choose a photo up to 3 MB." }, 413);
      }
      const form = await request.formData().catch(() => null);
      const file = form?.get("photoUpload");
      if (!form || !(file instanceof File)) return reply({ message: "Choose a valid menu photo." }, 400);
      image = file;
      body = Object.fromEntries(form);
      if (body.action !== "addDish" && body.action !== "dish") return reply({ message: "This operation does not accept photos." }, 415);
    } else {
      const raw = await request.text();
      if (raw.length > 32_768) return reply({ message: "This request is too large." }, 413);
      try { body = JSON.parse(raw); } catch { return reply({ message: "Invalid request." }, 400); }
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) return reply({ message: "Invalid request." }, 400);
    const token = request.cookies.get(cookie)?.value;
    const providerToken = demoMode() ? undefined : request.cookies.get(providerCookie)?.value;
    if (body.action === "authRotate") {
      const user = providerToken ? await sessionUser(providerToken) : null;
      if (!providerToken || !user) return reply({ message: "Sign in to continue." }, 401);
      const needsSetup = await transact(db => accountSnapshot(registeredAccount(db, user)).staffSetup);
      if (!needsSetup) return reply({ message: "This account has already been set up." }, 409);
      await rotateStaffPassword(providerToken, body.password);
      const state = await transact(db => {
        finishStaffSetup(db, user.id);
        return snapshot(initSession(db).work, null);
      });
      return clearSession(reply({ state, message: "Password updated. Log in with your new staff password." }), request);
    }
    if (accountActions.has(body.action)) {
      if (demoMode()) return reply({ message: "Disable demo mode to use registered accounts." }, 409);
      const result = await accountAction(body.action, body);
      if (result.session) {
        const data = await transact(db => {
          const ctx = registeredAccount(db, result.session.user);
          revokeSession(db, token);
          return accountSnapshot(ctx);
        });
        const response = setSession(reply({ state: data, message: result.message }), request, "", 0);
        return setSession(response, request, result.session.access_token, result.session.expires_in, providerCookie);
      }
      const state = await transact(db => {
        if (result.revoke) {
          finishStaffSetup(db, result.revoke);
          revokeSession(db, token);
        }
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
    const perform = (actionBody: Record<string, unknown>, upload?: File) => transact(async db => {
      const account = user ? registeredAccount(db, user) : undefined;
      const ctx = account ?? (providerToken ? null : getSession(db, token));
      if (!ctx) throw new Problem("Your session expired. Sign in again to continue.", 401);
      if (account?.staffSetup || ctx.actor?.suspended) throw new Problem("This account cannot use campus operations.", 403);
      const result = await act(ctx, actionBody, upload);
      const next = user ? accountSnapshot(registeredAccount(db, user)) : (() => {
        const session = getSession(db, token)!;
        return snapshot(session.work, session.actor);
      })();
      return { ...result, state: next };
    });
    const result = await perform(body, image);
    if (body.action === "prepare" && result.draft?.payment === "Razorpay test" && !result.draft.completed) {
      return reply(await perform({ action: "openPayment", id: result.draft.id }));
    }
    return reply(result);
  } catch (error) { return failure(error); }
}
