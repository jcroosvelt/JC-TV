// Valide un fichier Bible au format JC-TV avant de l'embarquer dans l'application.
// Usage : node scripts/validate-bible.mjs bible/bible.json [--partial]
//   --partial : accepte un sous-ensemble de livres (essais uniquement ; interdit pour une version distribuée)
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Canon catholique (73 livres), identifiants USFM, dans l'ordre.
export const CATHOLIC = ("GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH TOB JDT EST 1MA 2MA JOB PSA PRO ECC SNG WIS SIR ISA JER LAM BAR EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL " +
  "MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV").split(" ");

// Canon protestant (66 livres) : le canon catholique sans les 7 livres deutérocanoniques, même ordre.
const DEUTERO = ["TOB", "JDT", "1MA", "2MA", "WIS", "SIR", "BAR"];
export const PROTESTANT = CATHOLIC.filter((id) => !DEUTERO.includes(id));
export const CANON = CATHOLIC;                 // alias conservé pour compatibilité
export const CANONS = { catholic: CATHOLIC, protestant: PROTESTANT };
export const OT_COUNT = 46;                    // Ancien Testament catholique (protestant : 39)

/** Renvoie { errors, warnings, stats }. Aucune exception : le contrôle est lisible par l'appelant. */
export function validateBible(data, { partial = false } = {}) {
  const errors = [], warnings = [];
  const str = (v, min = 1) => typeof v === "string" && v.trim().length >= min;
  if (typeof data !== "object" || data === null || Array.isArray(data)) return { errors: ["Racine : objet attendu"], warnings, stats: {} };

  if (!(typeof data.id === "string" && /^[a-z0-9-]{2,40}$/.test(data.id))) errors.push("id : minuscules, chiffres, tirets (2-40)");
  if (!str(data.name)) errors.push("name obligatoire");
  if (!(data.canon in CANONS)) errors.push("canon obligatoire : « catholic » (73 livres) ou « protestant » (66 livres)");
  if (!(typeof data.language === "string" && /^[a-z]{2,3}$/.test(data.language))) errors.push("language : code à 2-3 lettres (ex. fr)");
  if (!str(data.license, 3)) errors.push("license obligatoire : indiquez la licence ou le statut (ex. « Domaine public »)");
  if (!str(data.source, 3)) errors.push("source obligatoire : d'où vient le texte (édition, année, éditeur ou URL)");
  if (/^(inconnu|unknown|n\/a|\?|tbd|à définir)$/i.test(String(data.license ?? "").trim())) errors.push("license : « inconnue » n'est pas acceptée");

  if (!Array.isArray(data.books) || data.books.length === 0) { errors.push("books : liste non vide obligatoire"); return { errors, warnings, stats: {} }; }
  const ids = data.books.map((b) => b?.id);
  const canon = CANONS[data.canon] ?? CATHOLIC;
  if (!partial && data.canon in CANONS) {
    const missing = canon.filter((c) => !ids.includes(c));
    if (missing.length) errors.push(`livres manquants (${missing.length}) : ${missing.slice(0, 8).join(", ")}${missing.length > 8 ? "…" : ""}`);
    if (!missing.length && ids.join() !== canon.join()) errors.push("livres dans le désordre : suivre l'ordre canonique");
  }
  const extra = ids.filter((i) => !canon.includes(i)); if (extra.length) errors.push(`livres hors du canon ${data.canon ?? ""} : ${extra.join(", ")}`);
  if (new Set(ids).size !== ids.length) errors.push("livres en double");

  let verses = 0, absent = 0, chapters = 0;
  for (const b of data.books) {
    const at = `livre ${b?.id ?? "?"}`;
    if (!str(b?.name)) errors.push(`${at} : name manquant`);
    if (!Array.isArray(b?.chapters) || b.chapters.length === 0) { errors.push(`${at} : chapters manquants`); continue; }
    b.chapters.forEach((ch, ci) => {
      chapters++;
      if (!Array.isArray(ch) || ch.length === 0) { errors.push(`${at} ch.${ci + 1} : chapitre vide`); return; }
      let any = false;
      ch.forEach((v, vi) => {
        if (typeof v !== "string") { errors.push(`${at} ${ci + 1}:${vi + 1} : texte attendu`); return; }
        if (v === "") { absent++; return; }            // verset absent de cette édition
        any = true; verses++;
        if (v !== v.trim()) warnings.push(`${at} ${ci + 1}:${vi + 1} : espaces en bord de texte`);
        if (v.length > 5000) warnings.push(`${at} ${ci + 1}:${vi + 1} : verset très long (${v.length})`);
      });
      if (!any) errors.push(`${at} ch.${ci + 1} : aucun verset`);
    });
  }
  return { errors, warnings: warnings.slice(0, 20), stats: { books: data.books.length, chapters, verses, absentVerses: absent } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2], partial = process.argv.includes("--partial");
  if (!file) { console.error("Usage : node scripts/validate-bible.mjs <fichier.json> [--partial]"); process.exit(2); }
  let data; try { data = JSON.parse(readFileSync(file, "utf8")); } catch (e) { console.error("JSON illisible :", e.message); process.exit(1); }
  const r = validateBible(data, { partial });
  console.log("Statistiques :", JSON.stringify(r.stats));
  r.warnings.forEach((w) => console.warn("avertissement :", w));
  if (r.errors.length) { r.errors.forEach((e) => console.error("ERREUR :", e)); process.exit(1); }
  console.log(`OK : « ${data.name} » (${data.language}, canon ${data.canon}) — licence : ${data.license}${partial ? " [PARTIEL : ne pas distribuer]" : ""}`);
}
