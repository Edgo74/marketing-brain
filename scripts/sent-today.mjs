// Le rapport du jour est-il déjà parti ? Écrit done=true|false dans GITHUB_OUTPUT (plusieurs créneaux, un seul rapport).
import { appendFileSync } from "node:fs";
import { select } from "./supa.mjs";
const today = new Date().toISOString().slice(0, 10);
const rows = await select(`reviews?select=id&kind=eq.daily&period_start=eq.${today}&limit=1`);
const done = rows.length > 0;
console.log(done ? `Rapport du ${today} déjà envoyé : on ne refait rien.` : `Pas encore de rapport le ${today} : on le fait.`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `done=${done}\n`);
