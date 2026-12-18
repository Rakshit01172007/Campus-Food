import { randomBytes } from "node:crypto";

export type SupabaseUser = {
  id: string;
  email?: string;
  email_confirmed_at?: string;
  user_metadata?: Record<string, unknown>;
  app_metadata?: Record<string, unknown>;
  created_at?: string;
};

export class AuthError extends Error {
  constructor(message: string, public status = 400, public code?: string) { super(message); }
}

export const demoMode = () => process.env.NODE_ENV !== "production" && process.env.CAMPUS_DEMO_ENABLED === "true";

export function authConfigured() {
  return !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
}

async function authRequest<T>(path: string, body: object | undefined, message: string, token?: string, method = "POST"): Promise<T> {
  if (!authConfigured()) throw new AuthError("CampusFood sign-in is temporarily unavailable.", 503);
  const origin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!);
  if (origin.protocol !== "https:" || !origin.hostname.endsWith(".supabase.co")) {
    throw new AuthError("CampusFood sign-in is temporarily unavailable.", 503);
  }
  let response: Response;
  try {
    response = await fetch(new URL("/auth/v1/" + path, origin), {
      method, body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store", signal: AbortSignal.timeout(7500),
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}) },
    });
  } catch {
    throw new AuthError("The account service did not respond. Please try again.", 503);
  }
  if (response.ok) return response.status === 204 ? {} as T : await response.json() as T;

  const error = await response.json().catch(() => null);
  const code = typeof error?.error_code === "string" ? error.error_code : undefined;
  if (response.status === 429) {
    throw new AuthError("Too many requests. Wait at least a minute before trying again.", 429, code);
  }
  if (code === "user_already_exists" || code === "email_exists") throw duplicateSignup();
  if (code === "weak_password") throw new AuthError("Choose a stronger password that you haven't used elsewhere.");
  if (code === "email_not_confirmed") throw new AuthError("Verify your email using Sign Up before logging in.", 403);
  if (response.status >= 500) {
    const emailAction = ["signup", "resend", "recover"].includes(path);
    throw new AuthError(emailAction ? "We couldn't send the email. Try again in a moment." : "The account service is temporarily unavailable.", 503);
  }
  throw new AuthError(message, response.status, code);
}

type ProviderSession = { user: SupabaseUser; access_token: string; expires_in: number };
type Signup = SupabaseUser & { user?: SupabaseUser; identities?: unknown[]; access_token?: string };

function duplicateSignup() {
  return new AuthError("This email already has an account. Log in or use Forgot password.", 409);
}

function validateNewPassword(password: string) {
  if (password.length < 10 || Buffer.byteLength(password, "utf8") > 72) {
    throw new AuthError("Use at least 10 characters and no more than 72 bytes for your password.");
  }
}

function confirmedSession(session: ProviderSession) {
  if (!session.access_token || !session.user?.id || !session.user.email_confirmed_at) {
    throw new AuthError("Verify your email before signing in.", 403);
  }
  return session;
}

export async function sessionUser(token: string) {
  try {
    const user = await authRequest<SupabaseUser>("user", undefined, "Sign in again.", token, "GET");
    return user.email_confirmed_at ? user : null;
  } catch (error) {
    if (error instanceof AuthError && [400, 401, 403, 404].includes(error.status)) return null;
    throw error;
  }
}

