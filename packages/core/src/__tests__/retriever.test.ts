import { describe, expect, it } from 'vitest';
import { MockEmbeddingAdapter } from '../rag/mock.js';
import { cosineSimilarity, hybridRetrieve, isChunkAuthorized } from '../rag/retriever.js';
import { resolveAllowedRoles, type DocumentChunk } from '../schema/entities.js';

describe('hybridRetrieve & MockEmbeddingAdapter (#3)', () => {
  it('generates deterministic 256-dim L2-normalized vectors and ranks matching chunks highest', async () => {
    const embedder = new MockEmbeddingAdapter();
    const docs = [
      'Webhooks retry up to 3 times with exponential backoff (1s, 4s, 16s) on HTTP 5xx.',
      'AURX.AI Shadow DOM Custom Element mounts React inside an open ShadowRoot for CSS isolation.',
      'PostgreSQL vacuuming and pgvector HNSW index tuning for large enterprise clusters.',
    ];

    const embeddings = await embedder.embed(docs);
    expect(embeddings).toHaveLength(3);
    expect(embeddings[0]).toHaveLength(256);

    const norm = Math.sqrt(embeddings[0].reduce((sum, v) => sum + v * v, 0));
    expect(norm).toBeCloseTo(1, 5);
    expect(cosineSimilarity(embeddings[0], embeddings[0])).toBeCloseTo(1, 5);

    const chunks: DocumentChunk[] = docs.map((content, idx) => ({
      id: `doc#chunk-${idx}`,
      documentId: `doc-${idx}`,
      chunkIndex: 0,
      title: `Doc ${idx}`,
      location: `Section ${idx}`,
      content,
      createdAt: 1700000000000,
      embedding: embeddings[idx],
    }));

    const [queryEmbedding] = await embedder.embed([
      'How many times do webhooks retry with exponential backoff?',
    ]);

    const results = hybridRetrieve({
      query: 'How many times do webhooks retry with exponential backoff?',
      queryEmbedding,
      chunks,
      topK: 3,
      minScore: 0.25,
    });

    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results[0].documentId).toBe('doc-0');
    expect(results[0].score).toBeGreaterThanOrEqual(0.25);
  });

  it('filters out all chunks below minScore threshold for out-of-domain queries', async () => {
    const embedder = new MockEmbeddingAdapter();
    const [docEmbedding, queryEmbedding] = await embedder.embed([
      'Webhooks retry up to 3 times with exponential backoff.',
      'What is the enterprise Mars shipping SLA?',
    ]);

    const chunks: DocumentChunk[] = [
      {
        id: 'doc-0#chunk-0',
        documentId: 'doc-0',
        chunkIndex: 0,
        title: 'Webhooks',
        location: 'Retries',
        content: 'Webhooks retry up to 3 times with exponential backoff.',
        createdAt: 1700000000000,
        embedding: docEmbedding,
      },
    ];

    const results = hybridRetrieve({
      query: 'What is the enterprise Mars shipping SLA?',
      queryEmbedding,
      chunks,
      minScore: 0.25,
    });

    expect(results).toEqual([]);
  });

  it('enforces pre-retrieval RBAC/ACL isolation across patient, staff, and admin roles', async () => {
    const embedder = new MockEmbeddingAdapter();
    const texts = [
      'Hospital visiting hours are 8am to 8pm daily for general wards.',
      'Internal clinical escalation protocol for ICU code blue response.',
      'Restricted admin credential rotation and EHR database audit procedure.',
    ];
    const embeddings = await embedder.embed(texts);

    const chunks: DocumentChunk[] = [
      {
        id: 'pub#0',
        documentId: 'pub',
        chunkIndex: 0,
        title: 'Visiting Hours',
        location: 'General',
        content: texts[0],
        createdAt: 1700000000000,
        embedding: embeddings[0],
        visibility: 'public',
      },
      {
        id: 'int#0',
        documentId: 'int',
        chunkIndex: 0,
        title: 'ICU Protocol',
        location: 'Staff SOP',
        content: texts[1],
        createdAt: 1700000000000,
        embedding: embeddings[1],
        visibility: 'internal',
      },
      {
        id: 'res#0',
        documentId: 'res',
        chunkIndex: 0,
        title: 'EHR Admin Audit',
        location: 'Security',
        content: texts[2],
        createdAt: 1700000000000,
        embedding: embeddings[2],
        visibility: 'restricted',
      },
    ];

    expect(resolveAllowedRoles('public')).toEqual(['patient', 'staff', 'admin']);
    expect(resolveAllowedRoles('internal')).toEqual(['staff', 'admin']);
    expect(resolveAllowedRoles('restricted')).toEqual(['admin']);

    // Query specifically targeting internal + restricted content as default/patient
    const [restrictedQueryEmb] = await embedder.embed([
      'Restricted admin credential rotation EHR database audit and ICU code blue protocol',
    ]);

    // Default (no roles passed -> ['patient']) must never return internal or restricted chunks
    const patientResults = hybridRetrieve({
      query: 'Restricted admin credential rotation EHR database audit and ICU code blue protocol',
      queryEmbedding: restrictedQueryEmb,
      chunks,
      topK: 5,
      minScore: 0.1,
    });
    expect(patientResults.every((c) => (c.visibility ?? 'public') === 'public')).toBe(true);
    expect(patientResults.find((c) => c.documentId === 'int')).toBeUndefined();
    expect(patientResults.find((c) => c.documentId === 'res')).toBeUndefined();

    // Empty roles array must fail closed
    const emptyRoleResults = hybridRetrieve({
      query: 'Hospital visiting hours',
      queryEmbedding: embeddings[0],
      chunks,
      roles: [],
      minScore: 0.1,
    });
    expect(emptyRoleResults).toEqual([]);

    // Staff can access internal + public, but not restricted
    const staffResults = hybridRetrieve({
      query: 'ICU code blue protocol and EHR admin audit',
      queryEmbedding: restrictedQueryEmb,
      chunks,
      roles: ['staff'],
      topK: 5,
      minScore: 0.1,
    });
    expect(staffResults.some((c) => c.documentId === 'int')).toBe(true);
    expect(staffResults.some((c) => c.documentId === 'res')).toBe(false);

    // Admin can access restricted
    const adminResults = hybridRetrieve({
      query: 'Restricted admin credential rotation EHR database audit',
      queryEmbedding: embeddings[2],
      chunks,
      roles: ['admin'],
      topK: 5,
      minScore: 0.1,
    });
    expect(adminResults.some((c) => c.documentId === 'res')).toBe(true);

    // Explicit allowedRoles override
    expect(isChunkAuthorized({ ...chunks[0], allowedRoles: ['admin'] }, ['patient'])).toBe(false);
    expect(isChunkAuthorized({ ...chunks[0], allowedRoles: ['admin'] }, ['admin'])).toBe(true);
  });
});
