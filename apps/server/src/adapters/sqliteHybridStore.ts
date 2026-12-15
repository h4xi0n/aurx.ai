import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
import type {
  ApiKeyRecord,
  EncryptedCredentialRecord,
  OrgMemberRecord,
  PlatformStorageAdapter,
  RetrievedChunk,
  TenantQueryFilter,
} from '@aurx/core/adapters';
import {
  computeIdentifierMatchScore,
  cosineSimilarity,
  isChunkAuthorized,
  tokenizeForBm25,
} from '@aurx/core/rag';
import type {
  AuditLog,
  ConnectedKnowledgeSource,
  DocumentChunk,
  IngestedDocument,
  KnowledgeEdge,
  KnowledgeEdgeType,
  Organization,
  Project,
  SyncJob,
  UsageEvent,
  UsageMeter,
  UserRole,
} from '@aurx/core/schema';
import { DEFAULT_MIN_CONFIDENCE, DEFAULT_TOP_K } from '@aurx/core/schema';

export interface SqliteHybridStoreOptions {
  dbPath?: string;
}

function toFloat32Buffer(vec?: number[]): Buffer | null {
  if (!vec || vec.length === 0) return null;
  const f32 = new Float32Array(vec);
  return Buffer.from(f32.buffer, f32.byteOffset, f32.byteLength);
}

function fromFloat32Buffer(buf: Uint8Array | null | undefined): number[] | undefined {
  if (!buf || buf.byteLength === 0) return undefined;
  const aligned = new Uint8Array(buf).buffer;
  const f32 = new Float32Array(aligned);
  return Array.from(f32);
}

function buildFtsQuery(queryText: string): string | null {
  const terms = tokenizeForBm25(queryText);
  if (terms.length === 0) return null;
  return terms.map((t) => `"${t.replace(/"/g, '')}"`).join(' OR ');
}

export class SqliteHybridStore implements PlatformStorageAdapter {
  private readonly db: DatabaseSyncType;

