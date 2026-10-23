#!/usr/bin/env bash
# One-time VM setup (Ubuntu 22.04/24.04). Run as root; safe to re-run.
#   DOMAIN=app.example.com ACME_EMAIL=you@example.com \
#   REPO_URL=git@github.com:iAmServer/dealership.git bash bootstrap-vm.sh
#
# Layout:
#   /opt/dealership/app       git checkout, built and run by the deploy user
#   /opt/dealership/shared    .env (production secrets) and files/ (FILE_STORAGE_DIR)
#   /opt/dealership/services  PostgreSQL + Redis (Docker, bound to 127.0.0.1)
# Web (:3000), API (:3001) and worker run as systemd services; Caddy terminates TLS
# and proxies everything to web, which forwards /api/* to the API.
set -euo pipefail

: "${DOMAIN:?DOMAIN (public hostname, DNS pointing at this VM) is required}"
ACME_EMAIL="${ACME_EMAIL:-}"
REPO_URL="${REPO_URL:-}"
DEPLOY_USER="${DEPLOY_USER:-deploy}"
DEPLOY_SSH_PUBKEY="${DEPLOY_SSH_PUBKEY:-}" # e.g. the CI deploy key, so Actions can SSH in
NODE_MAJOR=22
PNPM_VERSION=10.28.0       # keep in step with "packageManager" in package.json
PLAYWRIGHT_VERSION=1.56.1  # keep in step with playwright-core in apps/worker
APP_ROOT=/opt/dealership
APP_DIR="$APP_ROOT/app"
SHARED_DIR="$APP_ROOT/shared"
SERVICES_DIR="$APP_ROOT/services"
ENV_FILE="$SHARED_DIR/.env"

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

# Deploy user: owns the app, may restart only the app services.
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
$DEPLOY_USER ALL=(root) NOPASSWD: /usr/bin/systemctl restart dealership-api, /usr/bin/systemctl restart dealership-web, /usr/bin/systemctl restart dealership-worker, /usr/bin/systemctl status dealership-*
EOF
chmod 440 /etc/sudoers.d/dealership
visudo -cf /etc/sudoers.d/dealership

mkdir -p "$APP_DIR" "$SHARED_DIR/files" "$SERVICES_DIR"
chown -R "$DEPLOY_USER:$DEPLOY_USER" "$APP_ROOT"
chmod 700 "$SHARED_DIR"
as_deploy corepack prepare "pnpm@$PNPM_VERSION" --activate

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

# PostgreSQL + Redis, published on loopback only (Docker port rules bypass ufw).
cat > "$SERVICES_DIR/docker-compose.yml" <<'EOF'
name: dealership-services

services:
  postgres:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: dealership
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD}
      POSTGRES_DB: dealership
    ports:
      - '127.0.0.1:5432:5432'
    volumes:
      - postgres-data:/var/lib/postgresql/data
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U dealership -d dealership']
      interval: 10s
      timeout: 5s
      retries: 10

  redis:
    image: redis:7-alpine
    restart: unless-stopped
    command: ['redis-server', '--appendonly', 'yes', '--save', '60', '1']
    ports:
      - '127.0.0.1:6379:6379'
    volumes:
      - redis-data:/data
    healthcheck:
      test: ['CMD', 'redis-cli', 'ping']
      interval: 10s
      timeout: 3s
      retries: 5

volumes:
  postgres-data:
  redis-data:
EOF
chown "$DEPLOY_USER:$DEPLOY_USER" "$SERVICES_DIR/docker-compose.yml"
docker compose --project-directory "$SERVICES_DIR" --env-file "$ENV_FILE" up -d --wait

# Headless Chromium for the worker's website crawler: system libraries now, browser for the deploy user.
npx -y "playwright-core@$PLAYWRIGHT_VERSION" install-deps chromium
as_deploy npx -y "playwright-core@$PLAYWRIGHT_VERSION" install chromium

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

# Caddy: HTTPS for $DOMAIN, everything to web. No body limit, so 413s come from the API.
{
  [[ -n "$ACME_EMAIL" ]] && printf '{\n\temail %s\n}\n\n' "$ACME_EMAIL"
  cat <<EOF
$DOMAIN {
	encode zstd gzip
	header {
		Strict-Transport-Security "max-age=31536000; includeSubDomains"
		X-Content-Type-Options nosniff
		-Server
	}
	reverse_proxy 127.0.0.1:3000
}
EOF
} > /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
systemctl enable caddy
systemctl reload caddy || systemctl restart caddy

# Clone the repo if a URL was given and the deploy key is already on GitHub.
if [[ -n "$REPO_URL" && ! -d "$APP_DIR/.git" ]]; then
  as_deploy git clone "$REPO_URL" "$APP_DIR" \
    || echo "Clone failed: add the deploy key below to the repo (Settings → Deploy keys), then re-run." >&2
fi

echo
echo "VM ready. Deploy key for $DEPLOY_USER (add to GitHub → Settings → Deploy keys, read-only):"
cat "/home/$DEPLOY_USER/.ssh/id_ed25519.pub"
echo
echo "Next:"
echo "  1. Fill in API keys in $ENV_FILE (Pinecone and Groq at least)."
echo "  2. As $DEPLOY_USER: bash $APP_DIR/infrastructure/scripts/deploy.sh"
echo "  3. Check https://$DOMAIN"
