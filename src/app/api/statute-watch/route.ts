import { NextResponse } from "next/server";
import { checkStatutes, storeStatuteWatch } from "@/lib/statuteWatch";

export const maxDuration = 120;

function allowed(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  return request.headers.get("authorization") === `Bearer ${secret}`;
}

export async function GET(request: Request) {
  if (!allowed(request)) {
    return NextResponse.json({ error: "Tjekket kræver CRON_SECRET." }, { status: 401 });
  }
  const report = await checkStatutes();
  const stored = await storeStatuteWatch(report);
  return NextResponse.json({ ...report, gemt: stored });
}
