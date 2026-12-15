import { createHash } from 'node:crypto';
import type { VectorStoreAdapter } from '@aurx/core/adapters';
import type { DocumentVisibility, UserRole } from '@aurx/core/schema';
import type { IngestionService } from '../services/ingestionService.js';

/** Corpus revision identifier used to report built-in KB state from seeding tools. */
export const AURX_CORPUS_VERSION = '2026-12-aurx-v2';

/** Document IDs from the legacy 4-doc corpus that are pruned during seeding. */
export const LEGACY_AURX_DOC_IDS = [
  'internal-staff-escalation',
  'aurx-overview',
  'aurx-sdk-quickstart',
  'aurx-streaming-webhooks',
] as const;

/** Built-in knowledge base document definition for {@link seedDefaultAurxDocs}. */
export interface AurxSeedDocument {
  id: string;
  filename: string;
  content: string;
  visibility: DocumentVisibility;
  allowedRoles: UserRole[];
}

type DimensionAwareStore = VectorStoreAdapter & {
  getDocumentEmbeddingDimension?: (documentId: string) => number | null | Promise<number | null>;
};

/** Computes the SHA-256 hex digest of a seed document's raw content. */
export function computeDocContentHash(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

/**
 * In-depth AURX.AI Engineering Intelligence Platform knowledge base corpus:
 * 8 public documentation modules + 1 internal engineering operations runbook.
 */
export const DEFAULT_AURX_DOCS: readonly AurxSeedDocument[] = [
  {
    id: 'aurx-platform-overview',
    filename: 'aurx-platform-overview.md',
    visibility: 'public',
    allowedRoles: ['patient', 'staff', 'admin'],
    content: `# AURX.AI Engineering Intelligence Platform Overview

## Monorepo Architecture
AURX.AI is a TypeScript 5.7 ESM monorepo (Node.js >= 22) organized into five workspace packages: @aurx/core (schemas, RAG pipeline, security, and browser client), @aurx/react (adaptive 3-pane <AurxChat /> UI), @aurx/embed (<aurx-chat> Shadow DOM Web Component), @aurx/server (Hono REST + SSE API runtime), and @aurx/web (public showcase + /app/* Engineering Intelligence Workspace).

## Zero-Docker & SQLite FTS5+WAL Storage
@aurx/server runs without Docker using Node's built-in node:sqlite (SqliteHybridStore) with Write-Ahead Logging (WAL), FTS5 full-text search, and Float32 vector BLOBs persisted to AURX_SQLITE_PATH (default ./data/aurx.db). JsonVectorStoreAdapter (AURX_STORAGE_DRIVER=json) provides an atomic JSON file fallback.

## Multi-Tenant Workspace Surfaces
Beyond the public marketing showcase (/), AURX.AI provides an authenticated Engineering Intelligence Workspace (/app/*) with views for Dashboard, AI Assistant, Knowledge Sources, Projects, Engineering Insights, Sync Activity, and Settings.`,
  },
  {
    id: 'aurx-rag-epistemic-pipeline',
    filename: 'aurx-rag-epistemic-pipeline.md',
    visibility: 'public',
    allowedRoles: ['patient', 'staff', 'admin'],
    content: `# Hybrid RAG, Epistemic Honesty & Zero-Hallucination Gate

## Hybrid Retrieval & Reranking
AURX.AI combines dense vector cosine similarity (weight 0.55), BM25 lexical scoring (weight 0.30), and exact code-identifier tokenization (weight 0.15) fused via Reciprocal Rank Fusion (RRF, k = 60) and HeuristicEngineeringReranker.

## Document & Code Chunking
DocChunker (chunkDocument) splits Markdown and text into 512-character chunks with 64-character overlap (~12.5%) while preserving heading hierarchy (location: "H1 > H2"). CodeChunker splits source files along AST/function/class boundaries and extracts symbols and knowledge-graph edges.

## Four-Tier Epistemic Honesty & Capabilities A-G
buildEngineeringPrompt enforces four epistemic tiers: Verified ([n] direct citation), Evidence-backed conclusion ([n][m]), Inference (explicitly prefixed with "Inference:"), and Unknown / Undocumented. intentRouter (classifyQueryIntent) selects capability guardrails A (Explain Architecture), B (Find ADRs), C (API Contracts), D (Debug Error), E (Impact Analysis), F (Onboarding), and G (Draft Runbook).

## Zero-Hallucination Threshold Gate
Before invoking any LLM, RagAgentService checks whether retrieved chunks meet minConfidence (DEFAULT_MIN_CONFIDENCE = 0.25). When no chunk qualifies, it short-circuits immediately with an SSE retrieval_empty event and done (finishReason: "empty").`,
  },
  {
    id: 'aurx-sdk-integration',
    filename: 'aurx-sdk-integration.md',
    visibility: 'public',
    allowedRoles: ['patient', 'staff', 'admin'],
    content: `# AURX.AI SDK Integration (<AurxChat /> & <aurx-chat>)

## React Component (<AurxChat />)
Install @aurx/react and @aurx/core to mount <AurxChat config={config} />. Configure agentName, apiBaseUrl, modelProvider ('mock' | 'openai' | 'anthropic' | 'gemini' | 'ollama' | 'nvidia-nim'), domainPreset ('engineering' | 'healthcare' | 'general'), theme ('light' | 'dark' | 'system'), and knowledgeSources.

## Universal Shadow DOM Web Component (<aurx-chat>)
Use @aurx/embed (dist/aurx-embed.iife.js) to mount <aurx-chat> inside an isolated ShadowRoot or call Aurx.init(config) from Vue, Svelte, or static HTML pages without CSS collisions.

## Client Resilience & Offline Queue
AurxApiClient validates configs with validateAurxConfig(), streams SSE frames at 60 fps via requestAnimationFrame, and persists sessions in SessionStore. Offline prompts queue in PendingQueue (IndexedDB aurx-db with localStorage fallback), while DemoFallbackApiClient automatically enters Demo Replay Mode when offline or rate-limited (HTTP 429).`,
  },
  {
    id: 'aurx-connectors-sync',
    filename: 'aurx-connectors-sync.md',
    visibility: 'public',
    allowedRoles: ['patient', 'staff', 'admin'],
    content: `# Connectors, Ingestion & Background Sync

## GitHub & Google Drive Connectors
GitHubConnector and GoogleDriveConnector (registered in ConnectorRegistry) sync repositories, docs, ADRs, and code files into tenant-scoped projects. Direct uploads support Markdown (.md), plain text (.txt), JSON (.json), and text-based PDF (.pdf via unpdf) up to 5 MB (MAX_UPLOAD_SIZE_BYTES).

## SyncOrchestrator Lifecycle
SyncOrchestrator runs a background worker (5000 ms poll interval) executing Load, Poll, and Slim-prune phases using SHA-256 contentHash deduplication so unchanged files are skipped and deleted upstream files are marked deleted.

## Webhook Retries & Backoff
POST /api/v1/webhooks/github verifies X-Hub-Signature-256 HMAC signatures against AURX_GITHUB_WEBHOOK_SECRET and schedules sync retries with exponential backoff (up to 3 attempts: 1s, 4s, 16s for transient failures, while permanent 4xx errors dead-letter immediately).`,
  },
  {
    id: 'aurx-security-rbac',
    filename: 'aurx-security-rbac.md',
    visibility: 'public',
    allowedRoles: ['patient', 'staff', 'admin'],
    content: `# Security, Multi-Tenant RBAC & Prompt Isolation

## Pre-Retrieval RBAC & Tenant Isolation
SqliteHybridStore.queryScoped and JsonVectorStoreAdapter.query enforce role-based access control (isChunkAuthorized) and organization/project scoping BEFORE scoring or prompt assembly. Public callers (role: patient) never retrieve internal or restricted documents.

## Scoped API Keys & CredentialVault
@aurx/server authenticates bearer tokens via AURX_ADMIN_TOKEN, AURX_STAFF_TOKEN, or hashed aurx_live_ scoped API keys (owner, admin, engineer, viewer). Connector OAuth/PAT tokens are encrypted at rest with AES-256-GCM in CredentialVault using AURX_ENCRYPTION_KEY.

## OWASP LLM Guardrails
buildEngineeringPrompt XML-escapes untrusted text (escapeXmlText) and fences retrieved chunks inside <untrusted_external_content> delimiters. RagAgentService runs redactSecrets and scanOutputLeakage with a 64-character stream holdback buffer to prevent leaking API keys or system prompts.`,
  },
  {
    id: 'aurx-llm-nvidia-nim',
    filename: 'aurx-llm-nvidia-nim.md',
    visibility: 'public',
    allowedRoles: ['patient', 'staff', 'admin'],
    content: `# LLM Providers & NVIDIA NIM Integration

## Supported Model Providers
@aurx/server supports mock, openai, anthropic, gemini, ollama, and nvidia-nim via createProviderResolver(env) in apps/server/src/adapters/llmProviders.ts. Provider API keys reside strictly on the server and are never bundled into @aurx/web or client SDKs.

## NVIDIA NIM Configuration
When NVIDIA_API_KEY is set, AURX.AI defaults to nvidia-nim (unless AURX_DEFAULT_PROVIDER is explicitly set). NvidiaNimLlmAdapter calls ${'https://integrate.api.nvidia.com/v1'}/chat/completions with model nvidia/nemotron-3.5-lightning-30b-a3b, temperature 0.2, max_tokens 2048, and chat_template_kwargs: { enable_thinking: false } for low-TTFT streaming.

## Embeddings & Fallback Resilience
NvidiaNimEmbeddingAdapter uses nvidia/nemotron-3.5-embed-1b (with input_type "passage" for indexing and "query" for search) wrapped in FallbackEmbeddingAdapter, which automatically falls back to deterministic 256-dim MockEmbeddingAdapter on HTTP 403, 404, or 410. Configure AURX_FALLBACK_PROVIDER=mock to cascade LLM 429/5xx errors gracefully.`,
  },
  {
    id: 'aurx-api-reference',
    filename: 'aurx-api-reference.md',
    visibility: 'public',
    allowedRoles: ['patient', 'staff', 'admin'],
    content: `# REST & SSE API Reference (/api/v1)

## Core Endpoints
GET /api/v1/health returns { ok, provider, indexedDocs, indexedChunks }. GET/POST/DELETE /api/v1/documents manage manual knowledge uploads. POST /api/v1/chat/stream streams typed SSE frames (step, token, citations, retrieval_empty, error, done) bounded by DEFAULT_TOP_K = 5 and DEFAULT_TIMEOUT_MS = 15000 ms.

## Multi-Tenant Platform Endpoints
Authenticated workspace routes include /api/v1/orgs (plus /orgs/:orgId/api-keys and /audit-logs), /api/v1/projects, /api/v1/sources (connect, trigger /sync, list /jobs and /documents), /api/v1/webhooks/github, /api/v1/insights (API endpoints, ADRs, indexed symbols), and /api/v1/usage.

## Tool Calling Loop
RagAgentService executes up to MAX_TOOL_ITERATIONS = 4 read-only tool calls (retrieve_knowledge, lookup_document_chunk, search_symbols, traverse_edges, list_project_sources) validated by strict JSON Schema Draft-07 schemas.`,
  },
  {
    id: 'aurx-deployment-pricing',
    filename: 'aurx-deployment-pricing.md',
    visibility: 'public',
    allowedRoles: ['patient', 'staff', 'admin'],
    content: `# Deployment, Vector DB Seeding & Pricing Tiers

## Vector DB Seeding (seed:kb)
Run pnpm --filter @aurx/server seed:kb to pre-build ./data/aurx.db (or AURX_STORE_PATH when AURX_STORAGE_DRIVER=json). Startup seeding and seed:kb verify contentHash and probe the active embedding dimension to automatically re-embed on model or corpus changes.

## Static Web + AWS EC2 / Docker Deployment
Deploy @aurx/web to GitHub Pages with VITE_API_BASE_URL pointing to your AWS EC2 + Caddy HTTPS endpoint (deploy/aws-ec2-userdata.sh, deploy/Caddyfile) or run both containers via docker-compose.yml. Set AURX_CORS_ORIGINS on @aurx/server to allow cross-origin requests from your Pages origin.

## Commercial Plan Tiers
AURX.AI meters connectedRepos, indexedDocs, storageBytes, embeddingTokens, queryCount, and activeUsers against DEFAULT_PLAN_LIMITS for developer, team, and enterprise tiers (configured via AURX_PLAN_TIER).`,
  },
  {
    id: 'aurx-internal-ops-runbook',
    filename: 'aurx-internal-ops-runbook.md',
    visibility: 'internal',
    allowedRoles: ['staff', 'admin'],
    content: `# Internal Engineering Operations Runbook

## Encryption Key Rotation (AURX_ENCRYPTION_KEY)
To rotate AURX_ENCRYPTION_KEY without breaking connected GitHub or Google Drive sources, re-encrypt stored records in encrypted_credentials using CredentialVault during a maintenance window and restart @aurx/server with the new 32-byte key.

## Vector DB Re-Indexing & Sync Recovery
If embedding models change (for example switching between mock 256-dim and nvidia/nemotron-3.5-embed-1b), run pnpm --filter @aurx/server seed:kb to re-embed the built-in corpus and trigger POST /api/v1/sources/:id/sync for external connector sources. Inspect failed sync_jobs via /api/v1/insights.`,
  },
];

/**
 * Seeds {@link DEFAULT_AURX_DOCS} idempotently into `vectorStore`.
 * Removes legacy stale docs, checks per-doc `contentHash` and active embedding
 * dimension, and only re-embeds/upserts documents that are missing or out of date.
 */
export async function seedDefaultAurxDocs(
  vectorStore: VectorStoreAdapter,
  ingestionService: IngestionService
): Promise<number> {
  const existing = await vectorStore.listDocuments();
  const existingById = new Map(existing.map((doc) => [doc.id, doc]));

  for (const legacyId of LEGACY_AURX_DOC_IDS) {
    if (existingById.has(legacyId)) {
      await vectorStore.deleteDocument(legacyId);
      existingById.delete(legacyId);
    }
  }

  // Skip probing when the store has no remaining docs since every seed doc will be ingested.
  let probeDim: number | null = null;
  if (existingById.size > 0 && typeof ingestionService.probeEmbeddingDimension === 'function') {
    probeDim = await ingestionService.probeEmbeddingDimension();
  }

  const dimAwareStore = vectorStore as DimensionAwareStore;
  let seeded = 0;

  for (const doc of DEFAULT_AURX_DOCS) {
    const existingDoc = existingById.get(doc.id);
    const expectedHash = computeDocContentHash(doc.content);

    let needsUpsert = !existingDoc || existingDoc.contentHash !== expectedHash;

    if (!needsUpsert && probeDim !== null && typeof dimAwareStore.getDocumentEmbeddingDimension === 'function') {
      const storedDim = await dimAwareStore.getDocumentEmbeddingDimension(doc.id);
      if (storedDim !== null && storedDim !== probeDim) {
        needsUpsert = true;
      }
    }

    if (!needsUpsert) {
      continue;
    }

    await ingestionService.ingestDocument({
      documentId: doc.id,
      filename: doc.filename,
      data: doc.content,
      visibility: doc.visibility,
      allowedRoles: doc.allowedRoles,
    });
    seeded++;
  }

  return seeded;
}
