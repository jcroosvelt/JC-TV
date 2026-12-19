// Construit bible/crampon-1923.json (73 livres) à partir de la transcription Wikisource de la Bible Crampon (édition Desclée 1923).
// Usage : node scripts/fetch-bible-crampon.mjs [--cache dossier]
//   Réseau requis : fr.wikisource.org uniquement. Un livre à la fois, avec une pause (politesse envers le serveur).
//   On ne garde que le texte des versets : ni notes, ni introductions, ni titres de sections.
//   Les pages brutes sont mises en cache (dossier ci-dessus) pour pouvoir reprendre sans tout retélécharger.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const UA = "JC-TV-bible-import/1.0";
const cacheDir = process.argv.includes("--cache") ? process.argv[process.argv.indexOf("--cache") + 1] : "/tmp/crampon-cache";
mkdirSync(cacheDir, { recursive: true });

// [identifiant USFM, nom affiché, titre de la page Wikisource sous « Bible Crampon 1923/ »]
export const BOOKS = [
  ["GEN", "Genèse", "Genèse"], ["EXO", "Exode", "Exode"], ["LEV", "Lévitique", "Lévitique"], ["NUM", "Nombres", "Nombres"], ["DEU", "Deutéronome", "Deutéronome"],
  ["JOS", "Josué", "Josué"], ["JDG", "Juges", "Juges"], ["RUT", "Ruth", "Ruth"], ["1SA", "1 Samuel", "1 Samuel"], ["2SA", "2 Samuel", "2 Samuel"],
  ["1KI", "1 Rois", "1 Rois"], ["2KI", "2 Rois", "2 Rois"], ["1CH", "1 Chroniques", "1 Chroniques"], ["2CH", "2 Chroniques", "2 Chroniques"],
  ["EZR", "Esdras", "Esdras"], ["NEH", "Néhémie", "Néhémie"], ["TOB", "Tobie", "Tobie"], ["JDT", "Judith", "Judith"], ["EST", "Esther", "Esther"],
  ["1MA", "1 Maccabées", "1 Machabées"], ["2MA", "2 Maccabées", "2 Machabées"], ["JOB", "Job", "Job"], ["PSA", "Psaumes", ["Psaumes 1", "Psaumes 2", "Psaumes 3", "Psaumes 4", "Psaumes 5"]], ["PRO", "Proverbes", "Proverbes"],
  ["ECC", "Ecclésiaste", "Ecclésiaste"], ["SNG", "Cantique des cantiques", "Cantique"], ["WIS", "Sagesse", "Sagesse"], ["SIR", "Ecclésiastique (Siracide)", "Ecclésiastique"],
  ["ISA", "Isaïe", "Isaïe"], ["JER", "Jérémie", "Jérémie"], ["LAM", "Lamentations", "Lamentations"], ["BAR", "Baruch", "Baruch"], ["EZK", "Ézéchiel", "Ézéchiel"],
  ["DAN", "Daniel", "Daniel"], ["HOS", "Osée", "Osée"], ["JOL", "Joël", "Joël"], ["AMO", "Amos", "Amos"], ["OBA", "Abdias", "Abdias"], ["JON", "Jonas", "Jonas"],
  ["MIC", "Michée", "Michée"], ["NAM", "Nahum", "Nahum"], ["HAB", "Habacuc", "Habacuc"], ["ZEP", "Sophonie", "Sophonie"], ["HAG", "Aggée", "Aggée"],
  ["ZEC", "Zacharie", "Zacharie"], ["MAL", "Malachie", "Malachie"],
  ["MAT", "Matthieu", "Matthieu"], ["MRK", "Marc", "Marc"], ["LUK", "Luc", "Luc"], ["JHN", "Jean", "Jean"], ["ACT", "Actes des Apôtres", "Actes"],
  ["ROM", "Romains", "Romains"], ["1CO", "1 Corinthiens", "1 Corinthiens"], ["2CO", "2 Corinthiens", "2 Corinthiens"], ["GAL", "Galates", "Galates"],
  ["EPH", "Éphésiens", "Éphésiens"], ["PHP", "Philippiens", "Philippiens"], ["COL", "Colossiens", "Colossiens"], ["1TH", "1 Thessaloniciens", "1 Thessaloniciens"],
  ["2TH", "2 Thessaloniciens", "2 Thessaloniciens"], ["1TI", "1 Timothée", "1 Timothée"], ["2TI", "2 Timothée", "2 Timothée"], ["TIT", "Tite", "Tite"],
  ["PHM", "Philémon", "Philémon"], ["HEB", "Hébreux", "Hébreux"], ["JAS", "Jacques", "Jacques"], ["1PE", "1 Pierre", "1 Pierre"], ["2PE", "2 Pierre", "2 Pierre"],
  ["1JN", "1 Jean", "1 Jean"], ["2JN", "2 Jean", "2 Jean"], ["3JN", "3 Jean", "3 Jean"], ["JUD", "Jude", "Jude"], ["REV", "Apocalypse", "Apocalypse"],
];

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === "#") { const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return String.fromCodePoint(n === 160 ? 32 : n); }
  return ENT[e.toLowerCase()] ?? m;
});

