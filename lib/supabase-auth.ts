export type SupabaseUser = {
  id: string;
  email?: string;
  email_confirmed_at?: string;
  user_metadata?: Record<string, unknown>;
};

export class AuthError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export const demoMode = () => process.env.NODE_ENV !== "production" && process.env.CAMPUS_DEMO_ENABLED === "true";

export function authConfigured() {
  return !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
}

async function authRequest<T>(path: string, body: object, message: string, token?: string, method = "POST"): Promise<T> {
  if (!authConfigured()) throw new AuthError("Campus sign-in needs the Supabase project URL and publishable key.", 503);
  const origin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!);
  if (origin.protocol !== "https:" || !origin.hostname.endsWith(".supabase.co")) {
    throw new AuthError("Set the hosted Supabase project URL in the server configuration.", 503);
  }
  let response: Response;
  try {
    response = await fetch(new URL("/auth/v1/" + path, origin), {
      method, body: JSON.stringify(body), cache: "no-store", signal: AbortSignal.timeout(8000),
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}) },
    });
  } catch {
    throw new AuthError("Campus sign-in is temporarily unavailable. Try again.", 503);
  }
  if (response.status === 429) throw new AuthError("Too many attempts. Wait and try again.", 429);
  if (!response.ok) throw new AuthError(response.status >= 500 ? "The account service is temporarily unavailable." : message, response.status >= 500 ? 503 : 400);
  return response.status === 204 ? {} as T : await response.json() as T;
}

type ProviderSession = { user: SupabaseUser; access_token: string; expires_in: number };

export async function accountAction(action: string, body: Record<string, unknown>) {
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (action === "authVerify" || action === "authReset") {
    const tokenHash = body.tokenHash;
    if (typeof tokenHash !== "string" || !/^[a-zA-Z0-9_-]{20,200}$/.test(tokenHash)) throw new AuthError("This email link is invalid.");
    if (action === "authReset" && (password.length < 10 || password.length > 72)) throw new AuthError("Use a password of 10 to 72 characters.");
    const session = await authRequest<ProviderSession>("verify", {
      token_hash: tokenHash, type: action === "authReset" ? "recovery" : "email",
    }, "This email link has expired or was already used. Request a new email.");
    if (action === "authReset") {
      const user = await authRequest<SupabaseUser>("user", { password }, "Password could not be updated.", session.access_token, "PUT");
      return { revoke: user.id, message: "Password updated. Sign in with your new password." };
    }
    return { message: "Email verified. You can now sign in." };
  }
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AuthError("Enter a valid email address.");
  if (action === "authForgot" || action === "authResend") {
    await authRequest<unknown>(action === "authForgot" ? "recover" : "resend",
      action === "authForgot" ? { email } : { email, type: "signup" }, "The email request failed. Try again later.");
    return { message: "If the account is eligible, check your inbox for a link." };
  }
  if (action === "authLogin") {
    if (!password || password.length > 72) throw new AuthError("Enter your password.");
    const session = await authRequest<ProviderSession>("token?grant_type=password", { email, password }, "Sign-in failed. Check your credentials and verify your email.");
    if (!session.user?.email_confirmed_at) throw new AuthError("Verify your email before signing in.", 403);
    return { session, message: "Signed in." };
  }
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 100 || password.length < 10 || password.length > 72) throw new AuthError("Enter your name and a password of 10 to 72 characters.");
  await authRequest<unknown>("signup", { email, password, data: { name } }, "Registration could not be completed. Try again.");
  return { message: "Check your inbox for an email verification link." };
}
