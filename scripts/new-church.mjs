#!/usr/bin/env node
// Prépare une NOUVELLE église d'un coup : dossier churches/<slug> (configuration, logo, icônes Android et web), fiche de mise en service,
// et, avec --build, l'APK. Ne touche à aucun compte externe : le projet Vercel et la base Neon sont créés ensuite (voir SETUP.md généré).
// Usage : node scripts/new-church.mjs --slug saint-pierre --name "Paroisse Saint-Pierre" --app-name "Saint Pierre TV" --logo ./logo.png
//           --api-url https://saint-pierre.vercel.app [--short "Saint-Pierre"] [--timezone America/Port-au-Prince] [--languages fr] [--build]
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

export const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fail = (m) => { console.error("Erreur : " + m); process.exit(2); };

export function validate(o, existing) {
  const e = [];
  if (!/^[a-z0-9-]{2,40}$/.test(o.slug ?? "")) e.push("--slug : 2 à 40 caractères, minuscules, chiffres et tirets");
  if (existing.some((c) => c.slug === o.slug)) e.push(`l'église « ${o.slug} » existe déjà`);
  if (!o.name || o.name.length > 120) e.push("--name requis (120 caractères au plus)");
  if (!o.appName || o.appName.length > 30) e.push("--app-name requis (30 caractères au plus, affiché sous l'icône)");
  if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/.test(o.apiUrl ?? "")) e.push("--api-url : adresse https sans chemin ni barre finale (ex. https://saint-pierre.vercel.app)");
  if (existing.some((c) => c.apiBaseUrl === o.apiUrl)) e.push("cette adresse est déjà celle d'une autre église : une instance par église");
  const id = o.applicationId;
  if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(id ?? "")) e.push("identifiant d'application invalide : " + id);
  if (existing.some((c) => c.applicationId === id)) e.push("identifiant d'application déjà pris : " + id);
  return e;
}
export const defaultApplicationId = (slug) => "online.jcmultimedia." + slug.replace(/-/g, "");

