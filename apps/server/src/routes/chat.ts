import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { ChatStreamRequestSchema, DEFAULT_TIMEOUT_MS } from '@aurx/core/schema';
import { getAuthContext } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { assertProjectAccess } from '../middleware/rbac.js';
import type { RagAgentService } from '../services/ragAgentService.js';

export function createChatRoutes(options: {
  ragAgentService: RagAgentService;
  timeoutMs?: number;
}): Hono {
  const router = new Hono();
  const { ragAgentService, timeoutMs = DEFAULT_TIMEOUT_MS } = options;

  router.post('/chat/stream', async (c) => {
    let rawJson: unknown;
    try {
      rawJson = await c.req.json();
    } catch {
      throw new AppError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
    }

    const auth = getAuthContext(c);
    const parsed = ChatStreamRequestSchema.parse(rawJson);
    if (parsed.projectId) {
      assertProjectAccess(auth, parsed.projectId);
    }
    const scopedOrganizationId =
      auth.authMethod === 'api_key'
        ? auth.organizationId
        : auth.authConfigured && !auth.authenticated
          ? undefined
          : parsed.organizationId;
    // Fail fast before opening SSE stream if requested cloud provider lacks server credentials
    const resolvedProvider = ragAgentService.resolveProvider(parsed.provider);

    return streamSSE(c, async (stream) => {
      const abortController = new AbortController();
      const timer = setTimeout(() => {
        abortController.abort();
      }, timeoutMs);

      stream.onAbort(() => {
        abortController.abort();
      });

      try {
        await ragAgentService.streamChat(
          parsed,
          async (sseEvent) => {
            await stream.writeSSE({
              event: sseEvent.event,
              data: JSON.stringify(sseEvent.data),
            });
          },
          abortController.signal,
          resolvedProvider,
          {
            roles: auth.roles,
            actorId: auth.actorId,
            organizationId: scopedOrganizationId,
            projectIds:
              parsed.projectId
                ? [parsed.projectId]
                : auth.allowedProjectIds,
            sourceIds: parsed.sourceIds,
          }
        );
      } finally {
        clearTimeout(timer);
      }
    });
  });

  return router;
}
