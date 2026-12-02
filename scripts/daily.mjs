// Juge + rapport du matin. Le calcul décide (fenêtres de 7 jours vs semaines précédentes), le texte ne fait que dire.
// Usage : node scripts/daily.mjs [--dry]   (--dry = affiche sans envoyer ni enregistrer)
import { proxy } from "./pd.mjs";
import { insert, select } from "./supa.mjs";

const DRY = process.argv.includes("--dry");
const SLACK = { account: "apn_YDhYbGr", channel: "C0CNUTAKNLU" }; // #rapport-quotidien
const MIN_WEEKS = 4;

const WATCH = [
  { label: "Visiteurs du site", source: "google_analytics", metric: "activeUsers" },
  { label: "Pages vues", source: "google_analytics", metric: "screenPageViews" },
  { label: "Demandes de démo", source: "google_analytics", metric: "event", subject: "demo_qualification" },
  { label: "Contacts (mail, tél.)", source: "google_analytics", metric: "event", subject: ["clic_email", "copie_email", "clic_telephone"] },
  { label: "CV téléchargés", source: "google_analytics", metric: "event", subject: "telechargement_cv" },
  { label: "Clics vers LinkedIn", source: "google_analytics", metric: "event", subject: ["GA4 - clic_linkedin", "clic_linkedin"] },
  { label: "Impressions Google", source: "google_search_console", metric: "impressions" },
  { label: "Clics depuis Google", source: "google_search_console", metric: "clicks" },
  { label: "Posts LinkedIn publiés", source: "linkedin", metric: "posts_published" },
  { label: "Commentaires LinkedIn", source: "linkedin", metric: "comments_made" },
  { label: "Réactions LinkedIn", source: "linkedin", metric: "reactions_made" },
  { label: "Candidatures envoyées (accusés de réception)", source: "gmail", metric: "candidature_recue" },
  { label: "Refus", source: "gmail", metric: "refus" },
  { label: "Entretiens / recruteurs qui veulent te parler", source: "gmail", metric: "entretien" },
  { label: "Offres", source: "gmail", metric: "offre" },
];

const iso = d => d.toISOString().slice(0, 10);
const addDays = (s, n) => iso(new Date(Date.parse(s) + n * 864e5));
const since = addDays(iso(new Date()), -120);
const rows = await select(`metrics_latest?select=day,source,metric,subject,value&day=gte.${since}&limit=100000`);

const lastDay = {}, firstDay = {};
for (const r of rows) {
  if (!lastDay[r.source] || r.day > lastDay[r.source]) lastDay[r.source] = r.day;
  if (!firstDay[r.source] || r.day < firstDay[r.source]) firstDay[r.source] = r.day;
}

function series(w) {
  const subs = w.subject == null ? [""] : [].concat(w.subject);
  const byDay = {};
  for (const r of rows) if (r.source === w.source && r.metric === w.metric && subs.includes(r.subject)) byDay[r.day] = (byDay[r.day] ?? 0) + Number(r.value);
  return byDay;
}
const sum = (byDay, end) => { let s = 0; for (let i = 0; i < 7; i++) s += byDay[addDays(end, -i)] ?? 0; return s; };

const results = [];
for (const w of WATCH) {
  const end = lastDay[w.source], start = firstDay[w.source];
  if (!end) continue;
  const byDay = series(w);
  const value = sum(byDay, end);
  const past = [];
  for (let e = addDays(end, -7); addDays(e, -6) >= start; e = addDays(e, -7)) past.push(sum(byDay, e));
  const n = past.length, mean = n ? past.reduce((a, b) => a + b, 0) / n : 0;
  const sd = Math.max(n ? Math.sqrt(past.reduce((a, b) => a + (b - mean) ** 2, 0) / n) : 0, Math.sqrt(Math.max(mean, 1)));
  const low = Math.max(0, mean - 2 * sd), high = mean + 2 * sd;
  const verdict = n < MIN_WEEKS ? "too_little_data" : Math.abs(value - mean) > 2 * sd ? "real" : Math.abs(value - mean) > sd ? "likely" : "not_clear";
  const direction = value > mean * 1.05 ? "up" : value < mean * 0.95 ? "down" : "flat";
  const prev = n ? past[0] : null;
  results.push({ w, end, value, prev, n, low, high, verdict, direction });
}

