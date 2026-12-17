import nodemailer from "nodemailer";

export type MailEvent = { id: string; user: string; title: string; message: string; at: string; status: "pending" | "dispatching" | "sent" | "failed" };

export function mailConfigured() {
  return !!process.env.BREVO_SMTP_USER && !!process.env.BREVO_SMTP_PASSWORD && !!process.env.BREVO_SMTP_FROM;
}

const escaped = (value: string) => value.replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[c]!);

export async function sendCampusMail(recipient: string, event: MailEvent) {
  if (!mailConfigured()) throw new Error("Campus SMTP is not configured.");
  const transport = nodemailer.createTransport({
    host: process.env.BREVO_SMTP_HOST || "smtp-relay.brevo.com",
    port: Number(process.env.BREVO_SMTP_PORT) || 587,
    secure: Number(process.env.BREVO_SMTP_PORT) === 465, requireTLS: Number(process.env.BREVO_SMTP_PORT) !== 465,
    auth: { user: process.env.BREVO_SMTP_USER!, pass: process.env.BREVO_SMTP_PASSWORD! },
    connectionTimeout: 7000, greetingTimeout: 7000, socketTimeout: 12_000,
  });
  const result = await transport.sendMail({
    from: { name: "Campus Food", address: process.env.BREVO_SMTP_FROM! },
    to: recipient, subject: event.title,
    text: "Campus Food · Graphic Era\n\n" + event.message,
    html: `<main style="background:#fff8f4;padding:24px;font-family:Arial,sans-serif;color:#231c18">
      <div style="max-width:520px;margin:auto;background:#fff;border-radius:16px;padding:24px">
        <strong style="color:#a93416">Campus Food · Graphic Era</strong>
        <h1 style="font-size:22px">${escaped(event.title)}</h1>
        <p style="line-height:1.5">${escaped(event.message)}</p>
      </div>
    </main>`,
  });
  if (result.accepted.length !== 1) throw new Error("Brevo did not accept the recipient.");
}
