// Collecte quotidienne : GA4 + Search Console d'adambayar.fr → table metrics (on ajoute, on n'écrase jamais)
// Usage : node scripts/collect.mjs            (re-relève les 5 derniers jours : Google corrige ses chiffres a posteriori)
//         node scripts/collect.mjs 2025-08-01 (historique depuis cette date)
import { accounts, proxy } from "./pd.mjs";
import { insert } from "./supa.mjs";

const GA_PROPERTY = "properties/565864719";          // adambayar.fr
const GSC_SITE = "https://www.adambayar.fr/";
const iso = d => d.toISOString().slice(0, 10);
const daysAgo = n => iso(new Date(Date.now() - n * 864e5));
const from = process.argv[2] ?? daysAgo(5), to = daysAgo(1);

const accs = await accounts();
const acc = slug => accs.find(a => a.app?.name_slug === slug)?.id ?? (() => { throw new Error(`compte ${slug} non connecté`); })();
const rows = [];
const push = (day, source, metric, value, subject = "") => rows.push({ day, source, metric, subject, value: Number(value) });
const gaDay = s => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}`;

// GA4 — totaux par jour
const ga = acc("google_analytics");
const t = await proxy(ga, `https://analyticsdata.googleapis.com/v1beta/${GA_PROPERTY}:runReport`, { method: "POST", body: {
  dateRanges: [{ startDate: from, endDate: to }], dimensions: [{ name: "date" }],
  metrics: ["activeUsers", "newUsers", "sessions", "engagedSessions", "screenPageViews", "averageSessionDuration"].map(name => ({ name })), limit: 100000 } });
if (t.error) throw new Error("GA4: " + t.error.message);
const names = t.metricHeaders.map(h => h.name);
for (const r of t.rows ?? []) r.metricValues.forEach((v, i) => push(gaDay(r.dimensionValues[0].value), "google_analytics", names[i], v.value));

// GA4 — événements par jour (demo_qualification, clic_email, telechargement_cv…)
const ev = await proxy(ga, `https://analyticsdata.googleapis.com/v1beta/${GA_PROPERTY}:runReport`, { method: "POST", body: {
  dateRanges: [{ startDate: from, endDate: to }], dimensions: [{ name: "date" }, { name: "eventName" }], metrics: [{ name: "eventCount" }], limit: 100000 } });
for (const r of ev.rows ?? []) push(gaDay(r.dimensionValues[0].value), "google_analytics", "event", r.metricValues[0].value, r.dimensionValues[1].value);

// GA4 — d'où viennent les visites (canal) par jour
const ch = await proxy(ga, `https://analyticsdata.googleapis.com/v1beta/${GA_PROPERTY}:runReport`, { method: "POST", body: {
  dateRanges: [{ startDate: from, endDate: to }], dimensions: [{ name: "date" }, { name: "sessionDefaultChannelGroup" }], metrics: [{ name: "sessions" }], limit: 100000 } });
for (const r of ch.rows ?? []) push(gaDay(r.dimensionValues[0].value), "google_analytics", "sessions_by_channel", r.metricValues[0].value, r.dimensionValues[1].value);

// Search Console — totaux par jour (données dispo à J-2/J-3)
const sc = acc("google_search_console");
const q = await proxy(sc, `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(GSC_SITE)}/searchAnalytics/query`, { method: "POST", body: {
  startDate: from, endDate: to, dimensions: ["date"], rowLimit: 25000 } });
if (q.error) throw new Error("Search Console: " + q.error.message);
for (const r of q.rows ?? []) for (const m of ["clicks", "impressions", "ctr", "position"]) push(r.keys[0], "google_search_console", m, r[m]);

const n = await insert("metrics", rows);
console.log(`${n} chiffres enregistrés (${from} → ${to})`);
