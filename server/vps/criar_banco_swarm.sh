#!/usr/bin/env bash
# Cria o banco `tiquest` e o usuário restrito no Postgres 14 compartilhado da VPS (serviço postgres_postgres). Uma vez só.
# A senha gerada aparece UMA vez: guarde no cofre e no DATABASE_URL de server/api/.env.
set -euo pipefail
cd "$(dirname "$0")"
PG="$(docker ps -q -f name=postgres_postgres | head -1)"
[ -n "$PG" ] || { echo "container postgres_postgres não encontrado"; exit 1; }
SENHA="$(openssl rand -hex 24)"
docker exec -i "$PG" psql -U postgres -v ON_ERROR_STOP=1 -v senha="'${SENHA}'" < criar_banco.sql
echo
echo "Banco criado. DATABASE_URL=postgres://tiquest_app:${SENHA}@postgres_postgres:5432/tiquest"
echo "(o host 'postgres_postgres' vale se o serviço estiver na rede cearagps_net; confira com:"
echo "  docker service inspect postgres_postgres --format '{{range .Spec.TaskTemplate.Networks}}{{.Target}} {{end}}')"
