-- ============================================================================
-- TI QUEST — banco no Postgres da VPS (T80). Substitui server/supabase/migrations/0001 (que dependia do
-- Supabase: auth.uid(), RLS por papel e Realtime).
--
-- Quem acessa: SÓ a API (server/api), com o usuário `tiquest_app`. O navegador nunca fala com o banco.
-- Por isso as permissões (jogador lê só o que é seu; Mestre lê tudo) são conferidas na API, e as regras
-- sensíveis (XP, pontos do mês, provas, limite diário) só mudam por rotas que validam tudo.
--
-- Mantido da versão anterior: pontos do mês guardam só o número (sem coluna de motivo de ausência);
-- telemetria das provas apagada 90 dias após a validação; gabarito nunca sai para o jogador.
-- ============================================================================

create schema if not exists tiquest;
set search_path = tiquest;

-- Configuração (uma linha). A API preenche a partir das variáveis de ambiente ao subir.
create table settings (
  id boolean primary key default true check (id),
  organization_id uuid,                                  -- organização T.I no GRTI
  go_live_at timestamptz not null default now()          -- T47: eventos anteriores são ignorados
);
insert into settings default values;

-- ───────────────────────── personagens e XP ─────────────────────────
create table characters (
  id text primary key,
  user_id uuid unique,                                   -- usuário do GRTI (Supabase Auth do GRTI)
  display_name text not null check (length(trim(display_name)) > 0),
  job_title text not null default '',
  class_id text not null,
  avatar_id text not null default 'av_bot',
  weapon text,
  appearance jsonb,
  title text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table xp_ledger (
  id text primary key,
  character_id text not null references characters (id),
  source_type text not null check (source_type in ('QUEST', 'CHECKLIST', 'SEASON', 'ADJUSTMENT')),
  source_id text not null,
  amount int not null check (amount <> 0),
  reason text not null check (length(trim(reason)) > 0),
  approved_by text,
  granted_at timestamptz not null default now(),
  unique (character_id, source_type, source_id),
  check (source_type not in ('QUEST', 'ADJUSTMENT') or approved_by is not null)
);

-- ───────────────────────── mês, progresso, bolsa ─────────────────────────
create table month_grants (
  id text primary key,
  character_id text not null references characters (id),
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  points int not null check (points between 0 and 21),
  granted_by uuid not null,
  granted_at timestamptz not null default now(),
  claimed_at timestamptz,
  unique (character_id, month)
);

create table progress (
  character_id text primary key references characters (id),
  skill_points int not null default 0 check (skill_points >= 0),
  skill_progress numeric not null default 0,
  hunt_date date,
  hunt_points int not null default 0,
  data jsonb not null default '{}'                      -- atributos, níveis de habilidade etc. (evolui sem migração)
);

create table wallets (
  character_id text primary key references characters (id),
  gold int not null default 50 check (gold >= 0),
  items jsonb not null default '{"pocao_vida":3,"pocao_mana":3,"elixir":0}'
);

-- ───────────────────────── provas ─────────────────────────
-- `questions` guarda o gabarito; a API remove as respostas antes de mandar para o jogador.
create table exams (
  id text primary key,
  track text not null,
  tier int not null check (tier between 1 and 5),
  title text not null,
  study text not null default '',
  questions jsonb not null,
  block_paste boolean not null default false,
  custom boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now()
);

create table exam_attempts (
  id uuid primary key default gen_random_uuid(),
  character_id text not null references characters (id),
  exam_id text not null references exams (id),
  answers jsonb not null,
  auto_score numeric not null,
  status text not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'REJECTED', 'RETRY')),
  telemetry jsonb,
  created_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  note text
);
create unique index exam_one_pending on exam_attempts (character_id, exam_id) where status = 'PENDING';

-- ───────────────────────── GRTI: eventos e chamados ─────────────────────────
create table events_inbox (
  event_id text primary key,
  event_type text not null,
  payload jsonb not null,
  received_at timestamptz not null default now()
);

-- Chamado = monstro (T45/T47). CLOSED + pontos = acordado (vale XP); OPEN = adormecido (treino).
create table tickets (
  ticket_id text primary key,
  character_id text not null references characters (id),
  title_short text,
  category text,
  status text not null check (status in ('OPEN', 'CLOSED')),
  points int check (points >= 0),
  closed_at timestamptz,
  updated_at timestamptz not null default now()
);
create index tickets_by_character on tickets (character_id);

-- Tempo real: cada mudança de chamado avisa a API (LISTEN tiquest_tickets), que repassa por SSE só ao dono.
create function notify_ticket() returns trigger language plpgsql as $$
begin
  perform pg_notify('tiquest_tickets', json_build_object('character_id', new.character_id, 'ticket_id', new.ticket_id)::text);
  return new;
end $$;
create trigger tickets_notify after insert or update on tickets for each row execute function notify_ticket();
