import { describe, expect, it } from 'vitest';
import {
  HeuristicEngineeringReranker,
  hybridRetrieve,
  tokenizeIdentifiers,
} from '../rag/retriever.js';
import type { DocumentChunk } from '../schema/entities.js';

describe('Identifier-aware Hybrid Retrieval & Pre-Filter', () => {
  it('tokenizes camelCase, snake_case, routes, error codes, and commit SHAs', () => {
    const tokens = tokenizeIdentifiers(
      'Check RagAgentService rate_limit_exceeded RATE_LIMIT_EXCEEDED /api/v1/chat/stream a1b2c3d4'
    );
    expect(tokens).toContain('ragagentservice');
    expect(tokens).toContain('agent');
    expect(tokens).toContain('rate_limit_exceeded');
    expect(tokens).toContain('/api/v1/chat/stream');
    expect(tokens).toContain('a1b2c3d4');
  });

  it('enforces organizationId, projectIds, and status === active pre-retrieval', () => {
    const base: DocumentChunk = {
      id: 'c1',
      documentId: 'd1',
      chunkIndex: 0,
      title: 'SyncOrchestrator',
      location: 'sync.ts:1-10',
      content: 'Handles RATE_LIMIT_EXCEEDED backoff in SyncOrchestrator.',
      createdAt: 1,
      embedding: [1, 0, 0],
      organizationId: 'org-a',
      projectId: 'proj-1',
      sourceId: 'src-1',
      symbolName: 'SyncOrchestrator',
      symbolKind: 'class',
      status: 'active',
    };

    const deleted: DocumentChunk = {
      ...base,
      id: 'c2',
      documentId: 'd2',
      status: 'deleted',
    };

    const otherOrg: DocumentChunk = {
      ...base,
      id: 'c3',
      documentId: 'd3',
      organizationId: 'org-b',
    };

    const results = hybridRetrieve({
      query: 'RATE_LIMIT_EXCEEDED SyncOrchestrator',
      queryEmbedding: [1, 0, 0],
      chunks: [base, deleted, otherOrg],
      organizationId: 'org-a',
      projectIds: ['proj-1'],
      roles: ['staff'],
      intent: 'bug_investigation',
      reranker: new HeuristicEngineeringReranker(),
    });

    expect(results).toHaveLength(1);
    expect(results[0].id).toBe('c1');
  });
});
