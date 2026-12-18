import { NextResponse } from "next/server";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { requirePermission, requireSession } from "@/lib/auth";
import { createCampaign, listCampaigns } from "@/lib/notifications";

export const GET = handle(async (req) => NextResponse.json(await listCampaigns(requirePermission((await session(req)).s, "content.write"))));
export const POST = handle(async (req) => {
  assertSameOrigin(req);
  return NextResponse.json(await createCampaign(requirePermission((await session(req)).s, "content.write"), await req.json().catch(() => null)), { status: 201 });
});
