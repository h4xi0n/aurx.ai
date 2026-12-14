import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { SqliteHybridStore } from '../adapters/sqliteHybridStore.js';

describe('Multi-Tenant Auth, Scoped API Keys, RBAC & Audit Logs (#9)', () => {
  it('enforces scoped API keys, cross-org isolation, viewer denial, and audit logging', async () => {
    const store = new SqliteHybridStore({ dbPath: ':memory:' });
    const ADMIN_TOKEN = 'admin-token-xyz';
    const { app, platformStorage } = createApp({
      vectorStore: store,
      platformStorage: store,
      env: { AURX_ADMIN_TOKEN: ADMIN_TOKEN, mockChunkDelayMs: 0 },
    });

    // 1. Create Org A & Org B as admin
    const orgARes = await app.request('/api/v1/orgs', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ADMIN_TOKEN}`,
      },
      body: JSON.stringify({ name: 'Acme Corp', slug: 'acme' }),
    });
    expect(orgARes.status).toBe(201);
    const orgA = ((await orgARes.json()) as { organization: { id: string } }).organization;

    const orgBRes = await app.request('/api/v1/orgs', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ADMIN_TOKEN}`,
      },
      body: JSON.stringify({ name: 'Beta Inc', slug: 'beta' }),
    });
    const orgB = ((await orgBRes.json()) as { organization: { id: string } }).organization;

    // 2. Create scoped engineer API key for Org A and viewer API key for Org A
    const engKeyRes = await app.request(`/api/v1/orgs/${orgA.id}/api-keys`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ADMIN_TOKEN}`,
      },
      body: JSON.stringify({ name: 'CI Key', role: 'engineer' }),
    });
    expect(engKeyRes.status).toBe(201);
    const engSecret = ((await engKeyRes.json()) as { secretKey: string }).secretKey;
    expect(engSecret.startsWith('aurx_live_')).toBe(true);

    const viewerKeyRes = await app.request(`/api/v1/orgs/${orgA.id}/api-keys`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ADMIN_TOKEN}`,
      },
      body: JSON.stringify({ name: 'Viewer Key', role: 'viewer' }),
    });
    const viewerSecret = ((await viewerKeyRes.json()) as { secretKey: string }).secretKey;

    // 3. Engineer in Org A can create a project in Org A
    const projRes = await app.request('/api/v1/projects', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${engSecret}`,
      },
      body: JSON.stringify({ name: 'Core API' }),
    });
    expect(projRes.status).toBe(201);

    // 4. Engineer in Org A is denied access to Org B (403)
    const crossOrgRes = await app.request(`/api/v1/orgs/${orgB.id}`, {
      headers: { Authorization: `Bearer ${engSecret}` },
    });
    expect(crossOrgRes.status).toBe(403);

    // 5. Viewer in Org A is denied write operations (403) and logged to audit_logs
    const viewerWriteRes = await app.request('/api/v1/projects', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${viewerSecret}`,
      },
      body: JSON.stringify({ name: 'Blocked Project' }),
    });
    expect(viewerWriteRes.status).toBe(403);

    const logs = await platformStorage.listAuditLogs(orgA.id);
    expect(logs.some((l) => l.action === 'auth.api_key_create')).toBe(true);
    expect(logs.some((l) => l.action === 'access.denied')).toBe(true);

    store.close();
  });
});
