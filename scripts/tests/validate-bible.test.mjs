import test from "node:test";
import assert from "node:assert/strict";
import { CANON, OT_COUNT, validateBible } from "../validate-bible.mjs";

// Données FICTIVES : aucun texte biblique réel dans les tests.
const full = () => ({
  id: "test-fictif", name: "Texte de test", language: "fr", license: "Fictif (tests)", source: "généré par les tests",
  books: CANON.map((id) => ({ id, name: id, chapters: [["Verset fictif 1", "Verset fictif 2"]] })),
});

test("le canon compte 73 livres (46 AT + 27 NT)", () => {
  assert.equal(CANON.length, 73); assert.equal(OT_COUNT, 46);
  assert.equal(new Set(CANON).size, 73);
});
test("un fichier complet et documenté est valide", () => {
  const r = validateBible(full());
  assert.deepEqual(r.errors, []); assert.equal(r.stats.books, 73); assert.equal(r.stats.verses, 146);
});
test("refuse une Bible sans licence ou sans source", () => {
  for (const k of ["license", "source"]) { const b = full(); b[k] = "  "; assert.ok(validateBible(b).errors.some((e) => e.startsWith(k))); }
  const b = full(); b.license = "inconnu"; assert.ok(validateBible(b).errors.some((e) => /inconnue/.test(e)));
});
test("refuse un canon incomplet, sauf en mode partiel", () => {
  const b = full(); b.books = b.books.slice(0, 10);
  assert.ok(validateBible(b).errors.some((e) => /manquants \(63\)/.test(e)));
  assert.deepEqual(validateBible(b, { partial: true }).errors, []);
});
test("refuse livres en double, inconnus ou dans le désordre", () => {
  let b = full(); b.books.push({ ...b.books[0] }); assert.ok(validateBible(b).errors.some((e) => /double/.test(e)));
  b = full(); b.books[0].id = "XXX"; assert.ok(validateBible(b).errors.some((e) => /inconnus/.test(e)));
  b = full(); [b.books[0], b.books[1]] = [b.books[1], b.books[0]]; assert.ok(validateBible(b).errors.some((e) => /désordre/.test(e)));
});
test("refuse chapitre vide ou sans aucun verset ; accepte un verset absent", () => {
  let b = full(); b.books[0].chapters = [[]]; assert.ok(validateBible(b).errors.some((e) => /vide/.test(e)));
  b = full(); b.books[0].chapters = [["", ""]]; assert.ok(validateBible(b).errors.some((e) => /aucun verset/.test(e)));
  b = full(); b.books[0].chapters = [["a", "", "c"]]; const r = validateBible(b); assert.deepEqual(r.errors, []); assert.equal(r.stats.absentVerses, 1);
});
test("refuse un texte non-chaîne et une racine invalide", () => {
  const b = full(); b.books[0].chapters = [[12]]; assert.ok(validateBible(b).errors.some((e) => /texte attendu/.test(e)));
  assert.ok(validateBible(null).errors.length); assert.ok(validateBible([]).errors.length);
});
