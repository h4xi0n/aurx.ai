import type { EmbeddingAdapter, LLMProviderAdapter } from '@aurx/core/adapters';
import { MockEmbeddingAdapter, MockLLMProvider } from '@aurx/core/rag';
import type { DomainPreset, HistoryTurn, ModelProvider } from '@aurx/core/schema';
import { AppError } from '../middleware/errorHandler.js';

export class ProviderUpstreamError extends Error {
  readonly status: number;
  readonly retryable: boolean;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ProviderUpstreamError';
    this.status = status;
    this.retryable = status === 429 || status >= 500;
  }
}

async function* iterateNdjsonOrSseLines(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal
): AsyncIterable<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const onAbort = () => {
    void reader.cancel().catch(() => {});
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    while (true) {
      if (signal?.aborted) break;
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed) yield trimmed;
      }
    }
    const tail = buffer.trim();
    if (tail && !signal?.aborted) {
      yield tail;
    }
  } finally {
    signal?.removeEventListener('abort', onAbort);
    reader.releaseLock();
  }
}

export class OpenAIAdapter implements LLMProviderAdapter {
  constructor(
    private readonly apiKey: string,
    private readonly model = 'gpt-4o-mini',
    private readonly baseUrl = 'https://api.openai.com/v1'
  ) {}

  async *streamChat(params: {
    systemPrompt: string;
    messages: HistoryTurn[];
    signal?: AbortSignal;
  }): AsyncIterable<string> {
    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        stream: true,
        messages: [
          { role: 'system', content: params.systemPrompt },
          ...params.messages.map((m) => ({ role: m.role, content: m.content })),
        ],
      }),
      signal: params.signal,
    });

    if (!res.ok || !res.body) {
      throw new ProviderUpstreamError(res.status, `OpenAI upstream error (${res.status}).`);
    }

    for await (const line of iterateNdjsonOrSseLines(res.body, params.signal)) {
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') return;
      try {
        const parsed = JSON.parse(payload) as {
          choices?: Array<{ delta?: { content?: string } }>;
        };
        const delta = parsed.choices?.[0]?.delta?.content;
        if (delta) yield delta;
      } catch {
        // Ignore malformed SSE keepalive frames
      }
    }
  }
}

export class OpenAIEmbeddingAdapter implements EmbeddingAdapter {
  constructor(
    private readonly apiKey: string,
    private readonly model = 'text-embedding-3-small',
    private readonly baseUrl = 'https://api.openai.com/v1'
  ) {}

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const res = await fetch(`${this.baseUrl}/embeddings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        input: texts,
      }),
    });

    if (!res.ok) {
      throw new ProviderUpstreamError(res.status, `OpenAI embedding error (${res.status}).`);
    }

    const json = (await res.json()) as { data: Array<{ embedding: number[]; index: number }> };
    return json.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
  }
}

export class AnthropicAdapter implements LLMProviderAdapter {
  constructor(
    private readonly apiKey: string,
    private readonly model = 'claude-3-7-sonnet-20250219',
    private readonly baseUrl = 'https://api.anthropic.com/v1'
  ) {}

  async *streamChat(params: {
    systemPrompt: string;
    messages: HistoryTurn[];
    signal?: AbortSignal;
  }): AsyncIterable<string> {
    const res = await fetch(`${this.baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: 1024,
        stream: true,
        system: params.systemPrompt,
        messages: params.messages.map((m) => ({
          role: m.role,
          content: m.content,
        })),
      }),
      signal: params.signal,
    });

    if (!res.ok || !res.body) {
      throw new ProviderUpstreamError(res.status, `Anthropic upstream error (${res.status}).`);
    }

    for await (const line of iterateNdjsonOrSseLines(res.body, params.signal)) {
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      try {
        const parsed = JSON.parse(payload) as {
          type?: string;
          delta?: { type?: string; text?: string };
        };
        if (parsed.type === 'content_block_delta' && parsed.delta?.text) {
          yield parsed.delta.text;
        }
      } catch {
        // Ignore non-JSON lines
      }
    }
  }
}

export class GeminiAdapter implements LLMProviderAdapter {
  constructor(
    private readonly apiKey: string,
    private readonly model = 'gemini-2.5-flash',
    private readonly baseUrl = 'https://generativelanguage.googleapis.com/v1beta'
  ) {}

