import { describe, expect, it } from 'vitest';
import {
  ConnectorError,
  ConnectorRegistry,
  type ChangeBatch,
  type ExternalResourceMeta,
  type FetchedResource,
  type KnowledgeConnector,
} from '@aurx/core/adapters';
import { MockEmbeddingAdapter } from '@aurx/core/rag';
import { SqliteHybridStore } from '../adapters/sqliteHybridStore.js';
import { CredentialVault } from '../security/credentialVault.js';
import { SyncOrchestrator } from '../services/syncOrchestrator.js';

describe('SyncOrchestrator Load/Poll/Slim-prune (#12)', () => {
  it('indexes on Load, skips unchanged hashes, prunes deleted files, backs off on 429, and purges on disconnect', async () => {
    const store = new SqliteHybridStore({ dbPath: ':memory:' });
    const vault = new CredentialVault({ encryptionKey: 'test-key-32-chars-minimum-length' });
    let phase: 'load' | 'poll_same' | 'poll_delete' | 'rate_limit' = 'load';

    const files = new Map<string, string>([
      ['src/auth.ts', 'export function verifyAuth() { return true; }'],
      ['docs/adr-001.md', '# ADR-001\n\nUse SQLite FTS5.'],
    ]);

    const fakeConnector: KnowledgeConnector = {
      provider: 'github',
      async validateConnection() {
        return { valid: true };
      },
      async *listResources() {
        for (const path of files.keys()) {
          yield {
            externalId: path,
            externalPath: path,
            title: path.split('/').pop()!,
            revision: 'rev-1',
            contentHash: `hash-${files.get(path)!.length}`,
          };
        }
      },
      async fetchChanges(_auth, _config, cursor): Promise<ChangeBatch> {
        if (phase === 'rate_limit') {
          throw new ConnectorError('RATE_LIMIT_EXCEEDED', '429 Rate Limit', {
            retryable: true,
            retryAfterMs: 10_000,
          });
        }
        if (phase === 'load' || !cursor) {
          const added: ExternalResourceMeta[] = [];
          for await (const r of this.listResources(null, {})) added.push(r);
          return { addedOrModified: added, deletedExternalIds: [], nextCursor: 'cur-1' };
        }
        if (phase === 'poll_same') {
          return {
            addedOrModified: [
              {
                externalId: 'src/auth.ts',
                externalPath: 'src/auth.ts',
                title: 'auth.ts',
                revision: 'rev-2',
                contentHash: `hash-${files.get('src/auth.ts')!.length}`,
              },
            ],
            deletedExternalIds: [],
            nextCursor: 'cur-2',
          };
        }
        // poll_delete
        files.delete('docs/adr-001.md');
        return {
          addedOrModified: [],
          deletedExternalIds: ['docs/adr-001.md'],
          nextCursor: 'cur-3',
        };
      },
      async listActiveExternalIds() {
        return new Set(files.keys());
      },
      async fetchContent(_auth, _config, resource): Promise<FetchedResource> {
        const text = files.get(resource.externalPath) ?? '';
        return {
          meta: { ...resource, contentHash: `hash-${text.length}` },
          content: text,
        };
      },
    };

    const registry = new ConnectorRegistry();
    registry.register(fakeConnector);

    const enc = vault.encryptJson({
      credentialId: 'cred-1',
      provider: 'github',
      accessToken: 'ghp_secret',
    });
    await store.saveCredential({
      id: 'cred-1',
      organizationId: 'org-1',
      provider: 'github',
      encryptedBlob: enc.encryptedBlob,
      keyVersion: enc.keyVersion,
      createdAt: 1,
      updatedAt: 1,
    });

    await store.createSource({
      id: 'src-1',
      organizationId: 'org-1',
      projectId: 'proj-1',
      provider: 'github',
      name: 'acme/repo',
      status: 'connected',
      config: { repoFullName: 'acme/repo', branch: 'main' },
      credentialId: 'cred-1',
      visibility: 'org',
      createdBy: 'admin',
      createdAt: 1,
      updatedAt: 1,
    });

    const orchestrator = new SyncOrchestrator({
      storage: store,
      connectors: registry,
      vault,
      embedding: new MockEmbeddingAdapter(),
    });

    // 1. Load
    await orchestrator.enqueueSync('org-1', 'proj-1', 'src-1', 'initial');
    const loadJob = await orchestrator.runOnce(1000);
    expect(loadJob?.status).toBe('completed');
    expect(loadJob?.stats.added).toBe(2);

    // 2. Poll with unchanged contentHash -> skipped!
    phase = 'poll_same';
    await orchestrator.enqueueSync('org-1', 'proj-1', 'src-1', 'incremental');
    const skipJob = await orchestrator.runOnce(2000);
    expect(skipJob?.stats.skipped).toBe(1);
    expect(skipJob?.stats.updated).toBe(0);

    // 3. Poll delete -> Slim-prune marks deleted
    phase = 'poll_delete';
    await orchestrator.enqueueSync('org-1', 'proj-1', 'src-1', 'incremental');
    const delJob = await orchestrator.runOnce(3000);
    expect(delJob?.stats.deleted).toBe(1);
    expect(await store.listDocumentsBySource('org-1', 'src-1')).toHaveLength(1);

    // 4. Rate limit 429 -> requeued with exponential backoff
    phase = 'rate_limit';
    await orchestrator.enqueueSync('org-1', 'proj-1', 'src-1', 'incremental');
    const retryJob = await orchestrator.runOnce(4000);
    expect(retryJob?.status).toBe('queued');
    expect(retryJob?.nextRetryAt).toBe(14000);

    // 5. Disconnect purges docs, chunks, edges, and credentials
    const disconnected = await orchestrator.disconnectSource('org-1', 'src-1');
    expect(disconnected).toBe(true);
    expect(await store.getCredential('org-1', 'cred-1')).toBeNull();
    expect(await store.listDocumentsBySource('org-1', 'src-1')).toHaveLength(0);

    store.close();
  });
});
