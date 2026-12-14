# AURX.AI — Enterprise Self-Hosted Deployment Guide

This guide covers deploying **AURX.AI Engineering Intelligence Platform** in production on a self-hosted Linux host, VPC, or air-gapped environment using `docker-compose.yml`, `Dockerfile.server`, and `Dockerfile.web`.

---

## 1. Architecture & Container Topology

The production Compose stack runs two hardened, unprivileged containers backed by a persistent local volume:

| Service | Dockerfile | Runtime Base | Port | Role |
|---|---|---|---|---|
| `aurx-server` | `Dockerfile.server` | `node:22-alpine` (UID/GID `10001:10001`) | `127.0.0.1:8787` | Hono REST + SSE API (`/api/v1/*`), `SqliteHybridStore` (WAL + FTS5), `SyncOrchestrator`, `CredentialVault` (AES-256-GCM) |
| `aurx-web` | `Dockerfile.web` | `nginxinc/nginx-unprivileged:1.27-alpine` (UID `101`) | `${WEB_PORT:-3000}:8080` | Static `@aurx/web` SPA (`/` marketing + `/app/*` workspace) + `/api/` reverse proxy to `aurx-server:8787` with `proxy_buffering off` for SSE |

Both containers enforce:
- `cap_drop: [ALL]`
- `security_opt: [no-new-privileges:true]`
- `restart: unless-stopped`
- Persistent Docker volume `aurx_data` mounted at `/data` inside `aurx-server`.

---

## 2. Quickstart (Production Docker Compose)

### Step 1: Clone & Configure Environment
```bash
cp .env.example .env
```

Generate strong production secrets before starting:
```bash
# 32-byte hex encryption key for AES-256-GCM CredentialVault
openssl rand -hex 32

# Admin and Staff RBAC bearer tokens
openssl rand -hex 24
openssl rand -hex 24

# GitHub Webhook HMAC-SHA256 secret
openssl rand -hex 24
```

### Step 2: Required Production Environment Variables
In `NODE_ENV=production` (the default inside `Dockerfile.server`), the server enforces strict security checks on startup:

| Variable | Required in Prod? | Description |
|---|---|---|
| `AURX_ENCRYPTION_KEY` | **Yes (Fatal if missing/default)** | 32-byte hex (64 hex chars), base64, or passphrase used by `CredentialVault` (`apps/server/src/security/credentialVault.ts`) to encrypt GitHub/Google Drive OAuth tokens at rest using AES-256-GCM. Startup throws `CredentialVaultError` if unset in production. |
| `AURX_ADMIN_TOKEN` | **Yes** (unless `aurx_live_` API keys are provisioned) | Bearer token granting `admin` / `owner` access across `/api/v1/*`. Verified via constant-time SHA-256 comparison (`apps/server/src/middleware/auth.ts`). |
| `AURX_STAFF_TOKEN` | Recommended | Bearer token granting `staff` / `engineer` access (`internal` docs & project queries). |
| `AURX_ALLOW_INSECURE_DEV_AUTH` | Leave unset / `false` | **Never** set to `true` in production; only for local dev without tokens. |
| `AURX_STORAGE_DRIVER` | `sqlite` (default) | Uses `SqliteHybridStore` (`node:sqlite` `DatabaseSync` + `FTS5` + WAL). |
| `AURX_SQLITE_PATH` | `/data/aurx.db` | Path inside the `aurx_data` volume. |
| `AURX_DOMAIN_PRESET` | `engineering` (default) | Keeps healthcare triage/PHI rules gated to `healthcare`; `redactSecrets()` and `scanOutputLeakage()` remain active across all presets. |
| `AURX_PLAN_TIER` | `developer` \| `team` \| `enterprise` | Sets default `DEFAULT_PLAN_LIMITS` tier for `UsageMeterService`. |
| `AURX_GITHUB_WEBHOOK_SECRET` | Required for GitHub webhooks | HMAC-SHA256 secret verified against `X-Hub-Signature-256` on `POST /api/v1/webhooks/github` (`apps/server/src/routes/webhooks.ts`). |
| `AURX_GOOGLE_CLIENT_ID` | Required for Google Drive | Google OAuth 2.0 Client ID (`drive.readonly` scope). |
| `AURX_GOOGLE_CLIENT_SECRET` | Required for Google Drive | Google OAuth 2.0 Client Secret. |
| `AURX_CORS_ORIGINS` | Recommended | Comma-separated allowlist of origins (e.g., `https://aurx.yourcompany.com`). Defaults to `*` when empty. |
| `AURX_DEFAULT_PROVIDER` | `openai` \| `anthropic` \| `gemini` \| `ollama` \| `nvidia-nim` \| `mock` | Active LLM/embedding provider; supply the matching key (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `NVIDIA_API_KEY`, or `OLLAMA_BASE_URL` for air-gapped local inference). |

### Step 3: Build & Start
```bash
docker compose up -d --build
```

Verify both containers are healthy:
```bash
docker compose ps
curl -fsS http://127.0.0.1:8787/api/v1/health
```

Expected healthcheck response:
```json
{
  "ok": true,
  "provider": "...",
  "indexedDocs": 0,
  "indexedChunks": 0
}
```

