import {
  DEFAULT_TIMEOUT_MS,
  type ChatStreamRequest,
  type DocumentsListResponse,
  type DocumentUploadResponse,
  type HealthResponse,
  type SSEEvent,
} from '../schema/api.js';
import { parseSSEStream } from './sseParser.js';

/** Configuration options for {@link AurxApiClient}. */
export interface AurxApiClientOptions {
  apiBaseUrl?: string;
  timeoutMs?: number;
  authToken?: string;
  fetchImpl?: typeof fetch;
}

/** Error thrown when an AURX.AI API request or SSE stream fails. */
export class AurxApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'AurxApiError';
  }
}

/**
 * Browser- and Node-compatible HTTP and SSE client for the AURX.AI `/api/v1` API.
 * Attaches `X-Aurx-Auth-Token` when configured and links external `AbortSignal`s with request timeouts.
 */
export class AurxApiClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly authToken?: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options?: AurxApiClientOptions) {
    const rawBase = options?.apiBaseUrl ?? '/api/v1';
    this.baseUrl = rawBase.replace(/\/+$/, '');
    this.timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.authToken = options?.authToken?.trim() || undefined;
    this.fetchImpl = options?.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  private withAuthHeaders(headers: Record<string, string> = {}): Record<string, string> {
    if (!this.authToken) return headers;
    return {
      ...headers,
      'X-Aurx-Auth-Token': this.authToken,
    };
  }

  private createLinkedAbort(externalSignal?: AbortSignal, timeoutMs?: number) {
    const controller = new AbortController();
    const effectiveTimeout = timeoutMs ?? this.timeoutMs;
    const timer =
      effectiveTimeout > 0
        ? setTimeout(() => {
            controller.abort(new DOMException('Request timed out', 'TimeoutError'));
          }, effectiveTimeout)
        : null;

    const onExternalAbort = () => {
      controller.abort(externalSignal?.reason);
    };

    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort(externalSignal.reason);
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    };

    return { signal: controller.signal, cleanup };
  }

  private async readError(res: Response): Promise<AurxApiError> {
    try {
      const json = (await res.json()) as { code?: string; message?: string };
      return new AurxApiError(
        res.status,
        json.code ?? `HTTP_${res.status}`,
        json.message ?? res.statusText
      );
    } catch {
      return new AurxApiError(res.status, `HTTP_${res.status}`, res.statusText);
    }
  }

  /** Checks backend health and active provider status (`GET /health`). */
  async health(signal?: AbortSignal): Promise<HealthResponse> {
    const linked = this.createLinkedAbort(signal);
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/health`, {
        method: 'GET',
        headers: this.withAuthHeaders(),
        signal: linked.signal,
      });
      if (!res.ok) throw await this.readError(res);
      return (await res.json()) as HealthResponse;
    } finally {
      linked.cleanup();
    }
  }

  /** Lists indexed documents visible to the current auth context (`GET /documents`). */
  async listDocuments(signal?: AbortSignal): Promise<DocumentsListResponse> {
    const linked = this.createLinkedAbort(signal);
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/documents`, {
        method: 'GET',
        headers: this.withAuthHeaders(),
        signal: linked.signal,
      });
      if (!res.ok) throw await this.readError(res);
      return (await res.json()) as DocumentsListResponse;
    } finally {
      linked.cleanup();
    }
  }

  /** Uploads a browser `File` (multipart) or inline `{ filename, content }` payload to `/documents`. */
  async uploadDocument(
    input: File | { filename: string; content: string },
    signal?: AbortSignal
  ): Promise<DocumentUploadResponse> {
    const linked = this.createLinkedAbort(signal);
    try {
      let body: BodyInit;
      const headers: Record<string, string> = this.withAuthHeaders();

      if (typeof File !== 'undefined' && input instanceof File) {
        const form = new FormData();
        form.append('file', input);
        body = form;
      } else {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(input);
      }

      const res = await this.fetchImpl(`${this.baseUrl}/documents`, {
        method: 'POST',
        headers,
        body,
        signal: linked.signal,
      });
      if (!res.ok) throw await this.readError(res);
      return (await res.json()) as DocumentUploadResponse;
    } finally {
      linked.cleanup();
    }
  }

  /** Deletes an indexed document by ID (`DELETE /documents/:id`). */
  async deleteDocument(id: string, signal?: AbortSignal): Promise<{ deleted: boolean }> {
    const linked = this.createLinkedAbort(signal);
    try {
      const res = await this.fetchImpl(
        `${this.baseUrl}/documents/${encodeURIComponent(id)}`,
        {
          method: 'DELETE',
          headers: this.withAuthHeaders(),
          signal: linked.signal,
        }
      );
      if (!res.ok) throw await this.readError(res);
      return (await res.json()) as { deleted: boolean };
    } finally {
      linked.cleanup();
    }
  }

  /** Streams typed RAG chat SSE events (`POST /chat/stream`), enforcing timeout and caller abort signals. */
  async streamChat(
    request: ChatStreamRequest,
    options: {
      onEvent: (event: SSEEvent) => void;
      signal?: AbortSignal;
      timeoutMs?: number;
    }
  ): Promise<void> {
    const linked = this.createLinkedAbort(options.signal, options.timeoutMs);
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/chat/stream`, {
        method: 'POST',
        headers: this.withAuthHeaders({
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        }),
        body: JSON.stringify(request),
        signal: linked.signal,
      });

      if (!res.ok) {
        throw await this.readError(res);
      }

      if (!res.body) {
        throw new AurxApiError(500, 'EMPTY_STREAM', 'Response stream body is missing.');
      }

      for await (const event of parseSSEStream(res.body)) {
        if (linked.signal.aborted) break;
        options.onEvent(event);
      }
    } finally {
      linked.cleanup();
    }
  }
}