  async *streamChat(params: {
    systemPrompt: string;
    messages: HistoryTurn[];
    signal?: AbortSignal;
  }): AsyncIterable<string> {
    const url = `${this.baseUrl}/models/${encodeURIComponent(this.model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(this.apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: params.systemPrompt }] },
        contents: params.messages.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        })),
      }),
      signal: params.signal,
    });

    if (!res.ok || !res.body) {
      throw new ProviderUpstreamError(res.status, `Gemini upstream error (${res.status}).`);
    }

    for await (const line of iterateNdjsonOrSseLines(res.body, params.signal)) {
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      try {
        const parsed = JSON.parse(payload) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = parsed.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) yield text;
      } catch {
        // Ignore non-JSON lines
      }
    }
  }
}

export class GeminiEmbeddingAdapter implements EmbeddingAdapter {
  constructor(
    private readonly apiKey: string,
    private readonly model = 'text-embedding-004',
    private readonly baseUrl = 'https://generativelanguage.googleapis.com/v1beta'
  ) {}

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const results: number[][] = [];
    for (const text of texts) {
      const url = `${this.baseUrl}/models/${encodeURIComponent(this.model)}:embedContent?key=${encodeURIComponent(this.apiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: { parts: [{ text }] },
        }),
      });
      if (!res.ok) {
        throw new ProviderUpstreamError(res.status, `Gemini embedding error (${res.status}).`);
      }
      const json = (await res.json()) as { embedding?: { values?: number[] } };
      results.push(json.embedding?.values ?? []);
    }
    return results;
  }
}

export class OllamaAdapter implements LLMProviderAdapter {
  constructor(
    private readonly baseUrl = 'http://127.0.0.1:11434',
    private readonly model = 'llama3.2'
  ) {}

  async *streamChat(params: {
    systemPrompt: string;
    messages: HistoryTurn[];
    signal?: AbortSignal;
  }): AsyncIterable<string> {
    const res = await fetch(`${this.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.model,
        stream: true,
        messages: [
          { role: 'system', content: params.systemPrompt },
          ...params.messages.map((m) => ({ role: m.role, content: m.content })),
        ],
      }),
      signal: params.signal,
    });

    if (!res.ok || !res.body) {
      throw new ProviderUpstreamError(res.status, `Ollama upstream error (${res.status}).`);
    }

    for await (const line of iterateNdjsonOrSseLines(res.body, params.signal)) {
      try {
        const parsed = JSON.parse(line) as { message?: { content?: string }; done?: boolean };
        if (parsed.message?.content) {
          yield parsed.message.content;
        }
        if (parsed.done) return;
      } catch {
        // Ignore malformed NDJSON lines
      }
    }
  }
}

export class OllamaEmbeddingAdapter implements EmbeddingAdapter {
  constructor(
    private readonly baseUrl = 'http://127.0.0.1:11434',
    private readonly model = 'nomic-embed-text'
  ) {}

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const results: number[][] = [];
    for (const text of texts) {
      const res = await fetch(`${this.baseUrl}/api/embeddings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: this.model, prompt: text }),
      });
      if (!res.ok) {
        throw new ProviderUpstreamError(res.status, `Ollama embedding error (${res.status}).`);
      }
      const json = (await res.json()) as { embedding?: number[] };
      results.push(json.embedding ?? []);
    }
    return results;
  }
}

export const DEFAULT_NIM_BASE_URL = 'https://integrate.api.nvidia.com/v1';
export const DEFAULT_NIM_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';
export const DEFAULT_NIM_EMBED_MODEL = 'nvidia/nemotron-3.5-embed-1b';

export class NvidiaNimLlmAdapter implements LLMProviderAdapter {
  private readonly normalizedBaseUrl: string;

  constructor(
    private readonly apiKey: string,
    private readonly model = DEFAULT_NIM_MODEL,
    baseUrl = DEFAULT_NIM_BASE_URL
  ) {
    this.normalizedBaseUrl = baseUrl.replace(/\/+$/, '');
  }

