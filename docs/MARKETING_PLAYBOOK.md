# AURX.AI — B2B Go-To-Market & Marketing Playbook

> **Core Positioning:** *"Your AI Engineering Teammate That Knows Your Entire Codebase."*  
> **Alternative Positioning:** *"Ask anything about your software. Your AI already knows how it was built, how it works, and why."*

This playbook defines the commercial Go-To-Market (GTM) strategy for selling **AURX.AI Engineering Intelligence Platform** to software engineering organizations across self-hosted Docker/VPC and managed SaaS deployments.

---

## 1. Positioning & Competitive Differentiation

### 1.1 Category & Core Narrative
Engineering teams waste hours every week piecing together context across GitHub repositories, Google Drive design docs, ADRs, and tribal knowledge. Generic enterprise search tools treat source code as flat text files and hallucinate architectural rationale when documentation is missing.

**AURX.AI** is an **Engineering Intelligence Platform** built specifically for software teams:
- **Code- & Doc-Aware Indexing:** Combines AST/boundary-aware `CodeChunker` (preserving functions, classes, methods, routes, imports, and line ranges) with hierarchy-preserving `DocChunker` (Markdown headings, tables, fenced code blocks, ADR frontmatter) and relational `knowledge_edges` (`imports`, `defines`, `documents`, `calls_endpoint`, `supersedes`).
- **3-Signal Hybrid Retrieval + Reranking:** Fuses dense vector similarity, SQLite `FTS5` BM25 lexical search, and exact-identifier tokenization (`camelCase`, `snake_case`, HTTP routes like `/api/v1/chat/stream`, error codes, commit SHAs) via Reciprocal Rank Fusion (`k = 60`) and `HeuristicEngineeringReranker`.
- **4-Tier Epistemic Honesty Contract:** Every answer explicitly separates **Verified** (directly observed in retrieved chunks), **Evidence-backed** (synthesized across cited files/docs), **Inference** (explicitly labeled), and **Unknown / Undocumented** (refuses to invent ADR rationale from code alone).
- **Zero-Bloat TypeScript Deployment:** Runs as a single-runtime Node.js 22 + Hono + SQLite (`FTS5` + WAL) stack—deployable via `docker compose up -d` in under 3 minutes without Python, Vespa, Redis, MinIO, or Neo4j sprawl.
- **Embeddable Everywhere:** Ships with `@aurx/react` (`<AurxChat />`) and `@aurx/embed` (`<aurx-chat>` Shadow DOM Web Component + IIFE bundle) so teams can embed codebase-aware AI directly inside internal developer portals (Backstage, API docs, admin consoles).

### 1.2 Competitive Differentiation Matrix

| Dimension | AURX.AI | Glean | Onyx (`onyx-dot-app/onyx`) | OpenDocuments | Tencent WeKnora | LlamaIndex / LlamaCloud |
|---|---|---|---|---|---|---|
| **Primary Wedge** | Engineering Intelligence (Code + Docs + ADRs + APIs + Impact) | General workplace search (275+ SaaS apps) | General open-source enterprise search | Lightweight self-hosted TS RAG | Enterprise RAG + auto-wiki + ReAct | Developer RAG framework / managed parsing SaaS |
| **Deployment Footprint** | Single-node Docker (`node:22-alpine` + SQLite FTS5) or SaaS | Closed SaaS only (no air-gapped self-host) | Heavy stack (FastAPI + Postgres + Redis + Vespa/OpenSearch + MinIO) | Lightweight TS/Hono + SQLite FTS5 + LanceDB | Go + Vue + Vector + GraphRAG | Python/TS library (DIY infra) or LlamaCloud SaaS |
| **Code Intelligence** | AST/boundary `CodeChunker` + symbol/import/route extraction + relational `knowledge_edges` | Repo indexing + Code Writer; no open AST edge explorer | Text/hybrid chunking of GitHub files | Generic code file parser | GitLab ingestion + sandboxed code exec | `CodeSplitter` library primitive (no turnkey UI/org layer) |
| **Epistemic Honesty** | 4-tier provenance (`Verified`, `Evidence-backed`, `Inference`, `Undocumented`) | Inline citations + snippet offsets | Inline citations | Source citations | Rich citations | Provenance metadata |
| **Embeddability** | Turnkey `@aurx/react` + `<aurx-chat>` Shadow DOM Web Component | Web/React SDK (enterprise contract) | Standalone portal + API/MCP | Standalone UI + MCP | Standalone UI + MCP | DIY UI |
| **Pricing / Lock-in** | Free self-hosted Developer tier; transparent Team SaaS; Enterprise VPC | High ACV (~$50k–$60k+/yr minimum) | MIT core; ACL sync/SCIM gated in `ee/` | MIT OSS | MIT (`WeKnora-pro` AGPL-v3) | MIT OSS / usage-based LlamaCloud |

