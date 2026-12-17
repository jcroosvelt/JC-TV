// Vérifie la structure attendue et l'absence de secrets évidents.
import { existsSync, readFileSync } from "node:fs";
import { execSync } from "node:child_process";

const required = [
  "MASTER_PROMPT.md", "PROJECT_STATUS.md", "CHANGELOG.md", "README.md", ".env.example",
  "docs/ARCHITECTURE.md", "docs/SECURITY.md", "docs/DEPLOYMENT.md", "docs/DECISIONS.md",
  "apps/mobile/README.md", "churches/README.md", "scripts/build-church-app.sh", "database/migrations/0001_base.sql", "apps/admin/README.md", "database/README.md",
];
const missing = required.filter((f) => !existsSync(f));
if (missing.length) { console.error("Fichiers manquants :", missing.join(", ")); process.exit(1); }

const patterns = [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, /postgres(ql)?:\/\/[^\s:]+:[^\s@]+@/, /sk_live_[A-Za-z0-9]+/, /AKIA[0-9A-Z]{16}/];
const files = execSync("git ls-files", { encoding: "utf8" }).split("\n").filter((f) => f && !/\.(png|pdf)$/.test(f));
const leaks = files.filter((f) => f !== "scripts/check-repo.mjs" && patterns.some((p) => p.test(readFileSync(f, "utf8"))));
if (leaks.length) { console.error("Secrets potentiels dans :", leaks.join(", ")); process.exit(1); }
console.log("OK : structure complète, aucun secret détecté.");
