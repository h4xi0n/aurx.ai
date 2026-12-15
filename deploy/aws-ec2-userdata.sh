#!/usr/bin/env bash
set -euo pipefail

# Aurx All-in-One AWS EC2 Bootstrap Script (Ubuntu 24.04 LTS)
# Target: t3.small / ap-southeast-2 (or any Ubuntu 24.04 x86_64/arm64 instance)
exec > >(tee -a /var/log/aurx-userdata.log) 2>&1

REPO_URL="https://github.com/h4xi0n/aurx-chat-agent.git"
APP_DIR="/opt/aurx"
DATA_DIR="/var/lib/aurx"
ENV_DIR="/etc/aurx"
ENV_FILE="${ENV_DIR}/server.env"

echo "[aurx-userdata] Starting bootstrap at $(date -Is)"

export DEBIAN_FRONTEND=noninteractive

apt-get update -y
apt-get install -y --no-install-recommends \
  ca-certificates \
  curl \
  debian-archive-keyring \
  debian-keyring \
  git \
  gnupg \
  openssl \
  apt-transport-https

# 1. Install Node.js 22 LTS
if ! command -v node >/dev/null 2>&1 || [[ "$(node -v)" != v22.* ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

# 2. Install pnpm via Corepack
corepack enable
corepack prepare pnpm@9.15.4 --activate

# 3. Install Caddy (official apt repository)
if ! command -v caddy >/dev/null 2>&1; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
    | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
    | tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  chmod o+r /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi

# 4. Create dedicated unprivileged system user and persistent data directory
if ! id -u aurx >/dev/null 2>&1; then
  useradd --system --no-create-home --shell /usr/sbin/nologin aurx
fi

mkdir -p "${DATA_DIR}" "${ENV_DIR}"
chown -R aurx:aurx "${DATA_DIR}"
chmod 750 "${DATA_DIR}"

# 5. Clone and build Aurx monorepo
if [[ ! -d "${APP_DIR}/.git" ]]; then
  git clone --depth 1 "${REPO_URL}" "${APP_DIR}"
else
  git -C "${APP_DIR}" pull --ff-only
fi

cd "${APP_DIR}"
pnpm install --frozen-lockfile
pnpm -r build
chown -R aurx:aurx "${APP_DIR}"

# 6. Generate secure random RBAC tokens, encryption key, and server environment file (idempotent)
if [[ ! -f "${ENV_FILE}" ]]; then
  STAFF_TOKEN="$(openssl rand -hex 32)"
  ADMIN_TOKEN="$(openssl rand -hex 32)"
  ENCRYPTION_KEY="$(openssl rand -hex 32)"

  cat > "${ENV_FILE}" <<EOF
# Aurx Server Production Environment
PORT=8787
AURX_DEFAULT_PROVIDER=mock
AURX_FALLBACK_PROVIDER=mock
AURX_DOMAIN_PRESET=engineering
AURX_STORAGE_DRIVER=sqlite
AURX_SQLITE_PATH=${DATA_DIR}/aurx.db
AURX_STORE_PATH=${DATA_DIR}/aurx-store.json
# Allow cross-origin requests from GitHub Pages (wildcard subdomain); append custom HTTPS origin if needed
AURX_CORS_ORIGINS=https://*.github.io

# Generated RBAC tokens and CredentialVault key (keep secret)
AURX_STAFF_TOKEN=${STAFF_TOKEN}
AURX_ADMIN_TOKEN=${ADMIN_TOKEN}
AURX_ENCRYPTION_KEY=${ENCRYPTION_KEY}

# Optional LLM Provider API Keys (uncomment NVIDIA_API_KEY and restart aurx-server to auto-enable nvidia-nim)
# OPENAI_API_KEY=
# AURX_OPENAI_MODEL=gpt-4o-mini
# ANTHROPIC_API_KEY=
# AURX_ANTHROPIC_MODEL=claude-3-7-sonnet-20250219
# GEMINI_API_KEY=
# AURX_GEMINI_MODEL=gemini-2.5-flash
# NVIDIA_API_KEY=
# AURX_NIM_BASE_URL=https://integrate.api.nvidia.com/v1
# AURX_NIM_MODEL=nvidia/nemotron-3.5-lightning-30b-a3b
# AURX_NIM_EMBED_MODEL=nvidia/nemotron-3.5-embed-1b
EOF

  chown root:root "${ENV_FILE}"
  chmod 600 "${ENV_FILE}"
fi

# 7. Pre-seed AURX.AI knowledge base into SQLite vector DB
AURX_STORAGE_DRIVER=sqlite AURX_SQLITE_PATH="${DATA_DIR}/aurx.db" pnpm --filter @aurx/server seed:kb
chown -R aurx:aurx "${DATA_DIR}"

# 7. Install systemd service and Caddyfile
install -m 644 "${APP_DIR}/deploy/aurx-server.service" /etc/systemd/system/aurx-server.service
install -m 644 "${APP_DIR}/deploy/Caddyfile" /etc/caddy/Caddyfile

# 8. Enable and start services
systemctl daemon-reload
systemctl enable aurx-server
systemctl restart aurx-server
systemctl enable caddy
systemctl restart caddy

echo "[aurx-userdata] Bootstrap complete at $(date -Is)"
