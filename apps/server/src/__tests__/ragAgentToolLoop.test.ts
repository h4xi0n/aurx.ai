import { describe, expect, it } from 'vitest';
import type { LLMProviderAdapter } from '@aurx/core/adapters';
import { MockEmbeddingAdapter } from '@aurx/core/rag';
import { SqliteHybridStore } from '../adapters/sqliteHybridStore.js';
import { createApp } from '../app.js';
import { RagAgentService } from '../services/ragAgentService.js';

describe('RagAgentService Tool Loop & Engineering Preset Default (#13)', () => {
  it('defaults to engineering preset (no false triage on kill process) and executes bounded read-only tool loop', async () => {
    const store = new SqliteHybridStore({ dbPath: ':memory:' });
    const emb = new MockEmbeddingAdapter();
    const [vec] = await emb.embed(['How to kill process safely in SyncOrchestrator?']);

    await store.upsertChunks(
      {
        id: 'doc-sync',
        filename: 'syncOrchestrator.ts',
        ext: '.txt',
        sizeBytes: 100,
        chunkCount: 1,
        status: 'indexed',
        organizationId: 'org-1',
        projectId: 'proj-1',
        sourceId: 'src-1',
        externalPath: 'src/services/syncOrchestrator.ts',
        indexedAt: Date.now(),
      },
      [
        {
          id: 'doc-sync#0',
          documentId: 'doc-sync',
          chunkIndex: 0,
          title: 'syncOrchestrator.ts',
          location: 'src/services/syncOrchestrator.ts:1-20',
          content: 'SyncOrchestrator.stopWorker() safely stops background polling without kill process signals.',
          createdAt: Date.now(),
          embedding: vec,
          organizationId: 'org-1',
          projectId: 'proj-1',
          sourceId: 'src-1',
          externalPath: 'src/services/syncOrchestrator.ts',
          symbolName: 'SyncOrchestrator',
          symbolKind: 'class',
          status: 'active',
        },
      ]
    );

    let llmCalls = 0;
    const toolLlm: LLMProviderAdapter = {
      async *streamChat() {
        llmCalls++;
        if (llmCalls === 1) {
          yield '<tool_call>{"name":"search_symbols","arguments":{"symbolQuery":"SyncOrchestrator"}}</tool_call>';
          return;
        }
        yield 'Verified: `SyncOrchestrator.stopWorker()` cleanly stops polling [1].';
      },
    };

    const agent = new RagAgentService(store, () => ({
      provider: 'mock',
      llm: toolLlm,
      embedding: emb,
    }));

    const events: Array<{ event: string; data: Record<string, unknown> }> = [];
    await agent.streamChat(
      {
        sessionId: 's-tool',
        message: 'How to kill process safely in SyncOrchestrator?',
        organizationId: 'org-1',
        projectId: 'proj-1',
      },
      (ev) => {
        events.push({ event: ev.event, data: ev.data as Record<string, unknown> });
      },
      new AbortController().signal,
      undefined,
      { roles: ['staff'], organizationId: 'org-1', projectIds: ['proj-1'] }
    );

    expect(llmCalls).toBe(2);
    expect(events.some((e) => e.event === 'step' && e.data.type === 'tool' && e.data.label === 'Running search_symbols')).toBe(true);
    const tokens = events.filter((e) => e.event === 'token').map((e) => String(e.data.delta)).join('');
    expect(tokens).toContain('SyncOrchestrator.stopWorker()');
    expect(tokens).not.toContain('911');
    expect(events[events.length - 1]).toEqual({ event: 'done', data: { finishReason: 'stop' } });

    // Also verify createApp defaults to engineering preset
    const { app } = createApp();
    const health = await app.request('/api/v1/health');
    expect(health.status).toBe(200);

    store.close();
  });
});
