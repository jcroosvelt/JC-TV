import { NextResponse } from "next/server";
import { assertCronAuth, runJobs } from "@/lib/jobs";
import { handle, currentChurchId } from "@/lib/http";

const run = handle(async (req) => {
  assertCronAuth(req);
  return NextResponse.json(await runJobs(await currentChurchId()), { headers: { "cache-control": "no-store" } });
});
export const maxDuration = 60;
export const GET = run;    // Vercel Cron appelle en GET
export const POST = run;
