import {
  AurxApiClient,
  AurxApiError,
  type ChatStreamRequest,
  type Citation,
  type HealthResponse,
  type SSEEvent,
} from '@aurx/core';
import { resolveApiBaseUrl } from '../api/platformClient.js';

/** Keyword-matched deterministic replay script used when the live server is offline or rate-limited. */
export interface DemoReplayScenario {
  keywords: string[];
  answer: string;
  citations: Citation[];
}

const DEMO_SCENARIOS: DemoReplayScenario[] = [
  {
    keywords: ['quota_exceeded', 'rate_limit_exceeded', 'quota', 'rate limit', 'rate_limit'],
    answer:
      '`QUOTA_EXCEEDED` is raised when an organization reaches its monthly query or embedding token cap in `UsageService`, while `RATE_LIMIT_EXCEEDED` (HTTP `429`) triggers when per-minute sliding-window request limits are exceeded [1]. `DemoFallbackApiClient` automatically detects `429` responses and switches to Demo Replay Mode, while transient server/webhook retries use exponential backoff with jitter [2].',
    citations: [
      {
        index: 1,
        documentId: 'aurx-api-reference',
        title: 'aurx-api-reference.md',
        score: 0.95,
        location: 'Section: Quotas & Rate Limiting',
        sourceProvider: 'github',
        repoFullName: 'aurx-ai/platform',
        branch: 'main',
        filePath: 'apps/server/src/middleware/rateLimit.ts',
        startLine: 1,
        endLine: 45,
        symbolName: 'rateLimitMiddleware',
        epistemicTier: 'verified',
        excerpt:
          'Per-key and per-org sliding window limiters return HTTP 429 RATE_LIMIT_EXCEEDED with Retry-After headers; plan caps return QUOTA_EXCEEDED.',
      },
      {
        index: 2,
        documentId: 'aurx-sdk-integration',
        title: 'aurx-sdk-integration.md',
        score: 0.89,
        location: 'Section: Client Fallback & Retries',
        sourceProvider: 'github',
        repoFullName: 'aurx-ai/platform',
        branch: 'main',
        filePath: 'apps/web/src/data/demoReplay.ts',
        startLine: 311,
        endLine: 338,
        symbolName: 'DemoFallbackApiClient.streamChat',
        epistemicTier: 'evidence_backed',
        excerpt:
          'DemoFallbackApiClient catches HTTP 429 and network errors from streamChat() and activates Demo Replay Mode with a status reason.',
      },
    ],
  },
  {
    keywords: ['webhook', 'retry', 'retries', 'backoff'],
    answer:
      'AURX.AI configures webhook delivery retries using exponential backoff with jitter (`maxAttempts: 5`, base delay `500 ms`, cap `30 s`) [1]. Failed deliveries with `429` or `5xx` status codes are automatically re-queued, while `4xx` client errors dead-letter immediately to protect downstream quotas [2].',
    citations: [
      {
        index: 1,
        documentId: 'aurx-webhooks-md',
        title: 'webhooks.ts',
        score: 0.94,
        location: 'Section: Retry Policy & Backoff',
        sourceProvider: 'github',
        repoFullName: 'aurx-ai/platform',
        branch: 'main',
        filePath: 'apps/server/src/routes/webhooks.ts',
        startLine: 18,
        endLine: 44,
        commitSha: '9f8e7d6c5b4a3210',
        symbolName: 'createWebhookRoutes',
        externalUrl: 'https://github.com/aurx-ai/platform/blob/main/apps/server/src/routes/webhooks.ts#L18-L44',
        epistemicTier: 'verified',
        excerpt:
          'Webhook endpoints support exponential backoff with full jitter: maxAttempts = 5, initialDelayMs = 500, maxDelayMs = 30000. Configure via webhookRetryPolicy in server options.',
      },
      {
        index: 2,
        documentId: 'aurx-security-md',
        title: 'syncOrchestrator.ts',
        score: 0.87,
        location: 'Section: Delivery Guardrails',
        sourceProvider: 'github',
        repoFullName: 'aurx-ai/platform',
        branch: 'main',
        filePath: 'apps/server/src/services/syncOrchestrator.ts',
        startLine: 92,
        endLine: 120,
        commitSha: '9f8e7d6c5b4a3210',
        symbolName: 'computeBackoffMs',
        externalUrl: 'https://github.com/aurx-ai/platform/blob/main/apps/server/src/services/syncOrchestrator.ts#L92-L120',
        epistemicTier: 'evidence_backed',
        excerpt:
          'Transient 429 and 5xx responses trigger automatic retry scheduling; permanent 400/401/403 responses move directly to the dead-letter log with redacted headers.',
      },
    ],
  },
  {
    keywords: ['rbac', 'acl', 'security', 'permission', 'key', 'hallucination'],
    answer:
      'AURX.AI enforces **pre-retrieval RBAC/ACL filtering** before chunks enter the prompt context, ensuring unauthorized tenant documents are never retrieved or leaked [1]. Provider API keys stay strictly on `apps/server`, and a `minConfidence` gate (`0.25` default) short-circuits low-score queries with `retrieval_empty` instead of hallucinating [2].',
    citations: [
      {
        index: 1,
        documentId: 'aurx-security-md',
        title: 'sqliteHybridStore.ts',
        score: 0.96,
        location: 'Section: Pre-Retrieval ACL & Isolation',
        sourceProvider: 'github',
        repoFullName: 'aurx-ai/platform',
        branch: 'main',
        filePath: 'apps/server/src/adapters/sqliteHybridStore.ts',
        startLine: 210,
        endLine: 245,
        commitSha: '4c3d2e1f0a9b8c7d',
        symbolName: 'queryScoped',
        externalUrl: 'https://github.com/aurx-ai/platform/blob/main/apps/server/src/adapters/sqliteHybridStore.ts#L210-L245',
        epistemicTier: 'verified',
        excerpt:
          'VectorStoreAdapter.query() applies tenant/role metadata filters prior to top-K scoring, and buildEngineeringPrompt() wraps untrusted context in escaped XML delimiters.',
      },
      {
        index: 2,
        documentId: 'aurx-rag-gate-md',
        title: 'ragAgentService.ts',
        score: 0.91,
        location: 'Section: Zero-Hallucination Gate',
        sourceProvider: 'github',
        repoFullName: 'aurx-ai/platform',
        branch: 'main',
        filePath: 'apps/server/src/services/ragAgentService.ts',
        startLine: 112,
        endLine: 148,
        commitSha: '4c3d2e1f0a9b8c7d',
        symbolName: 'streamChat',
        epistemicTier: 'evidence_backed',
        excerpt:
          'If hybridRetrieve() returns zero chunks above minConfidence, RagAgentService emits retrieval_empty and skips the LLM call completely.',
      },
    ],
  },
  {
    keywords: ['sdk', 'react', 'embed', 'web component', 'install', 'quickstart'],
    answer:
      'Drop AURX.AI into any React app with `<AurxChat config={...} />` from `@aurx/react`, or into any framework (Vue, Svelte, plain HTML) via `@aurx/embed` using `<aurx-chat>` Shadow DOM isolation [1]. Both share `@aurx/core` for Zod config validation, 60 fps `requestAnimationFrame` streaming, and IndexedDB persistence [2].',
    citations: [
      {
        index: 1,
        documentId: 'aurx-sdk-integration',
        title: 'aurx-sdk-integration.md',
        score: 0.95,
        location: 'Section: React & Web Component Quickstart',
        excerpt:
          'Mount <AurxChat config={config} /> in React 18/19 or register <aurx-chat> via @aurx/embed with full ShadowRoot CSS encapsulation.',
      },
      {
        index: 2,
        documentId: 'aurx-platform-overview',
        title: 'aurx-platform-overview.md',
        score: 0.89,
        location: 'Section: Monorepo Architecture',
        excerpt:
          'validateAurxConfig() returns a non-throwing discriminated result and renders <AurxErrorCard /> on invalid configs without crashing the host app.',
      },
    ],
  },
  {
    keywords: ['nvidia', 'nim', 'nemotron', 'model', 'provider', 'embed'],
    answer:
      'AURX.AI integrates NVIDIA NIM (`nvidia-nim`) using `nvidia/nemotron-3.5-lightning-30b-a3b` for low-TTFT streaming (`enable_thinking: false`, `temperature: 0.2`) and `nvidia/nemotron-3.5-embed-1b` for passage/query embeddings [1]. When `NVIDIA_API_KEY` is configured on `@aurx/server`, `createProviderResolver` auto-selects `nvidia-nim` and wraps embeddings in `FallbackEmbeddingAdapter` [2].',
    citations: [
      {
        index: 1,
        documentId: 'aurx-llm-nvidia-nim',
        title: 'aurx-llm-nvidia-nim.md',
        score: 0.96,
        location: 'Section: NVIDIA NIM Configuration',
        sourceProvider: 'github',
        repoFullName: 'aurx-ai/platform',
        branch: 'main',
        filePath: 'apps/server/src/adapters/llmProviders.ts',
        startLine: 331,
        endLine: 390,
        symbolName: 'NvidiaNimLlmAdapter',
        epistemicTier: 'verified',
        excerpt:
          'NvidiaNimLlmAdapter calls /chat/completions with nvidia/nemotron-3.5-lightning-30b-a3b and chat_template_kwargs: { enable_thinking: false }.',
      },
      {
        index: 2,
        documentId: 'aurx-llm-nvidia-nim',
        title: 'aurx-llm-nvidia-nim.md',
        score: 0.91,
        location: 'Section: Embeddings & Fallback Resilience',
        sourceProvider: 'github',
        repoFullName: 'aurx-ai/platform',
        branch: 'main',
        filePath: 'apps/server/src/adapters/llmProviders.ts',
        startLine: 438,
        endLine: 458,
        symbolName: 'FallbackEmbeddingAdapter',
        epistemicTier: 'evidence_backed',
        excerpt:
          'FallbackEmbeddingAdapter wraps NvidiaNimEmbeddingAdapter and falls back to 256-dim MockEmbeddingAdapter on HTTP 403, 404, or 410.',
      },
    ],
  },
  {
    keywords: ['sqlite', 'seed:kb', 'vector', 'fts5', 'hybrid', 'dimension', 'database'],
    answer:
      'AURX.AI persists documents, FTS5 full-text indexes, and Float32 embedding BLOBs in `SqliteHybridStore` (`./data/aurx.db` with WAL enabled) [1]. Running `pnpm --filter @aurx/server seed:kb` or booting `@aurx/server` verifies SHA-256 `contentHash` and probes the active embedding dimension to re-embed automatically on model changes [2].',
    citations: [
      {
        index: 1,
        documentId: 'aurx-platform-overview',
        title: 'aurx-platform-overview.md',
        score: 0.94,
        location: 'Section: Zero-Docker & SQLite FTS5+WAL Storage',
        sourceProvider: 'github',
        repoFullName: 'aurx-ai/platform',
        branch: 'main',
        filePath: 'apps/server/src/adapters/sqliteHybridStore.ts',
        startLine: 61,
        endLine: 75,
        symbolName: 'SqliteHybridStore',
        epistemicTier: 'verified',
        excerpt:
          'SqliteHybridStore uses node:sqlite with WAL mode, FTS5 bm25() lexical scoring, and Float32 vector BLOBs.',
      },
      {
        index: 2,
        documentId: 'aurx-deployment-pricing',
        title: 'aurx-deployment-pricing.md',
        score: 0.9,
        location: 'Section: Vector DB Seeding (seed:kb)',
        sourceProvider: 'github',
        repoFullName: 'aurx-ai/platform',
        branch: 'main',
        filePath: 'apps/server/src/seed/aurxDocs.ts',
        startLine: 1,
        endLine: 45,
        symbolName: 'seedDefaultAurxDocs',
        epistemicTier: 'evidence_backed',
        excerpt:
          'seedDefaultAurxDocs probes the active embedding dimension and re-embeds any doc whose contentHash or vector length mismatches.',
      },
    ],
  },
];

