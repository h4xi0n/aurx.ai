import { randomUUID } from 'node:crypto';
import type { PlatformStorageAdapter } from '@aurx/core/adapters';
import {
  DEFAULT_PLAN_LIMITS,
  type PlanLimits,
  type PlanTier,
  type UsageEventType,
  type UsageMeter,
} from '@aurx/core/schema';

export interface QuotaCheckResult {
  allowed: boolean;
  code?: 'QUOTA_EXCEEDED';
  metric: string;
  current: number;
  limit: number;
  message?: string;
}

export class UsageMeterService {
  constructor(
    private readonly storage: PlatformStorageAdapter | null,
    private readonly defaultTier: PlanTier = 'developer'
  ) {}

  async getLimitsForOrg(orgId: string): Promise<PlanLimits> {
    if (!this.storage) return DEFAULT_PLAN_LIMITS[this.defaultTier];
    const org = await this.storage.getOrganization(orgId);
    const tier = org?.planTier ?? this.defaultTier;
    return DEFAULT_PLAN_LIMITS[tier];
  }

  async recordEvent(
    orgId: string,
    eventType: UsageEventType,
    amount = 1,
    metadata?: Record<string, unknown>
  ): Promise<void> {
    if (!this.storage) return;
    await this.storage.recordUsageEvent({
      id: `usg_${randomUUID()}`,
      organizationId: orgId,
      eventType,
      amount,
      metadata,
      createdAt: Date.now(),
    });
  }

  async getMeter(orgId: string): Promise<UsageMeter> {
    if (!this.storage) {
      return {
        organizationId: orgId,
        connectedRepos: 0,
        indexedDocs: 0,
        indexedCodeFiles: 0,
        storageBytes: 0,
        embeddingTokens: 0,
        queryCount: 0,
        activeUsers: 1,
        updatedAt: Date.now(),
      };
    }
    return this.storage.getUsageMeter(orgId);
  }

  async checkQuota(
    orgId: string,
    metric: 'connectedRepos' | 'indexedDocs' | 'storageBytes' | 'queryCount' | 'embeddingTokens',
    increment = 1
  ): Promise<QuotaCheckResult> {
    const [meter, limits] = await Promise.all([
      this.getMeter(orgId),
      this.getLimitsForOrg(orgId),
    ]);

    const mapping: Record<typeof metric, { current: number; limit: number }> = {
      connectedRepos: { current: meter.connectedRepos, limit: limits.maxConnectedRepos },
      indexedDocs: {
        current: meter.indexedDocs + meter.indexedCodeFiles,
        limit: limits.maxIndexedDocs,
      },
      storageBytes: { current: meter.storageBytes, limit: limits.maxStorageBytes },
      queryCount: { current: meter.queryCount, limit: limits.maxMonthlyQueries },
      embeddingTokens: { current: meter.embeddingTokens, limit: limits.maxMonthlyEmbeddingTokens },
    };

    const { current, limit } = mapping[metric];
    if (current + increment > limit) {
      return {
        allowed: false,
        code: 'QUOTA_EXCEEDED',
        metric,
        current,
        limit,
        message: `Organization plan limit exceeded for ${metric} (${current}/${limit}).`,
      };
    }

    return { allowed: true, metric, current, limit };
  }
}
