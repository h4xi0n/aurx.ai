import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SSEEvent } from '@aurx/core';
import { PlatformApiClient, resolveApiBaseUrl } from '../api/platformClient.js';
import { DemoFallbackApiClient } from '../data/demoReplay.js';

describe('SITE-01 API base URL resolution & DemoFallbackApiClient', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('(#7) resolves VITE_API_BASE_URL (stripping trailing slash) and defaults to /api/v1', async () => {
    expect(resolveApiBaseUrl('')).toBe('/api/v1');
    expect(resolveApiBaseUrl('https://api.example.com/api/v1/')).toBe(
      'https://api.example.com/api/v1'
    );

    vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.com/api/v1/');
    expect(resolveApiBaseUrl()).toBe('https://api.example.com/api/v1');

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, provider: 'nvidia-nim' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const demoClient = new DemoFallbackApiClient();
    const health = await demoClient.checkBackendHealth();
    expect(health?.provider).toBe('nvidia-nim');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://api.example.com/api/v1/health');

    const platformClient = new PlatformApiClient();
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ organizations: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    await platformClient.listOrgs();
    expect(fetchMock.mock.calls[1]?.[0]).toBe('https://api.example.com/api/v1/orgs');
  });

  it('(#10) matches updated AURX.AI KB scenarios (nvidia-nim, sqlite/seed:kb) and falls back on 429', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('rate limited', { status: 429 }));
    vi.stubGlobal('fetch', fetchMock);

    const reasons: string[] = [];
    const client = new DemoFallbackApiClient({
      tokenDelayMs: 0,
      onReplayActivated: (r) => reasons.push(r),
    });

    const nimEvents: SSEEvent[] = [];
    await client.streamChat(
      { sessionId: 's1', message: 'How does NVIDIA NIM work?', provider: 'nvidia-nim' },
      { onEvent: (e) => nimEvents.push(e) }
    );
    const nimText = nimEvents
      .filter((e) => e.event === 'token')
      .map((e) => e.data.delta)
      .join('');
    expect(nimText).toContain('nemotron-3.5-lightning-30b-a3b');
    expect(reasons[0]).toContain('429');

    const sqliteEvents: SSEEvent[] = [];
    await client.streamChat(
      { sessionId: 's2', message: 'How do I run seed:kb for sqlite?', provider: 'mock' },
      { onEvent: (e) => sqliteEvents.push(e) }
    );
    const sqliteText = sqliteEvents
      .filter((e) => e.event === 'token')
      .map((e) => e.data.delta)
      .join('');
    expect(sqliteText).toContain('SqliteHybridStore');

    const quotaEvents: SSEEvent[] = [];
    await client.streamChat(
      {
        sessionId: 's3',
        message: 'Investigate what triggers QUOTA_EXCEEDED or RATE_LIMIT_EXCEEDED errors and how retries work.',
        provider: 'mock',
      },
      { onEvent: (e) => quotaEvents.push(e) }
    );
    const quotaText = quotaEvents
      .filter((e) => e.event === 'token')
      .map((e) => e.data.delta)
      .join('');
    expect(quotaText).toContain('QUOTA_EXCEEDED');
    expect(quotaText).toContain('RATE_LIMIT_EXCEEDED');
  });
});