const DEFAULT_DEMO_SCENARIO: DemoReplayScenario = {
  keywords: [],
  answer:
    'AURX.AI combines **Hybrid Dense + BM25 retrieval** with an adaptive 3-pane desktop and touch-first mobile UI [1]. Every response streams at 60 fps with collapsible agent reasoning steps and clickable inline citations `[1]` backed by your indexed knowledge sources [2].',
  citations: [
    {
      index: 1,
      documentId: 'aurx-overview-md',
      title: 'aurx-overview.md',
      score: 0.93,
      location: 'Section: Hybrid RAG & Adaptive UI',
      excerpt:
        'AURX.AI pairs hybridRetrieve() (256-dim cosine + BM25 RRF fusion) with useViewportBreakpoint() to render a 3-pane desktop workspace or mobile bottom-sheet inspector.',
    },
    {
      index: 2,
      documentId: 'aurx-streaming-md',
      title: 'aurx-streaming.md',
      score: 0.88,
      location: 'Section: 60 fps SSE Streaming',
      excerpt:
        'useAurxChat batches SSE token deltas via requestAnimationFrame into an aria-live="polite" region and attaches verified [1]..[k] citations.',
    },
  ],
};

function selectDemoScenario(prompt: string): DemoReplayScenario {
  const normalized = prompt.toLowerCase();
  for (const scenario of DEMO_SCENARIOS) {
    if (scenario.keywords.some((kw) => normalized.includes(kw))) {
      return scenario;
    }
  }
  return DEFAULT_DEMO_SCENARIO;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true }
    );
  });
}

