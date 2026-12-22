#!/usr/bin/env node
// Génère une paire de clés VAPID (notifications de l'application web). À lancer UNE fois par église ; la clé PRIVÉE ne va que dans Vercel
// (Settings → Environment Variables : VAPID_PRIVATE_KEY), jamais dans le dépôt ni dans un message. Changer de clés désabonne tous les appareils.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const require = createRequire(join(dirname(fileURLToPath(import.meta.url)), "../apps/admin/package.json"));
const webpush = require("web-push");
const k = webpush.generateVAPIDKeys();
console.log(`VAPID_PUBLIC_KEY=${k.publicKey}\nVAPID_PRIVATE_KEY=${k.privateKey}\n# facultatif : VAPID_SUBJECT=mailto:contact@votre-eglise.example`);
