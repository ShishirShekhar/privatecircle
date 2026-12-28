import { NextRequest, NextResponse } from "next/server";
import { destroySession } from "@/lib/session";
import { hasSameOrigin } from "@/lib/http";

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Request origin was not accepted." }, { status: 403 });
  await destroySession();
  return NextResponse.json({ ok: true });
}
