import { createHash, randomUUID } from 'node:crypto';
import {
  ConnectorError,
  type ConnectorConfig,
  type ConnectorRegistry,
  type DecryptedCredential,
  type EmbeddingAdapter,
  type ExternalResourceMeta,
  type PlatformStorageAdapter,
} from '@aurx/core/adapters';
import { chunkCode, chunkEngineeringDoc, detectCodeLanguage } from '@aurx/core/rag';
import type {
  DocumentChunk,
  IngestedDocument,
  KnowledgeEdge,
  SupportedExtension,
  SyncJob,
  SyncTrigger,
} from '@aurx/core/schema';
import type { CredentialVault } from '../security/credentialVault.js';
import type { AuditLogService } from './auditLogService.js';
import type { UsageMeterService } from './usageMeterService.js';

const CODE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.py',
  '.go',
  '.java',
  '.rs',
]);

function isCodeFile(path: string): boolean {
  const lower = path.toLowerCase();
  const dot = lower.lastIndexOf('.');
  return dot >= 0 && CODE_EXTENSIONS.has(lower.slice(dot));
}

function mapSupportedExtension(path: string): SupportedExtension {
  const lower = path.toLowerCase();
  if (lower.endsWith('.pdf')) return '.pdf';
  if (lower.endsWith('.json')) return '.json';
  if (lower.endsWith('.md') || lower.endsWith('.mdx')) return '.md';
  return '.txt';
}

export interface SyncOrchestratorDeps {
  storage: PlatformStorageAdapter;
  connectors: ConnectorRegistry;
  vault: CredentialVault;
  embedding: EmbeddingAdapter;
  usageMeter?: UsageMeterService;
  auditLog?: AuditLogService;
}

export class SyncOrchestrator {
  private timer: ReturnType<typeof setInterval> | null = null;
  private isTicking = false;

  constructor(private readonly deps: SyncOrchestratorDeps) {}

  async enqueueSync(
    organizationId: string,
    projectId: string,
    sourceId: string,
    trigger: SyncTrigger = 'manual'
  ): Promise<SyncJob> {
    const source = await this.deps.storage.getSource(organizationId, sourceId);
    const job: SyncJob = {
      id: `job_${randomUUID()}`,
      organizationId,
      projectId,
      sourceId,
      trigger,
      status: 'queued',
      cursorBefore: source?.syncCursor,
      stats: { added: 0, updated: 0, deleted: 0, failed: 0, skipped: 0 },
      attempts: 0,
      maxAttempts: 5,
      createdAt: Date.now(),
    };
    return this.deps.storage.createSyncJob(job);
  }

