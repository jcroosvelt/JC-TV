import { describe, expect, it } from "vitest";
import config from "../next.config.mjs";

type Rule = { source: string; headers: { key: string; value: string }[] };

describe("en-têtes de sécurité", () => {
  it("toutes les routes (hors application web) reçoivent CSP fermée, HSTS, anti-cadre et anti-sniffing", async () => {
    const rules = (await (config as unknown as { headers: () => Promise<Rule[]> }).headers());
    const main = rules.find((r) => r.source === "/((?!app(?:/|$)|pwa(?:/|$)).*)")!;
    const h = Object.fromEntries(main.headers.map((x) => [x.key, x.value]));
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["X-Frame-Options"]).toBe("DENY");
    expect(h["Strict-Transport-Security"]).toMatch(/max-age=\d{7,}/);
    const csp = h["Content-Security-Policy"] as string;
    for (const d of ["default-src 'self'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"]) expect(csp).toContain(d);
    expect(csp).not.toMatch(/script-src[^;]*\*/);
    expect(csp).not.toContain("wasm-unsafe-eval");
  });
  it("l'application web (/app) a sa propre CSP : WebAssembly et YouTube autorisés, rien d'autre d'ouvert ; jamais deux CSP sur la même adresse", async () => {
    const rules = (await (config as unknown as { headers: () => Promise<Rule[]> }).headers());
    const app = rules.find((r) => r.source === "/app/:path*")!;
    const csp = app.headers.find((x) => x.key === "Content-Security-Policy")!.value;
    expect(csp).toContain("'wasm-unsafe-eval'"); expect(csp).toContain("frame-src https://www.youtube.com");
    for (const d of ["default-src 'self'", "frame-ancestors 'none'", "object-src 'none'", "connect-src 'self' data: blob:"]) expect(csp).toContain(d);
    expect(csp).not.toMatch(/script-src[^;]*(\*|https:)/);
    // les motifs de la règle stricte excluent /app et /pwa : une adresse ne reçoit qu'une seule CSP
    const strict = new RegExp("^" + rules.find((r) => r.source.startsWith("/(("))!.source.replace(/\(\.\*\)$/, ".*") + "$");
    for (const path of ["/app", "/app/main.dart.js", "/pwa/index", "/pwa/manifest"]) expect(strict.test(path)).toBe(false);
    for (const path of ["/dashboard", "/api/config", "/login", "/apple", "/api/pwa"]) expect(strict.test(path)).toBe(true);
  });
});
