import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createProviderResolver,
  DEFAULT_NIM_BASE_URL,
  DEFAULT_NIM_EMBED_MODEL,
  DEFAULT_NIM_MODEL,
  FallbackEmbeddingAdapter,
  NvidiaNimEmbeddingAdapter,
  NvidiaNimLlmAdapter,
  ProviderUpstreamError,
} from '../adapters/llmProviders.js';
import { createApp } from '../app.js';
import { seedDefaultAurxDocs } from '../seed/aurxDocs.js';

function createSseStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

describe('NVIDIA NIM provider (NIM-01)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('fails fast with 400 PROVIDER_NOT_CONFIGURED when NVIDIA_API_KEY is missing', async () => {
    const { app } = createApp({
      env: {
        AURX_DEFAULT_PROVIDER: 'mock',
        NVIDIA_API_KEY: '',
        mockChunkDelayMs: 0,
      },
    });

    const res = await app.request('/api/v1/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'sess-nim-missing',
        message: 'Hello NIM',
        provider: 'nvidia-nim',
      }),
    });

    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string; message: string };
    expect(body.code).toBe('PROVIDER_NOT_CONFIGURED');
    expect(body.message).not.toContain('NVIDIA_API_KEY');
  });

  it('resolves nvidia-nim provider with defaults and streams SSE chat completions', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        createSseStream([
          'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n',
          'data: {"choices":[{"delta":{"content":" from NIM"}}]}\n\n',
          'data: [DONE]\n\n',
        ]),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const resolver = createProviderResolver({
      NVIDIA_API_KEY: 'nvapi-test-key',
    });
    const resolved = resolver('nvidia-nim');

    expect(DEFAULT_NIM_MODEL).toBe('nvidia/nemotron-3.5-lightning-30b-a3b');
    expect(DEFAULT_NIM_EMBED_MODEL).toBe('nvidia/nemotron-3.5-embed-1b');
    expect(resolved.provider).toBe('nvidia-nim');
    expect(resolved.llm).toBeInstanceOf(NvidiaNimLlmAdapter);
    expect(resolved.embedding).toBeInstanceOf(FallbackEmbeddingAdapter);

    const tokens: string[] = [];
    for await (const delta of resolved.llm.streamChat({
      systemPrompt: 'Be concise.',
      messages: [{ role: 'user', content: 'Hi' }],
    })) {
      tokens.push(delta);
    }

    expect(tokens.join('')).toBe('Hello from NIM');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${DEFAULT_NIM_BASE_URL}/chat/completions`);
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({
      'Content-Type': 'application/json',
      Authorization: 'Bearer nvapi-test-key',
    });
    expect(JSON.parse(String(init?.body))).toEqual({
      model: DEFAULT_NIM_MODEL,
      stream: true,
      temperature: 0.2,
      max_tokens: 2048,
      chat_template_kwargs: { enable_thinking: false },
      messages: [
        { role: 'system', content: 'Be concise.' },
        { role: 'user', content: 'Hi' },
      ],
    });
  });

  it('embeds texts via /embeddings with input_type query or passage and custom overrides', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () =>
      new Response(
        JSON.stringify({
          data: [
            { index: 1, embedding: [0.3, 0.4] },
            { index: 0, embedding: [0.1, 0.2] },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const resolver = createProviderResolver({
      NVIDIA_API_KEY: 'nvapi-test-key',
      AURX_NIM_BASE_URL: 'https://custom-nim.example.com/v1/',
      AURX_NIM_EMBED_MODEL: 'nvidia/custom-embed',
    });
    const resolved = resolver('nvidia-nim');

    expect(await resolved.embedding.embed([])).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();

    const queryVectors = await resolved.embedding.embed(['first', 'second']);
    expect(queryVectors).toEqual([
      [0.1, 0.2],
      [0.3, 0.4],
    ]);

    const directEmbedder = new NvidiaNimEmbeddingAdapter(
      'nvapi-test-key',
      'nvidia/custom-embed',
      'https://custom-nim.example.com/v1/'
    );
    const passageVectors = await directEmbedder.embed(['first', 'second'], 'passage');
    expect(passageVectors).toEqual([
      [0.1, 0.2],
      [0.3, 0.4],
    ]);

    const [url, init] = fetchMock.mock.calls[1]!;
    expect(url).toBe('https://custom-nim.example.com/v1/embeddings');
    expect(init?.headers).toEqual({
      'Content-Type': 'application/json',
      Authorization: 'Bearer nvapi-test-key',
    });
    expect(JSON.parse(String(init?.body))).toEqual({
      model: 'nvidia/custom-embed',
      input: ['first', 'second'],
      input_type: 'passage',
    });
  });

  it('falls back to MockEmbeddingAdapter on 403/404/410 and rethrows other upstream errors', async () => {
    for (const status of [403, 404, 410]) {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response('unavailable', { status }));
      vi.stubGlobal('fetch', fetchMock);

      const resolver = createProviderResolver({
        NVIDIA_API_KEY: 'nvapi-test-key',
      });
      const resolved = resolver('nvidia-nim');

      const vectors = await resolved.embedding.embed(['fallback test']);
      expect(vectors).toHaveLength(1);
      expect(vectors[0]!.length).toBeGreaterThan(0);
    }

    const rateLimitMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('rate limited', { status: 429 }));
    vi.stubGlobal('fetch', rateLimitMock);

    const resolver = createProviderResolver({
      NVIDIA_API_KEY: 'nvapi-test-key',
    });
    await expect(resolver('nvidia-nim').embedding.embed(['hello'])).rejects.toBeInstanceOf(
      ProviderUpstreamError
    );
  });

  it('throws ProviderUpstreamError when NVIDIA NIM returns an error status', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('rate limited', { status: 429 }));
    vi.stubGlobal('fetch', fetchMock);

    const llm = new NvidiaNimLlmAdapter('nvapi-test-key');
    await expect(async () => {
      for await (const _ of llm.streamChat({
        systemPrompt: 'sys',
        messages: [{ role: 'user', content: 'hi' }],
      })) {
        // no-op
      }
    }).rejects.toBeInstanceOf(ProviderUpstreamError);

    const embedder = new NvidiaNimEmbeddingAdapter('nvapi-test-key', DEFAULT_NIM_EMBED_MODEL);
    await expect(embedder.embed(['hello'])).rejects.toBeInstanceOf(ProviderUpstreamError);
  });

  it('(#4) auto-selects nvidia-nim when NVIDIA_API_KEY is set and AURX_DEFAULT_PROVIDER is unset', () => {
    const autoNim = createProviderResolver({ NVIDIA_API_KEY: 'nvapi-auto-key' });
    expect(autoNim().provider).toBe('nvidia-nim');

    const explicitMock = createProviderResolver({
      NVIDIA_API_KEY: 'nvapi-auto-key',
      AURX_DEFAULT_PROVIDER: 'mock',
    });
    expect(explicitMock().provider).toBe('mock');

    const defaultMock = createProviderResolver({});
    expect(defaultMock().provider).toBe('mock');
  });

  it('(#6) GET /api/v1/health reports nvidia-nim and accurate doc/chunk stats without leaking secrets', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { input?: string[] };
      const count = Array.isArray(body.input) ? body.input.length : 1;
      return new Response(
        JSON.stringify({
          data: Array.from({ length: count }, (_, index) => ({
            index,
            embedding: [0.1, 0.2, 0.3, 0.4],
          })),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const { app, vectorStore, ingestionService } = createApp({
      env: {
        NVIDIA_API_KEY: 'nvapi-secret-health-test',
        AURX_STORAGE_DRIVER: 'sqlite',
      },
    });
    await seedDefaultAurxDocs(vectorStore, ingestionService);

    const res = await app.request('/api/v1/health');
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain('nvapi-secret-health-test');
    const json = JSON.parse(text) as {
      ok: boolean;
      provider: string;
      indexedDocs: number;
      indexedChunks: number;
    };
    expect(json.ok).toBe(true);
    expect(json.provider).toBe('nvidia-nim');
    expect(json.indexedDocs).toBe(9);
    expect(json.indexedChunks).toBeGreaterThan(9);
  });
});