  constructor(options: SqliteHybridStoreOptions = {}) {
    const dbPath = options.dbPath ?? ':memory:';
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS organizations (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        plan_tier TEXT NOT NULL DEFAULT 'developer',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS org_members (
        organization_id TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        email TEXT,
        display_name TEXT,
        role TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (organization_id, actor_id)
      );

      CREATE TABLE IF NOT EXISTS api_keys (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        name TEXT NOT NULL,
        key_hash TEXT NOT NULL UNIQUE,
        key_prefix TEXT NOT NULL,
        role TEXT NOT NULL,
        project_ids_json TEXT,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        last_used_at INTEGER,
        revoked_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        name TEXT NOT NULL,
        slug TEXT NOT NULL,
        description TEXT,
        visibility TEXT NOT NULL DEFAULT 'org',
        allowed_team_ids_json TEXT,
        allowed_roles_json TEXT,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE (organization_id, slug)
      );

      CREATE TABLE IF NOT EXISTS connected_sources (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        provider TEXT NOT NULL,
        name TEXT NOT NULL,
        status TEXT NOT NULL,
        config_json TEXT NOT NULL,
        credential_id TEXT,
        visibility TEXT NOT NULL DEFAULT 'org',
        allowed_team_ids_json TEXT,
        allowed_roles_json TEXT,
        sync_cursor TEXT,
        last_synced_at INTEGER,
        last_sync_error TEXT,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS encrypted_credentials (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        provider TEXT NOT NULL,
        encrypted_blob TEXT NOT NULL,
        key_version INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS documents (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL DEFAULT 'default',
        project_id TEXT NOT NULL DEFAULT 'default',
        source_id TEXT NOT NULL DEFAULT 'manual',
        external_path TEXT NOT NULL,
        filename TEXT NOT NULL,
        ext TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        chunk_count INTEGER NOT NULL,
        status TEXT NOT NULL,
        lifecycle_status TEXT NOT NULL DEFAULT 'active',
        content_hash TEXT,
        revision TEXT,
        previous_revision TEXT,
        source_provider TEXT,
        repo_full_name TEXT,
        branch TEXT,
        external_url TEXT,
        language TEXT,
        visibility TEXT,
        allowed_roles_json TEXT,
        error TEXT,
        indexed_at INTEGER,
        UNIQUE (organization_id, project_id, source_id, external_path)
      );

      CREATE TABLE IF NOT EXISTS chunks (
        id TEXT PRIMARY KEY,
        document_id TEXT NOT NULL,
        chunk_index INTEGER NOT NULL,
        organization_id TEXT NOT NULL DEFAULT 'default',
        project_id TEXT NOT NULL DEFAULT 'default',
        source_id TEXT NOT NULL DEFAULT 'manual',
        external_path TEXT,
        content_hash TEXT,
        revision TEXT,
        status TEXT NOT NULL DEFAULT 'active',
        title TEXT NOT NULL,
        location TEXT NOT NULL,
        content TEXT NOT NULL,
        language TEXT,
        symbol_name TEXT,
        symbol_kind TEXT,
        start_line INTEGER,
        end_line INTEGER,
        imports_json TEXT,
        exports_json TEXT,
        source_provider TEXT,
        repo_full_name TEXT,
        branch TEXT,
        commit_sha TEXT,
        external_url TEXT,
        visibility TEXT,
        allowed_roles_json TEXT,
        embedding_blob BLOB,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_chunks_tenant
        ON chunks (organization_id, project_id, status);
      CREATE INDEX IF NOT EXISTS idx_chunks_doc
        ON chunks (document_id, chunk_index);
      CREATE INDEX IF NOT EXISTS idx_chunks_symbol
        ON chunks (organization_id, symbol_name);

      CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
        chunk_id UNINDEXED,
        organization_id UNINDEXED,
        project_id UNINDEXED,
        title,
        location,
        symbol_name,
        content
      );

      CREATE TABLE IF NOT EXISTS knowledge_edges (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        from_doc_id TEXT NOT NULL,
        from_symbol TEXT,
        edge_type TEXT NOT NULL,
        to_doc_id TEXT,
        to_target TEXT NOT NULL,
        confidence REAL NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_edges_target
        ON knowledge_edges (organization_id, project_id, to_target);
      CREATE INDEX IF NOT EXISTS idx_edges_from
        ON knowledge_edges (organization_id, from_doc_id);

      CREATE TABLE IF NOT EXISTS sync_jobs (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        source_id TEXT NOT NULL,
        trigger TEXT NOT NULL,
        status TEXT NOT NULL,
        cursor_before TEXT,
        cursor_after TEXT,
        stats_json TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 5,
        next_retry_at INTEGER,
        error TEXT,
        started_at INTEGER,
        completed_at INTEGER,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        action TEXT NOT NULL,
        target_id TEXT,
        ip_address TEXT,
        metadata_json TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS usage_events (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        amount INTEGER NOT NULL,
        metadata_json TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS usage_meters (
        organization_id TEXT PRIMARY KEY,
        connected_repos INTEGER NOT NULL DEFAULT 0,
        indexed_docs INTEGER NOT NULL DEFAULT 0,
        indexed_code_files INTEGER NOT NULL DEFAULT 0,
        storage_bytes INTEGER NOT NULL DEFAULT 0,
        embedding_tokens INTEGER NOT NULL DEFAULT 0,
        query_count INTEGER NOT NULL DEFAULT 0,
        active_users INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );
    `);
  }

  close(): void {
    this.db.close();
  }

  getStats(): { indexedDocs: number; indexedChunks: number } {
    const docs = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM documents WHERE lifecycle_status != 'deleted'`)
      .get() as { cnt: number };
    const chunks = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM chunks WHERE status = 'active'`)
      .get() as { cnt: number };
    return {
      indexedDocs: Number(docs?.cnt ?? 0),
      indexedChunks: Number(chunks?.cnt ?? 0),
    };
  }

  /**
   * Infers the stored vector dimension for `documentId` from its first active
   * Float32 embedding blob, or returns `null` if no embedding is stored.
   */
  getDocumentEmbeddingDimension(documentId: string): number | null {
    const row = this.db
      .prepare(
        `SELECT embedding_blob FROM chunks WHERE document_id = ? AND status = 'active' AND embedding_blob IS NOT NULL LIMIT 1`
      )
      .get(documentId) as { embedding_blob?: Uint8Array | null } | undefined;
    if (!row?.embedding_blob || row.embedding_blob.byteLength === 0) {
      return null;
    }
    return Math.floor(row.embedding_blob.byteLength / Float32Array.BYTES_PER_ELEMENT);
  }

  // --- VectorStoreAdapter ---
  async upsertChunks(doc: IngestedDocument, chunks: DocumentChunk[]): Promise<void> {
    const orgId = doc.organizationId ?? 'default';
    const projectId = doc.projectId ?? 'default';
    const sourceId = doc.sourceId ?? 'manual';
    const externalPath = doc.externalPath ?? doc.filename;

    this.db.exec('BEGIN');
    try {
      // Remove previous chunks for this composite document key or document ID
      const existing = this.db
        .prepare(
          `SELECT id FROM documents WHERE id = ? OR (organization_id = ? AND project_id = ? AND source_id = ? AND external_path = ?)`
        )
        .all(doc.id, orgId, projectId, sourceId, externalPath) as Array<{ id: string }>;

      for (const row of existing) {
        this.db.prepare('DELETE FROM chunks_fts WHERE chunk_id IN (SELECT id FROM chunks WHERE document_id = ?)').run(row.id);
        this.db.prepare('DELETE FROM chunks WHERE document_id = ?').run(row.id);
        if (row.id !== doc.id) {
          this.db.prepare('DELETE FROM documents WHERE id = ?').run(row.id);
        }
      }

      this.db
        .prepare(
          `INSERT INTO documents (
            id, organization_id, project_id, source_id, external_path,
            filename, ext, size_bytes, chunk_count, status, lifecycle_status,
            content_hash, revision, previous_revision, source_provider,
            repo_full_name, branch, external_url, language, visibility,
            allowed_roles_json, error, indexed_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            organization_id=excluded.organization_id,
            project_id=excluded.project_id,
            source_id=excluded.source_id,
            external_path=excluded.external_path,
            filename=excluded.filename,
            ext=excluded.ext,
            size_bytes=excluded.size_bytes,
            chunk_count=excluded.chunk_count,
            status=excluded.status,
            lifecycle_status=excluded.lifecycle_status,
            content_hash=excluded.content_hash,
            revision=excluded.revision,
            previous_revision=excluded.previous_revision,
            source_provider=excluded.source_provider,
            repo_full_name=excluded.repo_full_name,
            branch=excluded.branch,
            external_url=excluded.external_url,
            language=excluded.language,
            visibility=excluded.visibility,
            allowed_roles_json=excluded.allowed_roles_json,
            error=excluded.error,
            indexed_at=excluded.indexed_at`
        )
        .run(
          doc.id,
          orgId,
          projectId,
          sourceId,
          externalPath,
          doc.filename,
          doc.ext,
          doc.sizeBytes,
          doc.chunkCount,
          doc.status,
          doc.lifecycleStatus ?? 'active',
          doc.contentHash ?? null,
          doc.revision ?? null,
          doc.previousRevision ?? null,
          doc.sourceProvider ?? null,
          doc.repoFullName ?? null,
          doc.branch ?? null,
          doc.externalUrl ?? null,
          doc.language ?? null,
          doc.visibility ?? null,
          doc.allowedRoles ? JSON.stringify(doc.allowedRoles) : null,
          doc.error ?? null,
          doc.indexedAt ?? null
        );

      const insertChunk = this.db.prepare(
        `INSERT INTO chunks (
          id, document_id, chunk_index, organization_id, project_id, source_id,
          external_path, content_hash, revision, status, title, location, content,
          language, symbol_name, symbol_kind, start_line, end_line, imports_json,
          exports_json, source_provider, repo_full_name, branch, commit_sha,
          external_url, visibility, allowed_roles_json, embedding_blob, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const insertFts = this.db.prepare(
        `INSERT INTO chunks_fts (chunk_id, organization_id, project_id, title, location, symbol_name, content)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );

      for (const chunk of chunks) {
        const cOrg = chunk.organizationId ?? orgId;
        const cProj = chunk.projectId ?? projectId;
        const cSrc = chunk.sourceId ?? sourceId;
        insertChunk.run(
          chunk.id,
          chunk.documentId,
          chunk.chunkIndex,
          cOrg,
          cProj,
          cSrc,
          chunk.externalPath ?? externalPath,
          chunk.contentHash ?? doc.contentHash ?? null,
          chunk.revision ?? doc.revision ?? null,
          chunk.status ?? 'active',
          chunk.title,
          chunk.location,
          chunk.content,
          chunk.language ?? null,
          chunk.symbolName ?? null,
          chunk.symbolKind ?? null,
          chunk.startLine ?? null,
          chunk.endLine ?? null,
          chunk.imports ? JSON.stringify(chunk.imports) : null,
          chunk.exports ? JSON.stringify(chunk.exports) : null,
          chunk.sourceProvider ?? doc.sourceProvider ?? null,
          chunk.repoFullName ?? doc.repoFullName ?? null,
          chunk.branch ?? doc.branch ?? null,
          chunk.commitSha ?? null,
          chunk.externalUrl ?? doc.externalUrl ?? null,
          chunk.visibility ?? doc.visibility ?? null,
          chunk.allowedRoles ? JSON.stringify(chunk.allowedRoles) : null,
          toFloat32Buffer(chunk.embedding),
          chunk.createdAt
        );
        insertFts.run(
          chunk.id,
          cOrg,
          cProj,
          chunk.title,
          chunk.location,
          chunk.symbolName ?? '',
          chunk.content
        );
      }

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  async deleteDocument(documentId: string): Promise<boolean> {
    const existing = this.db.prepare('SELECT id FROM documents WHERE id = ?').get(documentId);
    if (!existing) return false;
    this.db.exec('BEGIN');
    try {
      this.db.prepare('DELETE FROM chunks_fts WHERE chunk_id IN (SELECT id FROM chunks WHERE document_id = ?)').run(documentId);
      this.db.prepare('DELETE FROM chunks WHERE document_id = ?').run(documentId);
      this.db.prepare('DELETE FROM knowledge_edges WHERE from_doc_id = ? OR to_doc_id = ?').run(documentId, documentId);
      this.db.prepare('DELETE FROM documents WHERE id = ?').run(documentId);
      this.db.exec('COMMIT');
      return true;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  async listDocuments(): Promise<IngestedDocument[]> {
    const rows = this.db
      .prepare(`SELECT * FROM documents WHERE lifecycle_status != 'deleted' ORDER BY indexed_at DESC, filename ASC`)
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapDocumentRow(r));
  }

  async query(
    queryText: string,
    queryEmbedding: number[],
    topK: number,
    documentIds?: string[],
    roles: UserRole[] = ['patient']
  ): Promise<RetrievedChunk[]> {
    return this.queryScoped(queryText, queryEmbedding, topK, {
      documentIds,
      roles,
    });
  }

  async queryScoped(
    queryText: string,
    queryEmbedding: number[],
    topK: number,
    filter: TenantQueryFilter
  ): Promise<RetrievedChunk[]> {
    const roles: UserRole[] = filter.roles && filter.roles.length > 0 ? filter.roles : ['patient'];
    const clauses: string[] = [];
    const args: Array<string | number> = [];

    if (!filter.includeDeleted) {
      clauses.push(`c.status = 'active'`);
    }
    if (filter.organizationId) {
      clauses.push(`c.organization_id = ?`);
      args.push(filter.organizationId);
    }
    if (filter.projectIds && filter.projectIds.length > 0) {
      clauses.push(`c.project_id IN (${filter.projectIds.map(() => '?').join(', ')})`);
      args.push(...filter.projectIds);
    }
    if (filter.sourceIds && filter.sourceIds.length > 0) {
      clauses.push(`c.source_id IN (${filter.sourceIds.map(() => '?').join(', ')})`);
      args.push(...filter.sourceIds);
    }
    if (filter.documentIds && filter.documentIds.length > 0) {
      clauses.push(`c.document_id IN (${filter.documentIds.map(() => '?').join(', ')})`);
      args.push(...filter.documentIds);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(`SELECT c.* FROM chunks c ${whereSql}`)
      .all(...args) as Array<Record<string, unknown>>;

    const authorized = rows
      .map((r) => this.mapChunkRow(r))
      .filter((chunk) => isChunkAuthorized(chunk, roles));

    if (authorized.length === 0) return [];

    // FTS5 BM25 scores for candidate IDs
    const ftsScoreMap = new Map<string, number>();
    const ftsQuery = buildFtsQuery(queryText);
    if (ftsQuery) {
      try {
        const ftsRows = this.db
          .prepare(`SELECT chunk_id, bm25(chunks_fts) AS rank FROM chunks_fts WHERE chunks_fts MATCH ?`)
          .all(ftsQuery) as Array<{ chunk_id: string; rank: number }>;
        if (ftsRows.length > 0) {
          // FTS5 bm25() returns negative numbers where more negative = better match
          const mags = ftsRows.map((r) => Math.abs(r.rank));
          const maxMag = Math.max(...mags, 1e-6);
          for (const r of ftsRows) {
            ftsScoreMap.set(r.chunk_id, Math.min(1, Math.abs(r.rank) / maxMag));
          }
        }
      } catch {
        // Fallback gracefully if FTS5 query syntax encounters special tokens
      }
    }

    const scored = authorized.map((chunk) => {
      const denseScore =
        chunk.embedding && queryEmbedding.length > 0
          ? Math.max(0, cosineSimilarity(queryEmbedding, chunk.embedding))
          : 0;
      const bm25Score = ftsScoreMap.get(chunk.id) ?? 0;
      const idScore = computeIdentifierMatchScore(
        queryText,
        `${chunk.title} ${chunk.location} ${chunk.externalPath ?? ''} ${chunk.content}`,
        chunk.symbolName
      );
      const lexicalScore = Math.min(1, 0.7 * bm25Score + 0.3 * idScore);
      const hybridScore = 0.55 * denseScore + 0.3 * bm25Score + 0.15 * idScore;

      return {
        chunk,
        denseScore,
        lexicalScore,
        idScore,
        hybridScore,
      };
    });

    const limit = topK || DEFAULT_TOP_K;
    return scored
      .filter((s) => s.hybridScore >= DEFAULT_MIN_CONFIDENCE * 0.4 || s.idScore >= 0.5 || s.denseScore > 0)
      .sort((a, b) => b.hybridScore - a.hybridScore)
      .slice(0, limit)
      .map((item) => ({
        ...item.chunk,
        score: Number(item.hybridScore.toFixed(4)),
        denseScore: Number(item.denseScore.toFixed(4)),
        lexicalScore: Number(item.lexicalScore.toFixed(4)),
      }));
  }

  async getChunkByIndex(
    documentId: string,
    chunkIndex: number,
    filter?: TenantQueryFilter
  ): Promise<DocumentChunk[]> {
    const clauses = [`document_id = ?`, `chunk_index BETWEEN ? AND ?`, `status = 'active'`];
    const args: Array<string | number> = [documentId, Math.max(0, chunkIndex - 1), chunkIndex + 1];
    if (filter?.organizationId) {
      clauses.push(`organization_id = ?`);
      args.push(filter.organizationId);
    }
    if (filter?.projectIds) {
      if (filter.projectIds.length === 0) {
        return [];
      }
      clauses.push(`project_id IN (${filter.projectIds.map(() => '?').join(', ')})`);
      args.push(...filter.projectIds);
    }
    const rows = this.db
      .prepare(`SELECT * FROM chunks WHERE ${clauses.join(' AND ')} ORDER BY chunk_index ASC`)
      .all(...args) as Array<Record<string, unknown>>;

    const roles: UserRole[] = filter?.roles && filter.roles.length > 0 ? filter.roles : ['patient'];
    return rows.map((r) => this.mapChunkRow(r)).filter((c) => isChunkAuthorized(c, roles));
  }

  async searchSymbols(
    symbolQuery: string,
    filter: TenantQueryFilter & { symbolKind?: string; limit?: number }
  ): Promise<DocumentChunk[]> {
    const clauses = [`status = 'active'`, `symbol_name IS NOT NULL`, `LOWER(symbol_name) LIKE ?`];
    const args: Array<string | number> = [`%${symbolQuery.toLowerCase()}%`];

    if (filter.organizationId) {
      clauses.push(`organization_id = ?`);
      args.push(filter.organizationId);
    }
    if (filter.projectIds && filter.projectIds.length > 0) {
      clauses.push(`project_id IN (${filter.projectIds.map(() => '?').join(', ')})`);
      args.push(...filter.projectIds);
    }
    if (filter.symbolKind) {
      clauses.push(`symbol_kind = ?`);
      args.push(filter.symbolKind);
    }

    const limit = filter.limit ?? 10;
    const rows = this.db
      .prepare(`SELECT * FROM chunks WHERE ${clauses.join(' AND ')} LIMIT ?`)
      .all(...args, limit) as Array<Record<string, unknown>>;
    const roles: UserRole[] = filter.roles && filter.roles.length > 0 ? filter.roles : ['patient'];
    return rows.map((r) => this.mapChunkRow(r)).filter((c) => isChunkAuthorized(c, roles));
  }

  // --- Organizations & Members ---
  async createOrganization(org: Organization): Promise<Organization> {
    this.db
      .prepare(
        `INSERT INTO organizations (id, name, slug, plan_tier, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(org.id, org.name, org.slug, org.planTier, org.createdAt, org.updatedAt);
    return org;
  }

  async getOrganization(orgId: string): Promise<Organization | null> {
    const row = this.db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      name: String(row.name),
      slug: String(row.slug),
      planTier: String(row.plan_tier) as Organization['planTier'],
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
    };
  }

  async listOrganizations(): Promise<Organization[]> {
    const rows = this.db.prepare('SELECT * FROM organizations ORDER BY created_at ASC').all() as Array<
      Record<string, unknown>
    >;
    return rows.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      slug: String(row.slug),
      planTier: String(row.plan_tier) as Organization['planTier'],
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
    }));
  }

  async updateOrganization(
    orgId: string,
    patch: Partial<Pick<Organization, 'name' | 'planTier'>>
  ): Promise<Organization | null> {
    const existing = await this.getOrganization(orgId);
    if (!existing) return null;
    const updated: Organization = {
      ...existing,
      ...patch,
      updatedAt: Date.now(),
    };
    this.db
      .prepare('UPDATE organizations SET name = ?, plan_tier = ?, updated_at = ? WHERE id = ?')
      .run(updated.name, updated.planTier, updated.updatedAt, orgId);
    return updated;
  }

  async upsertOrgMember(member: OrgMemberRecord): Promise<OrgMemberRecord> {
    this.db
      .prepare(
        `INSERT INTO org_members (organization_id, actor_id, email, display_name, role, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(organization_id, actor_id) DO UPDATE SET
           email=excluded.email,
           display_name=excluded.display_name,
           role=excluded.role`
      )
      .run(
        member.organizationId,
        member.actorId,
        member.email ?? null,
        member.displayName ?? null,
        member.role,
        member.createdAt
      );
    return member;
  }

  async listOrgMembers(orgId: string): Promise<OrgMemberRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM org_members WHERE organization_id = ? ORDER BY created_at ASC')
      .all(orgId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      organizationId: String(r.organization_id),
      actorId: String(r.actor_id),
      email: r.email ? String(r.email) : undefined,
      displayName: r.display_name ? String(r.display_name) : undefined,
      role: String(r.role) as OrgMemberRecord['role'],
      createdAt: Number(r.created_at),
    }));
  }

  async getOrgMember(orgId: string, actorId: string): Promise<OrgMemberRecord | null> {
    const r = this.db
      .prepare('SELECT * FROM org_members WHERE organization_id = ? AND actor_id = ?')
      .get(orgId, actorId) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      organizationId: String(r.organization_id),
      actorId: String(r.actor_id),
      email: r.email ? String(r.email) : undefined,
      displayName: r.display_name ? String(r.display_name) : undefined,
      role: String(r.role) as OrgMemberRecord['role'],
      createdAt: Number(r.created_at),
    };
  }

  // --- API Keys ---
  async createApiKey(record: ApiKeyRecord): Promise<ApiKeyRecord> {
    this.db
      .prepare(
        `INSERT INTO api_keys (id, organization_id, name, key_hash, key_prefix, role, project_ids_json, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        record.id,
        record.organizationId,
        record.name,
        record.keyHash,
        record.keyPrefix,
        record.role,
        record.projectIds ? JSON.stringify(record.projectIds) : null,
        record.createdBy,
        record.createdAt
      );
    return record;
  }

  async findApiKeyByHash(keyHash: string): Promise<ApiKeyRecord | null> {
    const r = this.db
      .prepare('SELECT * FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL')
      .get(keyHash) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      id: String(r.id),
      organizationId: String(r.organization_id),
      name: String(r.name),
      keyHash: String(r.key_hash),
      keyPrefix: String(r.key_prefix),
      role: String(r.role) as ApiKeyRecord['role'],
      projectIds: r.project_ids_json ? (JSON.parse(String(r.project_ids_json)) as string[]) : undefined,
      createdBy: String(r.created_by),
      createdAt: Number(r.created_at),
      lastUsedAt: r.last_used_at ? Number(r.last_used_at) : undefined,
      revokedAt: r.revoked_at ? Number(r.revoked_at) : undefined,
    };
  }

  async listApiKeys(orgId: string): Promise<ApiKeyRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM api_keys WHERE organization_id = ? ORDER BY created_at DESC')
      .all(orgId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      organizationId: String(r.organization_id),
      name: String(r.name),
      keyHash: String(r.key_hash),
      keyPrefix: String(r.key_prefix),
      role: String(r.role) as ApiKeyRecord['role'],
      projectIds: r.project_ids_json ? (JSON.parse(String(r.project_ids_json)) as string[]) : undefined,
      createdBy: String(r.created_by),
      createdAt: Number(r.created_at),
      lastUsedAt: r.last_used_at ? Number(r.last_used_at) : undefined,
      revokedAt: r.revoked_at ? Number(r.revoked_at) : undefined,
    }));
  }

  async revokeApiKey(orgId: string, keyId: string): Promise<boolean> {
    const res = this.db
      .prepare('UPDATE api_keys SET revoked_at = ? WHERE organization_id = ? AND id = ? AND revoked_at IS NULL')
      .run(Date.now(), orgId, keyId);
    return Number(res.changes) > 0;
  }

  // --- Projects ---
  async createProject(project: Project): Promise<Project> {
    this.db
      .prepare(
        `INSERT INTO projects (id, organization_id, name, slug, description, visibility, allowed_team_ids_json, allowed_roles_json, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        project.id,
        project.organizationId,
        project.name,
        project.slug,
        project.description ?? null,
        project.visibility,
        project.allowedTeamIds ? JSON.stringify(project.allowedTeamIds) : null,
        project.allowedRoles ? JSON.stringify(project.allowedRoles) : null,
        project.createdBy,
        project.createdAt,
        project.updatedAt
      );
    return project;
  }

  async getProject(orgId: string, projectId: string): Promise<Project | null> {
    const r = this.db
      .prepare('SELECT * FROM projects WHERE organization_id = ? AND id = ?')
      .get(orgId, projectId) as Record<string, unknown> | undefined;
    return r ? this.mapProjectRow(r) : null;
  }

  async listProjects(orgId: string): Promise<Project[]> {
    const rows = this.db
      .prepare('SELECT * FROM projects WHERE organization_id = ? ORDER BY created_at DESC')
      .all(orgId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapProjectRow(r));
  }

  async updateProject(orgId: string, projectId: string, patch: Partial<Project>): Promise<Project | null> {
    const existing = await this.getProject(orgId, projectId);
    if (!existing) return null;
    const updated: Project = { ...existing, ...patch, updatedAt: Date.now() };
    this.db
      .prepare(
        `UPDATE projects SET name = ?, description = ?, visibility = ?, allowed_team_ids_json = ?, allowed_roles_json = ?, updated_at = ?
         WHERE organization_id = ? AND id = ?`
      )
      .run(
        updated.name,
        updated.description ?? null,
        updated.visibility,
        updated.allowedTeamIds ? JSON.stringify(updated.allowedTeamIds) : null,
        updated.allowedRoles ? JSON.stringify(updated.allowedRoles) : null,
        updated.updatedAt,
        orgId,
        projectId
      );
    return updated;
  }

  async deleteProject(orgId: string, projectId: string): Promise<boolean> {
    const res = this.db
      .prepare('DELETE FROM projects WHERE organization_id = ? AND id = ?')
      .run(orgId, projectId);
    return Number(res.changes) > 0;
  }

  // --- Connected Sources ---
  async createSource(source: ConnectedKnowledgeSource): Promise<ConnectedKnowledgeSource> {
    this.db
      .prepare(
        `INSERT INTO connected_sources (
          id, organization_id, project_id, provider, name, status, config_json,
          credential_id, visibility, allowed_team_ids_json, allowed_roles_json,
          sync_cursor, last_synced_at, last_sync_error, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        source.id,
        source.organizationId,
        source.projectId,
        source.provider,
        source.name,
        source.status,
        JSON.stringify(source.config),
        source.credentialId ?? null,
        source.visibility,
        source.allowedTeamIds ? JSON.stringify(source.allowedTeamIds) : null,
        source.allowedRoles ? JSON.stringify(source.allowedRoles) : null,
        source.syncCursor ?? null,
        source.lastSyncedAt ?? null,
        source.lastSyncError ?? null,
        source.createdBy,
        source.createdAt,
        source.updatedAt
      );
    return source;
  }

  async getSource(orgId: string, sourceId: string): Promise<ConnectedKnowledgeSource | null> {
    const r = this.db
      .prepare('SELECT * FROM connected_sources WHERE organization_id = ? AND id = ?')
      .get(orgId, sourceId) as Record<string, unknown> | undefined;
    return r ? this.mapSourceRow(r) : null;
  }

  async listSources(orgId: string, projectId?: string): Promise<ConnectedKnowledgeSource[]> {
    const rows = projectId
      ? (this.db
          .prepare('SELECT * FROM connected_sources WHERE organization_id = ? AND project_id = ? ORDER BY created_at DESC')
          .all(orgId, projectId) as Array<Record<string, unknown>>)
      : (this.db
          .prepare('SELECT * FROM connected_sources WHERE organization_id = ? ORDER BY created_at DESC')
          .all(orgId) as Array<Record<string, unknown>>);
    return rows.map((r) => this.mapSourceRow(r));
  }

  async updateSource(
    orgId: string,
    sourceId: string,
    patch: Partial<ConnectedKnowledgeSource>
  ): Promise<ConnectedKnowledgeSource | null> {
    const existing = await this.getSource(orgId, sourceId);
    if (!existing) return null;
    const updated: ConnectedKnowledgeSource = { ...existing, ...patch, updatedAt: Date.now() };
    this.db
      .prepare(
        `UPDATE connected_sources SET
          name = ?, status = ?, config_json = ?, credential_id = ?, visibility = ?,
          sync_cursor = ?, last_synced_at = ?, last_sync_error = ?, updated_at = ?
         WHERE organization_id = ? AND id = ?`
      )
      .run(
        updated.name,
        updated.status,
        JSON.stringify(updated.config),
        updated.credentialId ?? null,
        updated.visibility,
        updated.syncCursor ?? null,
        updated.lastSyncedAt ?? null,
        updated.lastSyncError ?? null,
        updated.updatedAt,
        orgId,
        sourceId
      );
    return updated;
  }

  async deleteSource(orgId: string, sourceId: string): Promise<boolean> {
    const res = this.db
      .prepare('DELETE FROM connected_sources WHERE organization_id = ? AND id = ?')
      .run(orgId, sourceId);
    return Number(res.changes) > 0;
  }

  // --- Encrypted Credentials ---
  async saveCredential(record: EncryptedCredentialRecord): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO encrypted_credentials (id, organization_id, provider, encrypted_blob, key_version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           encrypted_blob=excluded.encrypted_blob,
           key_version=excluded.key_version,
           updated_at=excluded.updated_at`
      )
      .run(
        record.id,
        record.organizationId,
        record.provider,
        record.encryptedBlob,
        record.keyVersion,
        record.createdAt,
        record.updatedAt
      );
  }

  async getCredential(orgId: string, credentialId: string): Promise<EncryptedCredentialRecord | null> {
    const r = this.db
      .prepare('SELECT * FROM encrypted_credentials WHERE organization_id = ? AND id = ?')
      .get(orgId, credentialId) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      id: String(r.id),
      organizationId: String(r.organization_id),
      provider: String(r.provider),
      encryptedBlob: String(r.encrypted_blob),
      keyVersion: Number(r.key_version),
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    };
  }

  async deleteCredential(orgId: string, credentialId: string): Promise<boolean> {
    const res = this.db
      .prepare('DELETE FROM encrypted_credentials WHERE organization_id = ? AND id = ?')
      .run(orgId, credentialId);
    return Number(res.changes) > 0;
  }

  // --- Sync Jobs ---
  async createSyncJob(job: SyncJob): Promise<SyncJob> {
    this.db
      .prepare(
        `INSERT INTO sync_jobs (
          id, organization_id, project_id, source_id, trigger, status,
          cursor_before, cursor_after, stats_json, attempts, max_attempts,
          next_retry_at, error, started_at, completed_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        job.id,
        job.organizationId,
        job.projectId,
        job.sourceId,
        job.trigger,
        job.status,
        job.cursorBefore ?? null,
        job.cursorAfter ?? null,
        JSON.stringify(job.stats),
        job.attempts,
        job.maxAttempts,
        job.nextRetryAt ?? null,
        job.error ?? null,
        job.startedAt ?? null,
        job.completedAt ?? null,
        job.createdAt
      );
    return job;
  }

  async getSyncJob(orgId: string, jobId: string): Promise<SyncJob | null> {
    const r = this.db
      .prepare('SELECT * FROM sync_jobs WHERE organization_id = ? AND id = ?')
      .get(orgId, jobId) as Record<string, unknown> | undefined;
    return r ? this.mapSyncJobRow(r) : null;
  }

  async listSyncJobs(orgId: string, sourceId?: string, limit = 50): Promise<SyncJob[]> {
    const rows = sourceId
      ? (this.db
          .prepare('SELECT * FROM sync_jobs WHERE organization_id = ? AND source_id = ? ORDER BY created_at DESC LIMIT ?')
          .all(orgId, sourceId, limit) as Array<Record<string, unknown>>)
      : (this.db
          .prepare('SELECT * FROM sync_jobs WHERE organization_id = ? ORDER BY created_at DESC LIMIT ?')
          .all(orgId, limit) as Array<Record<string, unknown>>);
    return rows.map((r) => this.mapSyncJobRow(r));
  }

  async claimNextQueuedSyncJob(now = Date.now()): Promise<SyncJob | null> {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db
        .prepare(
          `SELECT * FROM sync_jobs
           WHERE status = 'queued' AND (next_retry_at IS NULL OR next_retry_at <= ?)
           ORDER BY created_at ASC LIMIT 1`
        )
        .get(now) as Record<string, unknown> | undefined;
      if (!row) {
        this.db.exec('COMMIT');
        return null;
      }
      const job = this.mapSyncJobRow(row);
      const startedAt = now;
      const attempts = job.attempts + 1;
      this.db
        .prepare(`UPDATE sync_jobs SET status = 'running', attempts = ?, started_at = ? WHERE id = ?`)
        .run(attempts, startedAt, job.id);
      this.db.exec('COMMIT');
      return { ...job, status: 'running', attempts, startedAt };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  async updateSyncJob(jobId: string, patch: Partial<SyncJob>): Promise<SyncJob | null> {
    const row = this.db.prepare('SELECT * FROM sync_jobs WHERE id = ?').get(jobId) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    const existing = this.mapSyncJobRow(row);
    const updated: SyncJob = { ...existing, ...patch };
    this.db
      .prepare(
        `UPDATE sync_jobs SET
          status = ?, cursor_before = ?, cursor_after = ?, stats_json = ?,
          attempts = ?, next_retry_at = ?, error = ?, started_at = ?, completed_at = ?
         WHERE id = ?`
      )
      .run(
        updated.status,
        updated.cursorBefore ?? null,
        updated.cursorAfter ?? null,
        JSON.stringify(updated.stats),
        updated.attempts,
        updated.nextRetryAt ?? null,
        updated.error ?? null,
        updated.startedAt ?? null,
        updated.completedAt ?? null,
        jobId
      );
    return updated;
  }

  // --- Documents & Lifecycle ---
  async getDocumentByCompositeKey(
    orgId: string,
    projectId: string,
    sourceId: string,
    externalPath: string
  ): Promise<IngestedDocument | null> {
    const r = this.db
      .prepare(
        `SELECT * FROM documents WHERE organization_id = ? AND project_id = ? AND source_id = ? AND external_path = ?`
      )
      .get(orgId, projectId, sourceId, externalPath) as Record<string, unknown> | undefined;
    return r ? this.mapDocumentRow(r) : null;
  }

  async listDocumentsBySource(orgId: string, sourceId: string): Promise<IngestedDocument[]> {
    const rows = this.db
      .prepare(`SELECT * FROM documents WHERE organization_id = ? AND source_id = ? AND lifecycle_status = 'active'`)
      .all(orgId, sourceId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapDocumentRow(r));
  }

  async markDocumentsDeleted(
    orgId: string,
    sourceId: string,
    externalPaths: string[]
  ): Promise<number> {
    if (externalPaths.length === 0) return 0;
    let count = 0;
    this.db.exec('BEGIN');
    try {
      for (const path of externalPaths) {
        const docs = this.db
          .prepare(
            `SELECT id FROM documents WHERE organization_id = ? AND source_id = ? AND external_path = ? AND lifecycle_status != 'deleted'`
          )
          .all(orgId, sourceId, path) as Array<{ id: string }>;
        for (const d of docs) {
          this.db.prepare(`UPDATE documents SET lifecycle_status = 'deleted' WHERE id = ?`).run(d.id);
          this.db.prepare(`UPDATE chunks SET status = 'deleted' WHERE document_id = ?`).run(d.id);
          this.db.prepare(`DELETE FROM chunks_fts WHERE chunk_id IN (SELECT id FROM chunks WHERE document_id = ?)`).run(d.id);
          this.db.prepare(`DELETE FROM knowledge_edges WHERE from_doc_id = ?`).run(d.id);
          count++;
        }
      }
      this.db.exec('COMMIT');
      return count;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  async purgeSourceData(
    orgId: string,
    sourceId: string
  ): Promise<{ deletedDocs: number; deletedChunks: number; deletedEdges: number }> {
    this.db.exec('BEGIN');
    try {
      const docIds = (
        this.db
          .prepare('SELECT id FROM documents WHERE organization_id = ? AND source_id = ?')
          .all(orgId, sourceId) as Array<{ id: string }>
      ).map((r) => r.id);

      let deletedChunks = 0;
      let deletedEdges = 0;
      for (const docId of docIds) {
        this.db.prepare('DELETE FROM chunks_fts WHERE chunk_id IN (SELECT id FROM chunks WHERE document_id = ?)').run(docId);
        deletedChunks += Number(this.db.prepare('DELETE FROM chunks WHERE document_id = ?').run(docId).changes);
        deletedEdges += Number(this.db.prepare('DELETE FROM knowledge_edges WHERE from_doc_id = ? OR to_doc_id = ?').run(docId, docId).changes);
      }
      const deletedDocs = Number(
        this.db.prepare('DELETE FROM documents WHERE organization_id = ? AND source_id = ?').run(orgId, sourceId).changes
      );
      this.db.exec('COMMIT');
      return { deletedDocs, deletedChunks, deletedEdges };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  // --- Knowledge Edges ---
  async replaceDocumentEdges(
    orgId: string,
    projectId: string,
    fromDocId: string,
    edges: KnowledgeEdge[]
  ): Promise<void> {
    this.db.exec('BEGIN');
    try {
      this.db
        .prepare('DELETE FROM knowledge_edges WHERE organization_id = ? AND from_doc_id = ?')
        .run(orgId, fromDocId);
      const stmt = this.db.prepare(
        `INSERT INTO knowledge_edges (id, organization_id, project_id, from_doc_id, from_symbol, edge_type, to_doc_id, to_target, confidence, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const edge of edges) {
        stmt.run(
          edge.id,
          orgId,
          projectId,
          fromDocId,
          edge.fromSymbol ?? null,
          edge.edgeType,
          edge.toDocId ?? null,
          edge.toTarget,
          edge.confidence,
          edge.createdAt
        );
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  async traverseEdges(
    orgId: string,
    projectIds: string[],
    target: string,
    edgeType?: KnowledgeEdgeType
  ): Promise<KnowledgeEdge[]> {
    const clauses = [`organization_id = ?`];
    const args: Array<string> = [orgId];
    if (projectIds.length > 0) {
      clauses.push(`project_id IN (${projectIds.map(() => '?').join(', ')})`);
      args.push(...projectIds);
    }
    if (edgeType) {
      clauses.push(`edge_type = ?`);
      args.push(edgeType);
    }
    clauses.push(`(from_doc_id = ? OR to_doc_id = ? OR LOWER(to_target) LIKE ? OR LOWER(from_symbol) LIKE ?)`);
    const like = `%${target.toLowerCase()}%`;
    args.push(target, target, like, like);

    const rows = this.db
      .prepare(`SELECT * FROM knowledge_edges WHERE ${clauses.join(' AND ')} LIMIT 50`)
      .all(...args) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      organizationId: String(r.organization_id),
      projectId: String(r.project_id),
      fromDocId: String(r.from_doc_id),
      fromSymbol: r.from_symbol ? String(r.from_symbol) : undefined,
      edgeType: String(r.edge_type) as KnowledgeEdgeType,
      toDocId: r.to_doc_id ? String(r.to_doc_id) : undefined,
      toTarget: String(r.to_target),
      confidence: Number(r.confidence),
      createdAt: Number(r.created_at),
    }));
  }

  // --- Audit Logs ---
  async appendAuditLog(log: AuditLog): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO audit_logs (id, organization_id, actor_id, action, target_id, ip_address, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        log.id,
        log.organizationId,
        log.actorId,
        log.action,
        log.targetId ?? null,
        log.ipAddress ?? null,
        log.metadata ? JSON.stringify(log.metadata) : null,
        log.createdAt
      );
  }

