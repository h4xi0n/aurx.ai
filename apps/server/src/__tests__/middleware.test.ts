import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LLMProviderAdapter } from '@aurx/core/adapters';
import { MockEmbeddingAdapter } from '@aurx/core/rag';
import { createApp } from '../app.js';
import { seedDefaultAurxDocs } from '../seed/aurxDocs.js';

describe('Middleware: rateLimit & timeout (#11)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns 429 RATE_LIMIT_EXCEEDED when IP limit is exceeded and resets after windowMs', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));

    const { app, vectorStore, ingestionService } = createApp({
      env: { mockChunkDelayMs: 0 },
      rateLimit: { windowMs: 10_000, maxRequests: 2 },
    });
    await seedDefaultAurxDocs(vectorStore, ingestionService);

    const makeReq = () =>
      app.request('/api/v1/chat/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-forwarded-for': '203.0.113.42',
        },
        body: JSON.stringify({
          sessionId: 'sess-rl',
          message: 'Aurx overview',
        }),
      });

    const r1 = await makeReq();
    expect(r1.status).toBe(200);

    const r2 = await makeReq();
    expect(r2.status).toBe(200);

    const r3 = await makeReq();
    expect(r3.status).toBe(429);
    expect(r3.headers.get('retry-after')).toBeDefined();
    const r3Json = (await r3.json()) as { code: string };
    expect(r3Json.code).toBe('RATE_LIMIT_EXCEEDED');

    // Advance fake clock past the 10s rate-limit window
    vi.advanceTimersByTime(10_001);

    const r4 = await makeReq();
    expect(r4.status).toBe(200);
  });

  it('aborts upstream stream and emits done(aborted) when request exceeds timeoutMs', async () => {
    vi.useFakeTimers();
    let abortedObserved = false;

    const slowLlm: LLMProviderAdapter = {
      async *streamChat({ signal }) {
        yield 'Starting ';
        await new Promise<void>((resolve) => {
          signal?.addEventListener(
            'abort',
            () => {
              abortedObserved = true;
              resolve();
            },
            { once: true }
          );
        });
      },
    };

    const { app, vectorStore, ingestionService } = createApp({
      timeoutMs: 100,
      providerResolver: () => ({
        provider: 'mock',
        llm: slowLlm,
        embedding: new MockEmbeddingAdapter(),
      }),
    });
    await seedDefaultAurxDocs(vectorStore, ingestionService);

    const res = await app.request('/api/v1/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'sess-timeout',
        message: 'How does Aurx score hybrid retrieval?',
      }),
    });

    expect(res.status).toBe(200);

    const readPromise = res.text();
    await vi.advanceTimersByTimeAsync(150);
    const rawSse = await readPromise;

    expect(abortedObserved).toBe(true);
    expect(rawSse).toContain('event: done');
    expect(rawSse).toContain('"finishReason":"aborted"');
  });

  it('defaults CORS to * and restricts origins when AURX_CORS_ORIGINS is set', async () => {
    const defaultApp = createApp().app;
    const defaultRes = await defaultApp.request('/api/v1/health', {
      headers: { Origin: 'https://any-origin.example.com' },
    });
    expect(defaultRes.status).toBe(200);
    expect(defaultRes.headers.get('access-control-allow-origin')).toBe('*');

    const restrictedApp = createApp({
      env: { AURX_CORS_ORIGINS: 'https://aurx.example.com, https://app.aurx.local' },
    }).app;

    const allowedRes = await restrictedApp.request('/api/v1/health', {
      headers: { Origin: 'https://app.aurx.local' },
    });
    expect(allowedRes.status).toBe(200);
    expect(allowedRes.headers.get('access-control-allow-origin')).toBe('https://app.aurx.local');

    const deniedRes = await restrictedApp.request('/api/v1/health', {
      headers: { Origin: 'https://evil.example.com' },
    });
    expect(deniedRes.status).toBe(200);
    expect(deniedRes.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('supports wildcard subdomain CORS patterns such as https://*.github.io and AURX_CORS_ORIGIN fallback', async () => {
    const wildcardApp = createApp({
      env: { AURX_CORS_ORIGIN: 'https://*.github.io, https://15.135.216.71.sslip.io' },
    }).app;

    const pagesRes = await wildcardApp.request('/api/v1/health', {
      headers: { Origin: 'https://h4xi0n.github.io' },
    });
    expect(pagesRes.status).toBe(200);
    expect(pagesRes.headers.get('access-control-allow-origin')).toBe('https://h4xi0n.github.io');

    const sslipRes = await wildcardApp.request('/api/v1/health', {
      headers: { Origin: 'https://15.135.216.71.sslip.io' },
    });
    expect(sslipRes.status).toBe(200);
    expect(sslipRes.headers.get('access-control-allow-origin')).toBe(
      'https://15.135.216.71.sslip.io'
    );

    const httpDeniedRes = await wildcardApp.request('/api/v1/health', {
      headers: { Origin: 'http://h4xi0n.github.io' },
    });
    expect(httpDeniedRes.status).toBe(200);
    expect(httpDeniedRes.headers.get('access-control-allow-origin')).toBeNull();

    const suffixSpoofRes = await wildcardApp.request('/api/v1/health', {
      headers: { Origin: 'https://evil.github.io.attacker.com' },
    });
    expect(suffixSpoofRes.status).toBe(200);
    expect(suffixSpoofRes.headers.get('access-control-allow-origin')).toBeNull();
  });
});
