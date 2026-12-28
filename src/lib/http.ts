import { NextRequest } from "next/server";
import { env } from "@/lib/env";

export function hasSameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  return origin === env.APP_ORIGIN;
}
