// Avant la compilation du serveur : copie le logo et les icônes de l'église (churches/<CHURCH_SLUG>/) dans apps/admin/public,
// pour que chaque serveur d'église affiche SON logo (/logo.jpg), son icône d'écran d'accueil et son favicon.
// Sans CHURCH_SLUG ou sans fichiers (développement, démo) : ne fait rien et garde les fichiers du dépôt.
import { copyFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const slug = process.env.CHURCH_SLUG;
if (!slug || !/^[a-z0-9-]{2,40}$/.test(slug)) { console.log("church-assets : CHURCH_SLUG absent, fichiers par défaut conservés."); process.exit(0); }
const dir = join(root, "churches", slug, "web");
let n = 0;
for (const f of ["icon-192.png", "icon-512.png", "favicon.png"]) if (existsSync(join(dir, f))) { copyFileSync(join(dir, f), join(root, "apps/admin/public", f)); n++; }
if (existsSync(join(root, "churches", slug, "logo.jpg"))) { copyFileSync(join(root, "churches", slug, "logo.jpg"), join(root, "apps/admin/public/logo.jpg")); n++; }
console.log(`church-assets : ${n} fichier(s) de « ${slug} » copiés dans apps/admin/public.`);