---

## 3. Healthchecks & Reverse Proxy (TLS)

### Built-In Container Healthchecks
- **`aurx-server`** (`Dockerfile.server` & `docker-compose.yml`):
  - `wget --no-verbose --tries=1 --spider http://127.0.0.1:8787/api/v1/health`
  - Interval: `30s`, Timeout: `3s`, Start period: `10s`, Retries: `3`.
- **`aurx-web`** (`Dockerfile.web` & `docker-compose.yml`):
  - `wget --no-verbose --tries=1 --spider http://127.0.0.1:8080/`
  - `aurx-web` waits for `aurx-server` (`condition: service_healthy`) before starting.

### TLS Termination with Caddy
`aurx-server` binds to `127.0.0.1:8787` (loopback only) by default so it is not exposed directly to the public internet. Place a TLS reverse proxy (such as Caddy, see `deploy/Caddyfile`) in front of `aurx-web` (`127.0.0.1:3000`) or directly proxy `/api/*` with buffering disabled (`flush_interval -1` in Caddy, `proxy_buffering off;` in Nginx) so SSE streaming from `POST /api/v1/chat/stream` delivers tokens in real time.

---

## 4. OAuth & Webhook Setup

### GitHub Connector & Webhooks
1. **Private Repositories:** Create a GitHub OAuth App or Personal Access Token (fine-grained read-only `Contents: Read`) and connect it in `/app` → **Knowledge Sources**. Tokens are encrypted via `CredentialVault` before storage in `encrypted_credentials`.
2. **Incremental Push Webhooks:**
   - Set `AURX_GITHUB_WEBHOOK_SECRET` in `.env` and restart `aurx-server`.
   - In your GitHub repository **Settings → Webhooks**, point **Payload URL** to `https://<your-domain>/api/v1/webhooks/github`, **Content type** to `application/json`, **Secret** to `AURX_GITHUB_WEBHOOK_SECRET`, and trigger on `Just the push event`.

### Google Drive Connector
1. In Google Cloud Console, enable the **Google Drive API**.
2. Create an **OAuth 2.0 Client ID** (Web application) with the `https://www.googleapis.com/auth/drive.readonly` scope.
3. Set `AURX_GOOGLE_CLIENT_ID` and `AURX_GOOGLE_CLIENT_SECRET` in `.env`.

---

## 5. SQLite WAL Volume Persistence, Backup & Restore

`SqliteHybridStore` runs SQLite in **WAL (Write-Ahead Logging)** mode at `/data/aurx.db` inside the `aurx_data` Docker volume. In WAL mode, committed transactions may reside in `/data/aurx.db-wal` and `/data/aurx.db-shm` until checkpointed.

> **Important:** Never copy `/data/aurx.db` alone while `aurx-server` is running without either checkpointing/using `sqlite3 .backup` or stopping the container—otherwise you risk an inconsistent snapshot missing recent WAL frames.

### Option A: Consistent Cold Backup (Recommended for Maintenance Windows)
```bash
# 1. Stop writes cleanly
docker compose stop aurx-server

# 2. Archive the entire /data directory (includes aurx.db, -wal, -shm)
docker run --rm \
  -v aurx_data:/data:ro \
  -v "$(pwd)/backups":/backup \
  alpine tar czf "/backup/aurx-data-$(date +%Y%m%d-%H%M%S).tar.gz" -C /data .

# 3. Restart server
docker compose start aurx-server
```

### Option B: Online Hot Backup (Zero Downtime)
Use SQLite's online backup API via an ephemeral container with `sqlite3` installed, or checkpoint before copying:
```bash
docker run --rm \
  -v aurx_data:/data \
  -v "$(pwd)/backups":/backup \
  alpine sh -c "apk add --no-cache sqlite && sqlite3 /data/aurx.db \".backup '/backup/aurx-$(date +%Y%m%d-%H%M%S).db'\""
```

### Restore Procedure
```bash
docker compose stop aurx-server
docker run --rm \
  -v aurx_data:/data \
  -v "$(pwd)/backups":/backup \
  alpine sh -c "rm -f /data/aurx.db* && tar xzf /backup/<backup-file>.tar.gz -C /data && chown -R 10001:10001 /data"
docker compose start aurx-server
```

---

## 6. Security Hardening Checklist

- [ ] `AURX_ENCRYPTION_KEY` is a unique 32-byte random secret stored in your host secrets manager / `.env` (permissions `0600`), never committed to Git.
- [ ] `AURX_ADMIN_TOKEN` and `AURX_STAFF_TOKEN` are rotated regularly; prefer scoped `aurx_live_...` API keys per service/user.
- [ ] `AURX_CORS_ORIGINS` is restricted to your exact frontend domain(s).
- [ ] `AURX_GITHUB_WEBHOOK_SECRET` is configured before exposing `/api/v1/webhooks/github`.
- [ ] `AURX_ALLOW_INSECURE_DEV_AUTH` is **unset** in production.
- [ ] Air-gapped deployments use `AURX_DEFAULT_PROVIDER=ollama` with an internal `OLLAMA_BASE_URL` so zero code or query payloads leave your VPC.
