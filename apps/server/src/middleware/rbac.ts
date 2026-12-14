import type { Context } from 'hono';
import type { AuthContext } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import type { AuditLogService } from '../services/auditLogService.js';

export function assertAuthenticated(auth: AuthContext): void {
  if (auth.authConfigured && !auth.authenticated) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
}

export function resolveRequestOrgId(c: Context, auth: AuthContext): string {
  assertAuthenticated(auth);
  const queryOrg = c.req.query('organizationId')?.trim();
  const headerOrg = c.req.header('x-aurx-org-id')?.trim();
  const requested = queryOrg || headerOrg || auth.organizationId || 'default';

  if (auth.authMethod === 'api_key' && requested !== auth.organizationId) {
    throw new AppError(403, 'FORBIDDEN', 'API key is not authorized for this organization.');
  }
  if (
    auth.authConfigured &&
    auth.authMethod === 'token' &&
    auth.orgRole !== 'owner' &&
    requested !== auth.organizationId
  ) {
    throw new AppError(403, 'FORBIDDEN', 'Token is not authorized for this organization.');
  }
  return requested;
}

export function assertProjectAccess(auth: AuthContext, projectId: string): void {
  if (auth.allowedProjectIds !== undefined && !auth.allowedProjectIds.includes(projectId)) {
    throw new AppError(403, 'FORBIDDEN', 'API key is not authorized for this project.');
  }
}

export async function assertWriteAccess(
  auth: AuthContext,
  auditLog: AuditLogService,
  orgId: string,
  targetId?: string,
  ipAddress?: string
): Promise<void> {
  if (auth.authConfigured && (auth.orgRole === 'viewer' || !auth.authenticated)) {
    await auditLog.record({
      organizationId: orgId,
      actorId: auth.actorId,
      action: 'access.denied',
      targetId,
      ipAddress,
      metadata: { reason: 'insufficient_role', orgRole: auth.orgRole },
    });
    throw new AppError(403, 'FORBIDDEN', 'Insufficient role permissions for write operation.');
  }
}

export async function assertAdminAccess(
  auth: AuthContext,
  auditLog: AuditLogService,
  orgId: string,
  targetId?: string,
  ipAddress?: string
): Promise<void> {
  if (
    auth.authConfigured &&
    (!auth.authenticated || (auth.orgRole !== 'owner' && auth.orgRole !== 'admin'))
  ) {
    await auditLog.record({
      organizationId: orgId,
      actorId: auth.actorId,
      action: 'access.denied',
      targetId,
      ipAddress,
      metadata: { reason: 'admin_required', orgRole: auth.orgRole },
    });
    throw new AppError(403, 'FORBIDDEN', 'Admin or owner permissions required.');
  }
}
