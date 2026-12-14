import type { DocumentChunk, IngestedDocument, UserRole } from '../schema/entities.js';
import type {
  AuditLog,
  ConnectedKnowledgeSource,
  KnowledgeEdge,
  KnowledgeEdgeType,
  Organization,
  OrgRole,
  Project,
  SyncJob,
  UsageEvent,
  UsageMeter,
} from '../schema/platform.js';
import type { RetrievedChunk, VectorStoreAdapter } from './types.js';

export interface TenantQueryFilter {
  organizationId?: string;
  projectIds?: string[];
  sourceIds?: string[];
  documentIds?: string[];
  roles?: UserRole[];
  includeDeleted?: boolean;
}

export interface ApiKeyRecord {
  id: string;
  organizationId: string;
  name: string;
  keyHash: string;
  keyPrefix: string;
  role: OrgRole;
  projectIds?: string[];
  createdBy: string;
  createdAt: number;
  lastUsedAt?: number;
  revokedAt?: number;
}

export interface EncryptedCredentialRecord {
  id: string;
  organizationId: string;
  provider: string;
  encryptedBlob: string;
  keyVersion: number;
  createdAt: number;
  updatedAt: number;
}

export interface OrgMemberRecord {
  organizationId: string;
  actorId: string;
  email?: string;
  displayName?: string;
  role: OrgRole;
  createdAt: number;
}

export interface RelationalStore {
  // Organizations & Members
  createOrganization(org: Organization): Promise<Organization>;
  getOrganization(orgId: string): Promise<Organization | null>;
  listOrganizations(): Promise<Organization[]>;
  updateOrganization(orgId: string, patch: Partial<Pick<Organization, 'name' | 'planTier'>>): Promise<Organization | null>;

  upsertOrgMember(member: OrgMemberRecord): Promise<OrgMemberRecord>;
  listOrgMembers(orgId: string): Promise<OrgMemberRecord[]>;
  getOrgMember(orgId: string, actorId: string): Promise<OrgMemberRecord | null>;

  // API Keys
  createApiKey(record: ApiKeyRecord): Promise<ApiKeyRecord>;
  findApiKeyByHash(keyHash: string): Promise<ApiKeyRecord | null>;
  listApiKeys(orgId: string): Promise<ApiKeyRecord[]>;
  revokeApiKey(orgId: string, keyId: string): Promise<boolean>;

  // Projects
  createProject(project: Project): Promise<Project>;
  getProject(orgId: string, projectId: string): Promise<Project | null>;
  listProjects(orgId: string): Promise<Project[]>;
  updateProject(orgId: string, projectId: string, patch: Partial<Project>): Promise<Project | null>;
  deleteProject(orgId: string, projectId: string): Promise<boolean>;

  // Connected Knowledge Sources
  createSource(source: ConnectedKnowledgeSource): Promise<ConnectedKnowledgeSource>;
  getSource(orgId: string, sourceId: string): Promise<ConnectedKnowledgeSource | null>;
  listSources(orgId: string, projectId?: string): Promise<ConnectedKnowledgeSource[]>;
  updateSource(
    orgId: string,
    sourceId: string,
    patch: Partial<ConnectedKnowledgeSource>
  ): Promise<ConnectedKnowledgeSource | null>;
  deleteSource(orgId: string, sourceId: string): Promise<boolean>;

  // Encrypted Credentials
  saveCredential(record: EncryptedCredentialRecord): Promise<void>;
  getCredential(orgId: string, credentialId: string): Promise<EncryptedCredentialRecord | null>;
  deleteCredential(orgId: string, credentialId: string): Promise<boolean>;

  // Sync Jobs
  createSyncJob(job: SyncJob): Promise<SyncJob>;
  getSyncJob(orgId: string, jobId: string): Promise<SyncJob | null>;
  listSyncJobs(orgId: string, sourceId?: string, limit?: number): Promise<SyncJob[]>;
  claimNextQueuedSyncJob(now?: number): Promise<SyncJob | null>;
  updateSyncJob(jobId: string, patch: Partial<SyncJob>): Promise<SyncJob | null>;

  // Documents & Lifecycle (Composite key aware)
  getDocumentByCompositeKey(
    orgId: string,
    projectId: string,
    sourceId: string,
    externalPath: string
  ): Promise<IngestedDocument | null>;
  listDocumentsBySource(orgId: string, sourceId: string): Promise<IngestedDocument[]>;
  markDocumentsDeleted(
    orgId: string,
    sourceId: string,
    externalPaths: string[]
  ): Promise<number>;
  purgeSourceData(orgId: string, sourceId: string): Promise<{ deletedDocs: number; deletedChunks: number; deletedEdges: number }>;

  // Knowledge Edges
  replaceDocumentEdges(orgId: string, projectId: string, fromDocId: string, edges: KnowledgeEdge[]): Promise<void>;
  traverseEdges(
    orgId: string,
    projectIds: string[],
    target: string,
    edgeType?: KnowledgeEdgeType
  ): Promise<KnowledgeEdge[]>;

  // Audit Logs
  appendAuditLog(log: AuditLog): Promise<void>;
  listAuditLogs(orgId: string, limit?: number): Promise<AuditLog[]>;

  // Usage Metering
  recordUsageEvent(event: UsageEvent): Promise<void>;
  getUsageMeter(orgId: string): Promise<UsageMeter>;
}

export interface PlatformStorageAdapter extends VectorStoreAdapter, RelationalStore {
  queryScoped(
    queryText: string,
    queryEmbedding: number[],
    topK: number,
    filter: TenantQueryFilter
  ): Promise<RetrievedChunk[]>;
  getChunkByIndex(
    documentId: string,
    chunkIndex: number,
    filter?: TenantQueryFilter
  ): Promise<DocumentChunk[]>;
  searchSymbols(
    symbolQuery: string,
    filter: TenantQueryFilter & { symbolKind?: string; limit?: number }
  ): Promise<DocumentChunk[]>;
  close?(): void;
}
