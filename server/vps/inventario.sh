#!/usr/bin/env bash
# Levantamento SÓ DE LEITURA da VPS para o deploy do TI QUEST. Não altera nada.
# Não imprime senhas, tokens nem variáveis de ambiente dos containers.
# Uso: bash inventario.sh > inventario.txt   (depois cole o conteúdo para o Claude)
set -u
sec() { printf '\n===== %s =====\n' "$1"; }
has() { command -v "$1" >/dev/null 2>&1; }

sec "Sistema"
. /etc/os-release 2>/dev/null && echo "$PRETTY_NAME"; uname -r
echo "CPUs: $(nproc)"; free -h | sed -n '1,2p'; df -h / | tail -1

sec "Portas abertas (quem escuta)"
ss -ltnp 2>/dev/null | awk 'NR==1 || /LISTEN/' | sed -E 's/users:\(\("([^"]+)".*/\1/'

sec "Docker"
if has docker; then
  docker version --format 'Docker {{.Server.Version}}' 2>/dev/null
  docker compose version 2>/dev/null
  echo "-- containers (nome | imagem | portas | status)"
  docker ps -a --format '{{.Names}} | {{.Image}} | {{.Ports}} | {{.Status}}'
  echo "-- redes"; docker network ls --format '{{.Name}} ({{.Driver}})'
  echo "-- projetos compose"
  docker ps --format '{{.Label "com.docker.compose.project"}} {{.Label "com.docker.compose.project.working_dir"}}' | sort -u
else echo "docker não instalado"; fi

sec "Traefik"
for c in $(docker ps --format '{{.Names}}' 2>/dev/null | grep -i traefik); do
  echo "container: $c"; docker exec "$c" traefik version 2>/dev/null | head -3
  docker inspect "$c" --format '{{range .Config.Cmd}}{{println .}}{{end}}' 2>/dev/null | grep -E -- '--(entrypoints|providers|certificatesresolvers)' | sed -E 's/(email|token|key|password)=.*/\1=[oculto]/I'
done
has traefik && traefik version | head -3

sec "Nginx"
if has nginx; then
  nginx -v 2>&1
  nginx -V 2>&1 | tr ' ' '\n' | grep -E 'http_v2|http_v3|ssl|openssl|OpenSSL' | sort -u
  echo "-- http2 nas configs:"; grep -RnE 'http2|listen .*443' /etc/nginx 2>/dev/null | head -40
  echo "-- server_name:"; grep -RhE '^\s*server_name' /etc/nginx 2>/dev/null | sort -u
  systemctl is-active nginx 2>/dev/null
else echo "nginx não instalado no sistema"; fi
for c in $(docker ps --format '{{.Names}}' 2>/dev/null | grep -i nginx); do echo "container nginx: $c"; docker exec "$c" nginx -v 2>&1; done

sec "Caddy / Certbot"
has caddy && caddy version; has certbot && certbot certificates 2>/dev/null | grep -E 'Certificate Name|Domains|Expiry'
true

sec "Postgres"
has psql && psql --version
systemctl list-units --type=service 2>/dev/null | grep -iE 'postgres' 
for c in $(docker ps --format '{{.Names}} {{.Image}}' 2>/dev/null | grep -iE 'postgres|pgvector|supabase' | awk '{print $1}'); do
  echo "container: $c  imagem: $(docker inspect "$c" --format '{{.Config.Image}}')"
  docker exec "$c" psql -U postgres -Atc 'select version()' 2>/dev/null | head -1
  echo "-- bancos:"; docker exec "$c" psql -U postgres -Atc "select datname from pg_database where not datistemplate" 2>/dev/null
done
if has psql && systemctl is-active postgresql >/dev/null 2>&1; then
  sudo -u postgres psql -Atc 'select version()' 2>/dev/null | head -1
  echo "-- bancos:"; sudo -u postgres psql -Atc "select datname from pg_database where not datistemplate" 2>/dev/null
  echo "-- escuta em:"; sudo -u postgres psql -Atc "show listen_addresses" 2>/dev/null
fi

sec "Node / PM2"
has node && node -v; has pm2 && pm2 ls 2>/dev/null | head -20
true

sec "Firewall"
has ufw && ufw status 2>/dev/null | head -20
true
echo; echo "Fim do inventário."
