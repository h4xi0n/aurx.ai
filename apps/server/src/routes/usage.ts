import { Hono } from 'hono';
import { getAuthContext } from '../middleware/auth.js';
import { resolveRequestOrgId } from '../middleware/rbac.js';
import type { UsageMeterService } from '../services/usageMeterService.js';

export function createUsageRoutes(deps: { usageMeter: UsageMeterService }): Hono {
  const router = new Hono();
  const { usageMeter } = deps;

  router.get('/usage', async (c) => {
    const auth = getAuthContext(c);
    const orgId = resolveRequestOrgId(c, auth);
    const [meter, limits] = await Promise.all([
      usageMeter.getMeter(orgId),
      usageMeter.getLimitsForOrg(orgId),
    ]);
    return c.json({ meter, limits });
  });

  return router;
}
