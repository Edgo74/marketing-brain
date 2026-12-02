#!/usr/bin/env node
// Serveur MCP du cerveau marketing (stdio, sans dépendance). Lecture libre ; écriture = ajout seulement (on n'écrase jamais).
import { createInterface } from "node:readline";
const URL_ = process.env.SUPABASE_URL, KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };
const READ = ["metrics_latest", "judgments", "goals", "changes", "moves", "learnings", "reviews"];

const tools = [
  { name: "brain_read", description: `Lire le cerveau marketing d'adambayar.fr (Supabase/PostgREST). Tables : ${READ.join(", ")}. metrics_latest = chiffres par jour (source google_analytics|google_search_console, metric, subject, value). judgments = verdicts du juge (real/likely/not_clear/too_little_data) : ce sont eux qui décident, ne pas recalculer à la main pour contredire. Exemple query : "select=day,metric,value&source=eq.google_analytics&metric=eq.activeUsers&order=day.desc&limit=30".`,
    inputSchema: { type: "object", properties: { table: { type: "string", enum: READ }, query: { type: "string", description: "Paramètres PostgREST (select, filtres, order, limit)" } }, required: ["table"] } },
  { name: "brain_propose_move", description: "Proposer une action (move) : statut 'proposed', Adam approuve ou refuse. Une action = un chiffre visé.",
    inputSchema: { type: "object", properties: { change: { type: "string" }, why_now: { type: "string" }, source: { type: "string" }, metric: { type: "string" }, expected_direction: { type: "string", enum: ["up", "down"] }, check_on: { type: "string", description: "date YYYY-MM-DD où on vérifiera" } }, required: ["change", "why_now", "metric"] } },
  { name: "brain_log_change", description: "Noter dans le journal une chose livrée (article publié, page modifiée, post LinkedIn…), avec le pari.",
    inputSchema: { type: "object", properties: { channel: { type: "string" }, what: { type: "string" }, why: { type: "string" }, metric: { type: "string" }, shipped_on: { type: "string" } }, required: ["channel", "what"] } },
];

async function call(name, a) {
  if (name === "brain_read") {
    if (!READ.includes(a.table)) throw new Error("table inconnue");
    const q = a.query ? a.query.replace(/^\?/, "") : "limit=50";
    const r = await fetch(`${URL_}/rest/v1/${a.table}?${q}${/limit=/.test(q) ? "" : "&limit=200"}`, { headers: H });
    return await r.text();
  }
  const table = name === "brain_propose_move" ? "moves" : name === "brain_log_change" ? "changes" : null;
  if (!table) throw new Error("outil inconnu");
  const row = table === "moves" ? { ...a, status: "proposed" } : a;
  const r = await fetch(`${URL_}/rest/v1/${table}`, { method: "POST", headers: { ...H, Prefer: "return=representation" }, body: JSON.stringify(row) });
  return await r.text();
}

const send = m => process.stdout.write(JSON.stringify(m) + "\n");
createInterface({ input: process.stdin }).on("line", async line => {
  let m; try { m = JSON.parse(line); } catch { return; }
  const { id, method, params } = m;
  if (id === undefined) return; // notifications
  try {
    if (method === "initialize") return send({ jsonrpc: "2.0", id, result: { protocolVersion: params?.protocolVersion ?? "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "marketing-brain", version: "1.0.0" } } });
    if (method === "tools/list") return send({ jsonrpc: "2.0", id, result: { tools } });
    if (method === "tools/call") { const text = await call(params.name, params.arguments ?? {}); return send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text }] } }); }
    if (method === "ping") return send({ jsonrpc: "2.0", id, result: {} });
    send({ jsonrpc: "2.0", id, error: { code: -32601, message: "method not found" } });
  } catch (e) { send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: "Erreur : " + e.message }], isError: true } }); }
});