  async *streamChat(params: {
    systemPrompt: string;
    messages: HistoryTurn[];
    signal?: AbortSignal;
  }): AsyncIterable<string> {
    const res = await fetch(`${this.normalizedBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        stream: true,
        temperature: 0.2,
        max_tokens: 2048,
        chat_template_kwargs: { enable_thinking: false },
        messages: [
          { role: 'system', content: params.systemPrompt },
          ...params.messages.map((m) => ({ role: m.role, content: m.content })),
        ],
      }),
      signal: params.signal,
    });

    if (!res.ok || !res.body) {
      throw new ProviderUpstreamError(res.status, `NVIDIA NIM upstream error (${res.status}).`);
    }

    for await (const line of iterateNdjsonOrSseLines(res.body, params.signal)) {
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') return;
      try {
        const parsed = JSON.parse(payload) as {
          choices?: Array<{ delta?: { content?: string } }>;
        };
        const delta = parsed.choices?.[0]?.delta?.content;
        if (delta) yield delta;
      } catch {
        // Ignore malformed SSE keepalive frames
      }
    }
  }
}

export class NvidiaNimEmbeddingAdapter implements EmbeddingAdapter {
  private readonly normalizedBaseUrl: string;

  constructor(
    private readonly apiKey: string,
    private readonly model = DEFAULT_NIM_EMBED_MODEL,
    baseUrl = DEFAULT_NIM_BASE_URL,
    private readonly defaultInputType: 'query' | 'passage' = 'query'
  ) {
    this.normalizedBaseUrl = baseUrl.replace(/\/+$/, '');
  }

  async embed(
    texts: string[],
    inputType: 'query' | 'passage' = this.defaultInputType
  ): Promise<number[][]> {
    if (texts.length === 0) return [];
    const res = await fetch(`${this.normalizedBaseUrl}/embeddings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        input: texts,
        input_type: inputType,
      }),
    });

    if (!res.ok) {
      throw new ProviderUpstreamError(res.status, `NVIDIA NIM embedding error (${res.status}).`);
    }

    const json = (await res.json()) as { data: Array<{ embedding: number[]; index: number }> };
    return json.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
  }
}

const EMBEDDING_FALLBACK_STATUSES = new Set([403, 404, 410]);

/**
 * Wraps a cloud EmbeddingAdapter and falls back to MockEmbeddingAdapter when
 * the upstream endpoint returns 403/404/410 (e.g., key lacks embedding scope
 * or an embedding model is unavailable/EOL).
 */
export class FallbackEmbeddingAdapter implements EmbeddingAdapter {
  constructor(
    private readonly primary: EmbeddingAdapter,
    private readonly fallback: EmbeddingAdapter = new MockEmbeddingAdapter()
  ) {}

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    try {
      return await this.primary.embed(texts);
    } catch (error) {
      if (
        error instanceof ProviderUpstreamError &&
        EMBEDDING_FALLBACK_STATUSES.has(error.status)
      ) {
        return this.fallback.embed(texts);
      }
      throw error;
    }
  }
}

export interface ServerEnvConfig {
  NODE_ENV?: string;
  AURX_ALLOW_INSECURE_DEV_AUTH?: string;
  AURX_DEFAULT_PROVIDER?: string;
  AURX_FALLBACK_PROVIDER?: string;
  AURX_DOMAIN_PRESET?: DomainPreset;
  AURX_CORS_ORIGINS?: string;
  AURX_CORS_ORIGIN?: string;
  AURX_STAFF_TOKEN?: string;
  AURX_ADMIN_TOKEN?: string;
  OPENAI_API_KEY?: string;
  AURX_OPENAI_MODEL?: string;
  ANTHROPIC_API_KEY?: string;
  AURX_ANTHROPIC_MODEL?: string;
  GEMINI_API_KEY?: string;
  AURX_GEMINI_MODEL?: string;
  OLLAMA_BASE_URL?: string;
  AURX_OLLAMA_MODEL?: string;
  NVIDIA_API_KEY?: string;
  AURX_NIM_BASE_URL?: string;
  AURX_NIM_MODEL?: string;
  AURX_NIM_EMBED_MODEL?: string;
  AURX_STORAGE_DRIVER?: string;
  AURX_SQLITE_PATH?: string;
  AURX_ENCRYPTION_KEY?: string;
  AURX_GITHUB_WEBHOOK_SECRET?: string;
  AURX_PLAN_TIER?: string;
  mockChunkDelayMs?: number;
}

export interface ResolvedProvider {
  provider: ModelProvider;
  llm: LLMProviderAdapter;
  embedding: EmbeddingAdapter;
  fallbackLlm?: LLMProviderAdapter;
}

export type ProviderResolver = (requestedProvider?: ModelProvider) => ResolvedProvider;