/** Configuration options for {@link DemoFallbackApiClient}. */
export interface DemoFallbackApiClientOptions {
  apiBaseUrl?: string;
  timeoutMs?: number;
  forceReplay?: boolean;
  tokenDelayMs?: number;
  onReplayActivated?: (reason: string) => void;
}

/**
 * Wraps AurxApiClient so the marketing playground tries the live backend first
 * and seamlessly falls back to deterministic Demo Replay Mode when offline,
 * rate-limited (429), or when the backend server is unreachable.
 */
export class DemoFallbackApiClient extends AurxApiClient {
  private forceReplay: boolean;
  private readonly tokenDelayMs: number;
  private readonly onReplayActivated?: (reason: string) => void;

  constructor(options?: DemoFallbackApiClientOptions) {
    super({
      apiBaseUrl: resolveApiBaseUrl(options?.apiBaseUrl),
      timeoutMs: options?.timeoutMs ?? 8000,
    });
    this.forceReplay = options?.forceReplay ?? false;
    this.tokenDelayMs = options?.tokenDelayMs ?? 12;
    this.onReplayActivated = options?.onReplayActivated;
  }

  setForceReplay(enabled: boolean): void {
    this.forceReplay = enabled;
  }

  async checkBackendHealth(signal?: AbortSignal): Promise<HealthResponse | null> {
    if (this.forceReplay) return null;
    try {
      return await super.health(signal);
    } catch {
      return null;
    }
  }

