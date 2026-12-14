import { Hono } from 'hono';
import type { PlatformStorageAdapter } from '@aurx/core/adapters';
import { getAuthContext } from '../middleware/auth.js';
import { assertProjectAccess, resolveRequestOrgId } from '../middleware/rbac.js';

export function createInsightRoutes(deps: { storage: PlatformStorageAdapter }): Hono {
  const router = new Hono();
  const { storage } = deps;

  router.get('/insights', async (c) => {
    const auth = getAuthContext(c);
    const orgId = resolveRequestOrgId(c, auth);
    const projectId = c.req.query('projectId');
    if (projectId) {
      assertProjectAccess(auth, projectId);
    }

    const [sources, projects, syncJobs, meter] = await Promise.all([
      storage.listSources(orgId, projectId),
      storage.listProjects(orgId),
      storage.listSyncJobs(orgId, undefined, 20),
      storage.getUsageMeter(orgId),
    ]);

    const visibleProjects = auth.allowedProjectIds
      ? projects.filter((p) => auth.allowedProjectIds!.includes(p.id))
      : projects;
    const visibleSources = auth.allowedProjectIds
      ? sources.filter((s) => auth.allowedProjectIds!.includes(s.projectId))
      : sources;
    const projectIds = projectId ? [projectId] : visibleProjects.map((p) => p.id);

    const [endpointEdges, decisionEdges, symbolChunks] =
      auth.allowedProjectIds !== undefined && projectIds.length === 0
        ? [[], [], []]
        : await Promise.all([
            storage.traverseEdges(orgId, projectIds, '/api/', 'calls_endpoint'),
            storage.traverseEdges(orgId, projectIds, 'ADR', 'supersedes'),
            storage.searchSymbols('', {
              organizationId: orgId,
              projectIds: projectIds.length > 0 ? projectIds : undefined,
              roles: auth.roles,
              limit: 25,
            }),
          ]);

    return c.json({
      organizationId: orgId,
      summary: {
        projectCount: visibleProjects.length,
        sourceCount: visibleSources.length,
        indexedDocs: meter.indexedDocs,
        indexedCodeFiles: meter.indexedCodeFiles,
        recentSyncJobs: syncJobs.slice(0, 10),
        failedSyncJobs: syncJobs.filter((j) => j.status === 'failed' || j.status === 'partial_failure').length,
      },
      apiEndpoints: endpointEdges,
      adrEdges: decisionEdges,
      symbols: symbolChunks.map((s) => ({
        symbolName: s.symbolName,
        symbolKind: s.symbolKind,
        filePath: s.externalPath,
        startLine: s.startLine,
        endLine: s.endLine,
      })),
    });
  });

  return router;
}
