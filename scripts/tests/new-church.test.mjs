import test from "node:test";
import assert from "node:assert/strict";
import { validate, defaultApplicationId, setupSheet } from "../new-church.mjs";

const ok = { slug: "saint-pierre", name: "Paroisse Saint-Pierre", appName: "Saint Pierre TV", apiUrl: "https://saint-pierre.vercel.app", applicationId: defaultApplicationId("saint-pierre"), short: "Saint-Pierre", timezone: "America/Port-au-Prince", languages: "fr" };
const existing = [{ slug: "saint-jude-meyotte", applicationId: "online.jcmultimedia.saintjude", apiBaseUrl: "https://jc-tv.vercel.app" }];

test("une église valide ne produit aucune erreur ; l'identifiant d'application est dérivé du slug", () => {
  assert.deepEqual(validate(ok, existing), []);
  assert.equal(ok.applicationId, "online.jcmultimedia.saintpierre");
});
test("refuse un slug invalide, une adresse non https, un doublon de slug, d'adresse ou d'identifiant", () => {
  assert.ok(validate({ ...ok, slug: "Saint Pierre" }, existing).some((e) => /--slug/.test(e)));
  assert.ok(validate({ ...ok, apiUrl: "http://x.test" }, existing).some((e) => /https/.test(e)));
  assert.ok(validate({ ...ok, apiUrl: "https://x.test/chemin" }, existing).some((e) => /https/.test(e)));
  assert.ok(validate({ ...ok, slug: "saint-jude-meyotte" }, existing).some((e) => /existe déjà/.test(e)));
  assert.ok(validate({ ...ok, apiUrl: "https://jc-tv.vercel.app" }, existing).some((e) => /une instance par église/.test(e)));
  assert.ok(validate({ ...ok, applicationId: "online.jcmultimedia.saintjude" }, existing).some((e) => /déjà pris/.test(e)));
  assert.ok(validate({ ...ok, appName: "" }, existing).some((e) => /--app-name/.test(e)));
});
test("la fiche de mise en service ne contient aucun secret et nomme les bonnes valeurs", () => {
  const s = setupSheet(ok);
  assert.match(s, /CHURCH_SLUG=saint-pierre/); assert.match(s, /Root Directory : `apps\/admin`/); assert.match(s, /https:\/\/saint-pierre\.vercel\.app\/app/);
  assert.doesNotMatch(s, /postgres:\/\/[^<\s]/);
});
