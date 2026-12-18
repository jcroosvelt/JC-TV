import { NextResponse } from "next/server";
import { healthReport } from "@/lib/health";
import { rateLimit } from "@/lib/rate-limit";

/** Diagnostic de déploiement : booléens et codes d'erreur seulement, aucun secret, aucune donnée de l'église. */
export async function GET() {
  const lim = rateLimit("health", 30, 60_000);
  if (!lim.ok) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "retry-after": String(lim.retryAfterSec) } });
  const report = await healthReport();
  const ok = report.db.connect === "ok" && report.db.role_app_user === "ok" && report.db.church === "ok";
  return NextResponse.json({ ok, ...report }, { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } });
}
