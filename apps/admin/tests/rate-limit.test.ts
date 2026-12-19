import { beforeEach, describe, expect, it } from "vitest";
import { rateLimit, resetRateLimits, WEBHOOK_MAX_PER_MINUTE } from "@/lib/rate-limit";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { POST as registerRoute } from "@/app/api/auth/register/route";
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

describe("limitation par adresse IP (connexion, inscription)", () => {
  const post = (path: string, ip: string) => new Request("http://x" + path, { method: "POST", headers: { host: "x", "content-type": "application/json", "x-forwarded-for": `${ip}, 10.0.0.1` }, body: "{}" });
  it("connexion : 30 tentatives par minute et par IP, puis 429 avec délai ; une autre IP n'est pas touchée", async () => {
    for (let i = 0; i < 30; i++) expect((await loginRoute(post("/api/auth/login", "203.0.113.7"))).status).toBe(400);
    const r = await loginRoute(post("/api/auth/login", "203.0.113.7"));
    expect(r.status).toBe(429); expect((await r.json()).error).toMatch(/Réessayez dans \d+ s/);
    expect((await loginRoute(post("/api/auth/login", "203.0.113.8"))).status).toBe(400);
  });
  it("inscription : 10 par 10 minutes et par IP", async () => {
    for (let i = 0; i < 10; i++) expect((await registerRoute(post("/api/auth/register", "198.51.100.1"))).status).toBe(400);
    expect((await registerRoute(post("/api/auth/register", "198.51.100.1"))).status).toBe(429);
  });
});
