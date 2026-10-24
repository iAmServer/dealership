#!/usr/bin/env bash
# Runs ON the VM as the deploy user (over SSH from CI, or manually).
#   REF=<branch, tag or sha> bash /opt/dealership/app/infra/scripts/deploy.sh
# Expects bootstrap-vm.sh to have run: checkout in /opt/dealership/app, secrets in
# /opt/dealership/shared/.env, systemd units and the Caddy drop-in installed.
set -euo pipefail

REF="${REF:-main}"
APP_ROOT="${APP_ROOT:-/opt/dealership}"
APP_DIR="$APP_ROOT/app"
ENV_FILE="$APP_ROOT/shared/.env"
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
cd "$APP_DIR"

# One deploy at a time.
exec 9>"$APP_ROOT/.deploy.lock"
flock -n 9 || { echo "Another deploy is running" >&2; exit 1; }

git fetch --prune --tags origin
if git rev-parse --verify --quiet "origin/$REF" >/dev/null; then
  git checkout --force --detach "origin/$REF"
else
  git checkout --force --detach "$REF"
fi
sha="$(git rev-parse --short=7 HEAD)"
echo "Deploying $sha ($REF)"

# Prisma and the API's dotenv read the repo-root .env.
ln -sf "$ENV_FILE" .env

# Dev dependencies are needed to build, so install before NODE_ENV=production is loaded.
pnpm install --frozen-lockfile

# Next.js bakes NEXT_PUBLIC_* in at build time, so the build sees the production env.
set -a
# shellcheck source=/dev/null
. "$ENV_FILE"
set +a
pnpm build

# Apply any change to infra/services (image bumps, settings) before migrating.
docker compose -f infra/services/docker-compose.yml --env-file "$ENV_FILE" up -d --wait
pnpm db:deploy

for service in api worker web; do
  sudo systemctl restart "dealership-$service"
done
# /etc/caddy/Caddyfile links to infra/proxy/Caddyfile in this checkout.
sudo systemctl reload caddy

# Wait for the API health check and the web server.
for _ in $(seq 1 30); do
  if curl -fsS -o /dev/null http://127.0.0.1:3001/health \
    && curl -fsS -o /dev/null http://127.0.0.1:3000/; then
    echo "Deployed $sha"
    echo "$sha" > "$APP_ROOT/.deployed-sha"
    pnpm store prune >/dev/null
    exit 0
  fi
  sleep 2
done
echo "Not healthy after 60s; check: journalctl -u dealership-api -u dealership-web -n 100" >&2
exit 1
