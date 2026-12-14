import {
  AurxApiClient,
  AurxApiError,
  type ChatStreamRequest,
  type Citation,
  type HealthResponse,
  type SSEEvent,
} from '@aurx/core';

export interface DemoReplayScenario {
  keywords: string[];
  answer: string;
  citations: Citation[];
}

const DEMO_SCENARIOS: DemoReplayScenario[] = [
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
        documentId: 'aurx-sdk-guide-md',
        title: 'aurx-sdk-guide.md',
        score: 0.95,
        location: 'Section: React & Web Component Quickstart',
        excerpt:
          'Mount <AurxChat config={config} /> in React 18/19 or register <aurx-chat> via @aurx/embed with full ShadowRoot CSS encapsulation.',
      },
      {
        index: 2,
        documentId: 'aurx-core-arch-md',
        title: 'aurx-core-architecture.md',
        score: 0.89,
        location: 'Section: Shared Runtime Contracts',
        excerpt:
          'validateAurxConfig() returns a non-throwing discriminated result and renders <AurxErrorCard /> on invalid configs without crashing the host app.',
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
      apiBaseUrl: options?.apiBaseUrl ?? '/api/v1',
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
