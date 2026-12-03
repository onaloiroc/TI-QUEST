# Mapa da VPS (inventário de 02/12/2026)

Levantado com `inventario.sh` (só leitura). Sem segredos neste arquivo.

## Como os serviços rodam

| Camada | O que existe |
|---|---|
| Sistema | Ubuntu 24.04.3, 8 CPUs, 31 GB de RAM (~17 GB em uso), disco 387 GB (13% usado) |
| Orquestração | **Docker 28.4 em modo Swarm** (stacks; portas 2377/7946). Portainer (`portainer_portainer`) administra as stacks |
| Borda (HTTPS) | **Traefik v2.11.2** (`traefik_traefik`), portas 80/443, provider Docker em swarm, rede `cearagps_net`, entrypoint `websecure`, certificados Let's Encrypt pelo resolver `letsencryptresolver`. HTTP→HTTPS redirecionado |
| Nginx | **Não está instalado no sistema.** Só um container interno `painel-vps_proxy` (`nginx:1.27-alpine`), atrás do Traefik |
| Fora do Docker | PM2 (Node 22.19): `app`, `integration-app-db`, `painel-vps`, `protrack-server`, `protrack-worker` (portas 3000, 3100, 4777) |
| Postgres | Todos em containers: `postgres_postgres` (**PG 14**, compartilhado: evolution, n8n_queue, typebot, painel_gramos_rh, nps_geral, motoloc, oficina, protrack-alert, estoque-ti), `ramos-finance-db_postgres` (PG 17), `frotas_db` (PG 17.10), `pgvector_pgvector` (PG 16, chatwoot), `openclaw_postgres` (PG 15) |
| Outros | n8n 2.9.2 (editor, webhooks, 6 workers), Chatwoot 4.1, Evolution API, WAHA, MinIO, Redis, OpenClaw, Frotas (GoTrue + PostgREST) |

## Onde o TI QUEST entra (T80)

- **Proxy:** o **Traefik** que já existe. Ele já entrega **HTTP/2** no 443 (ativado por padrão com TLS). Não é preciso
  pôr um Nginx na frente; isso só somaria mais uma peça para manter atualizada.
- **Banco:** um banco novo `tiquest`, com usuário próprio, no **Postgres 14 compartilhado** (`postgres_postgres`).
  A API foi testada no PG 14 e no 16.
- **Aplicação:** stack `tiquest` no Swarm (`tiquest-stack.yml`), na rede `cearagps_net`.

## Pontos de atenção de segurança (encontrados no inventário)

1. **Bancos expostos na internet.** O `postgres_postgres` publica `0.0.0.0:5433`, o `ramos-finance-db` publica
   `0.0.0.0:5434` e o Swarm publica algo em `*:5432`. Portas publicadas pelo Docker **passam por fora do UFW**.
   Recomendação: remover a publicação dessas portas (os serviços conversam pela rede overlay) ou restringir por IP.
2. **Firewall praticamente aberto.** O UFW tem `Anywhere ALLOW Anywhere` (IPv4 e IPv6), o que libera tudo o que não
   foi negado antes. Recomendação: política padrão de entrada `deny`, liberando só 22 (de preferência por IP),
   80 e 443, e entender o que usa a porta 12021.
3. **Traefik v2.11.2** é de abril de 2024. Houve correções de segurança em versões 2.11 posteriores. Recomendação:
   atualizar para a última 2.11.x (mesma configuração) e planejar a migração para a v3.
4. **Nginx do painel** (`nginx:1.27-alpine`): atualizar a imagem para a versão estável mais recente publicada em
   nginx.org e acompanhar os avisos de segurança. Ele fica atrás do Traefik, então o HTTP/2 da borda é o do Traefik.
5. **Imagens com `:latest`** (Evolution, Portainer, WAHA, MinIO, Redis): fixar versões para atualizar de forma controlada.
6. **SSH de root com senha** (pelo cofre): preferir chave SSH e desativar o login de root por senha.

Nada disso foi alterado: são recomendações para decidir com calma, uma por vez, fora do horário de pico.
