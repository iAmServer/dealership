#!/usr/bin/env bash
# One-time VM setup (Ubuntu 22.04/24.04). Run as root; safe to re-run.
#   DOMAIN=app.example.com ACME_EMAIL=you@example.com \
#   REPO_URL=git@github.com:iAmServer/dealership.git bash bootstrap-vm.sh
#
# The first run stops after printing a deploy key if the repo can't be cloned yet:
# add the key on GitHub (Settings → Deploy keys, read-only) and run it again.
#
# Layout:
#   /opt/dealership/app     git checkout, built and run by the deploy user
#   /opt/dealership/shared  .env (production secrets) and files/ (FILE_STORAGE_DIR)
# PostgreSQL + Redis run from infra/services (Docker, bound to 127.0.0.1). Web (:3000), API (:3001)
# and worker run as systemd services. Caddy uses infra/proxy/Caddyfile to terminate TLS and
# proxy everything to web, which forwards /api/* to the API.
set -euo pipefail

: "${DOMAIN:?DOMAIN (public hostname, DNS pointing at this VM) is required}"
: "${ACME_EMAIL:?ACME_EMAIL (contact for the TLS certificate) is required}"
REPO_URL="${REPO_URL:-}"
DEPLOY_USER="${DEPLOY_USER:-deploy}"
DEPLOY_SSH_PUBKEY="${DEPLOY_SSH_PUBKEY:-}" # e.g. the CI deploy key, so Actions can SSH in
NODE_MAJOR=22
APP_ROOT=/opt/dealership
APP_DIR="$APP_ROOT/app"
SHARED_DIR="$APP_ROOT/shared"
ENV_FILE="$SHARED_DIR/.env"
SERVICES_COMPOSE="$APP_DIR/infra/services/docker-compose.yml"

[[ $EUID -eq 0 ]] || { echo "Run as root" >&2; exit 1; }
export DEBIAN_FRONTEND=noninteractive
as_deploy() { sudo -u "$DEPLOY_USER" -H env COREPACK_ENABLE_DOWNLOAD_PROMPT=0 "$@"; }

# Base packages and automatic security updates.
apt-get update
apt-get install -y ca-certificates curl gnupg git ufw openssl sudo unattended-upgrades \
  debian-keyring debian-archive-keyring apt-transport-https
dpkg-reconfigure -f noninteractive unattended-upgrades

# Swap: `next build` needs more memory than a small VM has.
if [[ -z "$(swapon --show)" ]] && (($(free -m | awk '/^Mem:/ {print $2}') < 4096 )); then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# Docker (PostgreSQL + Redis only; the apps run on the host).
if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sh
fi

# Node.js + pnpm (via corepack).
if ! node --version 2>/dev/null | grep -q "^v$NODE_MAJOR\."; then
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
  apt-get install -y nodejs
fi
corepack enable

# Caddy (automatic HTTPS).
if ! command -v caddy >/dev/null; then
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key \
    | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt \
    > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update
  apt-get install -y caddy
fi

# Only SSH and HTTP(S) are reachable; web, API, Postgres and Redis listen on 127.0.0.1.
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

# Key-only SSH, but only once root can already log in with a key.
if [[ -s /root/.ssh/authorized_keys ]]; then
  cat > /etc/ssh/sshd_config.d/10-dealership.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
EOF
  systemctl reload ssh 2>/dev/null || systemctl reload sshd
fi

# Deploy user: owns the app, may restart only the app services and reload Caddy.
id "$DEPLOY_USER" >/dev/null 2>&1 || useradd --create-home --groups docker --shell /bin/bash "$DEPLOY_USER"
usermod -aG docker "$DEPLOY_USER"
install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh"
if [[ -n "$DEPLOY_SSH_PUBKEY" ]]; then
  touch "/home/$DEPLOY_USER/.ssh/authorized_keys"
  grep -qxF "$DEPLOY_SSH_PUBKEY" "/home/$DEPLOY_USER/.ssh/authorized_keys" \
    || echo "$DEPLOY_SSH_PUBKEY" >> "/home/$DEPLOY_USER/.ssh/authorized_keys"
  chown "$DEPLOY_USER:$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh/authorized_keys"
  chmod 600 "/home/$DEPLOY_USER/.ssh/authorized_keys"
fi
# Read-only GitHub deploy key for cloning a private repo.
[[ -f "/home/$DEPLOY_USER/.ssh/id_ed25519" ]] \
  || as_deploy ssh-keygen -t ed25519 -N '' -C "$DEPLOY_USER@$DOMAIN" -f "/home/$DEPLOY_USER/.ssh/id_ed25519" -q
as_deploy bash -c 'ssh-keyscan -t ed25519 github.com >> ~/.ssh/known_hosts 2>/dev/null; sort -u -o ~/.ssh/known_hosts ~/.ssh/known_hosts'
cat > /etc/sudoers.d/dealership <<EOF
$DEPLOY_USER ALL=(root) NOPASSWD: /usr/bin/systemctl restart dealership-api, /usr/bin/systemctl restart dealership-web, /usr/bin/systemctl restart dealership-worker, /usr/bin/systemctl reload caddy, /usr/bin/systemctl status dealership-*
EOF
chmod 440 /etc/sudoers.d/dealership
visudo -cf /etc/sudoers.d/dealership

