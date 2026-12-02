// Petit client Pipedream Connect : comptes + proxy vers les API des outils connectés
import { existsSync, readFileSync } from "node:fs";
// En local : .env.local. Sur GitHub Actions : les « Secrets » arrivent en variables d'environnement.
const file = new URL("../.env.local", import.meta.url);
export const env = existsSync(file) ? Object.fromEntries(readFileSync(file, "utf8")
  .split(/\r?\n/).filter(l => /^[A-Z_]+=/.test(l)).map(l => [l.split("=")[0], l.slice(l.indexOf("=") + 1).trim()])) : process.env;
const API = "https://api.pipedream.com/v1";
let token;
async function auth() {
  if (token) return token;
  const r = await fetch(`${API}/oauth/token`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ grant_type: "client_credentials", client_id: env.PIPEDREAM_CLIENT_ID, client_secret: env.PIPEDREAM_CLIENT_SECRET }) }).then(r => r.json());
  if (!r.access_token) throw new Error("Auth Pipedream échouée: " + JSON.stringify(r));
  return (token = r.access_token);
}
const headers = async () => ({ Authorization: `Bearer ${await auth()}`, "x-pd-environment": env.PIPEDREAM_PROJECT_ENVIRONMENT });
export async function accounts() {
  const r = await fetch(`${API}/connect/${env.PIPEDREAM_PROJECT_ID}/accounts?external_user_id=${env.PIPEDREAM_EXTERNAL_USER_ID}`, { headers: await headers() }).then(r => r.json());
  return r.data ?? r;
}
export async function proxy(accountId, url, { method = "GET", body } = {}) {
  const b64 = Buffer.from(url).toString("base64url");
  const r = await fetch(`${API}/connect/${env.PIPEDREAM_PROJECT_ID}/proxy/${b64}?external_user_id=${env.PIPEDREAM_EXTERNAL_USER_ID}&account_id=${accountId}`,
    { method, headers: { ...(await headers()), "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  try { return JSON.parse(text); } catch { return { status: r.status, text }; }
}
