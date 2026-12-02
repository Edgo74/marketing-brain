// Compteur Gmail : réponses aux candidatures + vues de profil LinkedIn (e-mails « votre profil a été vu »).
// On ne garde QUE des nombres par jour. Pour classer, OpenAI reçoit l'objet, l'aperçu Gmail (~200 caractères)
// et le domaine de l'expéditeur (jamais le nom ni l'adresse). Rien de tout ça n'est stocké.
// Usage : node scripts/gmail.mjs [AAAA-MM-JJ]   (par défaut : les 5 derniers jours ; une date = reprise du passé)
import { env, proxy } from "./pd.mjs";
import { insert } from "./supa.mjs";

const GMAIL = "apn_KAhO6Ez";
const KEY = env.OPENAI_API_KEY ?? env.HERMES_OPENAI_KEY;
const MODEL = "gpt-5.4";
if (!KEY) { console.log("Gmail : pas de clé OpenAI, on passe."); process.exit(0); }

const iso = d => new Date(d).toISOString().slice(0, 10);
const from = process.argv.slice(2).find(a => /^[0-9]{4}-/.test(a)) ?? iso(Date.now() - 5 * 864e5);
// On lit 14 jours de plus que ce qu'on écrit : un même entretien envoie souvent plusieurs e-mails
// (invitation, mise à jour, rappel), on ne le compte qu'une fois par entreprise.
const readFrom = iso(Date.parse(from) - 14 * 864e5);
const CATS = ["candidature_recue", "refus", "entretien", "offre", "vues_profil", "autre"];

// 1) Les e-mails susceptibles d'être des réponses (filtre large, l'IA trie ensuite)
const words = '(candidature OR "votre candidature" OR application OR entretien OR recrutement OR alternance OR poste OR "your application" OR "consulté votre profil" OR "vu votre profil" OR "viewed your profile")';
// Expéditeurs automatiques qui ne sont jamais une réponse à une candidature (alertes, newsletters, invitations…)
const NOISE = ["no-reply@adzuna.fr", "jobalerts-noreply@linkedin.com", "invitations@linkedin.com", "newsletters-noreply@linkedin.com",
  "messaging-digest-noreply@linkedin.com", "security-noreply@linkedin.com", "billing-noreply@linkedin.com", "groups-noreply@linkedin.com",
  "noreply@glassdoor.com", "evenement.francetravail.fr", "satisfaction.francetravail.fr", "enquetes.francetravail.fr", "i-milo.fr"];
const q = encodeURIComponent(`after:${readFrom.replaceAll("-", "/")} -from:me -category:promotions ${NOISE.map(x => "-from:" + x).join(" ")} ${words}`);
// Adresse d'expéditeur : on ne la montre à l'IA que si c'est une adresse automatique (jamais le nom d'une personne)
const robot = a => /noreply|no-reply|notif|alert|jobs|messag|candidat|recrut|careers|talent|hr@|rh@|ne-pas/i.test(a.split("@")[0]);
const ids = [];
let page = "";
do {
  const j = await proxy(GMAIL, `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${q}&maxResults=500${page ? "&pageToken=" + page : ""}`);
  if (j.error || j.status >= 400) throw new Error("Gmail : " + JSON.stringify(j.error ?? j).slice(0, 200));
  ids.push(...(j.messages ?? []).map(m => m.id));
  page = j.nextPageToken;
} while (page);

// 2) Métadonnées seulement (pas le corps du mail)
const mails = [];
for (let i = 0; i < ids.length; i += 10) {
  const batch = await Promise.all(ids.slice(i, i + 10).map(id =>
    proxy(GMAIL, `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`)));
  for (const m of batch) {
    const h = n => (m.payload?.headers ?? []).find(x => x.name === n)?.value ?? "";
    const addr = (h("From").match(/([^<\s]+@[^>\s]+)>?\s*$/) ?? [])[1] ?? "?";
    const domain = addr.split("@")[1] ?? "?";
    mails.push({ day: iso(Number(m.internalDate)), domain, sender: robot(addr) ? addr : `(une personne)@${domain}`, subject: h("Subject"), snippet: m.snippet ?? "" });
  }
}

