import { describe, expect, it } from 'vitest';
import { SqliteHybridStore } from '../adapters/sqliteHybridStore.js';
import { createApp } from '../app.js';
import { UsageMeterService } from '../services/usageMeterService.js';

describe('UsageMeterService, /api/v1/usage & /api/v1/insights (#14)', () => {
  it('tracks usage meters, enforces PlanLimits quotas, and serves /usage and /insights', async () => {
    const store = new SqliteHybridStore({ dbPath: ':memory:' });
    await store.createOrganization({
      id: 'org-dev',
      name: 'Dev Org',
      slug: 'dev-org',
      planTier: 'developer',
      createdAt: 1,
      updatedAt: 1,
    });

    const meterService = new UsageMeterService(store, 'developer');
    await meterService.recordEvent('org-dev', 'query', 5000);
    const overQuota = await meterService.checkQuota('org-dev', 'queryCount', 1);
    expect(overQuota.allowed).toBe(false);
    expect(overQuota.code).toBe('QUOTA_EXCEEDED');

    const { app } = createApp({ vectorStore: store, platformStorage: store });
    const usageRes = await app.request('/api/v1/usage?organizationId=org-dev');
    expect(usageRes.status).toBe(200);
    const usageJson = (await usageRes.json()) as {
      meter: { queryCount: number };
      limits: { tier: string; maxMonthlyQueries: number };
    };
    expect(usageJson.meter.queryCount).toBe(5000);
    expect(usageJson.limits.tier).toBe('developer');

    const insightsRes = await app.request('/api/v1/insights?organizationId=org-dev');
    expect(insightsRes.status).toBe(200);
    const insightsJson = (await insightsRes.json()) as {
      organizationId: string;
      summary: { sourceCount: number };
    };
    expect(insightsJson.organizationId).toBe('org-dev');
    expect(insightsJson.summary.sourceCount).toBe(0);

    store.close();
  });
});
