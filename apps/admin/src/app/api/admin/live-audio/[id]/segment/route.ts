import { NextResponse } from "next/server";
import { AuthError, requirePermission } from "@/lib/auth";
import { assertSameOriginBinary, handle, session } from "@/lib/http";
import { addSegment, MAX_SEGMENT_BYTES } from "@/lib/live-audio";
import { rateLimit } from "@/lib/rate-limit";

type Ctx = { params: Promise<{ id: string }> };
/** Un segment MP3 (≈ 6 s) envoyé par le navigateur : Direct : ?seq=N&ms=durée. File : ?track=uuid&i=rang&n=total&ms=durée (le serveur attribue les numéros). */
export async function POST(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    assertSameOriginBinary(r);
    const a = requirePermission((await session(r)).s, "media.write");
    if (!rateLimit(`live-audio-seg:${a.churchId}`, 400, 60_000).ok) throw new AuthError(429, "Trop de segments envoyés.");
    const q = new URL(r.url).searchParams;
    const len = Number(r.headers.get("content-length") ?? "0");
    if (len > MAX_SEGMENT_BYTES) throw new AuthError(400, "Segment trop gros.");
    const bytes = Buffer.from(await r.arrayBuffer());
    return NextResponse.json(await addSegment(a, id, Number(q.get("seq") ?? "0"), Number(q.get("ms")), bytes, q.get("disc") === "1", (q.get("title") ?? "").slice(0, 200),
      q.get("track") ? { id: q.get("track")!, index: Number(q.get("i")), count: Number(q.get("n")) } : undefined));
  })(req);
}