function fetchBook(title) {
  const f = join(cacheDir, title.replace(/\W+/g, "_") + ".json");
  if (existsSync(f)) return JSON.parse(readFileSync(f, "utf8"));
  const url = `https://fr.wikisource.org/w/api.php?action=parse&page=${encodeURIComponent("Bible Crampon 1923/" + title)}&prop=text&format=json&formatversion=2&disablelimitreport=1`;
  let out = "";
  for (let a = 0; a < 15 && !out; a++) {                                  // Wikimédia limite le débit : on respecte « Retry-After »
    const hf = join(cacheDir, ".h"), bf = join(cacheDir, ".b");
    let head = "";
    try {
      execFileSync("curl", ["-s", "-m", "180", "--compressed", "-A", UA, "-D", hf, "-o", bf, url]);
      head = readFileSync(hf, "utf8");
      const body = readFileSync(bf, "utf8");
      JSON.parse(body); out = body;
    } catch {
      const m = /retry-after:\s*(\d+)/i.exec(head);
      execFileSync("sleep", [String((m ? Number(m[1]) : 20) + 3)]);
    }
  }
  if (!out) throw new Error(`Téléchargement impossible : ${title}`);
  writeFileSync(f, out);
  execFileSync("sleep", ["6"]);                                        // pause entre deux livres
  return JSON.parse(out);
}