**Key Win Themes in Sales Conversations:**
1. **Vs. Glean:** *"10x faster time-to-value for engineering teams at a fraction of the ACV—and you can run it inside your own VPC or air-gapped Docker host."*
2. **Vs. Onyx:** *"Zero Vespa OOM headaches. Single Node.js + SQLite WAL container with AST-aware code intelligence out of the box."*
3. **Vs. OpenDocuments / WeKnora:** *"Built for software engineering workflows—API intelligence, ADR decision discovery, impact analysis edges, and epistemic honesty—plus an embeddable `<aurx-chat>` widget."*
4. **Vs. LlamaIndex (DIY):** *"Turnkey multi-tenant orgs, projects, AES-256-GCM CredentialVault, GitHub webhook sync, RBAC, and dual-surface React UI ready on day one."*

---

## 2. Ideal Customer Profile (ICP) & Buyer Personas

### 2.1 Primary ICP
- **Company Stage:** Series A–C software companies and mid-market engineering organizations (20–500 engineers).
- **Technical Profile:** Multi-repo architectures (5–100+ GitHub repositories), documentation split across GitHub Markdown/ADRs and Google Drive (tech specs, RFCs, runbooks), frequent engineer onboarding, and strict security/data-residency requirements.
- **Trigger Events:**
  - Rapid engineering hiring (onboarding takes >4 weeks).
  - Staff/founding engineer departures leaving undocumented architectural decisions.
  - Microservice/API sprawl causing slow incident triage and cross-team impact blind spots.
  - Security/legal blocking cloud-only AI tools from indexing proprietary source code.

### 2.2 Buyer & Champion Personas

| Persona | Role in Deal | Top Pain Points | AURX.AI Value Hook |
|---|---|---|---|
| **VP Engineering / CTO** | Economic Buyer | Slow onboarding ramp, senior engineer interruption tax, security/IP leakage risk with third-party SaaS AI. | Measurable onboarding acceleration, self-hosted VPC/Docker control, append-only audit logs, usage metering. |
| **Staff / Principal Engineer** | Technical Champion | Repeatedly answering *"why was this built this way?"* and *"what breaks if I change `/api/v1/...`?"*; distrust of hallucinating chatbots. | 4-tier epistemic honesty (*never invents ADRs*), exact `filePath:startLine-endLine` citations, `knowledge_edges` impact explorer. |
| **DevEx / Platform Lead** | Evaluator & Operator | Maintaining brittle internal docs bots; heavy Python/Kubernetes infra burden; embedding AI into internal portals. | 5-minute `docker compose up`, SQLite+FTS5 zero-ops persistence, `<aurx-chat>` Web Component for Backstage/dev portals. |

---

## 3. Packaging & Pricing Tiers

Aligned with `DEFAULT_PLAN_LIMITS` (`packages/core/src/schema/platform.ts`) and `PricingSection.tsx` (`apps/web/src/components/PricingSection.tsx`):

