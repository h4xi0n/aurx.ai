import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import type {
  ConnectorConfig,
  ConnectorRegistry,
  DecryptedCredential,
  PlatformStorageAdapter,
} from '@aurx/core/adapters';
import { ConnectorProviderSchema, SourceVisibilitySchema } from '@aurx/core/schema';
import { getAuthContext } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { assertProjectAccess, assertWriteAccess, resolveRequestOrgId } from '../middleware/rbac.js';
import type { CredentialVault } from '../security/credentialVault.js';
import type { AuditLogService } from '../services/auditLogService.js';
import type { SyncOrchestrator } from '../services/syncOrchestrator.js';
import type { UsageMeterService } from '../services/usageMeterService.js';

const CreateSourceSchema = z.object({
  projectId: z.string().min(1).default('default'),
  provider: ConnectorProviderSchema,
  name: z.string().min(1).max(160),
  config: z.record(z.unknown()).default({}),
  visibility: SourceVisibilitySchema.default('org'),
  credentials: z
    .object({
      accessToken: z.string().min(1),
      refreshToken: z.string().optional(),
      expiresAt: z.number().optional(),
    })
    .optional(),
  triggerInitialSync: z.boolean().default(true),
});

export function createSourceRoutes(deps: {
  storage: PlatformStorageAdapter;
  connectors: ConnectorRegistry;
  vault: CredentialVault;
  syncOrchestrator: SyncOrchestrator;
  usageMeter: UsageMeterService;
  auditLog: AuditLogService;
}): Hono {
  const router = new Hono();
  const { storage, connectors, vault, syncOrchestrator, usageMeter, auditLog } = deps;

  router.get('/sources', async (c) => {
    const auth = getAuthContext(c);
    const orgId = resolveRequestOrgId(c, auth);
    const projectId = c.req.query('projectId');
    if (projectId) {
      assertProjectAccess(auth, projectId);
    }
    const sources = await storage.listSources(orgId, projectId);
    const visibleSources = auth.allowedProjectIds
      ? sources.filter((s) => auth.allowedProjectIds!.includes(s.projectId))
      : sources;
    return c.json({
      sources: visibleSources.map(({ credentialId: _cred, ...safe }) => ({
        ...safe,
        hasCredential: Boolean(_cred),
      })),
    });
  });

  router.post('/sources', async (c) => {
    const auth = getAuthContext(c);
    const orgId = resolveRequestOrgId(c, auth);
    await assertWriteAccess(auth, auditLog, orgId);
    const body = CreateSourceSchema.parse(await c.req.json());
    assertProjectAccess(auth, body.projectId);

    const quota = await usageMeter.checkQuota(orgId, 'connectedRepos', 1);
    if (!quota.allowed) {
      throw new AppError(402, 'QUOTA_EXCEEDED', quota.message ?? 'Connected repository limit reached.');
    }

    const connector = connectors.get(body.provider);
    let credentialId: string | undefined;
    let decryptedAuth: DecryptedCredential | null = null;

    if (body.credentials) {
      credentialId = `cred_${randomUUID()}`;
      decryptedAuth = {
        credentialId,
        provider: body.provider,
        accessToken: body.credentials.accessToken,
        refreshToken: body.credentials.refreshToken,
        expiresAt: body.credentials.expiresAt,
      };
      const encrypted = vault.encryptJson(decryptedAuth as unknown as Record<string, unknown>);
      const now = Date.now();
      await storage.saveCredential({
        id: credentialId,
        organizationId: orgId,
        provider: body.provider,
        encryptedBlob: encrypted.encryptedBlob,
        keyVersion: encrypted.keyVersion,
        createdAt: now,
        updatedAt: now,
      });
    }

    const validation = await connector.validateConnection(
      decryptedAuth,
      body.config as ConnectorConfig
    );
    if (!validation.valid) {
      if (credentialId) await storage.deleteCredential(orgId, credentialId);
      throw new AppError(400, 'CONNECTOR_VALIDATION_FAILED', validation.message ?? 'Validation failed.');
    }

    const now = Date.now();
    const source = await storage.createSource({
      id: `src_${randomUUID()}`,
      organizationId: orgId,
      projectId: body.projectId,
      provider: body.provider,
      name: body.name,
      status: 'connected',
      config: body.config,
      credentialId,
      visibility: body.visibility,
      createdBy: auth.actorId,
      createdAt: now,
      updatedAt: now,
    });

    await auditLog.record({
      organizationId: orgId,
      actorId: auth.actorId,
      action: 'source.connect',
      targetId: source.id,
      metadata: { provider: source.provider },
    });

    let initialJob = null;
    if (body.triggerInitialSync) {
      initialJob = await syncOrchestrator.enqueueSync(orgId, source.projectId, source.id, 'initial');
    }

    const { credentialId: _omit, ...safeSource } = source;
    return c.json({ source: { ...safeSource, hasCredential: Boolean(_omit) }, initialJob }, 201);
  });

  router.post('/sources/:sourceId/sync', async (c) => {
    const auth = getAuthContext(c);
    const orgId = resolveRequestOrgId(c, auth);
    const sourceId = c.req.param('sourceId');
    await assertWriteAccess(auth, auditLog, orgId, sourceId);
    const source = await storage.getSource(orgId, sourceId);
    if (!source) throw new AppError(404, 'NOT_FOUND', 'Source not found.');
    assertProjectAccess(auth, source.projectId);
    const job = await syncOrchestrator.enqueueSync(orgId, source.projectId, source.id, 'manual');
    return c.json({ job }, 202);
  });

  router.get('/sources/:sourceId/jobs', async (c) => {
    const auth = getAuthContext(c);
    const orgId = resolveRequestOrgId(c, auth);
    const sourceId = c.req.param('sourceId');
    const source = await storage.getSource(orgId, sourceId);
    if (source) {
      assertProjectAccess(auth, source.projectId);
    }
    const jobs = await storage.listSyncJobs(orgId, sourceId);
    return c.json({ jobs });
  });

  router.get('/sources/:sourceId/documents', async (c) => {
    const auth = getAuthContext(c);
    const orgId = resolveRequestOrgId(c, auth);
    const sourceId = c.req.param('sourceId');
    const source = await storage.getSource(orgId, sourceId);
    if (source) {
      assertProjectAccess(auth, source.projectId);
    }
    const documents = await storage.listDocumentsBySource(orgId, sourceId);
    return c.json({ documents });
  });

  router.delete('/sources/:sourceId', async (c) => {
    const auth = getAuthContext(c);
    const orgId = resolveRequestOrgId(c, auth);
    const sourceId = c.req.param('sourceId');
    await assertWriteAccess(auth, auditLog, orgId, sourceId);
    const source = await storage.getSource(orgId, sourceId);
    if (!source) throw new AppError(404, 'NOT_FOUND', 'Source not found.');
    assertProjectAccess(auth, source.projectId);
    const ok = await syncOrchestrator.disconnectSource(orgId, sourceId, auth.actorId);
    if (!ok) throw new AppError(404, 'NOT_FOUND', 'Source not found.');
    return c.json({ disconnected: true });
  });

  return router;
}
