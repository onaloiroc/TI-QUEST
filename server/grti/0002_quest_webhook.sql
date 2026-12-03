-- ============================================================================
-- GRTI → TI QUEST: WEBHOOK INSTANTÂNEO (T47). NÃO APLICADO. Aplicar no Supabase do GRTI depois da 0001,
-- por quem mantém o GRTI, em PR separado.
--
-- No instante em que um chamado FECHADO recebe (ou muda) a pontuação, seja manual, seja pela IA,
-- o gatilho grava o evento na outbox e já faz o POST assinado (HMAC-SHA256) para a API do TI QUEST na VPS
-- `grti-events` do TI QUEST, pelo pg_net (assíncrono: nunca trava nem desfaz a gravação do chamado).
-- Se o TI QUEST estiver fora, o pg_cron reenvia a cada 2 minutos o que não teve resposta 2xx.
-- A outbox continua sendo a fonte da verdade (auditoria e reenvio). O fluxo do n8n vira opcional.
--
-- Segredos: URL e segredo HMAC ficam no Supabase Vault (nunca no repositório):
--   select vault.create_secret('https://<dominio-da-api-na-vps>/api/grti/events', 'tiquest_webhook_url');   -- T80: API na VPS
--   select vault.create_secret('<segredo igual ao GRTI_EVENTS_SECRET do .env da API>', 'tiquest_webhook_secret');
-- ============================================================================
create extension if not exists pg_net;
create extension if not exists pgcrypto;
create extension if not exists pg_cron;

-- Liga/desliga e início "daqui pra frente": chamados fechados antes de go_live_at não geram eventos.
create table if not exists quest.webhook_config (
  id boolean primary key default true check (id),
  enabled boolean not null default false,       -- ligar só depois de testar com o Mestre
  go_live_at timestamptz not null default now()
);
insert into quest.webhook_config default values on conflict do nothing;

alter table quest.outbox add column if not exists request_id bigint;      -- id do pg_net
alter table quest.outbox add column if not exists attempts int not null default 0;
alter table quest.outbox add column if not exists delivered_at timestamptz;

-- Pontuação do chamado: a mesma regra do fechamento (0001) — nota da categoria, ou story points em Projeto.
create or replace function quest.ticket_points(t public.tickets) returns int
language sql stable set search_path = public as $$
  select coalesce(
    (select c.score from categories c where c.id = t.category_id),
    case when t.type = 'Projeto' then t.story_points end,
    0)::int
$$;

-- Envia um evento da outbox (POST assinado). Retorna o id da requisição do pg_net.
create or replace function quest.deliver(_id bigint) returns bigint
language plpgsql security definer set search_path = quest, public as $$
declare
  ev quest.outbox; body text; url text; secret text; rid bigint;
begin
  select * into ev from quest.outbox where id = _id;
  if not found or ev.delivered_at is not null then return null; end if;
  select decrypted_secret into url from vault.decrypted_secrets where name = 'tiquest_webhook_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'tiquest_webhook_secret';
  if url is null or secret is null then return null; end if;
  body := jsonb_build_object('event_id', ev.event_id, 'event_type', ev.event_type, 'user_id', ev.user_id,
                             'occurred_at', ev.occurred_at, 'payload', ev.payload)::text;
  select net.http_post(
    url := url,
    body := body::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-signature', 'sha256=' || encode(hmac(body, secret, 'sha256'), 'hex')),
    timeout_milliseconds := 5000
  ) into rid;
  update quest.outbox set request_id = rid, attempts = attempts + 1 where id = _id;
  return rid;
end $$;
-- O corpo assinado é o texto de um jsonb (já normalizado); o pg_net envia esse mesmo texto, então a edge
-- function confere o HMAC sobre o corpo bruto recebido, byte a byte.

-- Gatilho: chamado fechado + pontuado (ou pontuação alterada depois do fechamento) → evento ticket.scored.
create or replace function quest.on_ticket_scored() returns trigger
language plpgsql security definer set search_path = public, quest as $$
declare cfg quest.webhook_config; pts int; old_pts int; oid bigint;
begin
  select * into cfg from quest.webhook_config;
  if not found or not cfg.enabled then return new; end if;
  if new.status <> 'Fechado' or new.assigned_to is null then return new; end if;
  if coalesce(new.closed_at, now()) < cfg.go_live_at then return new; end if;   -- daqui pra frente
  pts := quest.ticket_points(new);
  if pts <= 0 then return new; end if;                                            -- ainda sem pontuação
  old_pts := case when tg_op = 'UPDATE' and old.status = 'Fechado' then quest.ticket_points(old) else null end;
  if old_pts is not distinct from pts then return new; end if;                    -- nada mudou
  insert into quest.outbox (event_id, event_type, organization_id, user_id, payload)
  values ('ticket:'||new.id||':scored:'||pts, 'ticket.scored', new.organization_id, new.assigned_to,
          quest.ticket_meta(new) || jsonb_build_object('points', pts))
  on conflict (event_id) do nothing
  returning id into oid;
  if oid is not null then perform quest.deliver(oid); end if;
  return new;
end $$;

drop trigger if exists quest_ticket_scored on public.tickets;
-- category_id e story_points cobrem a pontuação manual e a da IA (que classifica a categoria ao fechar).
create trigger quest_ticket_scored after insert or update of status, category_id, story_points, assigned_to on public.tickets
for each row execute function quest.on_ticket_scored();

-- Confirma entregas e reenvia o que falhou (pg_net guarda as respostas por ~6 h em net._http_response).
create or replace function quest.retry_webhooks() returns int
language plpgsql security definer set search_path = quest, public as $$
declare r record; n int := 0;
begin
  update quest.outbox o set delivered_at = now()
  from net._http_response h
  where o.request_id = h.id and o.delivered_at is null and h.status_code between 200 and 299;
  for r in
    select o.id from quest.outbox o
    left join net._http_response h on h.id = o.request_id
    where o.event_type = 'ticket.scored' and o.delivered_at is null and o.attempts < 20
      and (o.request_id is null or h.status_code is null and o.occurred_at < now() - interval '2 minutes'
           or h.status_code not between 200 and 299)
    order by o.id limit 100
  loop
    perform quest.deliver(r.id);
    n := n + 1;
  end loop;
  return n;
end $$;

select cron.schedule('tiquest-webhook-retry', '*/2 * * * *', $$select quest.retry_webhooks()$$);

revoke all on function quest.deliver(bigint), quest.retry_webhooks() from public, anon, authenticated;
