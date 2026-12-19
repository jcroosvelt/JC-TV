import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { issueResetLink } from "@/lib/password-reset";

type Ctx = { params: Promise<{ id: string }> };
export async function POST(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    assertSameOrigin(r);
    const out = await issueResetLink(requirePermission((await session(r)).s, "members.manage"), { userId: id });
    return NextResponse.json({ link: `${new URL(r.url).origin}/reinitialiser#token=${out.token}`, expiresAt: out.expiresAt }, { headers: { "cache-control": "no-store" } });
  })(req);
}
