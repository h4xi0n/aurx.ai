import { z } from 'zod';
import { UserRoleSchema, type UserRole } from './entities.js';

export const OrgRoleSchema = z.enum(['owner', 'admin', 'engineer', 'viewer']);
export type OrgRole = z.infer<typeof OrgRoleSchema>;

/** Maps multi-tenant OrgRole to legacy UserRole for backwards-compatible ACL checks. */
export function orgRoleToUserRole(role: OrgRole): UserRole {
  switch (role) {
    case 'owner':
    case 'admin':
      return 'admin';
    case 'engineer':
      return 'staff';
    case 'viewer':
      return 'patient';
  }
}

export const SourceVisibilitySchema = z.enum(['org', 'project_members', 'restricted']);
export type SourceVisibility = z.infer<typeof SourceVisibilitySchema>;

export const PlanTierSchema = z.enum(['developer', 'team', 'enterprise']);
export type PlanTier = z.infer<typeof PlanTierSchema>;

export const OrganizationSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(120),
  slug: z.string().min(1).max(80),
  planTier: PlanTierSchema.default('developer'),
  createdAt: z.number().nonnegative(),
  updatedAt: z.number().nonnegative(),
});
export type Organization = z.infer<typeof OrganizationSchema>;

export const TeamSchema = z.object({
  id: z.string().min(1),
  organizationId: z.string().min(1),
  name: z.string().min(1).max(120),
  createdAt: z.number().nonnegative(),
});
export type Team = z.infer<typeof TeamSchema>;

export const ProjectSchema = z.object({
  id: z.string().min(1),
  organizationId: z.string().min(1),
  name: z.string().min(1).max(120),
  slug: z.string().min(1).max(80),
  description: z.string().max(1000).optional(),
  visibility: SourceVisibilitySchema.default('org'),
  allowedTeamIds: z.array(z.string().min(1)).optional(),
  allowedRoles: z.array(UserRoleSchema).optional(),
  createdBy: z.string().min(1),
  createdAt: z.number().nonnegative(),
  updatedAt: z.number().nonnegative(),
});
export type Project = z.infer<typeof ProjectSchema>;

export const ConnectorProviderSchema = z.enum([
  'github',
  'google_drive',
  'manual_upload',
  'jira',
  'confluence',
  'sharepoint',
  'onedrive',
  's3',
  'notion',
  'gitlab',
  'bitbucket',
]);
export type ConnectorProvider = z.infer<typeof ConnectorProviderSchema>;

export const SourceStatusSchema = z.enum([
  'pending',
  'connected',
  'syncing',
  'error',
  'disconnected',
]);
export type SourceStatus = z.infer<typeof SourceStatusSchema>;

export const ConnectedKnowledgeSourceSchema = z.object({
  id: z.string().min(1),
  organizationId: z.string().min(1),
  projectId: z.string().min(1),
  provider: ConnectorProviderSchema,
  name: z.string().min(1).max(160),
  status: SourceStatusSchema,
  config: z.record(z.unknown()),
  credentialId: z.string().min(1).optional(),
  visibility: SourceVisibilitySchema.default('org'),
  allowedTeamIds: z.array(z.string().min(1)).optional(),
  allowedRoles: z.array(UserRoleSchema).optional(),
  syncCursor: z.string().optional(),
  lastSyncedAt: z.number().nonnegative().optional(),
  lastSyncError: z.string().optional(),
  createdBy: z.string().min(1),
  createdAt: z.number().nonnegative(),
  updatedAt: z.number().nonnegative(),
});
export type ConnectedKnowledgeSource = z.infer<typeof ConnectedKnowledgeSourceSchema>;

export const SyncTriggerSchema = z.enum([
  'initial',
  'incremental',
  'webhook',
  'scheduled',
  'manual',
]);
export type SyncTrigger = z.infer<typeof SyncTriggerSchema>;

export const SyncJobStatusSchema = z.enum([
  'queued',
  'running',
  'completed',
  'partial_failure',
  'failed',
]);
export type SyncJobStatus = z.infer<typeof SyncJobStatusSchema>;

export const SyncStatsSchema = z.object({
  added: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative(),
  deleted: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative().default(0),
});
export type SyncStats = z.infer<typeof SyncStatsSchema>;

