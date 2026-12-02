-- Marketing Brain : les 8 étagères de la présentation (sources, record, goals, judge, change log, moves, learnings, review)
-- Règles : on n'écrase jamais (1 ligne par relevé), des totaux et pas de noms, un cerveau = une activité (adambayar.fr).

-- 1+2. Le registre : chaque chiffre, son jour, sa source, son sujet. Un nouveau relevé = une nouvelle ligne.
create table if not exists metrics (
  id bigserial primary key,
  day date not null,
  source text not null,          -- google_analytics, google_search_console, linkedin, gmail…
  metric text not null,          -- sessions, clicks, impressions, followers, job_interview…
  subject text not null default '',  -- page, requête, post… ('' = total)
  value numeric not null,
  pulled_at timestamptz not null default now()
);
create index if not exists metrics_lookup on metrics (source, metric, subject, day, pulled_at desc);
-- Dernière valeur connue pour chaque chiffre/jour (les anciens relevés restent consultables)
create or replace view metrics_latest as
  select distinct on (source, metric, subject, day) * from metrics
  order by source, metric, subject, day, pulled_at desc;

-- 3. Les objectifs : 3 à 5, chacun avec une cible et une date
create table if not exists goals (
  id bigserial primary key,
  label text not null,
  source text not null, metric text not null,
  period text not null check (period in ('day','week','month')),
  target numeric, due date,
  status text not null default 'active' check (status in ('active','done','dropped')),
  created_at timestamptz not null default now()
);

-- 4. Le juge : l'appel sur chaque chiffre face à sa « semaine normale » (calcul en code, l'IA ne fait qu'écrire la phrase)
create table if not exists judgments (
  id bigserial primary key,
  period_start date not null, period text not null,
  source text not null, metric text not null, subject text not null default '',
  value numeric not null, normal_low numeric, normal_high numeric, baseline_n int,
  verdict text not null check (verdict in ('real','likely','not_clear','too_little_data')),
  direction text check (direction in ('up','down','flat')),
  created_at timestamptz not null default now()
);

-- 5. Le journal des changements : tout ce qui est livré, avec le pari
create table if not exists changes (
  id bigserial primary key,
  shipped_on date not null default current_date,
  channel text not null,          -- site, linkedin, seo…
  what text not null, why text,
  metric text,                    -- le chiffre qu'il doit bouger
  created_at timestamptz not null default now()
);

-- 6. Les moves : proposé → approuvé → livré → vérifié
create table if not exists moves (
  id bigserial primary key,
  proposed_at timestamptz not null default now(),
  change text not null, why_now text,
  source text, metric text, expected_direction text check (expected_direction in ('up','down')),
  check_on date,
  status text not null default 'proposed' check (status in ('proposed','approved','rejected','shipped','checked')),
  verdict text check (verdict in ('real','likely','not_clear','opposite')),
  change_id bigint references changes(id),
  decided_at timestamptz, checked_at timestamptz
);

-- 7. Les apprentissages : résultat → pattern → principe ; retirés, jamais supprimés
create table if not exists learnings (
  id bigserial primary key,
  level text not null check (level in ('result','pattern','principle')),
  statement text not null,
  evidence jsonb not null default '[]',
  status text not null default 'active' check (status in ('active','retired')),
  created_at timestamptz not null default now(), retired_at timestamptz
);

-- 8. Les revues : le rapport du matin et la revue du lundi
create table if not exists reviews (
  id bigserial primary key,
  kind text not null check (kind in ('daily','weekly')),
  period_start date not null,
  body text not null,
  sent_to text, sent_at timestamptz,
  created_at timestamptz not null default now()
);

-- Accès : uniquement côté serveur (service_role). Aucune lecture publique.
alter table metrics enable row level security;
alter table goals enable row level security;
alter table judgments enable row level security;
alter table changes enable row level security;
alter table moves enable row level security;
alter table learnings enable row level security;
alter table reviews enable row level security;
