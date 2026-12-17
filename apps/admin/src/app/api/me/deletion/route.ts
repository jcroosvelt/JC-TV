import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

import { myDeletionRequest, requestDeletion } from "@/lib/profile";

export const GET = handle(async (req) => NextResponse.json(await myDeletionRequest(requireSession((await session(req)).s))));
export const POST = handle(async (req) => {
  assertSameOrigin(req);
  return NextResponse.json(await requestDeletion(requireSession((await session(req)).s), await req.json().catch(() => ({}))), { status: 201 });
});
