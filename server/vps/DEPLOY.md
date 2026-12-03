# Deploy do TI QUEST na VPS (T80)

> **Status:** preparado e testado (API no Postgres 14 e 16, imagem Docker, stack num Swarm de teste com a rede
> `cearagps_net` e o serviço `postgres_postgres`). **Ainda não aplicado na VPS.** Mapa da VPS: [`MAPA_VPS.md`](MAPA_VPS.md).

## Arquitetura

```
Jogo (navegador) ──HTTPS/HTTP2──▶ Traefik (já existe) ──▶ stack tiquest: tiquest_api (8080) ──▶ postgres_postgres (PG 14), banco tiquest
       │  login com a conta do GRTI                               ▲                              ▲
       └─ token do GRTI ──▶ API confere no Auth do GRTI           │                              │ LISTEN/NOTIFY → SSE /api/stream
GRTI (Supabase): chamado fechado + pontuado ──webhook HMAC──▶ https://<dominio>/api/grti/events
```

## Passo a passo (na VPS, como root)

1. **Domínio:** escolher o subdomínio da API (ex.: `api-tiquest.<dominio>`) e criar o registro DNS apontando para a
   VPS. O Traefik emite o certificado sozinho.
2. **Código:** `git clone https://github.com/DevGarb/TI-QUEST.git /opt/ti-quest` (ou `git pull` se já existir).
3. **Banco** (uma vez): `bash /opt/ti-quest/server/vps/criar_banco_swarm.sh`. Ele cria o banco `tiquest` e o usuário
   `tiquest_app` no `postgres_postgres` e mostra o `DATABASE_URL` **uma vez**. Guardar no cofre.
   Confirmar que o `postgres_postgres` está na rede `cearagps_net` (o script mostra o comando). Se não estiver, a stack
   do TI QUEST também entra na rede dele (acrescentar em `tiquest-stack.yml`).
4. **Configuração:** `cp server/api/.env.example server/api/.env` e preencher. O segredo do webhook é gerado com
   `openssl rand -hex 32`. Guardar tudo no cofre. `chmod 600 server/api/.env`.
5. **Subir:** `TIQUEST_API_HOST=api-tiquest.<dominio> bash server/vps/deploy.sh`. Ele constrói a imagem na VPS e faz
   `docker stack deploy`. A API aplica as migrações sozinha. Provas padrão (uma vez):
   `docker exec $(docker ps -q -f name=tiquest_api) node dist/seedExams.js`.
6. **Conferir:** `curl https://api-tiquest.<dominio>/health` → `{"ok":true,...}`.
7. **GRTI:** aplicar `server/grti/0001` e `0002` no Supabase do GRTI (PR no GRTI), criar no Vault
   `tiquest_webhook_url = https://api-tiquest.<dominio>/api/grti/events` e `tiquest_webhook_secret` (= `GRTI_EVENTS_SECRET`),
   definir `go_live_at` e só então `enabled = true`.

## Atualizar

```bash
cd /opt/ti-quest && TIQUEST_API_HOST=api-tiquest.<dominio> bash server/vps/deploy.sh
```

A atualização sobe a versão nova antes de derrubar a antiga e volta sozinha se a nova não ficar saudável.

## Backup

```bash
docker exec $(docker ps -q -f name=postgres_postgres) pg_dump -U postgres -Fc tiquest > /var/backups/tiquest_$(date +%F).dump
```

Agendar diariamente (cron) e copiar para fora da VPS.
