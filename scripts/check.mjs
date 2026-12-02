import { accounts, proxy } from "./pd.mjs";
const accs = await accounts();
for (const a of accs) console.log("compte:", a.app?.name_slug, a.id, a.healthy === false ? "(KO)" : "");
const ga = accs.find(a => a.app?.name_slug === "google_analytics");
const sc = accs.find(a => a.app?.name_slug === "google_search_console");
if (ga) {
  const s = await proxy(ga.id, "https://analyticsadmin.googleapis.com/v1beta/accountSummaries");
  const props = (s.accountSummaries ?? []).flatMap(x => x.propertySummaries ?? []);
  console.log("propriétés GA4:", props.map(p => `${p.property} ${p.displayName}`), s.error?.message ?? "");
  const p = props.find(p => /adam/i.test(p.displayName)) ?? props[0];
  if (p) {
    const rep = await proxy(ga.id, `https://analyticsdata.googleapis.com/v1beta/${p.property}:runReport`, { method: "POST", body: {
      dateRanges: [{ startDate: "28daysAgo", endDate: "yesterday" }], metrics: [{ name: "activeUsers" }, { name: "sessions" }, { name: "screenPageViews" }] } });
    console.log("GA4 28 derniers jours:", rep.rows?.[0]?.metricValues?.map(v => v.value) ?? rep);
  }
}
if (sc) {
  const s = await proxy(sc.id, "https://www.googleapis.com/webmasters/v3/sites");
  console.log("sites Search Console:", s.siteEntry?.map(x => `${x.siteUrl} (${x.permissionLevel})`) ?? s);
  const site = s.siteEntry?.find(x => /adambayar/.test(x.siteUrl))?.siteUrl;
  if (site) {
    const end = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10), start = new Date(Date.now() - 31 * 864e5).toISOString().slice(0, 10);
    const q = await proxy(sc.id, `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site)}/searchAnalytics/query`, { method: "POST", body: { startDate: start, endDate: end } });
    console.log(`Search Console ${start}→${end} [clics, impressions, ctr, position]:`, q.rows?.[0] ? [q.rows[0].clicks, q.rows[0].impressions, q.rows[0].ctr.toFixed(3), q.rows[0].position.toFixed(1)] : q);
  }
}
