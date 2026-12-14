<div align="center">

![Aurx Hero Banner](docs/images/aurx-banner.jpg)

# AURX.AI

### *Your AI Engineering Teammate That Knows Your Entire Codebase*

[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.0.0-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![pnpm](https://img.shields.io/badge/pnpm-%3E%3D9.0.0-F69220?style=flat-square&logo=pnpm&logoColor=white)](https://pnpm.io/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Hono](https://img.shields.io/badge/Hono-REST%20%2B%20SSE-E36002?style=flat-square&logo=hono&logoColor=white)](https://hono.dev/)
[![React](https://img.shields.io/badge/React-Adaptive%20UI-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![Web Component](https://img.shields.io/badge/Embed-%3Caurx--chat%3E%20Shadow%20DOM-7C3AED?style=flat-square)](#3-universal-web-component-aurx-chat)

</div>

---

**AURX.AI** is a self-hosted and SaaS-ready **Engineering Intelligence Platform** built as a TypeScript `pnpm` monorepo. It connects GitHub repositories, Google Drive docs, and manual uploads to a zero-trust, citation-grounded Hono retrieval server (`SQLite FTS5 + WAL`, AST-aware `CodeChunker`, 4-tier epistemic honesty), paired with a dual-surface React workspace (`/app/*`), an adaptive `@aurx/react` SDK, and an embeddable Shadow DOM Web Component (`<aurx-chat>`).

> **Documentation:** [Enterprise Self-Hosted Deployment Guide](docs/ENTERPRISE_DEPLOYMENT.md) · [B2B Go-To-Market & Marketing Playbook](docs/MARKETING_PLAYBOOK.md)

---

## Live Showcase Preview

![Aurx Live Preview](docs/images/aurx-live-preview.png)

> *Adaptive 3-pane desktop workspace, collapsible session history, real-time SSE streaming with step telemetry, and interactive source-citation inspection — with automatic single-column mobile/PWA fallback and offline replay.*

---

## Why Aurx?

| Capability | What You Get Out of the Box |
|---|---|
| **Adaptive Multi-Surface UI** | Desktop 3-pane layout (`>= 1024px`), tablet layout, and mobile/PWA shell (`< 768px`) with `>= 48x48px` touch targets, bottom-sheet citations, and `localStorage` offline pending queue. |
| **Universal `<aurx-chat>` Embed** | Drop-in Shadow DOM Custom Element (`@aurx/embed`) + `Aurx.init()` imperative API + standalone IIFE bundle (`dist/aurx-embed.iife.js`) for Vue, Svelte, Astro, or plain HTML. |
| **Grounded RAG + Citations** | Chunking, vector retrieval, confidence thresholds (`minConfidence`), and structured SSE citation events (`meta`, `step`, `delta`, `citations`, `done`, `error`). |
| **Enterprise RBAC & ACLs** | Server-side constant-time SHA-256 token verification (`AURX_STAFF_TOKEN`, `AURX_ADMIN_TOKEN`) and per-document `visibility` (`public`, `internal`, `restricted`) + `allowedRoles` filtering. |
| **Defense-in-Depth Security** | PHI redaction (SSN, MRN, phone, email, DOB) before embedding/prompting, output leakage guard, emergency red-flag triage, and iterative HTML entity-decoding XSS sanitization. |
| **Multi-Provider Ready** | Pluggable LLM and embedding adapters (`openai`, `anthropic`, `gemini`, `ollama`, `nvidia-nim`, and local/offline `mock` fallback) behind a unified `@aurx/server` Hono API. |

---

## Monorepo Architecture

```mermaid
flowchart LR
  subgraph Clients["Client Surfaces"]
    WEB["apps/web\n(Landing + Live Demo + PWA)"]
    REACT["@aurx/react\n(Adaptive 3-Pane & Mobile UI)"]
    EMBED["@aurx/embed\n(&lt;aurx-chat&gt; Shadow DOM + IIFE)"]
  end

  CORE["@aurx/core\n(Schemas, RAG Chunker/Retriever,\nSecurity, SSE Client, Stores)"]

  subgraph Backend["Backend API"]
    SERVER["apps/server\n(Hono REST + SSE, RBAC/ACL,\nVector Store, LLM Adapters)"]
  end

  WEB --> REACT
  WEB --> EMBED
  REACT --> CORE
  EMBED --> REACT
  EMBED --> CORE
  CORE -- "REST + SSE (/api/v1)" --> SERVER
```

| Package / App | Responsibility |
|---|---|
| `packages/core` (`@aurx/core`) | Zod config schemas, RAG chunker/retriever/citations, security (`redactPhi`, `sanitizeMarkdownHtml`, triage, leakage guard), `localStorage` session & pending-queue stores, and SSE client. |
| `packages/react` (`@aurx/react`) | Adaptive `<AurxChat />` UI (Desktop 3-pane, Tablet, Mobile PWA), hooks, accessible panels, design tokens, and CSS. |
| `packages/embed` (`@aurx/embed`) | `<aurx-chat>` Custom Element with open Shadow DOM isolation, `Aurx.init()` imperative API, and IIFE bundle (`@aurx/embed/bundle`). |
| `apps/server` (`@aurx/server`) | Hono REST + SSE server, JSON vector store, `.txt`/`.md`/`.pdf` ingestion, multi-provider LLM adapters, server-side RBAC/ACL, and rate limiting. |
| `apps/web` (`@aurx/web`) | Vite React landing page, live interactive demo (with offline replay fallback), and PWA manifest. |
| `e2e/` | Playwright end-to-end specs covering desktop, mobile, and marketing flows. |

---

## 3-Minute Quickstarts

**Prerequisites:** Node.js `>=22.0.0` and `pnpm` `>=9.0.0`.

### 1. Desktop React (`@aurx/react`)

On viewports `>= 1024px`, `<AurxChat />` renders the 3-pane workspace with a collapsible session sidebar, streaming message thread, and side-panel citation inspector.

```tsx
import '@aurx/react/styles.css';
import { AurxChat } from '@aurx/react';

export function SupportAssistant() {
  return (
    <AurxChat
      config={{
        agentName: 'Aurx',
        apiBaseUrl: '/api/v1',
        modelProvider: 'openai',
        theme: 'dark',
        domainPreset: 'healthcare',
        knowledgeSources: [
          { id: 'docs', title: 'Product Docs', type: 'document' },
        ],
        starterPrompts: ['How do I configure webhook retries?'],
      }}
    />
  );
}
```

### 2. Mobile / PWA (`@aurx/react`)

On viewports `< 768px`, `<AurxChat />` adapts to a single-column stream with a slide-over session drawer, `>= 48x48px` touch targets, bottom-sheet citation inspector, and an offline pending-message queue backed by `localStorage`.

```tsx
import '@aurx/react/styles.css';
import { AurxChat } from '@aurx/react';

// Pair with <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
export function MobileChatShell() {
  return (
    <main style={{ height: '100dvh' }}>
      <AurxChat
        config={{
          agentName: 'Aurx Mobile',
          apiBaseUrl: 'https://api.yourapp.com/api/v1',
          modelProvider: 'anthropic',
          theme: 'system',
          knowledgeSources: [
            { id: 'kb', title: 'Field Manual', type: 'document' },
          ],
        }}
      />
    </main>
  );
}
```

### 3. Universal Web Component (`<aurx-chat>`)

Use `@aurx/embed` in Vue, Svelte, Astro, or plain HTML. `<aurx-chat>` renders inside an open Shadow DOM root with bundled styles for full CSS isolation.

```html
<script type="module">
  import '@aurx/embed';
</script>

<aurx-chat
  agent-name="Aurx"
  endpoint="/api/v1"
  model-provider="gemini"
  domain-preset="healthcare"
  theme="dark"
></aurx-chat>
```

- **Supported attributes:** `endpoint`, `theme`, `title`, `agent-name`, `domain-preset`, `audience`, `auth-token`, `model-provider`, `welcome-message`.
- **Imperative / Script-tag usage:** Call `Aurx.init(config, target, options)` from `@aurx/embed` or load the prebuilt IIFE bundle at `@aurx/embed/bundle` (`dist/aurx-embed.iife.js`).

---

## Enterprise RBAC & Safety

Aurx enforces security boundaries at both the retrieval layer and the UI rendering layer:

- **Zero-Trust Server-Side RBAC (`apps/server/src/middleware/auth.ts`)**: Never trusts client-claimed roles. Resolves caller roles from `Authorization: Bearer <token>` or `X-Aurx-Auth-Token` using constant-time SHA-256 comparison against `AURX_STAFF_TOKEN` (`staff`, `patient`) and `AURX_ADMIN_TOKEN` (`admin`, `staff`, `patient`). Unauthenticated requests strictly default to `['patient']`.
- **Document `visibility` & ACLs**: Indexed documents support `public`, `internal`, and `restricted` visibility levels plus explicit `allowedRoles`. Both vector retrieval and `GET /api/v1/documents` filter results by the caller's verified roles; unprivileged callers cannot upload `internal` or `restricted` documents.
- **PHI Redaction (`packages/core/src/security/redact.ts`)**: Automatically redacts Protected Health Information (SSN, MRN, phone numbers, email addresses, and labeled DOB) from user messages and conversation history before embedding generation or LLM prompting.
- **XSS Entity-Decoding Sanitization (`packages/core/src/security/sanitize.ts`)**: Strips dangerous paired/void tags and sanitizes URI attributes using iterative HTML entity decoding (`decodeHtmlEntities`) to neutralize obfuscated `javascript:` / `data:` payloads.
- **Leakage Guard, Triage & Rate Limiting**: Scans streamed LLM output to block internal markers, filesystem paths, prompt tags, API secrets, and PHI; detects healthcare red-flag emergencies when `domainPreset` is `'healthcare'`; and enforces per-client rate limiting and bounded SSE timeouts on `/api/v1/chat/*`.

---

## API Endpoints

Base path: `/api/v1` (default server port `8787`, auto-seeds default Aurx docs on first run if the store is empty).

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/v1/health` | Returns `{ ok, provider, indexedDocs, indexedChunks }`. |
| `GET` | `/api/v1/documents` | Lists documents filtered by the caller's verified RBAC roles. |
| `POST` | `/api/v1/documents` | Uploads & indexes JSON or `multipart/form-data` (`.txt`, `.md`, `.pdf`) documents. |
| `DELETE` | `/api/v1/documents/:id` | Deletes an indexed document. |
| `POST` | `/api/v1/chat/stream` | Streams RAG responses over SSE (`meta`, `step`, `delta`, `citations`, `done`, `error`). |
| `GET`/`POST` | `/api/v1/orgs` | Manage organizations, members, scoped `aurx_live_` API keys, and audit logs. |
| `GET`/`POST` | `/api/v1/projects` | Manage logical projects, source bindings, and access policies. |
| `GET`/`POST`/`DELETE` | `/api/v1/sources` | Connect GitHub/Google Drive sources, trigger syncs, browse docs, and disconnect/purge. |
| `POST` | `/api/v1/webhooks/github` | HMAC-SHA256 verified GitHub push webhook for incremental sync. |
| `GET` | `/api/v1/insights` | Persisted architecture insights (APIs, ADRs, symbol/dependency edges). |
| `GET` | `/api/v1/usage` | Real-time organization usage meters and `DEFAULT_PLAN_LIMITS` status. |

---

## Self-Hosted Docker Deployment

Deploy the hardened `aurx-server` + `aurx-web` stack with persistent SQLite WAL storage:

```bash
cp .env.example .env
# Set AURX_ENCRYPTION_KEY, AURX_ADMIN_TOKEN, AURX_STAFF_TOKEN, and your LLM provider key
docker compose up -d --build
```

See [docs/ENTERPRISE_DEPLOYMENT.md](docs/ENTERPRISE_DEPLOYMENT.md) for production environment variables, OAuth/webhook setup, SQLite WAL backup/restore, and TLS reverse proxy configuration.

---

## Local Development & Testing

1. Copy `.env.example` to `.env` (or export environment variables in your shell) and configure your LLM provider keys (for example `NVIDIA_API_KEY`, `AURX_NIM_MODEL=nvidia/nemotron-3.5-lightning-30b-a3b`, and `AURX_NIM_EMBED_MODEL=nvidia/nemotron-3.5-embed-1b` when using `AURX_DEFAULT_PROVIDER=nvidia-nim`) along with `AURX_STAFF_TOKEN` / `AURX_ADMIN_TOKEN`.
2. Install dependencies and run the dev servers or verification suite (Windows PowerShell):

```powershell
# Install workspace dependencies
pnpm.cmd install

# Start the backend RAG server (port 8787)
pnpm.cmd --filter @aurx/server dev

# In a second terminal, start the Vite web app (proxies /api/* to localhost:8787)
pnpm.cmd --filter @aurx/web dev

# Typecheck all packages and apps
pnpm.cmd -r typecheck

# Build all packages and apps (including @aurx/embed IIFE and @aurx/web Vite bundles)
pnpm.cmd -r build

# Run all Vitest unit, integration, and component tests
pnpm.cmd -r test

# Run Playwright E2E tests (install Chromium once if not present)
pnpm.cmd exec playwright install chromium
pnpm.cmd test:e2e
```
