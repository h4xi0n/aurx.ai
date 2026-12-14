import { randomUUID } from 'node:crypto';
import type { PlatformStorageAdapter } from '@aurx/core/adapters';
import type { AuditLog } from '@aurx/core/schema';

export class AuditLogService {
  constructor(private readonly storage: PlatformStorageAdapter | null) {}

  async record(params: {
    organizationId: string;
    actorId: string;
    action: string;
    targetId?: string;
    ipAddress?: string;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    if (!this.storage) return;
    const entry: AuditLog = {
      id: `aud_${randomUUID()}`,
      organizationId: params.organizationId,
      actorId: params.actorId,
      action: params.action,
      targetId: params.targetId,
      ipAddress: params.ipAddress,
      metadata: params.metadata,
      createdAt: Date.now(),
    };
    await this.storage.appendAuditLog(entry);
  }
}
