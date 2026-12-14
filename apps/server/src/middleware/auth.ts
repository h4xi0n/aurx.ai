import { createHash, timingSafeEqual } from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';
import type { PlatformStorageAdapter } from '@aurx/core/adapters';
import { orgRoleToUserRole, type OrgRole, type UserRole } from '@aurx/core/schema';
import type { ServerEnvConfig } from '../adapters/llmProviders.js';

export interface AuthContext {
  roles: UserRole[];
  orgRole: OrgRole;
  organizationId: string;
  actorId: string;
  allowedProjectIds?: string[];
  authenticated: boolean;
  authConfigured: boolean;
  authMethod: 'token' | 'api_key' | 'anonymous';
}

const requestAuthMap = new WeakMap<object, AuthContext>();

export function hashApiKey(rawKey: string): string {
  return createHash('sha256').update(rawKey, 'utf8').digest('hex');
}

function constantTimeTokenMatch(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const providedDigest = createHash('sha256').update(provided, 'utf8').digest();
  const expectedDigest = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(providedDigest, expectedDigest);
}

function extractAuthToken(
  headers: { get(name: string): string | undefined | null }
): string | null {
  const authHeader = headers.get('authorization');
  if (authHeader) {
    const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (bearerMatch?.[1]) {
      return bearerMatch[1].trim();
    }
  }

  const customToken = headers.get('x-aurx-auth-token');
  if (customToken && customToken.trim().length > 0) {
    return customToken.trim();
  }

  return null;
}

function orgRoleToRolesList(orgRole: OrgRole): UserRole[] {
  const mapped = orgRoleToUserRole(orgRole);
  if (mapped === 'admin') return ['admin', 'staff', 'patient'];
  if (mapped === 'staff') return ['staff', 'patient'];
  return ['patient'];
}

/**
 * Synchronous RBAC resolver for legacy static tokens (`AURX_ADMIN_TOKEN`, `AURX_STAFF_TOKEN`).
 */
export function resolveAuthContext(
  headers: { get(name: string): string | undefined | null },
  env: ServerEnvConfig = process.env
): AuthContext {
  const staffToken = env.AURX_STAFF_TOKEN?.trim() || '';
  const adminToken = env.AURX_ADMIN_TOKEN?.trim() || '';
  const nodeEnv = env.NODE_ENV ?? process.env.NODE_ENV;
  const allowInsecureDevAuth =
    (env.AURX_ALLOW_INSECURE_DEV_AUTH ?? process.env.AURX_ALLOW_INSECURE_DEV_AUTH) === 'true';
  const authConfigured =
    Boolean(staffToken || adminToken) || (nodeEnv === 'production' && !allowInsecureDevAuth);
  const organizationId = 'default';

  const presentedToken = extractAuthToken(headers);
  if (!presentedToken || !authConfigured) {
    return {
      roles: ['patient'],
      orgRole: 'viewer',
      organizationId,
      actorId: 'anonymous',
      authenticated: false,
      authConfigured,
      authMethod: 'anonymous',
    };
  }

  if (adminToken && constantTimeTokenMatch(presentedToken, adminToken)) {
    return {
      roles: ['admin', 'staff', 'patient'],
      orgRole: 'owner',
      organizationId,
      actorId: 'token:admin',
      authenticated: true,
      authConfigured,
      authMethod: 'token',
    };
  }

  if (staffToken && constantTimeTokenMatch(presentedToken, staffToken)) {
    return {
      roles: ['staff', 'patient'],
      orgRole: 'engineer',
      organizationId,
      actorId: 'token:staff',
      authenticated: true,
      authConfigured,
      authMethod: 'token',
    };
  }

  return {
    roles: ['patient'],
    orgRole: 'viewer',
    organizationId,
    actorId: 'anonymous',
    authenticated: false,
    authConfigured,
    authMethod: 'anonymous',
  };
}

export function createAuthMiddleware(
  env: ServerEnvConfig = process.env,
  platformStorage?: PlatformStorageAdapter | null
): MiddlewareHandler {
  return async (c, next) => {
    const presentedToken = extractAuthToken(c.req.raw.headers);
    if (presentedToken && presentedToken.startsWith('aurx_live_') && platformStorage) {
      const keyHash = hashApiKey(presentedToken);
      const keyRecord = await platformStorage.findApiKeyByHash(keyHash);
      if (keyRecord) {
        const auth: AuthContext = {
          roles: orgRoleToRolesList(keyRecord.role),
          orgRole: keyRecord.role,
          organizationId: keyRecord.organizationId,
          actorId: `apikey:${keyRecord.id}`,
          allowedProjectIds: keyRecord.projectIds,
          authenticated: true,
          authConfigured: true,
          authMethod: 'api_key',
        };
        requestAuthMap.set(c.req.raw, auth);
        await next();
        return;
      }
    }

    const auth = resolveAuthContext(c.req.raw.headers, env);
    requestAuthMap.set(c.req.raw, auth);
    await next();
  };
}

export function getAuthContext(c: Context, env: ServerEnvConfig = process.env): AuthContext {
  return requestAuthMap.get(c.req.raw) ?? resolveAuthContext(c.req.raw.headers, env);
}
