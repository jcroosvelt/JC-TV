import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { handle, session } from "@/lib/http";
import { listMassOptions } from "@/lib/mass-intentions";

export const GET = handle(async (req) => NextResponse.json(await listMassOptions(requireSession((await session(req)).s)), { headers: { "cache-control": "no-store" } }));