export function setupSheet(o) {
  return `# Mise en service — ${o.name}

Préparé par \`scripts/new-church.mjs\`. Cette fiche ne contient **aucun secret** : mots de passe et chaînes de connexion se saisissent directement dans Neon / Vercel.

## 1. Base de données (Neon)
1. Créer un projet Neon pour cette église (une base par église = isolation totale), base \`jctv\`.
2. Copier la chaîne de connexion « pooled » (ne jamais la mettre dans le dépôt ni dans un message).
3. Appliquer les migrations puis créer l'église :
\`\`\`bash
export DATABASE_URL='<chaîne Neon>'
pnpm --filter @jc-tv/database migrate
CHURCH_SLUG=${o.slug} CHURCH_NAME="${o.name}" CHURCH_SHORT_NAME="${o.short}" CHURCH_TIMEZONE=${o.timezone} CHURCH_LANGUAGES=${o.languages} \\
  pnpm --filter @jc-tv/database create-church
CHURCH_SLUG=${o.slug} ADMIN_EMAIL='<e-mail du 1er administrateur>' ADMIN_PASSWORD='<mot de passe, 8 caractères minimum>' \\
  pnpm --filter @jc-tv/admin create-admin
\`\`\`

## 2. Serveur (Vercel)
1. Nouveau projet depuis le dépôt \`jcroosvelt/jc-tv\`, **Root Directory : \`apps/admin\`**, laisser « Include source files outside of the Root Directory » activé.
2. Variables d'environnement : \`DATABASE_URL\` (chaîne Neon), \`CHURCH_SLUG=${o.slug}\`, \`CRON_SECRET\` (\`openssl rand -hex 32\`).
3. Adresse attendue : \`${o.apiUrl}\` (si Vercel en donne une autre, relancer \`new-church\` n'est pas nécessaire : modifier \`apiBaseUrl\` dans \`church.json\` puis refaire l'APK).
4. Règle de pare-feu Vercel : voir docs/DEPLOYMENT.md (« Protection contre les abus »).
5. Chaque déploiement copie automatiquement le logo et les icônes de \`churches/${o.slug}\` (étape \`church-assets\`).

## 3. Personnalisation (tableau de bord → Réglages)
Couleurs, langues, rubriques actives, contact. Rien à recompiler.

## 4. Applications
- **Application web (iPhone, Android)** : \`${o.apiUrl}/app\` — Safari → Partager → « Sur l'écran d'accueil ». Rien à fabriquer : le même programme sert toutes les églises (docs/PWA.md).
- **APK Android universel** : \`scripts/build-church-app.sh ${o.slug}\` → \`dist/${o.slug}/\`. Pour une version distribuable : \`scripts/new-church-keystore.sh ${o.slug}\` (clé **hors dépôt**, à sauvegarder) puis variables \`CHURCH_KEYSTORE_PATH\`… (churches/README.md).

## 5. Vérifications
\`curl ${o.apiUrl}/api/health\` ; ouvrir \`${o.apiUrl}/login\` ; installer l'app web ; vérifier le nom, le logo, les rubriques.
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values: v } = parseArgs({ options: { slug: { type: "string" }, name: { type: "string" }, "app-name": { type: "string" }, logo: { type: "string" }, "api-url": { type: "string" },
    short: { type: "string" }, timezone: { type: "string", default: "America/Port-au-Prince" }, languages: { type: "string", default: "fr" }, id: { type: "string" }, build: { type: "boolean", default: false } } });
  const existing = readdirSync(join(root, "churches"), { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(root, "churches", d.name, "church.json")))
    .map((d) => JSON.parse(readFileSync(join(root, "churches", d.name, "church.json"), "utf8")));
  const o = { slug: v.slug, name: v.name, appName: v["app-name"], apiUrl: v["api-url"], short: v.short ?? v["app-name"] ?? "", timezone: v.timezone, languages: v.languages,
    applicationId: v.id ?? (v.slug ? defaultApplicationId(v.slug) : undefined) };
  const errors = validate(o, existing);
  if (!v.logo || !existsSync(v.logo)) errors.push("--logo : fichier image introuvable (JPEG ou PNG, carré de préférence, 512 px ou plus)");
  if (errors.length) fail("\n - " + errors.join("\n - "));
  const dir = join(root, "churches", o.slug); mkdirSync(join(dir, "web"), { recursive: true });
  // Logo normalisé en JPEG 1024 px au plus (même format pour l'app et le serveur).
  execFileSync("python3", ["-I", "-c", "import sys\nfrom PIL import Image\nim=Image.open(sys.argv[1]).convert('RGB');im.thumbnail((1024,1024));im.save(sys.argv[2],'JPEG',quality=90)", resolve(v.logo), join(dir, "logo.jpg")]);
  execFileSync("python3", ["-I", join(root, "scripts/make-web-icons.py"), join(dir, "logo.jpg"), join(dir, "web")]);
  writeFileSync(join(dir, "church.json"), JSON.stringify({ slug: o.slug, appName: o.appName, applicationId: o.applicationId, apiBaseUrl: o.apiUrl }, null, 2) + "\n");
  writeFileSync(join(dir, "SETUP.md"), setupSheet(o));
  console.log(`Église « ${o.name} » préparée dans churches/${o.slug} (church.json, logo.jpg, icônes web, SETUP.md).`);
  if (v.build) { console.log("Fabrication de l'APK universel…"); execFileSync(join(root, "scripts/build-church-app.sh"), [o.slug], { stdio: "inherit", env: { ...process.env, ALLOW_HTTP: "" } }); }
  console.log(`Suite : suivre churches/${o.slug}/SETUP.md (Neon, Vercel) — puis committer et pousser le dossier churches/${o.slug}.`);
}
