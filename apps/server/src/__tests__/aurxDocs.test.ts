import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { EmbeddingAdapter, LLMProviderAdapter } from '@aurx/core/adapters';
import { MockEmbeddingAdapter } from '@aurx/core/rag';
import { JsonVectorStoreAdapter } from '../adapters/jsonVectorStore.js';
import { PdfTextExtractor } from '../adapters/pdfExtractor.js';
import { SqliteHybridStore } from '../adapters/sqliteHybridStore.js';
import { createApp } from '../app.js';
import {
  DEFAULT_AURX_DOCS,
  LEGACY_AURX_DOC_IDS,
  seedDefaultAurxDocs,
} from '../seed/aurxDocs.js';
import { IngestionService } from '../services/ingestionService.js';

class FixedDimEmbeddingAdapter implements EmbeddingAdapter {
  constructor(private readonly dim: number) {}

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map(() => {
      const vec = new Array<number>(this.dim).fill(0);
      vec[0] = 1;
      return vec;
    });
  }
}

describe('AURX.AI Knowledge Base Seeding & Dimension Guard (SITE-01)', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('(#1) seeds all 9 AURX.AI KB docs, deletes legacy docs, and is idempotent on second run', async () => {
    const store = new JsonVectorStoreAdapter();
    const ingestion = new IngestionService(store, new PdfTextExtractor(), new MockEmbeddingAdapter());

    // Pre-populate a legacy hospital doc to ensure cleanup
    await ingestion.ingestDocument({
      documentId: LEGACY_AURX_DOC_IDS[0],
      filename: 'internal-staff-escalation.md',
      data: '# Legacy hospital doc\nRapid Response Team',
      visibility: 'internal',
      allowedRoles: ['staff', 'admin'],
    });

    const firstSeeded = await seedDefaultAurxDocs(store, ingestion);
    expect(firstSeeded).toBe(DEFAULT_AURX_DOCS.length);
    expect(DEFAULT_AURX_DOCS).toHaveLength(9);

    const docs = await store.listDocuments();
    expect(docs).toHaveLength(9);
    expect(docs.map((d) => d.id)).not.toContain('internal-staff-escalation');
    expect(docs.map((d) => d.id)).toContain('aurx-internal-ops-runbook');

    const secondSeeded = await seedDefaultAurxDocs(store, ingestion);
    expect(secondSeeded).toBe(0);
  });

  it('(#2) re-embeds docs when embedding dimension or contentHash changes', async () => {
    const store = new JsonVectorStoreAdapter();
    const mockIngestion = new IngestionService(
      store,
      new PdfTextExtractor(),
      new MockEmbeddingAdapter()
    );

    expect(await seedDefaultAurxDocs(store, mockIngestion)).toBe(9);
    expect(store.getDocumentEmbeddingDimension('aurx-platform-overview')).toBe(256);

    // Switch to a 128-dim embedding adapter (simulating NIM vs mock dimension change)
    const stubIngestion = new IngestionService(
      store,
      new PdfTextExtractor(),
      new FixedDimEmbeddingAdapter(128)
    );
    const reseeded = await seedDefaultAurxDocs(store, stubIngestion);
    expect(reseeded).toBe(9);
    expect(store.getDocumentEmbeddingDimension('aurx-platform-overview')).toBe(128);

    // Mutate stored contentHash to simulate corpus update
    const docs = await store.listDocuments();
    const targetDoc = docs.find((d) => d.id === 'aurx-llm-nvidia-nim')!;
    await store.upsertChunks({ ...targetDoc, contentHash: 'stale-hash' }, []);
    const hashReseeded = await seedDefaultAurxDocs(store, stubIngestion);
    expect(hashReseeded).toBe(1);
  });

  it('(#3) enforces pre-retrieval RBAC and zero-hallucination gate on SQLite WAL/FTS5 store', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'aurx-kb-sqlite-'));
    tempDirs.push(dir);
    const sqliteStore = new SqliteHybridStore({ dbPath: join(dir, 'aurx.db') });

    try {
      const llmSpy: LLMProviderAdapter = {
        async *streamChat() {
          yield 'Should not be invoked for out-of-scope query';
        },
      };

      const { app, ingestionService } = createApp({
        vectorStore: sqliteStore,
        platformStorage: sqliteStore,
        providerResolver: () => ({
          provider: 'mock',
          llm: llmSpy,
          embedding: new MockEmbeddingAdapter(),
        }),
      });

      await seedDefaultAurxDocs(sqliteStore, ingestionService);
      const queryVec = (await new MockEmbeddingAdapter().embed(['encrypted_credentials maintenance window']))[0]!;

      const patientHits = await sqliteStore.queryScoped(
        'encrypted_credentials maintenance window',
        queryVec,
        5,
        { roles: ['patient'] }
      );
      expect(patientHits.some((h) => h.documentId === 'aurx-internal-ops-runbook')).toBe(false);

      const staffHits = await sqliteStore.queryScoped(
        'encrypted_credentials maintenance window',
        queryVec,
        5,
        { roles: ['staff'] }
      );
      expect(staffHits.some((h) => h.documentId === 'aurx-internal-ops-runbook')).toBe(true);

      // Out-of-scope healthcare query must yield retrieval_empty
      const res = await app.request('/api/v1/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: 'sess-oos',
          message: 'What is the hospital RRT pager extension?',
          minScore: 0.5,
        }),
      });
      expect(res.status).toBe(200);
      const body = await res.text();
      expect(body).toContain('event: retrieval_empty');
      expect(body).toContain('"finishReason":"empty"');
    } finally {
      sqliteStore.close();
    }
  });
});
