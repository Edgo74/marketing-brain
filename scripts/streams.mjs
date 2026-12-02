import { accounts, proxy } from "./pd.mjs";
const ga = (await accounts()).find(a => a.app?.name_slug === "google_analytics");
for (const id of ["561614038", "565864719"]) {
  const s = await proxy(ga.id, `https://analyticsadmin.googleapis.com/v1beta/properties/${id}/dataStreams`);
  console.log(id, (s.dataStreams ?? []).map(d => `${d.displayName} | ${d.webStreamData?.defaultUri ?? ""} | ${d.webStreamData?.measurementId ?? ""}`), s.error?.message ?? "");
  const r = await proxy(ga.id, `https://analyticsdata.googleapis.com/v1beta/properties/${id}:runReport`, { method: "POST", body: {
    dateRanges: [{ startDate: "90daysAgo", endDate: "yesterday" }], dimensions: [{ name: "hostName" }], metrics: [{ name: "screenPageViews" }] } });
  console.log("  hôtes 90j:", (r.rows ?? []).map(x => `${x.dimensionValues[0].value}=${x.metricValues[0].value}`));
}