mkdir -p "$APP_DIR" "$SHARED_DIR/files"
chown -R "$DEPLOY_USER:$DEPLOY_USER" "$APP_ROOT"
chmod 700 "$SHARED_DIR"

# Production .env, generated once. Secrets are never overwritten on a re-run.
if [[ ! -f "$ENV_FILE" ]]; then
  pg_password="$(openssl rand -hex 24)"
  cat > "$ENV_FILE" <<EOF
NODE_ENV=production
POSTGRES_PASSWORD=$pg_password
DATABASE_URL=postgresql://dealership:$pg_password@127.0.0.1:5432/dealership
REDIS_URL=redis://127.0.0.1:6379
JWT_SECRET=$(openssl rand -base64 48 | tr -d '\n')
SECRETS_MASTER_KEYS=k1:$(openssl rand -base64 32)
SECRETS_ACTIVE_KEY_ID=k1
FILE_STORAGE_DIR=$SHARED_DIR/files
CRAWLER_DELAY_MS=1000
CRAWLER_ALLOW_PRIVATE_HOSTS=false
API_URL=http://127.0.0.1:3001
PUBLIC_API_URL=https://$DOMAIN/api
NEXT_PUBLIC_API_URL=https://$DOMAIN/api

# Fill these in before the first deploy (the API refuses to start in production without Pinecone).
OPENAI_API_KEY=
PINECONE_API_KEY=
PINECONE_INDEX=
PINECONE_NAMESPACE=
EMBEDDINGS_PROVIDER=
GROQ_API_KEY=
AI_MODEL=openai/gpt-oss-120b
AI_MODEL_MODE=single
AI_BACKUP_MODEL=
AI_TEMPERATURE=0.2
AI_MAX_OUTPUT_TOKENS=800
TWILIO_ACCOUNT_SID=
TWILIO_AUTH_TOKEN=
INBOUND_SMS_SECRET=
SMTP_URL=
EMAIL_FROM=no-reply@$DOMAIN
EOF
  chown "$DEPLOY_USER:$DEPLOY_USER" "$ENV_FILE"
  chmod 600 "$ENV_FILE"
fi

# Checkout: everything below reads its config from the repo.
if [[ ! -d "$APP_DIR/.git" ]]; then
  if [[ -z "$REPO_URL" ]] || ! as_deploy git clone "$REPO_URL" "$APP_DIR"; then
    echo >&2
    echo "Can't clone the repo yet. Add this deploy key on GitHub (Settings → Deploy keys, read-only):" >&2
    cat "/home/$DEPLOY_USER/.ssh/id_ed25519.pub" >&2
    echo "Then re-run with REPO_URL set." >&2
    exit 1
  fi
fi

# pnpm at the version in package.json "packageManager".
as_deploy bash -c "cd $APP_DIR && corepack install"

# PostgreSQL + Redis.
docker compose -f "$SERVICES_COMPOSE" --env-file "$ENV_FILE" up -d --wait

# Headless Chromium for the worker's website crawler: system libraries now, browser for the deploy user.
playwright_version="$(node -p "require('$APP_DIR/apps/worker/package.json').dependencies['playwright-core']")"
npx -y "playwright-core@$playwright_version" install-deps chromium
as_deploy npx -y "playwright-core@$playwright_version" install chromium

# App services. Built by the deploy step; enabled here, started once a build exists.
write_unit() {
  local name="$1" dir="$2" exec="$3"
  cat > "/etc/systemd/system/dealership-$name.service" <<EOF
[Unit]
Description=Dealership $name
After=network-online.target docker.service
Wants=network-online.target

[Service]
User=$DEPLOY_USER
Group=$DEPLOY_USER
WorkingDirectory=$APP_DIR/$dir
EnvironmentFile=$ENV_FILE
ExecStart=$exec
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full

[Install]
WantedBy=multi-user.target
EOF
}
write_unit api apps/api '/usr/bin/node dist/main.js'
write_unit worker apps/worker '/usr/bin/node dist/main.js'
write_unit web apps/web '/usr/bin/node node_modules/next/dist/bin/next start --port 3000 --hostname 127.0.0.1'
systemctl daemon-reload
systemctl enable dealership-api dealership-worker dealership-web

# Caddy: config from the checkout, DOMAIN and ACME_EMAIL from a drop-in.
mkdir -p /etc/systemd/system/caddy.service.d
cat > /etc/systemd/system/caddy.service.d/dealership.conf <<EOF
[Service]
Environment=DOMAIN=$DOMAIN
Environment=ACME_EMAIL=$ACME_EMAIL
EOF
ln -sfn "$APP_DIR/infra/proxy/Caddyfile" /etc/caddy/Caddyfile
DOMAIN="$DOMAIN" ACME_EMAIL="$ACME_EMAIL" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
systemctl daemon-reload
systemctl enable caddy
systemctl restart caddy

echo
echo "VM ready."
echo "Next:"
echo "  1. Fill in API keys in $ENV_FILE (Pinecone and Groq at least)."
echo "  2. As $DEPLOY_USER: bash $APP_DIR/infra/scripts/deploy.sh"
echo "  3. Check https://$DOMAIN"
