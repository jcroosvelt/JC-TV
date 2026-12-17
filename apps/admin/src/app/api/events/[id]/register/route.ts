import { NextResponse } from "next/server";
import { register, unregister } from "@/lib/events";
import { requireSession } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };
export async function POST(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    assertSameOrigin(r);
    const { s } = await session(r);
    return NextResponse.json(await register(requireSession(s), id));
  })(req);
}
export async function DELETE(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    if (!r.headers.get("authorization")) {                       // cookie web : même contrôle d'origine
      const origin = r.headers.get("origin");
      if (origin && new URL(origin).host !== r.headers.get("host")) return NextResponse.json({ error: "Origine refusée." }, { status: 403 });
    }
    const { s } = await session(r);
    return NextResponse.json(await unregister(requireSession(s), id));
  })(req);
}
