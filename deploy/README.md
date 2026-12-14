# Aurx Deployment Guide

This directory contains production deployment artifacts for **Aurx** (All-in-One EC2 hosting with Caddy + systemd, as well as multi-stage Docker / Docker Compose).

---

## Option 1: AWS EC2 (Ubuntu 24.04 LTS) — All-in-One

Recommended instance: `t3.small` (2 vCPU, 2 GiB RAM) in `ap-southeast-2` (or your preferred region) with Ubuntu 24.04 LTS.

### 1. Security Group Inbound Rules

| Port | Protocol | Source | Purpose |
| :--- | :--- | :--- | :--- |
| `22` | TCP | Your IP | SSH administration |
| `80` | TCP | `0.0.0.0/0` | HTTP traffic (Caddy) |
| `443` | TCP | `0.0.0.0/0` | HTTPS traffic (when domain configured) |

### 2. Launch with User-Data

Paste the contents of [`aws-ec2-userdata.sh`](./aws-ec2-userdata.sh) into **Advanced details → User data** when launching the EC2 instance.

The bootstrap script automatically:
1. Installs Node.js 22 LTS, `pnpm`, and Caddy.
2. Creates a dedicated unprivileged `aurx` system user and `/var/lib/aurx` for persistent storage.
3. Clones the repository into `/opt/aurx`, installs dependencies (`pnpm install --frozen-lockfile`), and builds all packages (`pnpm -r build`).
4. Generates cryptographically random `AURX_STAFF_TOKEN` and `AURX_ADMIN_TOKEN` into `/etc/aurx/server.env` (`chmod 600`).
5. Installs [`aurx-server.service`](./aurx-server.service) and [`Caddyfile`](./Caddyfile), then enables and starts both services.

### 3. Verify & Configure After Boot

SSH into the instance and check bootstrap logs and service health:

```bash
sudo tail -n 50 /var/log/aurx-userdata.log
sudo systemctl status aurx-server caddy
curl -s http://127.0.0.1:8787/api/v1/health
```

Retrieve your generated RBAC tokens (keep these secret):

```bash
sudo cat /etc/aurx/server.env
```

To enable a live LLM provider (e.g., OpenAI, Anthropic, Gemini) or restrict `AURX_CORS_ORIGINS`:

```bash
sudo nano /etc/aurx/server.env
sudo systemctl restart aurx-server
```

### 4. Enable Automatic HTTPS with a Custom Domain

1. Point an `A` DNS record for your domain (e.g., `aurx.example.com`) to the EC2 public IP.
2. Edit `/etc/caddy/Caddyfile` and replace `:80` with `aurx.example.com`.
3. Reload Caddy:
   ```bash
   sudo systemctl reload caddy
   ```
   Caddy will automatically provision and renew a Let's Encrypt TLS certificate.

---

## Option 2: Docker & Docker Compose

The root [`Dockerfile`](../Dockerfile) builds `@aurx/server` in a multi-stage Node 22 Alpine image and runs as non-root `appuser` (`10001:10001`), persisting the vector store at `/data/aurx-store.json`.

### Quick Start

```bash
cp .env.example .env
# Edit .env to set AURX_STAFF_TOKEN, AURX_ADMIN_TOKEN, and provider keys
docker compose up -d --build
```

Verify container health:

```bash
docker compose ps
curl -s http://127.0.0.1:8787/api/v1/health
```

### Persistent Volume

`docker-compose.yml` mounts a named volume `aurx_data` at `/data` (`AURX_STORE_PATH=/data/aurx-store.json`), so ingested documents survive container rebuilds and restarts.

---

## Environment Variables Reference

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `8787` | HTTP listen port for `@aurx/server` |
| `AURX_DEFAULT_PROVIDER` | `mock` | Default LLM provider (`mock`, `openai`, `anthropic`, `gemini`, `ollama`) |
| `AURX_FALLBACK_PROVIDER` | _(empty)_ | Optional fallback LLM provider |
| `AURX_DOMAIN_PRESET` | `healthcare` | Safety prompt preset (`healthcare` or `general`) |
| `AURX_STORE_PATH` | `./data/aurx-store.json` | Path to persistent JSON vector store |
| `AURX_CORS_ORIGINS` | `*` | Optional comma-separated CORS origin allowlist |
| `AURX_STAFF_TOKEN` | _(empty)_ | Bearer token for `staff` role |
| `AURX_ADMIN_TOKEN` | _(empty)_ | Bearer token for `admin` role |
