// Le juge, partagé : statistiques simples, aucune IA.
// Une fenêtre de 7 jours est comparée aux fenêtres de 7 jours d'avant (la « semaine normale »).
import { select } from "./supa.mjs";

export const MIN_WEEKS = 4;
export const iso = d => new Date(d).toISOString().slice(0, 10);
export const addDays = (s, n) => iso(Date.parse(s) + n * 864e5);

export async function loadRows(days = 180) {
  return select(`metrics_latest?select=day,source,metric,subject,value&day=gte.${addDays(iso(Date.now()), -days)}&limit=100000`);
}

export function bounds(rows) {
  const last = {}, first = {};
  for (const r of rows) {
    if (!last[r.source] || r.day > last[r.source]) last[r.source] = r.day;
    if (!first[r.source] || r.day < first[r.source]) first[r.source] = r.day;
  }
  return { last, first };
}

// subject : undefined = total (''), une chaîne ou une liste de sujets additionnés
export function series(rows, source, metric, subject) {
  const subs = subject == null ? [""] : [].concat(subject);
  const byDay = {};
  for (const r of rows) if (r.source === source && r.metric === metric && subs.includes(r.subject)) byDay[r.day] = (byDay[r.day] ?? 0) + Number(r.value);
  return byDay;
}
export const sum7 = (byDay, end) => { let s = 0; for (let i = 0; i < 7; i++) s += byDay[addDays(end, -i)] ?? 0; return s; };

// Compare la semaine qui finit à `end` aux semaines complètes qui finissent au plus tard à `baselineEnd`
export function judge(byDay, end, firstDay, baselineEnd = addDays(end, -7)) {
  const value = sum7(byDay, end);
  const past = [];
  for (let e = baselineEnd; addDays(e, -6) >= firstDay; e = addDays(e, -7)) past.push(sum7(byDay, e));
  const n = past.length, mean = n ? past.reduce((a, b) => a + b, 0) / n : 0;
  // écart type plancher : sur de petits nombres, le hasard pèse lourd (loi de Poisson)
  const sd = Math.max(n ? Math.sqrt(past.reduce((a, b) => a + (b - mean) ** 2, 0) / n) : 0, Math.sqrt(Math.max(mean, 1)));
  const verdict = n < MIN_WEEKS ? "too_little_data" : Math.abs(value - mean) > 2 * sd ? "real" : Math.abs(value - mean) > sd ? "likely" : "not_clear";
  const direction = value > mean * 1.05 ? "up" : value < mean * 0.95 ? "down" : "flat";
  return { value, mean, n, low: Math.max(0, mean - 2 * sd), high: mean + 2 * sd, verdict, direction, prev: n ? past[0] : null };
}
