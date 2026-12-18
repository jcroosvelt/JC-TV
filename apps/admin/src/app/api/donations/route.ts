import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

import { declareDonation, myDonations } from "@/lib/payments";

export const GET = handle(async (req) => NextResponse.json({ donations: await myDonations(requireSession((await session(req)).s)) }));
export const POST = handle(async (req) => {
  assertSameOrigin(req);
  return NextResponse.json(await declareDonation(requireSession((await session(req)).s), await req.json().catch(() => null)), { status: 201 });
});
