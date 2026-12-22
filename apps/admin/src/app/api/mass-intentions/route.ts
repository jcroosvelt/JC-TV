import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { createMassIntention, myMassIntentions } from "@/lib/mass-intentions";

export const GET = handle(async (req) => NextResponse.json(await myMassIntentions(requireSession((await session(req)).s)), { headers: { "cache-control": "no-store" } }));
export const POST = handle(async (req) => {
  assertSameOrigin(req);
  return NextResponse.json(await createMassIntention(requireSession((await session(req)).s), await req.json().catch(() => null)), { status: 201 });
});
