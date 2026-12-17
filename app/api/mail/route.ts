import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { mailConfigured, sendCampusMail } from "../../../lib/campus-mail";
import { recordCampusMail, takeCampusMail, transact } from "../../../lib/demo-server";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const key = process.env.CAMPUS_MAIL_JOB_TOKEN;
  if (!key || key.length < 32 || !mailConfigured()) return NextResponse.json({ message: "Campus mail job is unconfigured." }, { status: 503 });
  const expected = Buffer.from("Bearer " + key);
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return NextResponse.json({ message: "Unauthorized." }, { status: 401 });
  try {
    const batch = await transact(takeCampusMail);
    const results = await Promise.all(batch.map(async ({ email, event }) => {
      let sent = false;
      try {
        await sendCampusMail(email, event);
        sent = true;
      } catch { /* Failed delivery does not change the associated campus transaction. */ }
      await transact(db => recordCampusMail(db, event.id, sent));
      return sent;
    }));
    return NextResponse.json({ sent: results.filter(Boolean).length, failed: results.filter(value => !value).length });
  } catch {
    return NextResponse.json({ message: "Campus mail job is temporarily unavailable." }, { status: 503 });
  }
}
