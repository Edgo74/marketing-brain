// Les 3 objectifs (le deck : « Pick 3 goals, each with a target and a date »).
// Pour changer un objectif : modifier ici puis `node scripts/goals.mjs` (l'ancien passe en « dropped », jamais supprimé).
import { insert, select } from "./supa.mjs";
import { env } from "./pd.mjs";

const GOALS = [
  { label: "Entretiens obtenus par semaine", source: "gmail", metric: "entretien", period: "week", target: 3, due: "2027-01-31" },
  { label: "Offre d'alternance ou d'emploi signée", source: "gmail", metric: "offre", period: "month", target: 1, due: "2027-02-28" },
  { label: "Visiteurs du site par semaine", source: "google_analytics", metric: "activeUsers", period: "week", target: 30, due: "2027-01-31" },
];

const H = { apikey: env.SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SERVICE_ROLE_KEY}`, "Content-Type": "application/json" };
const active = await select("goals?status=eq.active");
const same = (a, b) => a.label === b.label && a.source === b.source && a.metric === b.metric && Number(a.target) === b.target && a.due === b.due && a.period === b.period;
for (const g of active.filter(a => !GOALS.some(b => same(a, b))))
  await fetch(`${env.SUPABASE_URL}/rest/v1/goals?id=eq.${g.id}`, { method: "PATCH", headers: H, body: JSON.stringify({ status: "dropped" }) });
const add = GOALS.filter(b => !active.some(a => same(a, b)));
if (add.length) await insert("goals", add);
console.log(`Objectifs : ${add.length} ajouté(s), ${active.length - (GOALS.length - add.length)} retiré(s).`);