const fmt = x => Number.isInteger(x) ? String(x) : x.toFixed(1);
const say = r => {
  const arrow = { up: "↗", down: "↘", flat: "→" }[r.direction];
  const prev = r.prev == null ? "" : ` (sem. d'avant : ${fmt(r.prev)})`;
  const v = {
    too_little_data: `_pas encore assez d'historique (${r.n}/${MIN_WEEKS} sem.)_`,
    not_clear: `dans la normale (${fmt(r.low)}–${fmt(r.high)})`,
    likely: `${arrow} *probable* écart, normale ${fmt(r.low)}–${fmt(r.high)}`,
    real: `${arrow} *écart réel*, normale ${fmt(r.low)}–${fmt(r.high)}`,
  }[r.verdict];
  return `• *${r.w.label}* : ${fmt(r.value)}${prev} — ${v}`;
};

// Vues de profil : LinkedIn envoie un total glissant par e-mail (« 227 personnes ont consulté votre profil »).
// Ce n'est pas un compte par jour, donc pas de juge : on montre le dernier relevé et le précédent.
function viewersLine() {
  const v = rows.filter(r => r.source === "gmail" && r.metric === "profile_viewers_rolling").sort((a, b) => a.day.localeCompare(b.day));
  if (!v.length) return [];
  const last = v.at(-1), prev = v.at(-2);
  const d = s => s.slice(8, 10) + "/" + s.slice(5, 7);
  return [`• *Personnes qui ont vu ton profil* (dernier e-mail LinkedIn, ${d(last.day)}) : ${fmt(Number(last.value))}` + (prev ? ` (relevé du ${d(prev.day)} : ${fmt(Number(prev.value))})` : "")];
}

const today = iso(new Date());
const real = results.filter(r => r.verdict === "real" || r.verdict === "likely");
const body = [
  `*Rapport du ${today}* — adambayar.fr, 7 derniers jours`,
  real.length ? `À regarder : ${real.map(r => r.w.label.toLowerCase()).join(", ")}.` : "Rien qui sorte de la normale (ou pas encore assez d'historique pour le dire).",
  "",
  "*Site (Google Analytics)*",
  ...results.filter(r => r.w.source === "google_analytics").map(say),
  "",
  `*Google (Search Console, données jusqu'au ${lastDay.google_search_console ?? "?"})*`,
  ...results.filter(r => r.w.source === "google_search_console").map(say),
  "",
  "*LinkedIn (ton activité, depuis le 02/12/2026)*",
  ...(results.some(r => r.w.source === "linkedin") ? results.filter(r => r.w.source === "linkedin").map(say) : ["• _pas encore d'activité enregistrée par LinkedIn_"]),
  ...viewersLine(),
  "",
  "*Candidatures (Gmail, une fois par entreprise)*",
  ...results.filter(r => r.w.source === "gmail").map(say),
  "",
  "_Le calcul décide : un chiffre n'est « réel » que s'il sort de la fourchette des semaines précédentes._",
].join("\n");

if (DRY) { console.log(body); process.exit(0); }

await insert("judgments", results.map(r => ({ period_start: addDays(r.end, -6), period: "week", source: r.w.source, metric: r.w.metric,
  subject: [].concat(r.w.subject ?? "").join("+"), value: r.value, normal_low: r.low, normal_high: r.high, baseline_n: r.n, verdict: r.verdict, direction: r.direction })));
const s = await proxy(SLACK.account, "https://slack.com/api/chat.postMessage", { method: "POST", body: { channel: SLACK.channel, text: body, unfurl_links: false } });
if (!s.ok) throw new Error("Slack: " + (s.error ?? JSON.stringify(s)));
await insert("reviews", [{ kind: "daily", period_start: today, body, sent_to: "slack:#rapport-quotidien", sent_at: new Date().toISOString() }]);
console.log("Rapport envoyé sur Slack.");