  async listAuditLogs(orgId: string, limit = 100): Promise<AuditLog[]> {
    const rows = this.db
      .prepare('SELECT * FROM audit_logs WHERE organization_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(orgId, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      organizationId: String(r.organization_id),
      actorId: String(r.actor_id),
      action: String(r.action),
      targetId: r.target_id ? String(r.target_id) : undefined,
      ipAddress: r.ip_address ? String(r.ip_address) : undefined,
      metadata: r.metadata_json ? (JSON.parse(String(r.metadata_json)) as Record<string, unknown>) : undefined,
      createdAt: Number(r.created_at),
    }));
  }

  // --- Usage Metering ---
  async recordUsageEvent(event: UsageEvent): Promise<void> {
    this.db.exec('BEGIN');
    try {
      this.db
        .prepare(
          `INSERT INTO usage_events (id, organization_id, event_type, amount, metadata_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(
          event.id,
          event.organizationId,
          event.eventType,
          event.amount,
          event.metadata ? JSON.stringify(event.metadata) : null,
          event.createdAt
        );

      this.db
        .prepare(
          `INSERT INTO usage_meters (organization_id, updated_at) VALUES (?, ?)
           ON CONFLICT(organization_id) DO NOTHING`
        )
        .run(event.organizationId, event.createdAt);

      const columnMap: Record<UsageEvent['eventType'], string> = {
        query: 'query_count',
        embedding_tokens: 'embedding_tokens',
        doc_indexed: 'indexed_docs',
        code_file_indexed: 'indexed_code_files',
        storage_bytes: 'storage_bytes',
      };
      const col = columnMap[event.eventType];
      this.db
        .prepare(`UPDATE usage_meters SET ${col} = MAX(0, ${col} + ?), updated_at = ? WHERE organization_id = ?`)
        .run(event.amount, event.createdAt, event.organizationId);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  async getUsageMeter(orgId: string): Promise<UsageMeter> {
    const row = this.db.prepare('SELECT * FROM usage_meters WHERE organization_id = ?').get(orgId) as
      | Record<string, unknown>
      | undefined;

    const repoCountRow = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM connected_sources WHERE organization_id = ? AND status != 'disconnected'`)
      .get(orgId) as { cnt: number };
    const memberCountRow = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM org_members WHERE organization_id = ?`)
      .get(orgId) as { cnt: number };

    return {
      organizationId: orgId,
      connectedRepos: Number(repoCountRow?.cnt ?? 0),
      indexedDocs: Number(row?.indexed_docs ?? 0),
      indexedCodeFiles: Number(row?.indexed_code_files ?? 0),
      storageBytes: Number(row?.storage_bytes ?? 0),
      embeddingTokens: Number(row?.embedding_tokens ?? 0),
      queryCount: Number(row?.query_count ?? 0),
      activeUsers: Math.max(1, Number(memberCountRow?.cnt ?? 0)),
      updatedAt: Number(row?.updated_at ?? Date.now()),
    };
  }

  // --- Row Mappers ---
  private mapDocumentRow(r: Record<string, unknown>): IngestedDocument {
    return {
      id: String(r.id),
      filename: String(r.filename),
      ext: String(r.ext) as IngestedDocument['ext'],
      sizeBytes: Number(r.size_bytes),
      chunkCount: Number(r.chunk_count),
      status: String(r.status) as IngestedDocument['status'],
      error: r.error ? String(r.error) : undefined,
      indexedAt: r.indexed_at ? Number(r.indexed_at) : undefined,
      visibility: r.visibility ? (String(r.visibility) as IngestedDocument['visibility']) : undefined,
      allowedRoles: r.allowed_roles_json
        ? (JSON.parse(String(r.allowed_roles_json)) as IngestedDocument['allowedRoles'])
        : undefined,
      organizationId: r.organization_id ? String(r.organization_id) : undefined,
      projectId: r.project_id ? String(r.project_id) : undefined,
      sourceId: r.source_id ? String(r.source_id) : undefined,
      externalPath: r.external_path ? String(r.external_path) : undefined,
      contentHash: r.content_hash ? String(r.content_hash) : undefined,
      revision: r.revision ? String(r.revision) : undefined,
      previousRevision: r.previous_revision ? String(r.previous_revision) : undefined,
      lifecycleStatus: r.lifecycle_status
        ? (String(r.lifecycle_status) as IngestedDocument['lifecycleStatus'])
        : undefined,
      sourceProvider: r.source_provider ? String(r.source_provider) : undefined,
      repoFullName: r.repo_full_name ? String(r.repo_full_name) : undefined,
      branch: r.branch ? String(r.branch) : undefined,
      externalUrl: r.external_url ? String(r.external_url) : undefined,
      language: r.language ? String(r.language) : undefined,
    };
  }

  private mapChunkRow(r: Record<string, unknown>): DocumentChunk {
    return {
      id: String(r.id),
      documentId: String(r.document_id),
      chunkIndex: Number(r.chunk_index),
      title: String(r.title),
      location: String(r.location),
      content: String(r.content),
      createdAt: Number(r.created_at),
      embedding: fromFloat32Buffer(r.embedding_blob as Uint8Array | null),
      visibility: r.visibility ? (String(r.visibility) as DocumentChunk['visibility']) : undefined,
      allowedRoles: r.allowed_roles_json
        ? (JSON.parse(String(r.allowed_roles_json)) as DocumentChunk['allowedRoles'])
        : undefined,
      organizationId: r.organization_id ? String(r.organization_id) : undefined,
      projectId: r.project_id ? String(r.project_id) : undefined,
      sourceId: r.source_id ? String(r.source_id) : undefined,
      externalPath: r.external_path ? String(r.external_path) : undefined,
      contentHash: r.content_hash ? String(r.content_hash) : undefined,
      revision: r.revision ? String(r.revision) : undefined,
      status: r.status ? (String(r.status) as DocumentChunk['status']) : undefined,
      language: r.language ? String(r.language) : undefined,
      symbolName: r.symbol_name ? String(r.symbol_name) : undefined,
      symbolKind: r.symbol_kind ? (String(r.symbol_kind) as DocumentChunk['symbolKind']) : undefined,
      startLine: r.start_line !== null && r.start_line !== undefined ? Number(r.start_line) : undefined,
      endLine: r.end_line !== null && r.end_line !== undefined ? Number(r.end_line) : undefined,
      imports: r.imports_json ? (JSON.parse(String(r.imports_json)) as string[]) : undefined,
      exports: r.exports_json ? (JSON.parse(String(r.exports_json)) as string[]) : undefined,
      sourceProvider: r.source_provider ? String(r.source_provider) : undefined,
      repoFullName: r.repo_full_name ? String(r.repo_full_name) : undefined,
      branch: r.branch ? String(r.branch) : undefined,
      commitSha: r.commit_sha ? String(r.commit_sha) : undefined,
      externalUrl: r.external_url ? String(r.external_url) : undefined,
    };
  }

  private mapProjectRow(r: Record<string, unknown>): Project {
    return {
      id: String(r.id),
      organizationId: String(r.organization_id),
      name: String(r.name),
      slug: String(r.slug),
      description: r.description ? String(r.description) : undefined,
      visibility: String(r.visibility) as Project['visibility'],
      allowedTeamIds: r.allowed_team_ids_json
        ? (JSON.parse(String(r.allowed_team_ids_json)) as string[])
        : undefined,
      allowedRoles: r.allowed_roles_json
        ? (JSON.parse(String(r.allowed_roles_json)) as Project['allowedRoles'])
        : undefined,
      createdBy: String(r.created_by),
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    };
  }

  private mapSourceRow(r: Record<string, unknown>): ConnectedKnowledgeSource {
    return {
      id: String(r.id),
      organizationId: String(r.organization_id),
      projectId: String(r.project_id),
      provider: String(r.provider) as ConnectedKnowledgeSource['provider'],
      name: String(r.name),
      status: String(r.status) as ConnectedKnowledgeSource['status'],
      config: JSON.parse(String(r.config_json)) as Record<string, unknown>,
      credentialId: r.credential_id ? String(r.credential_id) : undefined,
      visibility: String(r.visibility) as ConnectedKnowledgeSource['visibility'],
      allowedTeamIds: r.allowed_team_ids_json
        ? (JSON.parse(String(r.allowed_team_ids_json)) as string[])
        : undefined,
      allowedRoles: r.allowed_roles_json
        ? (JSON.parse(String(r.allowed_roles_json)) as ConnectedKnowledgeSource['allowedRoles'])
        : undefined,
      syncCursor: r.sync_cursor ? String(r.sync_cursor) : undefined,
      lastSyncedAt: r.last_synced_at ? Number(r.last_synced_at) : undefined,
      lastSyncError: r.last_sync_error ? String(r.last_sync_error) : undefined,
      createdBy: String(r.created_by),
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    };
  }

  private mapSyncJobRow(r: Record<string, unknown>): SyncJob {
    return {
      id: String(r.id),
      organizationId: String(r.organization_id),
      projectId: String(r.project_id),
      sourceId: String(r.source_id),
      trigger: String(r.trigger) as SyncJob['trigger'],
      status: String(r.status) as SyncJob['status'],
      cursorBefore: r.cursor_before ? String(r.cursor_before) : undefined,
      cursorAfter: r.cursor_after ? String(r.cursor_after) : undefined,
      stats: JSON.parse(String(r.stats_json)) as SyncJob['stats'],
      attempts: Number(r.attempts),
      maxAttempts: Number(r.max_attempts),
      nextRetryAt: r.next_retry_at ? Number(r.next_retry_at) : undefined,
      error: r.error ? String(r.error) : undefined,
      startedAt: r.started_at ? Number(r.started_at) : undefined,
      completedAt: r.completed_at ? Number(r.completed_at) : undefined,
      createdAt: Number(r.created_at),
    };
  }
}
