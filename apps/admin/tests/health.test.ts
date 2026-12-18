import { describe, expect, it } from "vitest";
import { healthReport } from "@/lib/health";

describe("diagnostic de déploiement", () => {
  it("sans DATABASE_URL : indique l'absence, sans rien divulguer ni échouer", async () => {
    const saved = { ...process.env };
    delete process.env.DATABASE_URL; process.env.CHURCH_SLUG = "x";
    const r = await healthReport();
    expect(r.env.DATABASE_URL).toBe(false);
    expect(r.db.connect).toBe("non testé");
    process.env = saved;
  });
  it("adresse sans mot de passe détectée ; le rapport ne contient jamais l'adresse ni le mot de passe", async () => {
    const saved = { ...process.env };
    process.env.DATABASE_URL = "postgresql://jctv_owner@127.0.0.1:1/jctv"; process.env.CHURCH_SLUG = "x";
    const r = await healthReport();
    expect(r.env.DATABASE_URL_has_password).toBe(false);
    expect(r.db.connect).toMatch(/^échec /);
    expect(JSON.stringify(r)).not.toMatch(/jctv_owner|127\.0\.0\.1/);
    process.env = saved;
  });
});
