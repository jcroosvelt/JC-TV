import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { createLiveInputFor, listLiveInputs, videoStatus } from "@/lib/live-inputs";

const NO_STORE = { "cache-control": "no-store" };
export const GET = handle(async (req) => {
  const a = requirePermission((await session(req)).s, "media.write");
  return NextResponse.json({ ...videoStatus(a), inputs: await listLiveInputs(a) }, { headers: NO_STORE });
});
/** La réponse contient la clé d'émission (secret) : jamais de cache, jamais journalisée. */
export const POST = handle(async (req) => {
  assertSameOrigin(req);
  const a = requirePermission((await session(req)).s, "media.write");
  return NextResponse.json(await createLiveInputFor(a, await req.json().catch(() => null)), { status: 201, headers: NO_STORE });
});
