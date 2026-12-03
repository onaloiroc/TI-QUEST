#!/usr/bin/env bash
# Deploy/atualização do TI QUEST na VPS (Swarm). Rodar NA VPS, na raiz do repositório clonado:
#   TIQUEST_API_HOST=api-tiquest.seudominio.com.br bash server/vps/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${TIQUEST_API_HOST:?defina TIQUEST_API_HOST (domínio da API)}"
[ -f server/api/.env ] || { echo "falta server/api/.env (copie de server/api/.env.example)"; exit 1; }
git pull --ff-only
export TAG="$(git rev-parse --short HEAD)"
docker build -f server/api/Dockerfile -t "tiquest-api:${TAG}" .
docker stack deploy --with-registry-auth=false -c server/vps/tiquest-stack.yml tiquest
echo "Implantado tiquest-api:${TAG}. Acompanhe: docker service ps tiquest_api && docker service logs -f tiquest_api"