| Attribute | Developer (`developer`) | Team (`team`) | Enterprise (`enterprise`) |
|---|---|---|---|
| **Price** | **$0** forever | **$29** / active engineer / mo | **Custom** (annual contract) |
| **Deployment** | Self-Hosted Docker / Local SQLite+FTS5 | Managed SaaS or Self-Hosted | VPC / Air-Gapped Docker + Caddy TLS |
| **Connected Repos / Sources** | Up to **5** repos (`DEFAULT_PLAN_LIMITS.developer.maxConnectedRepos`) | Up to **25** repos | Up to **500+** repos (customizable) |
| **Indexed Docs & Code Files** | Up to **2,500** docs | Up to **25,000** docs | Up to **500,000+** docs |
| **Storage Quota** | **250 MB** | **2 GB** | **50 GB+** |
| **Monthly Queries** | **5,000** queries/mo | **50,000** queries/mo | **1,000,000+** queries/mo |
| **Monthly Embedding Tokens** | **2,000,000** tokens/mo | **25,000,000** tokens/mo | **500,000,000+** tokens/mo |
| **Active Users** | Up to **5** users | Up to **50** users | **5,000+** users |
| **Key Capabilities** | Capabilities A–G, 4-tier epistemic honesty, `@aurx/react` & `<aurx-chat>` SDKs | Everything in Developer + incremental GitHub webhooks & Drive delta sync, project-scoped RBAC, `aurx_live_` API keys, usage metering | Everything in Team + AES-256-GCM CredentialVault key rotation, append-only audit logs, dedicated onboarding & custom connector SLAs |

> **GTM Alignment Note:** `PricingSection.tsx` currently displays marketing copy of `"Up to 3 connected GitHub repos"` and `"Up to 5,000 indexed code & doc files"` on the Developer card, whereas `DEFAULT_PLAN_LIMITS.developer` enforces `maxConnectedRepos: 5` and `maxIndexedDocs: 2_500`. Keep marketing copy and `DEFAULT_PLAN_LIMITS` synchronized before opening public self-serve billing.

---

## 4. Week 1–12 Launch & Marketing Execution Plan

### Phase 1: Foundation, Sandbox & Wedge (Weeks 1–4)
- **Week 1 — Product-Led Growth (PLG) Self-Hosted Wedge:**
  - Publish the one-command Docker quickstart (`docker compose up -d`) and verify `/api/v1/health` + `/app` onboarding works in `< 3 minutes` with a public GitHub repo.
  - Ensure the public landing page (`/`) interactive demo (`DemoFallbackApiClient`) showcases Capabilities A–G with clickable file/line citations and epistemic badges.
- **Week 2 — Security & Compliance Trust Pack:**
  - Package a 2-page PDF / Markdown **Security & Architecture Brief** summarizing:
    - Zero-trust server-side RBAC (`aurx_live_` SHA-256 keys, constant-time token verification).
    - `CredentialVault` AES-256-GCM token encryption at rest.
    - `<untrusted_external_content>` XML prompt-injection isolation + read-only tool loop.
    - `redactSecrets()` and `scanOutputLeakage()` guards + append-only `audit_logs`.
    - Self-hosted air-gap option via `docker-compose.yml` + `AURX_DEFAULT_PROVIDER=ollama`.
- **Week 3 — DevRel & Demo Assets:**
  - Record a **90-second product walkthrough video** showing: (1) connecting a real TypeScript monorepo via GitHub, (2) asking an API Intelligence question (`/api/v1/...`), (3) inspecting `Verified` vs. `Undocumented` ADR responses, and (4) embedding `<aurx-chat>` into a developer portal.
  - Publish 3 interactive starter templates for `@aurx/react` and `@aurx/embed`.
- **Week 4 — Design Partner Outreach (First 10 Pilots):**
  - Target 30 warm-network CTOs / VPs of Engineering at 20–150 engineer startups.
  - Offer a **free 30-day Guided Proof-of-Value (PoV)** on the `team` tier in exchange for weekly feedback and a case study quote.

### Phase 2: Public Launch & Content Engine (Weeks 5–8)
- **Week 5 — Launch Week (Hacker News "Show HN", Product Hunt, Dev.to):**
  - Lead with the technical differentiator: *"Why generic RAG chatbots hallucinate your architecture—and how we built AST + FTS5 + 4-tier epistemic honesty in TypeScript + SQLite."*
  - Include a live public-repo sandbox link so engineers can test AURX.AI without signing up.
- **Weeks 6–8 — Technical SEO & Comparison Content:**
  - Publish 2 deep-dive engineering articles per week:
    1. *"AST Chunking vs. Fixed-Size Splits: Benchmarking Retrieval on TypeScript Monorepos"*
    2. *"Why We Chose Node.js + SQLite FTS5 Over Vespa and Neo4j for Self-Hosted Code RAG"*
    3. *"Preventing Prompt Injection in Connected GitHub & Google Drive RAG Pipelines"*
    4. *"AURX.AI vs. Glean vs. Onyx: Choosing an Engineering Intelligence Platform"*
  - Distribute condensed threads on X/Twitter, LinkedIn (targeting VP Eng/CTO), and engineering newsletters.