/** Extrait { chapitre → { verset → texte } } d'une page de livre rendue par Wikisource. */
export function parseBook(html) {
  const cut = html.search(/<div class="mw-references-wrap|<ol class="references"/);
  if (cut > 0) html = html.slice(0, cut);                                 // pas de notes de bas de page
  // Chapitre = dernière ancre <span id="CHnn"> rencontrée ; verset = numéro AFFICHÉ (les id de versets de Wikisource contiennent quelques coquilles, ex. « 1-36 » dans Exode 16).
  const marker = /<span id="CH(\d+)"><\/span>|<span id="(?:\d+-)?\d+[a-z]?">\s*<sup class="verset-num"[^>]*>\s*(\d+)[^<]*(?:<[^>]*>[^<]*<\/[^>]*>)*\s*<\/sup>\s*<\/span>\s*<\/span>/g;
  let curCh = 1;
  const marks = [];
  for (const m of html.matchAll(marker)) {
    if (m[1]) { curCh = Number(m[1]); continue; }
    marks.push({ index: m.index, 0: m[0], ch: curCh, v: Number(m[2]) });
  }
  const stop = /<span id="CH\d+"|<h[1-6][ >]|<div class="alinea|<hr|<div[^>]*><a href="#Sommaire"|<div class="mw-|<table|<ol class="references"/;
  const out = new Map();
  marks.forEach((m, i) => {
    const from = m.index + m[0].length;
    const next = i + 1 < marks.length ? html.indexOf('<span class="OptionText"', from) : -1;
    let to = next > 0 && next < (marks[i + 1]?.index ?? Infinity) ? next : marks[i + 1]?.index ?? html.length;
    const s = html.slice(from, to).search(stop);
    if (s >= 0) to = from + s;
    let t = html.slice(from, to)
      .replace(/<sup[^>]*class="reference"[\s\S]*?<\/sup>/g, "")
      .replace(/<span[^>]*display:\s*none[^>]*>[\s\S]*?<\/span>/g, "")
      .replace(/<br\s*\/?>/g, " ")
      .replace(/<[^>]+>/g, "");
    t = decode(t).replace(/\s+/g, " ").trim();
    t = t.replace(/\s(?:\d+|[A-Z])\.\s+Chap\..*$/s, "").trim();          // résumé de section collé en fin de verset
    for (let k = 0; k < 3; k++) t = t.replace(/(?<=[.!?»”;:,])\s+[^.!?»”]{2,90}\([ivxlc]+, [\d, \-ab]+\)\.?\s*$/i, "").trim();   // intertitre de section collé en fin de verset
    if (!t) return;
    const c = m.ch, v = m.v;
    const ch = out.get(c) ?? out.set(c, new Map()).get(c);
    ch.set(v, ch.has(v) ? `${ch.get(v)} ${t}` : t);                       // versets en plusieurs morceaux (a, b, c)
  });
  return out;
}

const books = [], report = [];
for (const [id, name, title] of BOOKS) {
  const parsed = new Map();
  for (const t of [].concat(title)) for (const [c, vs] of parseBook(fetchBook(t).parse.text)) parsed.set(c, vs);
  const nch = Math.max(0, ...parsed.keys());
  const chapters = [], gaps = [];
  for (let c = 1; c <= nch; c++) {
    const ch = parsed.get(c);
    if (!ch) { gaps.push(`ch.${c} absent`); chapters.push([""]); continue; }
    const nv = Math.max(...ch.keys());
    const arr = [];
    for (let v = 1; v <= nv; v++) { const t = ch.get(v); if (t === undefined) gaps.push(`${c}:${v}`); arr.push(t ?? ""); }
    chapters.push(arr);
  }
  // Réparation : dans quelques versets la source garde les numéros suivants dans le texte (« … 10Réduis-les … »).
  // On ne coupe que si le numéro attendu est exactement un trou, collé à une majuscule, dans le verset précédent.
  const repaired = [];
  chapters.forEach((arr, ci) => {
    for (let v = 1; v < arr.length; v++) {
      if (arr[v]) continue;
      let p = v - 1; while (p >= 0 && !arr[p]) p--;
      if (p < 0) continue;
      const hit = new RegExp(`(?<=[^\\d]|^)${v + 1}(?=[\\p{L}«“"(])`, "u").exec(arr[p]);
      if (!hit) continue;
      const rest = arr[p].slice(hit.index + String(v + 1).length).trim();
      arr[p] = arr[p].slice(0, hit.index).trim(); arr[v] = rest;
      repaired.push(`${ci + 1}:${v + 1}`);
    }
  });
  gaps.length = 0;
  chapters.forEach((arr, ci) => arr.forEach((t, vi) => { if (!t) gaps.push(`${ci + 1}:${vi + 1}`); }));
  if (repaired.length) console.error(`   ↳ ${id} : ${repaired.length} verset(s) séparé(s) automatiquement (${repaired.slice(0, 6).join(", ")}${repaired.length > 6 ? "…" : ""})`);
  const verses = chapters.reduce((a, ch) => a + ch.filter(Boolean).length, 0);
  report.push({ id, chapters: nch, verses, gaps });
  console.error(`${id.padEnd(4)} ${name.padEnd(28)} ${String(nch).padStart(3)} ch. ${String(verses).padStart(5)} v.${gaps.length ? `  ⚠ trous : ${gaps.slice(0, 8).join(", ")}${gaps.length > 8 ? "…" : ""}` : ""}`);
  books.push({ id, name, chapters });
}
const bible = {
  id: "crampon-1923",
  name: "La Sainte Bible — traduction Crampon (édition révisée de 1923)",
  language: "fr",
  canon: "catholic",
  license: "Domaine public (traduction d'Augustin Crampon, † 1894 ; édition Desclée 1923 transcrite par Wikisource, texte sous licence CC BY-SA 4.0 — à citer)",
  source: "Wikisource, « Bible Crampon 1923 » (fr.wikisource.org), d'après l'édition Desclée, Paris, 1923 (numérisation BnF Gallica, ark:/12148/bpt6k318720w). Seuls les versets sont repris : ni notes ni introductions.",
  books,
};
writeFileSync(process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : "bible/crampon-1923.json", JSON.stringify(bible));
console.error(`\nTotal : ${report.reduce((a, r) => a + r.verses, 0)} versets, ${books.length} livres.`);
