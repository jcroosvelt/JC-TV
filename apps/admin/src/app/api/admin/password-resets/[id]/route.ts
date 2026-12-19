import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { assertSameOrigin, handle, session } from "@/lib/http";
import { dismissResetRequest, issueResetLink } from "@/lib/password-reset";

type Ctx = { params: Promise<{ id: string }> };
/** POST : génère le lien (affiché une seule fois). DELETE : classe la demande sans suite. */
export async function POST(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    assertSameOrigin(r);
    const out = await issueResetLink(requirePermission((await session(r)).s, "members.manage"), { requestId: id });
    return NextResponse.json({ link: `${new URL(r.url).origin}/reinitialiser#token=${out.token}`, expiresAt: out.expiresAt }, { headers: { "cache-control": "no-store" } });
  })(req);
}
export async function DELETE(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(async (r) => {
    assertSameOrigin(r);
    await dismissResetRequest(requirePermission((await session(r)).s, "members.manage"), id);
    return NextResponse.json({ ok: true });
  })(req);
}