export const SyncJobSchema = z.object({
  id: z.string().min(1),
  organizationId: z.string().min(1),
  projectId: z.string().min(1),
  sourceId: z.string().min(1),
  trigger: SyncTriggerSchema,
  status: SyncJobStatusSchema,
  cursorBefore: z.string().optional(),
  cursorAfter: z.string().optional(),
  stats: SyncStatsSchema,
  attempts: z.number().int().nonnegative(),
  maxAttempts: z.number().int().positive().default(5),
  nextRetryAt: z.number().nonnegative().optional(),
  error: z.string().optional(),
  startedAt: z.number().nonnegative().optional(),
  completedAt: z.number().nonnegative().optional(),
  createdAt: z.number().nonnegative(),
});
export type SyncJob = z.infer<typeof SyncJobSchema>;

export const KnowledgeEdgeTypeSchema = z.enum([
  'imports',
  'defines',
  'documents',
  'calls_endpoint',
  'supersedes',
  'references',
]);
export type KnowledgeEdgeType = z.infer<typeof KnowledgeEdgeTypeSchema>;

export const KnowledgeEdgeSchema = z.object({
  id: z.string().min(1),
  organizationId: z.string().min(1),
  projectId: z.string().min(1),
  fromDocId: z.string().min(1),
  fromSymbol: z.string().optional(),
  edgeType: KnowledgeEdgeTypeSchema,
  toDocId: z.string().optional(),
  toTarget: z.string().min(1),
  confidence: z.number().min(0).max(1),
  createdAt: z.number().nonnegative(),
});
export type KnowledgeEdge = z.infer<typeof KnowledgeEdgeSchema>;

export const AuditLogSchema = z.object({
  id: z.string().min(1),
  organizationId: z.string().min(1),
  actorId: z.string().min(1),
  action: z.string().min(1),
  targetId: z.string().optional(),
  ipAddress: z.string().optional(),
  metadata: z.record(z.unknown()).optional(),
  createdAt: z.number().nonnegative(),
});
export type AuditLog = z.infer<typeof AuditLogSchema>;

export const UsageEventTypeSchema = z.enum([
  'query',
  'embedding_tokens',
  'doc_indexed',
  'code_file_indexed',
  'storage_bytes',
]);
export type UsageEventType = z.infer<typeof UsageEventTypeSchema>;

export const UsageEventSchema = z.object({
  id: z.string().min(1),
  organizationId: z.string().min(1),
  eventType: UsageEventTypeSchema,
  amount: z.number().int(),
  metadata: z.record(z.unknown()).optional(),
  createdAt: z.number().nonnegative(),
});
export type UsageEvent = z.infer<typeof UsageEventSchema>;

export const UsageMeterSchema = z.object({
  organizationId: z.string().min(1),
  connectedRepos: z.number().int().nonnegative(),
  indexedDocs: z.number().int().nonnegative(),
  indexedCodeFiles: z.number().int().nonnegative(),
  storageBytes: z.number().int().nonnegative(),
  embeddingTokens: z.number().int().nonnegative(),
  queryCount: z.number().int().nonnegative(),
  activeUsers: z.number().int().nonnegative(),
  updatedAt: z.number().nonnegative(),
});
export type UsageMeter = z.infer<typeof UsageMeterSchema>;

export const PlanLimitsSchema = z.object({
  tier: PlanTierSchema,
  maxConnectedRepos: z.number().int().positive(),
  maxIndexedDocs: z.number().int().positive(),
  maxStorageBytes: z.number().int().positive(),
  maxMonthlyQueries: z.number().int().positive(),
  maxMonthlyEmbeddingTokens: z.number().int().positive(),
  maxActiveUsers: z.number().int().positive(),
});
export type PlanLimits = z.infer<typeof PlanLimitsSchema>;

export const DEFAULT_PLAN_LIMITS: Record<PlanTier, PlanLimits> = {
  developer: {
    tier: 'developer',
    maxConnectedRepos: 5,
    maxIndexedDocs: 2_500,
    maxStorageBytes: 250 * 1024 * 1024,
    maxMonthlyQueries: 5_000,
    maxMonthlyEmbeddingTokens: 2_000_000,
    maxActiveUsers: 5,
  },
  team: {
    tier: 'team',
    maxConnectedRepos: 25,
    maxIndexedDocs: 25_000,
    maxStorageBytes: 2 * 1024 * 1024 * 1024,
    maxMonthlyQueries: 50_000,
    maxMonthlyEmbeddingTokens: 25_000_000,
    maxActiveUsers: 50,
  },
  enterprise: {
    tier: 'enterprise',
    maxConnectedRepos: 500,
    maxIndexedDocs: 500_000,
    maxStorageBytes: 50 * 1024 * 1024 * 1024,
    maxMonthlyQueries: 1_000_000,
    maxMonthlyEmbeddingTokens: 500_000_000,
    maxActiveUsers: 5_000,
  },
};
