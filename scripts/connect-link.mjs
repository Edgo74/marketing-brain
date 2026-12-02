// Génère un lien Pipedream Connect pour brancher un compte (ex: google_analytics)
import { readFileSync } from "node:fs";
const env = Object.fromEntries(readFileSync(new URL("../.env.local", import.meta.url), "utf8")
  .split(/\r?\n/).filter(l => /^[A-Z_]+=/.test(l)).map(l => [l.split("=")[0], l.slice(l.indexOf("=") + 1).trim()]));
const app = process.argv[2];
const tok = await fetch("https://api.pipedream.com/v1/oauth/token", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ grant_type: "client_credentials", client_id: env.PIPEDREAM_CLIENT_ID, client_secret: env.PIPEDREAM_CLIENT_SECRET }),
}).then(r => r.json());
if (!tok.access_token) { console.error("Auth échouée:", tok); process.exit(1); }
const res = await fetch(`https://api.pipedream.com/v1/connect/${env.PIPEDREAM_PROJECT_ID}/tokens`, {
  method: "POST",
  headers: { Authorization: `Bearer ${tok.access_token}`, "Content-Type": "application/json", "x-pd-environment": env.PIPEDREAM_PROJECT_ENVIRONMENT },
  body: JSON.stringify({ external_user_id: env.PIPEDREAM_EXTERNAL_USER_ID }),
}).then(r => r.json());
if (!res.connect_link_url) { console.error("Création du lien échouée:", res); process.exit(1); }
console.log(app ? `${res.connect_link_url}&app=${app}` : res.connect_link_url);