function isModelProvider(val: string | undefined): val is ModelProvider {
  return (
    val === 'mock' ||
    val === 'openai' ||
    val === 'anthropic' ||
    val === 'gemini' ||
    val === 'ollama' ||
    val === 'nvidia-nim'
  );
}

function buildAdapterForProvider(
  provider: ModelProvider,
  env: ServerEnvConfig
): { llm: LLMProviderAdapter; embedding: EmbeddingAdapter } | null {
  switch (provider) {
    case 'mock':
      return {
        llm: new MockLLMProvider({ chunkDelayMs: env.mockChunkDelayMs ?? 15 }),
        embedding: new MockEmbeddingAdapter(),
      };
    case 'openai': {
      const key = env.OPENAI_API_KEY?.trim();
      if (!key) return null;
      return {
        llm: new OpenAIAdapter(key, env.AURX_OPENAI_MODEL || 'gpt-4o-mini'),
        embedding: new FallbackEmbeddingAdapter(new OpenAIEmbeddingAdapter(key)),
      };
    }
    case 'anthropic': {
      const key = env.ANTHROPIC_API_KEY?.trim();
      if (!key) return null;
      return {
        llm: new AnthropicAdapter(key, env.AURX_ANTHROPIC_MODEL || 'claude-3-7-sonnet-20250219'),
        // Anthropic does not offer a native embedding endpoint; fall back to deterministic local embedder
        embedding: new MockEmbeddingAdapter(),
      };
    }
    case 'gemini': {
      const key = env.GEMINI_API_KEY?.trim();
      if (!key) return null;
      return {
        llm: new GeminiAdapter(key, env.AURX_GEMINI_MODEL || 'gemini-2.5-flash'),
        embedding: new FallbackEmbeddingAdapter(new GeminiEmbeddingAdapter(key)),
      };
    }
    case 'ollama':
      return {
        llm: new OllamaAdapter(
          env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434',
          env.AURX_OLLAMA_MODEL || 'llama3.2'
        ),
        embedding: new OllamaEmbeddingAdapter(env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434'),
      };
    case 'nvidia-nim': {
      const key = env.NVIDIA_API_KEY?.trim();
      if (!key) return null;
      const baseUrl = env.AURX_NIM_BASE_URL?.trim() || DEFAULT_NIM_BASE_URL;
      return {
        llm: new NvidiaNimLlmAdapter(
          key,
          env.AURX_NIM_MODEL?.trim() || DEFAULT_NIM_MODEL,
          baseUrl
        ),
        embedding: new FallbackEmbeddingAdapter(
          new NvidiaNimEmbeddingAdapter(
            key,
            env.AURX_NIM_EMBED_MODEL?.trim() || DEFAULT_NIM_EMBED_MODEL,
            baseUrl
          )
        ),
      };
    }
  }
}

/**
 * Creates a resolver that maps a requested (or default) {@link ModelProvider} to
 * its configured LLM and embedding adapters, plus an optional `fallbackLlm`.
 * Precedence for the default provider: `AURX_DEFAULT_PROVIDER` -> `'nvidia-nim'`
 * when `NVIDIA_API_KEY` is non-empty -> `'mock'`.
 */
export function createProviderResolver(env: ServerEnvConfig = process.env): ProviderResolver {
  const hasNvidiaKey = Boolean(env.NVIDIA_API_KEY?.trim());
  const defaultProvider: ModelProvider = isModelProvider(env.AURX_DEFAULT_PROVIDER)
    ? env.AURX_DEFAULT_PROVIDER
    : hasNvidiaKey
      ? 'nvidia-nim'
      : 'mock';

  return (requestedProvider?: ModelProvider): ResolvedProvider => {
    const target = requestedProvider ?? defaultProvider;
    const primary = buildAdapterForProvider(target, env);

    if (!primary) {
      throw new AppError(
        400,
        'PROVIDER_NOT_CONFIGURED',
        `Requested provider "${target}" is not configured on this server.`
      );
    }

    let fallbackLlm: LLMProviderAdapter | undefined;
    if (
      isModelProvider(env.AURX_FALLBACK_PROVIDER) &&
      env.AURX_FALLBACK_PROVIDER !== target
    ) {
      fallbackLlm = buildAdapterForProvider(env.AURX_FALLBACK_PROVIDER, env)?.llm;
    }

    return {
      provider: target,
      llm: primary.llm,
      embedding: primary.embedding,
      fallbackLlm,
    };
  };
}