### Phase 3: Outbound Sales & Pilot Conversion (Weeks 9–12)
- **Weeks 9–12 — Founder-Led Outbound & Enterprise Pipeline:**
  - Run targeted outbound sequences to companies hiring 5+ engineers/quarter or migrating to microservices/monorepos.
  - Convert 30-day PoV design partners into annual `Team` or `Enterprise` contracts using the PoV scorecard below.

---

## 5. 30-Day Design Partner & Pilot (PoV) Structure

| Week | Milestone | Success Criteria |
|---|---|---|
| **Week 1** | Deploy & Connect | Self-hosted Docker or SaaS workspace live; 2–5 core GitHub repos + 1 Google Drive architecture folder synced via `SyncOrchestrator`. |
| **Week 2** | Baseline Evaluation | Run 15–20 real engineering questions (architecture, auth flow, ADR rationale, API endpoints, bug triage) with Staff/Principal Engineers; score citation accuracy and epistemic honesty. |
| **Week 3** | Workflow Integration | Enable GitHub push webhooks (`POST /api/v1/webhooks/github`), configure project RBAC/API keys, and embed `<aurx-chat>` in internal docs or onboarding wiki. |
| **Week 4** | Executive Readout | Review `/api/v1/usage` query volume, time-saved survey from 5+ engineers, and security checklist sign-off → convert to `Team` or `Enterprise` agreement. |

---

## 6. Outbound Sales & Objection Handling Playbook

### Cold Outbound Template (VP Engineering / Staff Engineer)
- **Subject:** `Onboarding ramp & tribal knowledge across [Company] repos`
- **Body:**
  > *Hi [Name] — noticed [Company] is scaling the platform team across multiple services. Most 30–150 engineer teams we talk to lose 4–6 hours/week per senior engineer answering "where is this API handled?" or "why was this built this way?"*
  >
  > *We built **AURX.AI** — an Engineering Intelligence Platform that connects your GitHub repos and Google Drive specs, indexes AST code boundaries + doc hierarchies, and answers questions with exact `filePath:line` citations and explicit `Verified` vs. `Undocumented` labels.*
  >
  > *You can self-host it in 3 minutes with one Docker Compose file (SQLite + FTS5, zero data leaves your VPC). Open to a 15-minute technical walkthrough with your DevEx lead this week?*

### Common Objections & Responses
- **"We already use Copilot / Cursor."** → *IDE copilots help write code in a single open editor; AURX.AI is your org-wide engineering teammate spanning all repos, Google Drive specs, ADRs, API contracts, and onboarding portals—with project RBAC and embeddable `<aurx-chat>`.*
- **"Security won't let us send code to a third-party SaaS."** → *Deploy `docker-compose.yml` inside your own VPC or air-gapped host with `AURX_STORAGE_DRIVER=sqlite` and local `ollama` models. All connector tokens are encrypted with AES-256-GCM (`CredentialVault`), and every query is logged to `audit_logs`.*
- **"RAG chatbots always hallucinate why decisions were made."** → *AURX.AI enforces a 4-tier epistemic contract: if no ADR or design doc explains a decision, it explicitly reports `Unknown / Undocumented` instead of fabricating rationale from code.*

---

## 7. GTM KPIs (First 90 Days)

| Funnel Stage | Metric | 90-Day Target |
|---|---|---|
| **Top of Funnel** | GitHub stars / Docker pulls / Landing interactive demo sessions | 1,000+ demo sessions, 250+ Docker deployments |
| **Activation (PLG)** | Workspaces connecting >= 1 GitHub repo or Drive folder within 24h | >= 40% of signups/deployments |
| **Engagement** | Weekly active engineers querying `/app` or `<aurx-chat>` | >= 3 queries/engineer/week |
| **Pipeline** | Qualified 30-day PoV pilots started | 10 active pilots |
| **Revenue** | Pilot-to-paid conversion (`Team` / `Enterprise`) | >= 30% (3+ paying teams) |
