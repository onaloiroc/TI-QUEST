# Servidor e integração com o GRTI (Etapas C e D)

> **Atualização (T80): o backend roda na VPS**, com API própria (`server/api`, Fastify + Postgres da VPS), login com a
> conta do GRTI e webhook direto do GRTI para a API. Roteiro: [`vps/DEPLOY.md`](vps/DEPLOY.md). A pasta `supabase/`
> abaixo fica como referência da versão anterior (schema no Supabase do GRTI + edge function) e não é mais o caminho.

> **Status: preparado, NÃO aplicado.** Nada aqui foi executado em sistemas reais. Cada passo precisa de
> autorização do gestor e de quem mantém o GRTI, e as credenciais ficam só nos painéis do Supabase e do n8n.

Hoje o jogo roda no navegador (`localStorage`). Para valer de verdade, os itens abaixo precisam de servidor:
pontos do mês lançados pelo Mestre, validação de provas com telemetria, limite diário da caça e os chamados
do GRTI como monstros.

## O que tem aqui

| Arquivo | Para quê |
|---|---|
| `supabase/migrations/0001_tiquest_schema.sql` | Banco do TI QUEST (schema `tiquest`): personagens, ledger, chamados (`tickets`), meses, progresso, bolsa, arsenal, provas, tentativas, batalhas, eventos. Regras de acesso (RLS) e funções que validam as regras no servidor |
| `supabase/functions/grti-events/index.ts` | Função que recebe os eventos do GRTI enviados pelo n8n, confere a assinatura HMAC e grava de forma idempotente |
| `grti/0001_quest_outbox.sql` | Migração para o **Supabase do GRTI**: tabela `quest.outbox`, gatilhos (atribuído, fechado, reaberto) e a leitura incremental `pull_events` |
| `grti/0002_quest_webhook.sql` | **Webhook instantâneo (T47):** gatilho "chamado fechado + pontuado" (manual ou IA) → outbox → POST assinado via `pg_net`; reenvio a cada 2 min (`pg_cron`); liga/desliga e `go_live_at` em `quest.webhook_config` |
| `n8n/grti-to-tiquest.workflow.json` | **Opcional** (reprocessamento): lê a outbox a cada 5 min, assina e envia ao TI QUEST |
| `../src/domain/grtiEvents.ts` | Tradução evento → missão/monstro/XP, com testes (`grtiEvents.test.ts`) e um simulador (`mockGrtiSource`) |

## Ordem para ligar (quando autorizado)

1. **Decidir o projeto Supabase.** Recomendado: o mesmo do GRTI (login único; `admin` da organização T.I = Mestre).
2. **Banco do TI QUEST:** revisar e aplicar `0001_tiquest_schema.sql`; preencher `tiquest.settings` com o
   `organization_id` da T.I; agendar `tiquest.purge_old_telemetry()` (pg_cron, diário).
3. **Provas no servidor:** carregar o banco de provas em `tiquest.exams` **sem respostas** e o gabarito em
   `tiquest.exam_keys` (o jogador nunca recebe o gabarito; a nota é calculada no servidor).
4. **Jogo:** trocar a gravação local por chamadas às funções (`close_month`, `claim_month`, `add_hunt_points`,
   `submit_exam`, `review_exam`, `claim_ticket_xp`), mantendo o `localStorage` como cache. O domínio (`src/domain`) não muda.
5. **GRTI:** em PR separado no GRTI, aplicar `grti/0001_quest_outbox.sql` e `grti/0002_quest_webhook.sql`; criar no Vault `tiquest_webhook_url` e `tiquest_webhook_secret`; definir `go_live_at` (data de início) e só então `enabled = true`.
6. **Função de eventos:** publicar `grti-events` e criar o segredo `GRTI_EVENTS_SECRET` nas variáveis do Supabase.
7. **n8n (opcional):** importar o fluxo; criar no servidor do n8n as variáveis `GRTI_SUPABASE_URL`, `GRTI_SERVICE_ROLE_KEY`,
   `GRTI_ORG_ID`, `TIQUEST_EVENTS_URL` e `GRTI_EVENTS_SECRET`; habilitar `NODE_FUNCTION_ALLOW_BUILTIN=crypto`.
8. **Piloto:** 2 semanas na T.I, comparando o XP gerado com `get_metas_tecnicos` do mês.

## Webhook em tempo real (T47)

```
GRTI: chamado Fechado + pontuação (técnico ou IA)
  └─ gatilho quest.on_ticket_scored → quest.outbox (auditoria) → net.http_post (HMAC, assíncrono)
       └─ edge function grti-events → tiquest.ingest_grti_event → tiquest.tickets (status CLOSED, pontos)
            └─ Realtime (RLS: só o técnico dono) → jogo: monstro aparece no mapa dele na hora
  └─ pg_cron a cada 2 min: quest.retry_webhooks() marca entregas 2xx e reenvia as falhas (até 20 tentativas)
```

No jogo, a assinatura do Realtime fica assim (quando a gravação local for trocada pelo Supabase):

```ts
supabase.channel('meus-chamados')
  .on('postgres_changes', { event: '*', schema: 'tiquest', table: 'tickets', filter: `character_id=eq.${characterId}` },
      ({ new: t }) => useGame.getState().receiveGrtiEvent({
        event_id: `rt:${t.ticket_id}:${t.status}:${t.points}`, event_type: t.status === 'CLOSED' ? 'ticket.scored' : 'ticket.assigned',
        user_id: null, occurred_at: t.closed_at ?? t.updated_at, payload: { ticket_id: t.ticket_id, title_short: t.title_short, category_name: t.category, points: t.points } }))
  .subscribe();
```

**Daqui pra frente:** `go_live_at` existe nos dois lados (`quest.webhook_config` no GRTI e `tiquest.settings`
no TI QUEST). Nada fechado antes dessa data vira monstro. No protótipo, o Console do Mestre → "Webhook do GRTI"
simula o envio.

## Segurança e privacidade (já embutidas)

- **Mínimo de dados:** a outbox envia id, categoria, prioridade, pontos, CSAT e retrabalho. **Não** envia solicitante,
  telefone nem descrição. O título fica desligado por padrão, porque pode conter nome de pessoa.
- **Pontos do mês:** o banco guarda só o número (0 a 21). **Não existe coluna para motivo de ausência.**
- **Telemetria das provas:** só durante a prova, com aviso e aceite; apagada 90 dias depois da validação.
- **Acesso:** dados individuais (XP, pontos, provas) só para a pessoa e o Mestre (RLS). Funções de Mestre conferem
  `is_master()` no servidor.
- **Eventos:** assinatura HMAC com comparação em tempo constante, idempotência por `event_id` e cursor no n8n.
- **Segredos:** nenhum no repositório. Ficam nas variáveis do Supabase e do n8n.

## Limites conhecidos

- O combate roda no navegador: um jogador avançado poderia alterar o cliente. Por isso o servidor limita os pontos
  de habilidade a 30 por dia. O único XP ligado à arena é o do chamado (T45): `claim_ticket_xp` só paga chamado do
  próprio técnico, **fechado e pontuado no GRTI**, uma vez. Burlar o combate só antecipa um XP que já era devido.
- A telemetria das provas é um indício, não uma prova: o jogo não vê celular nem outro computador.