  startWorker(intervalMs = 5000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.runOnce();
    }, intervalMs);
    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  stopWorker(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async loadDecryptedCredential(
    orgId: string,
    credentialId?: string
  ): Promise<DecryptedCredential | null> {
    if (!credentialId) return null;
    const rec = await this.deps.storage.getCredential(orgId, credentialId);
    if (!rec) return null;
    return this.deps.vault.decryptJson<DecryptedCredential>(rec.encryptedBlob);
  }

  /**
   * Claims and executes at most one queued sync job (Load -> Poll -> Slim-prune).
   */
  async runOnce(now = Date.now()): Promise<SyncJob | null> {
    if (this.isTicking) return null;
    this.isTicking = true;

    try {
      const job = await this.deps.storage.claimNextQueuedSyncJob(now);
      if (!job) return null;

      const source = await this.deps.storage.getSource(job.organizationId, job.sourceId);
      if (!source || source.status === 'disconnected') {
        return await this.deps.storage.updateSyncJob(job.id, {
          status: 'failed',
          error: 'Source not found or disconnected.',
          completedAt: Date.now(),
        });
      }

      await this.deps.storage.updateSource(source.organizationId, source.id, {
        status: 'syncing',
        lastSyncError: undefined,
      });

      const stats = { ...job.stats };
      try {
        const connector = this.deps.connectors.get(source.provider);
        const auth = await this.loadDecryptedCredential(source.organizationId, source.credentialId);
        const config = source.config as ConnectorConfig;

        const cursor = job.trigger === 'initial' ? undefined : source.syncCursor;
        const batch = await connector.fetchChanges(auth, config, cursor);

        // Index added or modified resources
        for (const resource of batch.addedOrModified) {
          try {
            const outcome = await this.indexResource(source.organizationId, source.projectId, source.id, source.provider, config, auth, connector, resource);
            if (outcome === 'skipped') stats.skipped++;
            else if (outcome === 'added') stats.added++;
            else stats.updated++;
          } catch {
            stats.failed++;
          }
        }

        // Incremental deletions from delta
        if (batch.deletedExternalIds.length > 0) {
          const activeDocs = await this.deps.storage.listDocumentsBySource(
            source.organizationId,
            source.id
          );
          const toDeletePaths = activeDocs
            .filter((d) => {
              const path = d.externalPath ?? '';
              return (
                batch.deletedExternalIds.includes(path) ||
                batch.deletedExternalIds.some((id) => d.id.endsWith(id) || path.includes(id))
              );
            })
            .map((d) => d.externalPath ?? d.filename);
          const pruned = await this.deps.storage.markDocumentsDeleted(
            source.organizationId,
            source.id,
            toDeletePaths.length > 0 ? toDeletePaths : batch.deletedExternalIds
          );
          stats.deleted += pruned;
        }

        // Slim-prune sweep on initial, manual, or scheduled syncs
        if (job.trigger === 'initial' || job.trigger === 'manual' || job.trigger === 'scheduled') {
          const activeIds = await connector.listActiveExternalIds(auth, config);
          const existingDocs = await this.deps.storage.listDocumentsBySource(
            source.organizationId,
            source.id
          );
          const stalePaths = existingDocs
            .filter((d) => {
              const p = d.externalPath ?? d.filename;
              // Match either externalPath (GitHub) or externalId embedded in doc id (Drive)
              const hasPath = activeIds.has(p);
              const hasId = Array.from(activeIds).some((id) => d.id === `${source.id}:${id}`);
              return !hasPath && !hasId;
            })
            .map((d) => d.externalPath ?? d.filename);

          if (stalePaths.length > 0) {
            stats.deleted += await this.deps.storage.markDocumentsDeleted(
              source.organizationId,
              source.id,
              stalePaths
            );
          }
        }

        const nextStatus = stats.failed > 0 ? 'partial_failure' : 'completed';
        await this.deps.storage.updateSource(source.organizationId, source.id, {
          status: 'connected',
          syncCursor: batch.nextCursor ?? source.syncCursor,
          lastSyncedAt: Date.now(),
          lastSyncError: stats.failed > 0 ? `${stats.failed} file(s) failed during sync` : undefined,
        });

        await this.deps.auditLog?.record({
          organizationId: source.organizationId,
          actorId: 'system:sync',
          action: 'source.sync',
          targetId: source.id,
          metadata: { jobId: job.id, stats },
        });

        return await this.deps.storage.updateSyncJob(job.id, {
          status: nextStatus,
          cursorAfter: batch.nextCursor,
          stats,
          completedAt: Date.now(),
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Sync failed';
        const isRetryable = err instanceof ConnectorError && err.retryable;
        const canRetry = isRetryable && job.attempts < job.maxAttempts;

        if (canRetry) {
          const delayMs =
            (err instanceof ConnectorError ? err.retryAfterMs : undefined) ??
            Math.min(300_000, 2000 * 2 ** job.attempts);
          await this.deps.storage.updateSource(source.organizationId, source.id, {
            status: 'connected',
            lastSyncError: message,
          });
          return await this.deps.storage.updateSyncJob(job.id, {
            status: 'queued',
            nextRetryAt: now + delayMs,
            error: message,
            stats,
          });
        }

        await this.deps.storage.updateSource(source.organizationId, source.id, {
          status: 'error',
          lastSyncError: message,
        });
        return await this.deps.storage.updateSyncJob(job.id, {
          status: 'failed',
          error: message,
          stats,
          completedAt: Date.now(),
        });
      }
    } finally {
      this.isTicking = false;
    }
  }

  private async indexResource(
    orgId: string,
    projectId: string,
    sourceId: string,
    provider: string,
    config: ConnectorConfig,
    auth: DecryptedCredential | null,
    connector: ReturnType<ConnectorRegistry['get']>,
    resource: ExternalResourceMeta
  ): Promise<'added' | 'updated' | 'skipped'> {
    const existing = await this.deps.storage.getDocumentByCompositeKey(
      orgId,
      projectId,
      sourceId,
      resource.externalPath
    );

    if (
      existing &&
      existing.lifecycleStatus === 'active' &&
      resource.contentHash &&
      existing.contentHash === resource.contentHash
    ) {
      return 'skipped';
    }

    const fetched = await connector.fetchContent(auth, config, resource);
    const text =
      typeof fetched.content === 'string'
        ? fetched.content
        : new TextDecoder().decode(fetched.content);

    const contentHash =
      fetched.meta.contentHash ?? createHash('sha256').update(text, 'utf8').digest('hex');

    if (
      existing &&
      existing.lifecycleStatus === 'active' &&
      existing.contentHash === contentHash
    ) {
      return 'skipped';
    }

    const docId = existing?.id ?? `${sourceId}:${resource.externalId}`;
    const commonMeta = {
      documentId: docId,
      title: resource.title,
      filePath: resource.externalPath,
      content: text,
      organizationId: orgId,
      projectId,
      sourceId,
      externalPath: resource.externalPath,
      contentHash,
      revision: resource.revision,
      sourceProvider: provider,
      repoFullName: config.repoFullName,
      branch: config.branch,
      commitSha: resource.revision,
      externalUrl: resource.externalUrl,
    };

    const code = isCodeFile(resource.externalPath);
    let chunks: DocumentChunk[];
    let edgeCandidates;
    let language = fetched.language ?? detectCodeLanguage(resource.externalPath);

    if (code) {
      const res = chunkCode(commonMeta);
      chunks = res.chunks;
      edgeCandidates = res.edges;
      language = res.language;
    } else {
      const res = chunkEngineeringDoc(commonMeta);
      chunks = res.chunks;
      edgeCandidates = res.edges;
    }

    if (chunks.length > 0) {
      const embeddings = await this.deps.embedding.embed(chunks.map((c) => c.content));
      chunks = chunks.map((c, idx) => ({ ...c, embedding: embeddings[idx] }));
      await this.deps.usageMeter?.recordEvent(orgId, 'embedding_tokens', Math.ceil(text.length / 4));
    }

    const doc: IngestedDocument = {
      id: docId,
      filename: resource.title,
      ext: mapSupportedExtension(resource.externalPath),
      sizeBytes: Buffer.byteLength(text, 'utf8'),
      chunkCount: chunks.length,
      status: 'indexed',
      indexedAt: Date.now(),
      organizationId: orgId,
      projectId,
      sourceId,
      externalPath: resource.externalPath,
      contentHash,
      revision: resource.revision,
      previousRevision: existing?.revision,
      lifecycleStatus: 'active',
      sourceProvider: provider,
      repoFullName: config.repoFullName,
      branch: config.branch,
      externalUrl: resource.externalUrl,
      language,
    };

    await this.deps.storage.upsertChunks(doc, chunks);

    const edges: KnowledgeEdge[] = edgeCandidates.map((e) => ({
      id: `edge_${randomUUID()}`,
      organizationId: orgId,
      projectId,
      fromDocId: docId,
      fromSymbol: e.fromSymbol,
      edgeType: e.edgeType,
      toTarget: e.toTarget,
      confidence: e.confidence,
      createdAt: Date.now(),
    }));
    await this.deps.storage.replaceDocumentEdges(orgId, projectId, docId, edges);

    await this.deps.usageMeter?.recordEvent(
      orgId,
      code ? 'code_file_indexed' : 'doc_indexed',
      existing ? 0 : 1
    );
    await this.deps.usageMeter?.recordEvent(orgId, 'storage_bytes', doc.sizeBytes);

    return existing ? 'updated' : 'added';
  }

  async disconnectSource(orgId: string, sourceId: string, actorId = 'system'): Promise<boolean> {
    const source = await this.deps.storage.getSource(orgId, sourceId);
    if (!source) return false;

    try {
      const connector = this.deps.connectors.get(source.provider);
      const auth = await this.loadDecryptedCredential(orgId, source.credentialId);
      await connector.disconnect?.(auth, source.config as ConnectorConfig);
    } catch {
      // Best-effort upstream revocation; always purge local state
    }

    if (source.credentialId) {
      await this.deps.storage.deleteCredential(orgId, source.credentialId);
    }
    await this.deps.storage.purgeSourceData(orgId, sourceId);
    await this.deps.storage.updateSource(orgId, sourceId, {
      status: 'disconnected',
      credentialId: undefined,
      syncCursor: undefined,
    });
    await this.deps.auditLog?.record({
      organizationId: orgId,
      actorId,
      action: 'source.disconnect',
      targetId: sourceId,
    });
    return true;
  }
}
