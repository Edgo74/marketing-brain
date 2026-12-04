# Marketing Brain

Un « cerveau » marketing personnel : chaque jour, il collecte mes chiffres (site, Google, LinkedIn, recherche d'emploi), un calcul décide si quelque chose a vraiment bougé, et l'IA l'explique dans un rapport Slack. Un agent propose ensuite des actions, que je valide ou refuse.

Construit en décembre 2026 pour [adambayar.fr](https://adambayar.fr), avec Claude Code.

## Le principe : le calcul juge, l'IA écrit

Le piège d'un tableau de bord, c'est d'y voir ce qu'on veut voir. Ici, l'IA n'a pas le droit de dire « ça progresse » :

- `scripts/judge.mjs` compare les 7 derniers jours aux semaines précédentes (moyenne, écart type, avec un plancher de Poisson pour les petits nombres) ;
- verdict : `real` (> 2 écarts types), `likely` (> 1), `not_clear`, ou `too_little_data` (moins de 4 semaines d'historique) ;
- l'IA ne fait que mettre ce verdict en phrases. Pas de verdict, pas d'affirmation.

## Comment ça tourne

```
Pipedream Connect ──► scripts/collect.mjs ─┐
  (GA4, Search Console, Gmail, Slack)      │
API LinkedIn (DMA) ─► scripts/linkedin.mjs ┼──► Supabase (Postgres, ajout seul)
Gmail + OpenAI ─────► scripts/gmail.mjs  ──┘            │
                                                        ▼
                                  scripts/judge.mjs (statistiques, sans IA)
                                                        │
                    ┌───────────────────────────────────┴──────────────┐
                    ▼                                                  ▼
       scripts/daily.mjs : rapport du matin              scripts/weekly.mjs : revue du lundi
       (GitHub Actions, chaque jour)                     objectifs + vérification des actions
                    │                                    + l'IA propose ≤ 3 actions
                    └──────────────► Slack ◄─────────────┘
                                       ▲
                    Hermes (agent sur Fly.io, Slack Socket Mode)
                    lit le cerveau via un serveur MCP (mcp/brain-mcp.mjs)
```

- **Collecte** : GA4 (visiteurs, pages vues, événements du site), Search Console (impressions, clics), activité LinkedIn, et un compteur de recherche d'emploi tiré de Gmail (candidature reçue, refus, entretien, offre ; une IA classe à partir de l'objet et de l'aperçu, compté une fois par entreprise).
- **Stockage** : Supabase, tables en ajout seul (`metrics`, `judgments`, `goals`, `moves`, `changes`, `learnings`, `reviews`), schéma dans `supabase/001_brain.sql`.
- **Planification** : `.github/workflows/daily.yml` (plusieurs créneaux, car GitHub saute parfois les crons ; le premier qui passe envoie, `sent-today.mjs` évite les doublons) et `weekly.yml` le lundi.
- **Agent** : [Hermes](https://github.com/NousResearch/hermes-agent) sur Fly.io, avec mémoire sur volume persistant. Ses règles sont dans `hermes/SOUL.md`. Il propose des actions (`brain_propose_move`) ; seul un message d'Adam les approuve (`brain_decide_move`). Personne ne valide ses propres actions.

## Règles

- Jamais de chiffre inventé ni arrondi flatteur ; toujours la source et la période.
- Des compteurs, pas des noms : aucune donnée personnelle de visiteurs ou de recruteurs n'est stockée.
- On n'écrase rien : chaque changement est ajouté au journal.
- Une source en panne (LinkedIn, Gmail) ne bloque pas le rapport, mais fait échouer le workflow pour être visible.

## Lancer en local

Node 22. Variables dans `.env.local` (non versionné) : `PIPEDREAM_PROJECT_ID`, `PIPEDREAM_CLIENT_ID`, `PIPEDREAM_CLIENT_SECRET`, `PIPEDREAM_PROJECT_ENVIRONMENT`, `PIPEDREAM_EXTERNAL_USER_ID`, `SUPABASE_URL`, `SERVICE_ROLE_KEY`, `OPENAI_API_KEY`, `LINKEDIN_DMA_TOKEN`.

```bash
node scripts/collect.mjs        # collecte GA4 + Search Console
node scripts/daily.mjs --dry    # affiche le rapport sans l'envoyer
node scripts/weekly.mjs --dry   # affiche la revue du lundi sans l'envoyer
```

## Auteur

Adam Bayar · [adambayar.fr](https://adambayar.fr) · [LinkedIn](https://www.linkedin.com/in/adam-bayar/)
