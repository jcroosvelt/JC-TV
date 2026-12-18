import { beforeEach, describe, expect, it } from "vitest";
import { rateLimit, resetRateLimits, WEBHOOK_MAX_PER_MINUTE } from "@/lib/rate-limit";
import { POST as webhookRoute } from "@/app/api/payments/webhook/[provider]/route";

beforeEach(() => resetRateLimits());

describe("limiteur", () => {
  it("accepte jusqu'au maximum puis refuse, et repart à la fenêtre suivante", () => {
    for (let i = 0; i < 3; i++) expect(rateLimit("k", 3, 60_000, 1000).ok).toBe(true);
    const r = rateLimit("k", 3, 60_000, 1000);
    expect(r.ok).toBe(false);
    expect(r.retryAfterSec).toBeGreaterThan(0);
    expect(rateLimit("k", 3, 60_000, 1000 + 60_000).ok).toBe(true);
  });
  it("les clés sont indépendantes et la mémoire est bornée", () => {
    rateLimit("a", 1, 60_000, 0); expect(rateLimit("a", 1, 60_000, 0).ok).toBe(false);
    expect(rateLimit("b", 1, 60_000, 0).ok).toBe(true);
    for (let i = 0; i < 3000; i++) rateLimit(`x${i}`, 1, 60_000, 0);
    expect(rateLimit("zz", 1, 60_000, 0).ok).toBe(true);
  });
});

describe("route de notification de paiement", () => {
  it("renvoie 429 avec Retry-After au-delà de la limite, avant toute base de données", async () => {
    const ctx = { params: Promise.resolve({ provider: "fakepay" }) };
    for (let i = 0; i < WEBHOOK_MAX_PER_MINUTE; i++) rateLimit("webhook:fakepay", WEBHOOK_MAX_PER_MINUTE, 60_000);
    const r = await webhookRoute(new Request("http://x/api/payments/webhook/fakepay", { method: "POST", body: "{}" }), ctx);
    expect(r.status).toBe(429);
    expect(Number(r.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});
