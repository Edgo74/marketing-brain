// Revue du lundi (le cœur du deck : « one page, every Monday »).
// 1) où en est chaque objectif (le juge décide, pas l'IA)
// 2) les moves arrivés à échéance sont vérifiés par le calcul : réel, probable, pas clair, ou à l'envers
// 3) l'IA propose au plus 3 moves sur l'objectif le plus en retard ; Adam dit oui ou non (personne ne valide ses propres moves)
// Usage : node scripts/weekly.mjs [--dry]
import { env, proxy } from "./pd.mjs";
import { insert, select } from "./supa.mjs";
import { loadRows, bounds, series, judge, iso, addDays } from "./judge.mjs";

const DRY = process.argv.includes("--dry");
const SLACK = { account: "apn_YDhYbGr", channel: "C0CNUTAKNLU" };
const KEY = env.OPENAI_API_KEY ?? env.HERMES_OPENAI_KEY;
const H = { apikey: env.SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SERVICE_ROLE_KEY}`, "Content-Type": "application/json" };
const patch = (table, id, body) => DRY ? null : fetch(`${env.SUPABASE_URL}/rest/v1/${table}?id=eq.${id}`, { method: "PATCH", headers: H, body: JSON.stringify(body) });
const today = iso(Date.now());
const fr = s => `${s.slice(8, 10)}/${s.slice(5, 7)}`;
const fmt = x => Number.isInteger(x) ? String(x) : x.toFixed(1);

const rows = await loadRows();
const { last, first } = bounds(rows);
const [goals, moves, changes, learnings] = await Promise.all([
  select("goals?status=eq.active&order=id"), select("moves?order=id"), select("changes?order=id.desc&limit=30"), select("learnings?status=eq.active"),
]);

// 1) Objectifs
const VERDICT = { too_little_data: "pas encore assez d'historique", not_clear: "dans la normale", likely: "écart probable", real: "écart réel" };
const goalLines = [], goalState = [];
for (const g of goals) {
  const byDay = series(rows, g.source, g.metric);
  const end = last[g.source];
  if (!end) { goalLines.push(`• *${g.label}* : pas encore de données`); continue; }
  if (g.period === "week") {
    const j = judge(byDay, end, first[g.source]);
    const ratio = j.value / Number(g.target);
    goalState.push({ g, value: j.value, ratio, j });
    goalLines.push(`• *${g.label}* : ${fmt(j.value)} / ${fmt(Number(g.target))} visé d'ici le ${fr(g.due)}` +
      (j.n ? ` — semaine normale ${fmt(j.low)}–${fmt(j.high)}, ${VERDICT[j.verdict]}` : ` — ${VERDICT[j.verdict]}`));
  } else {
    const since = g.created_at.slice(0, 10);
    const total = Object.entries(byDay).filter(([d]) => d >= since).reduce((a, [, v]) => a + v, 0);
    goalState.push({ g, value: total, ratio: total / Number(g.target) });
    goalLines.push(`• *${g.label}* : ${fmt(total)} / ${fmt(Number(g.target))} d'ici le ${fr(g.due)} (depuis le ${fr(since)})`);
  }
}
// L'objectif le plus en retard (parmi les objectifs hebdomadaires, ceux qu'un move peut faire bouger vite)
const behind = goalState.filter(s => s.g.period === "week").sort((a, b) => a.ratio - b.ratio)[0];

// 2) Vérifier les moves livrés dont la date de vérification est passée
const checked = [];
for (const m of moves.filter(m => m.status === "shipped" && m.check_on && m.check_on <= today)) {
  const ch = changes.find(c => c.id === m.change_id);
  const shipped = ch?.shipped_on ?? m.decided_at?.slice(0, 10);
  const src = m.source ?? "google_analytics";
  const end = [m.check_on, last[src]].sort()[0];
  if (!shipped || !end || end < shipped) continue; // les données ne sont pas encore arrivées
  const j = judge(series(rows, src, m.metric), end, first[src], addDays(shipped, -1));
  let verdict = j.verdict === "too_little_data" ? "not_clear" : j.verdict;
  if ((verdict === "real" || verdict === "likely") && m.expected_direction && j.direction !== m.expected_direction) verdict = "opposite";
  checked.push({ m, j, verdict });
  await patch("moves", m.id, { status: "checked", verdict, checked_at: new Date().toISOString() });
}
const MV = { real: "✅ réel", likely: "🟡 probable", not_clear: "⚪ pas clair", opposite: "🔻 à l'envers" };

