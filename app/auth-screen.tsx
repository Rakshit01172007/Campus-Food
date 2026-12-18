"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, MapPin, Utensils } from "lucide-react";
import type { Send } from "./ui";
import type { Snapshot } from "../lib/model";

type Panel = "login" | "signup" | "code" | "forgot";

export function AuthScreen({ busy, ready, resetToken, send, goHome, finishReset, notice, clearNotice }: {
  busy: boolean;
  ready: boolean;
  resetToken: string | null;
  send: Send;
  goHome: (state: Snapshot) => void;
  finishReset: () => void;
  notice: { error?: boolean; text: string } | null;
  clearNotice: () => void;
}) {
  const [panel, setPanel] = useState<Panel>("login");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [deadline, setDeadline] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const pendingPassword = useRef("");
  const codeInput = useRef<HTMLInputElement>(null);
  const signingUp = panel === "signup" || panel === "code";
  const blocked = busy || !ready;

  useEffect(() => {
    if (!deadline) return;
    const tick = () => setRemaining(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [deadline]);

  useEffect(() => {
    if (panel === "code") codeInput.current?.focus();
  }, [panel]);

  function switchPanel(next: Panel) {
    pendingPassword.current = "";
    setCode("");
    clearNotice();
    setPanel(next);
  }

  function startCooldown(seconds: unknown) {
    const duration = typeof seconds === "number" ? seconds : 60;
    setDeadline(Date.now() + duration * 1000);
    setRemaining(duration);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    if (resetToken !== null) {
      if (await send("authReset", { password: fields.password, tokenHash: resetToken })) {
        form.reset();
        setPanel("login");
        finishReset();
      }
    } else if (panel === "code") {
      const result = await send("authVerify", { email, code, password: pendingPassword.current });
      if (result) {
        pendingPassword.current = "";
        goHome(result.state as Snapshot);
      }
    } else if (panel === "signup") {
      const result = await send("authSignup", fields);
      if (result) {
        pendingPassword.current = String(fields.password);
        setEmail(String(fields.email).trim());
        startCooldown(result.resendAfter);
        setPanel("code");
      }
    } else if (panel === "forgot") {
      await send("authForgot", fields);
    } else {
      const result = await send("authLogin", fields);
      if (result) goHome(result.state as Snapshot);
    }
  }

  async function resend() {
    const result = await send("authResend", { email });
    if (result) {
      setCode("");
      startCooldown(result.resendAfter);
      codeInput.current?.focus();
    }
  }

  const heading = resetToken !== null ? "Choose a new password" :
    panel === "code" ? "Check your inbox" :
    panel === "signup" ? "Create your account" :
    panel === "forgot" ? "Reset your password" : "Welcome back";
  const description = resetToken !== null ? "Use at least 10 characters for your new password." :
    panel === "code" ? <>Enter the six-digit code sent to <strong>{email}</strong>.</> :
    panel === "signup" ? "Sign up to order food and manage your campus meals." :
    panel === "forgot" ? "Enter your email and we’ll send you a secure reset link." : "Log in to order from your campus favourites.";
  const submitLabel = resetToken !== null ? "Update password" :
    panel === "code" ? "Verify and sign up" : panel === "signup" ? "Send verification code" :
    panel === "forgot" ? "Send reset link" : "Log in";

  return <main className="auth-screen">
    <aside className="auth-cover">
      <div className="auth-cover-copy"><span><MapPin size={16} /> Graphic Era, Dehradun</span>
        <p>Good food.<br />Close to campus.</p></div>
    </aside>
    <section className="auth-card" aria-labelledby="auth-heading">
      <div className="wordmark auth-brand"><span className="mark"><Utensils size={19} /></span><strong>CampusFood<i>.</i></strong></div>
      {resetToken === null && <div className="auth-switch" role="group" aria-label="Account mode">
        <button type="button" disabled={busy} aria-pressed={!signingUp} onClick={() => switchPanel("login")}>Login</button>
        <button type="button" disabled={busy} aria-pressed={signingUp} onClick={() => { if (!signingUp) switchPanel("signup"); }}>Sign Up</button>
      </div>}
      <header className="auth-heading"><h1 id="auth-heading">{heading}</h1><p>{description}</p></header>
      {!ready && <p className="auth-feedback error" role="alert">CampusFood sign-in is temporarily unavailable.</p>}
      {notice && <p className={"auth-feedback" + (notice.error ? " error" : "")} role={notice.error ? "alert" : "status"}>{notice.text}</p>}
      <form className="auth-form" key={resetToken !== null ? "reset" : panel} onSubmit={submit}>
        {resetToken === null && panel === "signup" && <label className="field">Full name
          <input name="name" required minLength={2} maxLength={100} autoComplete="name" />
        </label>}
        {resetToken === null && panel !== "code" && <label className="field">Email address
          <input name="email" type="email" required maxLength={254} autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} />
        </label>}
        {(resetToken !== null || panel === "login" || panel === "signup") && <div className="field">
          <label htmlFor="auth-password">{resetToken !== null ? "New password" : "Password"}</label>
          <input id="auth-password" name="password" type="password" required minLength={resetToken !== null || panel === "signup" ? 10 : undefined}
            maxLength={72} autoComplete={resetToken === null && panel === "login" ? "current-password" : "new-password"}
            aria-describedby={resetToken === null && panel === "signup" ? "signup-password-hint" : undefined} />
          {resetToken === null && panel === "signup" && <small id="signup-password-hint">At least 10 characters</small>}
        </div>}
        {resetToken === null && panel === "login" && <button className="text-link auth-forgot" type="button" disabled={busy}
          onClick={() => switchPanel("forgot")}>Forgot password?</button>}
        {resetToken === null && panel === "code" && <label className="field">Verification code
          <input ref={codeInput} className="auth-code" name="code" type="text" inputMode="numeric" autoComplete="one-time-code"
            pattern="[0-9]{6}" required value={code} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} />
        </label>}
        <button className="primary auth-submit" disabled={blocked} type="submit">
          {busy ? "Please wait…" : submitLabel}<ArrowRight size={17} />
        </button>
      </form>
      {resetToken === null && panel === "code" && <div className="auth-code-tools">
        <button className="text-link" type="button" disabled={busy} onClick={() => switchPanel("signup")}><ArrowLeft size={15} /> Edit email</button>
        <button className="text-link" type="button" disabled={blocked || remaining > 0} onClick={() => void resend()}>
          {remaining > 0 ? "Resend in " + remaining + "s" : "Resend code"}
        </button>
      </div>}
      {(resetToken !== null || panel === "forgot") && <button className="text-link auth-back" type="button" disabled={busy}
        onClick={() => { switchPanel("login"); if (resetToken !== null) finishReset(); }}><ArrowLeft size={15} /> Back to login</button>}
    </section>
  </main>;
}
