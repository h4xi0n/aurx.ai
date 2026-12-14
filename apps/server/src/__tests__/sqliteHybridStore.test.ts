import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SqliteHybridStore } from '../adapters/sqliteHybridStore.js';

describe('SqliteHybridStore (#7)', () => {
  const dirsToClean: string[] = [];
  const storesToClose: SqliteHybridStore[] = [];

  afterEach(() => {
    for (const s of storesToClose.splice(0)) {
      s.close();
    }
    for (const dir of dirsToClean.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('prevents composite-key collision on identical LICENSE files, runs FTS5+vector query, and enforces tenant/deletion isolation', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'aurx-sqlite-'));
    dirsToClean.push(dir);
    const store = new SqliteHybridStore({ dbPath: join(dir, 'test.db') });
    storesToClose.push(store);

    const sharedHash = 'hash-mit-license-123';
    await store.upsertChunks(
      {
        id: 'doc-a',
        filename: 'LICENSE',
        ext: '.txt',
        sizeBytes: 20,
        chunkCount: 1,
        status: 'indexed',
        organizationId: 'org-1',
        projectId: 'proj-1',
        sourceId: 'src-1',
        externalPath: 'packages/a/LICENSE',
        contentHash: sharedHash,
        indexedAt: Date.now(),
      },
      [
        {
          id: 'doc-a#0',
          documentId: 'doc-a',
          chunkIndex: 0,
          title: 'LICENSE',
          location: 'packages/a/LICENSE:1-2',
          content: 'MIT License for package A RagAgentService',
          createdAt: Date.now(),
          embedding: [1, 0, 0],
          organizationId: 'org-1',
          projectId: 'proj-1',
          sourceId: 'src-1',
          externalPath: 'packages/a/LICENSE',
          status: 'active',
          symbolName: 'RagAgentService',
        },
      ]
    );

    await store.upsertChunks(
      {
        id: 'doc-b',
        filename: 'LICENSE',
        ext: '.txt',
        sizeBytes: 20,
        chunkCount: 1,
        status: 'indexed',
        organizationId: 'org-1',
        projectId: 'proj-1',
        sourceId: 'src-1',
        externalPath: 'packages/b/LICENSE',
        contentHash: sharedHash,
        indexedAt: Date.now(),
      },
      [
        {
          id: 'doc-b#0',
          documentId: 'doc-b',
          chunkIndex: 0,
          title: 'LICENSE',
          location: 'packages/b/LICENSE:1-2',
          content: 'MIT License for package B',
          createdAt: Date.now(),
          embedding: [0, 1, 0],
          organizationId: 'org-1',
          projectId: 'proj-1',
          sourceId: 'src-1',
          externalPath: 'packages/b/LICENSE',
          status: 'active',
        },
      ]
    );

    // Other org doc must never leak
    await store.upsertChunks(
      {
        id: 'doc-org2',
        filename: 'secret.ts',
        ext: '.txt',
        sizeBytes: 20,
        chunkCount: 1,
        status: 'indexed',
        organizationId: 'org-2',
        projectId: 'proj-2',
        sourceId: 'src-2',
        externalPath: 'secret.ts',
        indexedAt: Date.now(),
      },
      [
        {
          id: 'doc-org2#0',
          documentId: 'doc-org2',
          chunkIndex: 0,
          title: 'secret.ts',
          location: 'secret.ts:1-2',
          content: 'RagAgentService secret in org-2',
          createdAt: Date.now(),
          embedding: [1, 0, 0],
          organizationId: 'org-2',
          projectId: 'proj-2',
          sourceId: 'src-2',
          externalPath: 'secret.ts',
          status: 'active',
        },
      ]
    );

    expect(await store.listDocumentsBySource('org-1', 'src-1')).toHaveLength(2);

    const results = await store.queryScoped('RagAgentService', [1, 0, 0], 5, {
      organizationId: 'org-1',
      projectIds: ['proj-1'],
      roles: ['staff'],
    });
    expect(results.every((r) => r.organizationId === 'org-1')).toBe(true);
    expect(results[0].documentId).toBe('doc-a');

    // Deletion pruning
    const deletedCount = await store.markDocumentsDeleted('org-1', 'src-1', ['packages/a/LICENSE']);
    expect(deletedCount).toBe(1);

    const afterDelete = await store.queryScoped('RagAgentService', [1, 0, 0], 5, {
      organizationId: 'org-1',
      projectIds: ['proj-1'],
      roles: ['staff'],
    });
    expect(afterDelete.some((r) => r.documentId === 'doc-a')).toBe(false);
  });
});