// 3) Propositions (l'IA propose, Adam décide)
const pending = moves.filter(m => m.status === "proposed");
let proposed = [];
if (KEY && behind && pending.length < 3) {
  const ctx = {
    aujourdhui: today,
    business: "adambayar.fr = portfolio d'Adam (GTM / automatisation / agents IA, démo d'agent, CV). Adam cherche une alternance ou un emploi (Mastère stratégie marketing en alternance qui démarre en mars 2027). Il a environ 7 500 abonnés LinkedIn. Le site n'a presque pas encore de visiteurs réels.",
    objectifs: goalState.map(s => ({ objectif: s.g.label, valeur_semaine: s.value, cible: Number(s.g.target), echeance: s.g.due, source: s.g.source, metric: s.g.metric })),
    objectif_le_plus_en_retard: { label: behind.g.label, source: behind.g.source, metric: behind.g.metric },
    moves_deja_proposes_ou_faits: moves.slice(-15).map(m => ({ change: m.change, status: m.status, verdict: m.verdict })),
    changements_recents: changes.slice(0, 10).map(c => ({ le: c.shipped_on, canal: c.channel, quoi: c.what })),
    apprentissages: learnings.map(l => l.statement),
  };
  const r = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST", headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: "gpt-5.4", response_format: { type: "json_object" }, messages: [
      { role: "system", content: "Tu es l'agent marketing d'Adam. Propose des moves pour l'objectif le plus en retard. " +
        "Un move = UN changement concret, faisable en moins d'une heure par Adam ou par un agent, qui doit faire bouger CE chiffre, avec une date de vérification 7 à 14 jours plus tard. " +
        "Pas de conseil vague, pas de doublon avec les moves existants, pas de chiffre inventé. Réponds en français, phrases courtes. " +
        `JSON : {"moves":[{"change":"...","why_now":"...","source":"${behind.g.source}","metric":"${behind.g.metric}","expected_direction":"up","check_on":"AAAA-MM-JJ"}]} (${3 - pending.length} maximum).` },
      { role: "user", content: JSON.stringify(ctx) },
    ] }),
  }).then(r => r.json());
  proposed = (JSON.parse(r.choices?.[0]?.message?.content ?? "{}").moves ?? []).slice(0, 3 - pending.length)
    .filter(m => m.change && m.check_on > today)
    .map(m => ({ change: m.change, why_now: m.why_now, source: behind.g.source, metric: behind.g.metric, expected_direction: m.expected_direction === "down" ? "down" : "up", check_on: m.check_on, status: "proposed" }));
  if (proposed.length && !DRY) proposed = await fetch(`${env.SUPABASE_URL}/rest/v1/moves`, { method: "POST", headers: { ...H, Prefer: "return=representation" }, body: JSON.stringify(proposed) }).then(r => r.json());
}
const waiting = [...pending, ...proposed];
const approved = moves.filter(m => m.status === "approved");
const inFlight = moves.filter(m => m.status === "shipped" && !checked.some(c => c.m.id === m.id));

// 4) La page du lundi
const body = [
  `*Revue du lundi ${fr(today)}* — adambayar.fr`,
  behind ? `Objectif le plus en retard : *${behind.g.label.toLowerCase()}*.` : "",
  "",
  "*1. Les objectifs*",
  ...goalLines,
  "",
  "*2. Les moves vérifiés cette semaine*",
  ...(checked.length ? checked.map(({ m, j, verdict }) => `• #${m.id} ${m.change} → ${MV[verdict]} (${fmt(j.value)} vs normale ${fmt(j.low)}–${fmt(j.high)})`) : ["• _aucun move arrivé à échéance_"]),
  ...(inFlight.length ? [`_En cours : ${inFlight.map(m => `#${m.id} (vérif. le ${fr(m.check_on)})`).join(", ")}_`] : []),
  ...(approved.length ? [`_Validés, pas encore livrés : ${approved.map(m => `#${m.id}`).join(", ")}_`] : []),
  "",
  "*3. Les moves qui attendent ton oui ou non*",
  ...(waiting.length ? waiting.map(m => `• *#${m.id ?? "?"}* ${m.change}\n   _pourquoi maintenant :_ ${m.why_now ?? "—"} · _chiffre :_ ${m.metric} · _vérif. le ${fr(m.check_on)}_`) : ["• _rien en attente_"]),
  "",
  "_Réponds à @Hermes en fil : « oui #12 », « non #13 », puis « #12 livré » quand c'est fait. Le calcul vérifie à la date prévue, l'IA ne fait que rédiger._",
].filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n");

if (DRY) { console.log(body); process.exit(0); }
const s = await proxy(SLACK.account, "https://slack.com/api/chat.postMessage", { method: "POST", body: { channel: SLACK.channel, text: body, unfurl_links: false } });
if (!s.ok) throw new Error("Slack: " + (s.error ?? JSON.stringify(s)));
await insert("reviews", [{ kind: "weekly", period_start: addDays(today, -7), body, sent_to: "slack:#rapport-quotidien", sent_at: new Date().toISOString() }]);
console.log("Revue du lundi envoyée.");
