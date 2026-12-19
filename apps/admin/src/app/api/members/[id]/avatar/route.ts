import { requireSession } from "@/lib/auth";
import { handle, session } from "@/lib/http";
import { memberAvatar } from "@/lib/requests";

type Ctx = { params: Promise<{ id: string }> };
/** Photo d'un membre (affichée sur le mur de prière). Session obligatoire ; mise en cache privée courte. */
export async function GET(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    const img = await memberAvatar(requireSession((await session(r)).s), id);
    if (!img) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(img.bytes), { headers: { "content-type": img.type, "cache-control": "private, max-age=300", "x-content-type-options": "nosniff" } });
  })(req);
}
