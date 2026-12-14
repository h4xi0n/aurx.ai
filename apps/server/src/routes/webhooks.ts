import { Hono } from 'hono';
import type { PlatformStorageAdapter } from '@aurx/core/adapters';
import { verifyGitHubWebhookSignature } from '../connectors/githubConnector.js';
import { AppError } from '../middleware/errorHandler.js';
import type { SyncOrchestrator } from '../services/syncOrchestrator.js';

export function createWebhookRoutes(deps: {
  storage: PlatformStorageAdapter;
  syncOrchestrator: SyncOrchestrator;
  webhookSecret?: string;
}): Hono {
  const router = new Hono();
  const { storage, syncOrchestrator } = deps;

  router.post('/webhooks/github', async (c) => {
    const rawBody = await c.req.text();
    const signature = c.req.header('x-hub-signature-256');
    const secret = deps.webhookSecret ?? process.env.AURX_GITHUB_WEBHOOK_SECRET ?? '';

    if (!verifyGitHubWebhookSignature(rawBody, signature, secret)) {
      throw new AppError(401, 'INVALID_WEBHOOK_SIGNATURE', 'Invalid or missing X-Hub-Signature-256.');
    }

    let payload: {
      ref?: string;
      repository?: { full_name?: string };
    };
    try {
      payload = JSON.parse(rawBody) as typeof payload;
    } catch {
      throw new AppError(400, 'INVALID_JSON', 'Webhook body must be valid JSON.');
    }

    const repoFullName = payload.repository?.full_name;
    const pushedBranch = payload.ref?.replace(/^refs\/heads\//, '');
    if (!repoFullName) {
      return c.json({ accepted: true, enqueuedJobs: [] });
    }

    const orgs = await storage.listOrganizations();
    const orgIds = orgs.length > 0 ? orgs.map((o) => o.id) : ['default'];
    const enqueuedJobIds: string[] = [];

    for (const orgId of orgIds) {
      const sources = await storage.listSources(orgId);
      for (const src of sources) {
        if (src.provider !== 'github' || src.status === 'disconnected') continue;
        const cfgRepo = String(src.config.repoFullName ?? '');
        const cfgBranch = String(src.config.branch ?? 'main');
        if (cfgRepo.toLowerCase() !== repoFullName.toLowerCase()) continue;
        if (pushedBranch && cfgBranch !== pushedBranch) continue;

        const job = await syncOrchestrator.enqueueSync(
          orgId,
          src.projectId,
          src.id,
          'webhook'
        );
        enqueuedJobIds.push(job.id);
      }
    }

    return c.json({ accepted: true, enqueuedJobs: enqueuedJobIds }, 202);
  });

  return router;
}