// 3) Classement par lots
async function classify(list) {
  const r = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST", headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL, response_format: { type: "json_object" },
      messages: [
        { role: "system", content:
          "Tu classes des e-mails reçus par un candidat qui cherche un emploi/alternance. Catégories :\n" +
          "candidature_recue = accusé de réception d'une candidature envoyée ;\n" +
          "refus = réponse négative à une candidature ;\n" +
          "entretien = une entreprise qui recrute veut te parler : invitation ou confirmation d'entretien/appel/test, ou « ton profil nous intéresse » ;\n" +
          "offre = proposition d'embauche ou de contrat ;\n" +
          "vues_profil = e-mail LinkedIn indiquant combien de fois le profil a été vu (mets le nombre dans n, sinon null) ;\n" +
          "Une offre d'emploi suggérée ou « X recrute au poste de… » n'est PAS un entretien ni une offre : c'est autre. " +
          "« Votre candidature a été envoyée » = candidature_recue ; « votre candidature a été consultée » = autre.\n" +
          "autre = tout le reste : alertes et suggestions d'offres, « finalisez/complétez votre candidature », écoles et admissions en formation (entretiens de sélection d'école compris), salons et événements (France Travail, Mission Locale), SAV, réunion que le candidat a lui-même réservée, demandes de connexion, newsletters, pubs.\n" +
          "org = nom court de l'entreprise concernée (sert seulement à dédoublonner), sinon null.\n" +
          'Réponds en JSON : {"r":[{"i":<index>,"c":"<catégorie>","n":<nombre ou null>,"org":<texte ou null>}]}' },
        { role: "user", content: JSON.stringify(list.map((m, i) => ({ i, de: m.sender, objet: m.subject, apercu: m.snippet }))) },
      ],
    }),
  }).then(r => r.json());
  if (!r.choices) throw new Error("OpenAI : " + JSON.stringify(r.error ?? r).slice(0, 200));
  return JSON.parse(r.choices[0].message.content).r ?? [];
}

const SHOW = process.argv.includes("--show");
const counts = {}; // day|metric -> value
const add = (day, metric, v) => { counts[`${day}|${metric}`] = (counts[`${day}|${metric}`] ?? 0) + v; };
const viewers = {}; // jour -> total glissant annoncé par LinkedIn
const seen = new Set(); // catégorie|entreprise, en mémoire uniquement, jamais stocké
mails.sort((a, b) => a.day.localeCompare(b.day));
for (let i = 0; i < mails.length; i += 15) {
  const part = mails.slice(i, i + 15);
  for (const { i: k, c, n, org } of await classify(part)) {
    const m = part[k];
    if (c !== "vues_profil" && m) { const key = `${c}|${(org || m.domain).toLowerCase().trim()}`; if (seen.has(key)) continue; seen.add(key); }
    if (SHOW && m && m.day >= from && (c === "entretien" || c === "offre" || c === "vues_profil")) console.log(c, m.day, m.domain, "|", m.subject.slice(0, 70));
    if (!m || !CATS.includes(c) || c === "autre") continue;
    // « 227 personnes ont consulté votre profil » = un total glissant, pas les vues du jour : on garde le relevé tel quel
    if (c === "vues_profil") { if (Number.isFinite(n) && n > 2) viewers[m.day] = n; }
    else add(m.day, c, 1);
  }
}

// 4) Un chiffre par jour et par catégorie, zéros compris (pour que la dernière collecte fasse foi)
const rows = [];
for (let d = from; d <= iso(Date.now()); d = iso(Date.parse(d) + 864e5))
  for (const metric of ["candidature_recue", "refus", "entretien", "offre"])
    rows.push({ day: d, source: "gmail", metric, subject: "", value: counts[`${d}|${metric}`] ?? 0 });
for (const [d, v] of Object.entries(viewers)) if (d >= from) rows.push({ day: d, source: "gmail", metric: "profile_viewers_rolling", subject: "linkedin", value: v });

if (!SHOW) await insert("metrics", rows);
const tot = m => Object.entries(counts).filter(([k]) => k >= from && k.endsWith("|" + m)).reduce((a, [, v]) => a + v, 0);
console.log(`Gmail depuis le ${from} : ${mails.length} e-mails lus — candidatures ${tot("candidature_recue")}, refus ${tot("refus")}, entretiens ${tot("entretien")}, offres ${tot("offre")}, relevés de vues de profil ${Object.keys(viewers).filter(d => d >= from).length}.`);
