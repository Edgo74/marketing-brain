// Collecte LinkedIn (API Member Data Portability, DMA). On ne garde que des compteurs, jamais de contenu ni de noms.
// - Journal d'activité (28 derniers jours) : posts publiés, commentaires, réactions, par jour.
// - Archive du profil : nombre de connexions et de posts (photo du jour).
import { env } from "./pd.mjs";
import { insert } from "./supa.mjs";

const T = env.LINKEDIN_DMA_TOKEN;
if (!T) { console.log("LinkedIn : pas de jeton (LINKEDIN_DMA_TOKEN), on passe."); process.exit(0); }
const H = { Authorization: `Bearer ${T}`, "LinkedIn-Version": "202312", "X-Restli-Protocol-Version": "2.0.0" };
const iso = d => new Date(d).toISOString().slice(0, 10);
const today = iso(Date.now());

async function get(url) {
  const r = await fetch(url, { headers: H });
  if (r.status === 401) throw new Error("LinkedIn : jeton expiré ou révoqué — régénère-le (OAuth Token Tools) et mets à jour LINKEDIN_DMA_TOKEN.");
  return [r.status, await r.json().catch(() => ({}))];
}

const rows = [];
const push = (day, metric, value, subject = "") => rows.push({ day, source: "linkedin", metric, subject, value });

// 1) Journal d'activité
const kind = e => {
  const n = `${e.resourceName ?? ""}`.toLowerCase(), m = `${e.method ?? ""}`.toUpperCase();
  if (m !== "CREATE") return null;
  if (n.includes("comment")) return "comments_made";
  if (n.includes("like") || n.includes("reaction")) return "reactions_made";
  if (n.includes("post") || n.includes("share") || n.includes("ugc")) return "posts_published";
  if (n.includes("invitation")) return "invitations_sent";
  return null;
};
const counts = {};
for (let start = 0; ; start += 50) {
  const [s, j] = await get(`https://api.linkedin.com/rest/memberChangeLogs?q=memberAndApplication&count=50&start=${start}`);
  if (s !== 200) { console.log("LinkedIn journal :", s, j.message ?? ""); break; }
  for (const e of j.elements ?? []) { const k = kind(e); if (k) { const d = iso(e.capturedAt ?? e.processedAt ?? Date.now()); counts[`${d}|${k}`] = (counts[`${d}|${k}`] ?? 0) + 1; } }
  if ((j.elements ?? []).length < 50) break;
}
for (const [key, v] of Object.entries(counts)) { const [d, k] = key.split("|"); push(d, k, v); }

// 2) Archive du profil (prête quelques heures/jours après l'accord)
for (const [domain, metric] of [["CONNECTIONS", "connections_total"], ["MEMBER_SHARE_INFO", "posts_total"]]) {
  let n = 0, ok = false;
  for (let start = 0; ; start += 10) {
    const [s, j] = await get(`https://api.linkedin.com/rest/memberSnapshotData?q=criteria&domain=${domain}&start=${start}&count=10`);
    if (s !== 200) break;
    ok = true;
    const page = (j.elements ?? []).reduce((a, e) => a + (e.snapshotData?.length ?? 0), 0);
    n += page;
    if (!j.paging?.links?.some(l => l.rel === "next")) break;
  }
  if (ok) push(today, metric, n); else console.log(`LinkedIn archive ${domain} : pas encore prête.`);
}

if (rows.length) await insert("metrics", rows);
console.log(`LinkedIn : ${rows.length} chiffres enregistrés.`);