  override async streamChat(
    request: ChatStreamRequest,
    options: {
      onEvent: (event: SSEEvent) => void;
      signal?: AbortSignal;
      timeoutMs?: number;
    }
  ): Promise<void> {
    if (this.forceReplay) {
      this.onReplayActivated?.('Demo Replay Mode enabled');
      await this.runDemoReplay(request.message, options.onEvent, options.signal);
      return;
    }

    try {
      await super.streamChat(request, options);
    } catch (err) {
      if (options.signal?.aborted) {
        throw err;
      }
      const reason =
        err instanceof AurxApiError && err.status === 429
          ? 'Rate limited (429) — switched to Demo Replay Mode'
          : 'Live server unreachable — running Demo Replay Mode';
      this.onReplayActivated?.(reason);
      await this.runDemoReplay(request.message, options.onEvent, options.signal);
    }
  }

  private async runDemoReplay(
    prompt: string,
    onEvent: (event: SSEEvent) => void,
    signal?: AbortSignal
  ): Promise<void> {
    const scenario = selectDemoScenario(prompt);

    onEvent({
      event: 'step',
      data: {
        stepId: 'demo-retrieval',
        type: 'retrieval',
        label: 'Searching indexed AURX.AI corpus (Demo Replay)',
        status: 'running',
      },
    });
    await sleep(this.tokenDelayMs * 2, signal);

    onEvent({
      event: 'step',
      data: {
        stepId: 'demo-retrieval',
        type: 'retrieval',
        label: `Retrieved ${scenario.citations.length} grounded chunks`,
        status: 'done',
      },
    });

    onEvent({
      event: 'step',
      data: {
        stepId: 'demo-synthesis',
        type: 'synthesis',
        label: 'Synthesizing cited response',
        status: 'running',
      },
    });

    const words = scenario.answer.split(' ');
    for (let i = 0; i < words.length; i += 2) {
      if (signal?.aborted) return;
      const chunk = words.slice(i, i + 2).join(' ') + (i + 2 < words.length ? ' ' : '');
      onEvent({
        event: 'token',
        data: { delta: chunk },
      });
      await sleep(this.tokenDelayMs, signal);
    }

    onEvent({
      event: 'step',
      data: {
        stepId: 'demo-synthesis',
        type: 'synthesis',
        label: 'Synthesizing cited response',
        status: 'done',
      },
    });

    onEvent({
      event: 'citations',
      data: { citations: scenario.citations },
    });

    onEvent({
      event: 'done',
      data: { finishReason: 'stop' },
    });
  }
}
