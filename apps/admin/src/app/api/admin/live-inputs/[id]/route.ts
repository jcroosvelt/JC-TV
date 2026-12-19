import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { deleteLiveInputFor, getIngest } from "@/lib/live-inputs";

type Ctx = { params: Promise<{ id: string }> };
/** Adresse et clé d'émission (secret) : jamais de cache. */
export async function GET(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => NextResponse.json(await getIngest(requirePermission((await session(r)).s, "media.write"), id), { headers: { "cache-control": "no-store" } }))(req);
}
export async function DELETE(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    assertSameOrigin(r);
    await deleteLiveInputFor(requirePermission((await session(r)).s, "media.write"), id);
    return NextResponse.json({ ok: true });
  })(req);
}
