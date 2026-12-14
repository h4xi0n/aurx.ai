import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import type { PlatformStorageAdapter } from '@aurx/core/adapters';
import { SourceVisibilitySchema } from '@aurx/core/schema';
import { getAuthContext } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { assertProjectAccess, assertWriteAccess, resolveRequestOrgId } from '../middleware/rbac.js';
import type { AuditLogService } from '../services/auditLogService.js';

const CreateProjectSchema = z.object({
  name: z.string().min(1).max(120),
  slug: z.string().min(1).max(80).regex(/^[a-z0-9-]+$/).optional(),
  description: z.string().max(1000).optional(),
  visibility: SourceVisibilitySchema.default('org'),
});

export function createProjectRoutes(deps: {
  storage: PlatformStorageAdapter;
  auditLog: AuditLogService;
}): Hono {
  const router = new Hono();
  const { storage, auditLog } = deps;

  router.get('/projects', async (c) => {
    const auth = getAuthContext(c);
    const orgId = resolveRequestOrgId(c, auth);
    const projects = await storage.listProjects(orgId);
    const filtered = auth.allowedProjectIds
      ? projects.filter((p) => auth.allowedProjectIds!.includes(p.id))
      : projects;
    return c.json({ projects: filtered });
  });

  router.post('/projects', async (c) => {
    const auth = getAuthContext(c);
    const orgId = resolveRequestOrgId(c, auth);
    await assertWriteAccess(auth, auditLog, orgId);
    if (auth.allowedProjectIds !== undefined) {
      throw new AppError(403, 'FORBIDDEN', 'Project-scoped API key cannot create new projects.');
    }
    const body = CreateProjectSchema.parse(await c.req.json());
    const now = Date.now();
    const slug =
      body.slug ??
      body.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
    const project = await storage.createProject({
      id: `proj_${randomUUID()}`,
      organizationId: orgId,
      name: body.name,
      slug: slug || `proj-${now}`,
      description: body.description,
      visibility: body.visibility,
      createdBy: auth.actorId,
      createdAt: now,
      updatedAt: now,
    });
    return c.json({ project }, 201);
  });

  router.get('/projects/:projectId', async (c) => {
    const auth = getAuthContext(c);
    const orgId = resolveRequestOrgId(c, auth);
    const projectId = c.req.param('projectId');
    assertProjectAccess(auth, projectId);
    const project = await storage.getProject(orgId, projectId);
    if (!project) throw new AppError(404, 'NOT_FOUND', 'Project not found.');
    return c.json({ project });
  });

  router.delete('/projects/:projectId', async (c) => {
    const auth = getAuthContext(c);
    const orgId = resolveRequestOrgId(c, auth);
    const projectId = c.req.param('projectId');
    assertProjectAccess(auth, projectId);
    await assertWriteAccess(auth, auditLog, orgId, projectId);
    const deleted = await storage.deleteProject(orgId, projectId);
    if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Project not found.');
    return c.json({ deleted: true });
  });

  return router;
}