export async function loadVerifiedUsers() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key || !authConfigured()) throw new AuthError("The account directory is unavailable.", 503);
  const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!);
  if (host.protocol !== "https:" || !host.hostname.endsWith(".supabase.co")) throw new AuthError("The account directory is unavailable.", 503);
  const verified: SupabaseUser[] = [];
  for (let page = 1; page <= 25; page++) {
    const response = await fetch(new URL("/auth/v1/admin/users?page=" + page + "&per_page=100", host), {
      headers: { apikey: key }, cache: "no-store", signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new AuthError("Could not read the account directory.", 503);
    const { users } = await response.json() as { users: SupabaseUser[] };
    verified.push(...users.filter(user => user.email_confirmed_at));
    if (users.length < 100) return verified;
  }
  throw new AuthError("The directory is too large to refresh in one request.", 503);
}

export async function endProviderSession(token: string, scope: "local" | "global" = "local") {
  try {
    await authRequest("logout?scope=" + scope, undefined, "Sign out failed. Try again.", token);
  } catch (error) {
    if (error instanceof AuthError && ["session_not_found", "user_not_found", "bad_jwt"].includes(error.code ?? "")) return;
    throw error;
  }
}

export async function rotateStaffPassword(token: string, value: unknown) {
  const password = typeof value === "string" ? value : "";
  if (password.length < 20) throw new AuthError("Use at least 20 characters for your staff password.");
  validateNewPassword(password);
  await authRequest("user", { password }, "Choose a new password that differs from your temporary password.", token, "PUT");
  await endProviderSession(token, "global");
}

export async function accountAction(action: string, body: Record<string, unknown>) {
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (action === "authReset") {
    const tokenHash = body.tokenHash;
    if (typeof tokenHash !== "string" || !/^[a-zA-Z0-9_-]{20,200}$/.test(tokenHash)) throw new AuthError("This email link is invalid.");
    validateNewPassword(password);
    const session = await authRequest<ProviderSession>("verify", { token_hash: tokenHash, type: "recovery" },
      "This reset link is invalid or expired. Request a new one from Login.");
    const user = await authRequest<SupabaseUser>("user", { password }, "Password could not be updated. Request a new reset link.", session.access_token, "PUT");
    await endProviderSession(session.access_token, "global");
    return { revoke: user.id, message: "Password updated. Log in with your new password." };
  }

  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AuthError("Enter a valid email address.");
  switch (action) {
    case "authForgot":
      await authRequest("recover", { email }, "We couldn't request a reset email. Try again later.");
      return { message: "If this email has an account, a password reset link will arrive shortly." };
    case "authResend":
      await authRequest("resend", { email, type: "signup" }, "We couldn't resend the code. Try again later.");
      return { message: "Use the newest code in your inbox.", resendAfter: 60 };
    case "authLogin": {
      if (!password) throw new AuthError("Enter your password.");
      const session = await authRequest<ProviderSession>("token?grant_type=password", { email, password }, "Email or password is incorrect.");
      return { session: confirmedSession(session), message: "You're signed in." };
    }
    case "authSignup": {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (name.length < 2 || name.length > 100) throw new AuthError("Enter your full name (2–100 characters).");
      validateNewPassword(password);
      // The password chosen by the browser is set only after proof of email ownership.
      const provisionalPassword = randomBytes(32).toString("base64url") + "Aa1!";
      const result = await authRequest<Signup>("signup", { email, password: provisionalPassword, data: { name } },
        "We couldn't start registration. Check your information and try again.");
      const user = result.user ?? result;
      if (result.access_token || user.email_confirmed_at) {
        throw new AuthError("Email verification is temporarily unavailable. Try again later.", 503);
      }
      if (Array.isArray(result.identities) && result.identities.length === 0) throw duplicateSignup();
      return { message: "Check your inbox for your six-digit code.", resendAfter: 60 };
    }
    case "authVerify": {
      const code = typeof body.code === "string" ? body.code : "";
      if (!/^\d{6}$/.test(code)) throw new AuthError("Enter the six-digit code from your email.");
      validateNewPassword(password);
      // Use the signup-specific verification type so recovery and magic-link codes can't finish registration.
      const session = confirmedSession(await authRequest<ProviderSession>("verify", { email, token: code, type: "signup" },
        "That code is incorrect or expired. Check the newest email or request a new code."));
      try {
        await authRequest<SupabaseUser>("user", { password }, "Your email is verified. Use Forgot password to finish setting up your password.", session.access_token, "PUT");
      } catch {
        throw new AuthError("Your email was verified, but we couldn't save your password. Use Forgot password to finish setting it up.", 409);
      }
      return { session, message: "Your email is verified. Welcome to CampusFood!" };
    }
    default:
      throw new AuthError("Unknown account action.");
  }
}
