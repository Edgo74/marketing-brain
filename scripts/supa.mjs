import { env } from "./pd.mjs";
const H = { apikey: env.SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SERVICE_ROLE_KEY}`, "Content-Type": "application/json" };
export async function insert(table, rows) {
  for (let i = 0; i < rows.length; i += 500) {
    const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${table}`, { method: "POST", headers: { ...H, Prefer: "return=minimal" }, body: JSON.stringify(rows.slice(i, i + 500)) });
    if (!r.ok) throw new Error(`insert ${table}: ${r.status} ${await r.text()}`);
  }
  return rows.length;
}
export async function select(pathAndQuery) {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${pathAndQuery}`, { headers: H });
  if (!r.ok) throw new Error(`select ${pathAndQuery}: ${r.status} ${await r.text()}`);
  return r.json();
}
