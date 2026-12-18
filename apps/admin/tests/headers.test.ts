import { describe, expect, it } from "vitest";
import config from "../next.config.mjs";

type Rule = { source: string; headers: { key: string; value: string }[] };

describe("en-têtes de sécurité", () => {
  it("toutes les routes reçoivent CSP fermée, HSTS, anti-cadre et anti-sniffing", async () => {
    const rules = (await (config as unknown as { headers: () => Promise<Rule[]> }).headers());
    expect(rules).toHaveLength(1);
    expect(rules[0]!.source).toBe("/(.*)");
    const h = Object.fromEntries(rules[0]!.headers.map((x) => [x.key, x.value]));
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["X-Frame-Options"]).toBe("DENY");
    expect(h["Strict-Transport-Security"]).toMatch(/max-age=\d{7,}/);
    const csp = h["Content-Security-Policy"] as string;
    for (const d of ["default-src 'self'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"]) expect(csp).toContain(d);
    expect(csp).not.toMatch(/script-src[^;]*\*/);
  });
});
