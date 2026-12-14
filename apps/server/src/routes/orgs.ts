import { randomBytes, randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import type { PlatformStorageAdapter } from '@aurx/core/adapters';
import { OrgRoleSchema, PlanTierSchema } from '@aurx/core/schema';
import { getAuthContext, hashApiKey, type AuthContext } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { assertAdminAccess, assertAuthenticated } from '../middleware/rbac.js';
import type { AuditLogService } from '../services/auditLogService.js';

function assertOrgAccess(auth: AuthContext, orgId: string): void {
  assertAuthenticated(auth);
  if (
    auth.authConfigured &&
    !(auth.authMethod === 'token' && auth.orgRole === 'owner') &&
    auth.organizationId !== orgId
  ) {
    throw new AppError(403, 'FORBIDDEN', 'Cross-organization access denied.');
  }
}

const CreateOrgSchema = z.object({
  name: z.string().min(1).max(120),
  slug: z.string().min(1).max(80).regex(/^[a-z0-9-]+$/),
  planTier: PlanTierSchema.optional(),
});

const UpsertMemberSchema = z.object({
  actorId: z.string().min(1),
  email: z.string().email().optional(),
  displayName: z.string().max(120).optional(),
  role: OrgRoleSchema,
});

const CreateApiKeySchema = z.object({
  name: z.string().min(1).max(120),
  role: OrgRoleSchema.default('engineer'),
  projectIds: z.array(z.string().min(1)).optional(),
});

export function createOrgRoutes(deps: {
  storage: PlatformStorageAdapter;
  auditLog: AuditLogService;
}): Hono {
  const router = new Hono();
  const { storage, auditLog } = deps;

  router.get('/orgs', async (c) => {
    const auth = getAuthContext(c);
    assertAuthenticated(auth);
    const orgs = await storage.listOrganizations();
    const filtered =
      !auth.authConfigured || (auth.authMethod === 'token' && auth.orgRole === 'owner')
        ? orgs
        : orgs.filter((o) => o.id === auth.organizationId);
    return c.json({ organizations: filtered });
  });

  router.post('/orgs', async (c) => {
    const auth = getAuthContext(c);
    assertAuthenticated(auth);
    await assertAdminAccess(auth, auditLog, auth.organizationId);
    const body = CreateOrgSchema.parse(await c.req.json());
    const now = Date.now();
    const org = await storage.createOrganization({
      id: `org_${randomUUID()}`,
      name: body.name,
      slug: body.slug,
      planTier: body.planTier ?? 'developer',
      createdAt: now,
      updatedAt: now,
    });
    await auditLog.record({
      organizationId: org.id,
      actorId: auth.actorId,
      action: 'org.create',
      targetId: org.id,
    });
    return c.json({ organization: org }, 201);
  });

  router.get('/orgs/:orgId', async (c) => {
    const auth = getAuthContext(c);
    const orgId = c.req.param('orgId');
    assertOrgAccess(auth, orgId);
    const org = await storage.getOrganization(orgId);
    if (!org) throw new AppError(404, 'NOT_FOUND', 'Organization not found.');
    return c.json({ organization: org });
  });

  router.get('/orgs/:orgId/members', async (c) => {
    const auth = getAuthContext(c);
    const orgId = c.req.param('orgId');
    assertOrgAccess(auth, orgId);
    const members = await storage.listOrgMembers(orgId);
    return c.json({ members });
  });

  router.post('/orgs/:orgId/members', async (c) => {
    const auth = getAuthContext(c);
    const orgId = c.req.param('orgId');
    assertOrgAccess(auth, orgId);
    await assertAdminAccess(auth, auditLog, orgId);
    const body = UpsertMemberSchema.parse(await c.req.json());
    const member = await storage.upsertOrgMember({
      organizationId: orgId,
      actorId: body.actorId,
      email: body.email,
      displayName: body.displayName,
      role: body.role,
      createdAt: Date.now(),
    });
    return c.json({ member }, 201);
  });

  router.get('/orgs/:orgId/api-keys', async (c) => {
    const auth = getAuthContext(c);
    const orgId = c.req.param('orgId');
    assertOrgAccess(auth, orgId);
    await assertAdminAccess(auth, auditLog, orgId);
    const keys = await storage.listApiKeys(orgId);
    return c.json({
      apiKeys: keys.map(({ keyHash: _omit, ...safe }) => safe),
    });
  });

  router.post('/orgs/:orgId/api-keys', async (c) => {
    const auth = getAuthContext(c);
    const orgId = c.req.param('orgId');
    assertOrgAccess(auth, orgId);
    await assertAdminAccess(auth, auditLog, orgId);
    const body = CreateApiKeySchema.parse(await c.req.json());
    const rawKey = `aurx_live_${randomBytes(24).toString('hex')}`;
    const record = await storage.createApiKey({
      id: `key_${randomUUID()}`,
      organizationId: orgId,
      name: body.name,
      keyHash: hashApiKey(rawKey),
      keyPrefix: rawKey.slice(0, 16),
      role: body.role,
      projectIds: body.projectIds,
      createdBy: auth.actorId,
      createdAt: Date.now(),
    });
    await auditLog.record({
      organizationId: orgId,
      actorId: auth.actorId,
      action: 'auth.api_key_create',
      targetId: record.id,
    });
    return c.json(
      {
        apiKey: {
          id: record.id,
          name: record.name,
          keyPrefix: record.keyPrefix,
          role: record.role,
          createdAt: record.createdAt,
        },
        secretKey: rawKey,
      },
      201
    );
  });

  router.delete('/orgs/:orgId/api-keys/:keyId', async (c) => {
    const auth = getAuthContext(c);
    const orgId = c.req.param('orgId');
    assertOrgAccess(auth, orgId);
    await assertAdminAccess(auth, auditLog, orgId);
    const revoked = await storage.revokeApiKey(orgId, c.req.param('keyId'));
    if (!revoked) throw new AppError(404, 'NOT_FOUND', 'API key not found.');
    return c.json({ revoked: true });
  });

  router.get('/orgs/:orgId/audit-logs', async (c) => {
    const auth = getAuthContext(c);
    const orgId = c.req.param('orgId');
    assertOrgAccess(auth, orgId);
    await assertAdminAccess(auth, auditLog, orgId);
    const logs = await storage.listAuditLogs(orgId, 100);
    return c.json({ auditLogs: logs });
  });

  return router;
}
